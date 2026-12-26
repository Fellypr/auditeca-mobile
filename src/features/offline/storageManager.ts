import { Platform } from 'react-native'
import { Directory, DownloadTask, File, Paths } from 'expo-file-system'
import { getAssetRequestHeaders, resolveAssetUrl } from '@/shared/api/client'
import { useAudioStore } from '@/features/audio/store'
import type { BookMapChapter, BookRecord, WordTiming } from '@/types'
import { extractMapChapters, sanitizeWordMap } from '@/shared/utils/format'
import { computeStorageUsage, planLruEviction } from './lruEngine'
import {
  DEFAULT_CACHE_LIMIT_BYTES,
  type ActiveDownloadState,
  type LocalBookAssets,
  type PersistedStorageIndex,
  type StorageSettings,
  type StorageTier,
  type StoredBookEntry,
} from './types'

const CACHE_ROOT_NAME = 'auditeca-cache'
const OFFLINE_ROOT_NAME = 'auditeca-offline'
const INDEX_FILE_NAME = 'auditeca-storage-index.json'
const MAX_OFFLINE_PDF_BASE64_BYTES = 35 * 1024 * 1024 // 35 MB safety cap for WebView base64 bridge

export function isNativeStorageSupported(): boolean {
  return Platform.OS !== 'web'
}

function safeId(bookId: string): string {
  return bookId.trim().replace(/[^a-zA-Z0-9._-]/g, '_') || 'book'
}

function guessAudioExtension(audioUrl: string): string {
  const clean = audioUrl.split('?')[0]?.toLowerCase() ?? ''
  if (clean.endsWith('.m4a')) return '.m4a'
  if (clean.endsWith('.aac')) return '.aac'
  if (clean.endsWith('.ogg')) return '.ogg'
  if (clean.endsWith('.wav')) return '.wav'
  if (clean.endsWith('.opus')) return '.opus'
  return '.mp3'
}

function getCacheRootDir(): Directory {
  return new Directory(Paths.cache, CACHE_ROOT_NAME)
}

function getCacheBooksDir(): Directory {
  return new Directory(Paths.cache, CACHE_ROOT_NAME, 'books')
}

function getWordmapsDir(): Directory {
  return new Directory(Paths.cache, CACHE_ROOT_NAME, 'wordmaps')
}

function getQuickWordMapFile(bookId: string): File {
  return new File(getWordmapsDir(), `${safeId(bookId)}.json`)
}

function getTmpDir(): Directory {
  return new Directory(Paths.cache, CACHE_ROOT_NAME, 'tmp')
}

function getOfflineBooksDir(): Directory {
  return new Directory(Paths.document, OFFLINE_ROOT_NAME, 'books')
}

function getIndexFile(): File {
  return new File(Paths.document, INDEX_FILE_NAME)
}

function getBookDir(tier: StorageTier, bookId: string): Directory {
  return tier === 'offline'
    ? new Directory(getOfflineBooksDir(), safeId(bookId))
    : new Directory(getCacheBooksDir(), safeId(bookId))
}

function ensureDirectories(): void {
  if (!isNativeStorageSupported()) return
  for (const dir of [
    getCacheRootDir(),
    getCacheBooksDir(),
    getWordmapsDir(),
    getTmpDir(),
    getOfflineBooksDir(),
  ]) {
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true })
    }
  }
}

function safeDeleteFile(file: File | null | undefined): void {
  if (!file) return
  try {
    if (file.exists) file.delete()
  } catch {
    // Ignore deletion errors
  }
}

function safeDeleteDir(dir: Directory | null | undefined): void {
  if (!dir) return
  try {
    if (dir.exists) dir.delete()
  } catch {
    // Ignore deletion errors
  }
}

function getFileSize(file: File): number {
  try {
    if (!file.exists) return 0
    const info = file.info()
    return typeof info.size === 'number' && Number.isFinite(info.size) ? Math.max(0, info.size) : 0
  } catch {
    return 0
  }
}

async function moveOrCopyFile(src: File, dest: File): Promise<void> {
  if (dest.exists) {
    safeDeleteFile(dest)
  }
  try {
    await src.move(dest)
  } catch {
    // Cross-volume fallback (e.g. cache partition -> document partition on some Android devices)
    await src.copy(dest)
    safeDeleteFile(src)
  }
}

interface RunningDownload {
  bookId: string
  book: BookRecord
  targetTier: StorageTier
  task: DownloadTask | null
  abortController: AbortController
  cancelled: boolean
}

type ManagerListener = (snapshot: {
  entries: Record<string, StoredBookEntry>
  activeDownloads: Record<string, ActiveDownloadState>
  settings: StorageSettings
}) => void

class AudioStorageManager {
  private entries: Record<string, StoredBookEntry> = {}
  private activeDownloads: Record<string, ActiveDownloadState> = {}
  private running = new Map<string, RunningDownload>()
  private settings: StorageSettings = {
    cacheLimitBytes: DEFAULT_CACHE_LIMIT_BYTES,
    autoCacheEnabled: true,
  }
  private hydrated = false
  private hydratingPromise: Promise<void> | null = null
  private activeReaderBookId: string | null = null
  private listeners = new Set<ManagerListener>()

  subscribe(listener: ManagerListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    const snapshot = {
      entries: { ...this.entries },
      activeDownloads: { ...this.activeDownloads },
      settings: { ...this.settings },
    }
    for (const listener of this.listeners) {
      listener(snapshot)
    }
  }

  setActiveReaderBookId(bookId: string | null): void {
    this.activeReaderBookId = bookId
  }

  getProtectedBookIds(extra?: string[]): Set<string> {
    const protectedSet = new Set<string>()
    const playingBookId = useAudioStore.getState().bookId
    if (playingBookId) protectedSet.add(playingBookId)
    if (this.activeReaderBookId) protectedSet.add(this.activeReaderBookId)
    for (const id of this.running.keys()) {
      protectedSet.add(id)
    }
    if (extra) {
      for (const id of extra) {
        if (id) protectedSet.add(id)
      }
    }
    return protectedSet
  }

  private async persistIndex(): Promise<void> {
    if (!isNativeStorageSupported()) return
    try {
      ensureDirectories()
      const payload: PersistedStorageIndex = {
        version: 1,
        settings: this.settings,
        entries: this.entries,
      }
      const indexFile = getIndexFile()
      await indexFile.write(JSON.stringify(payload))
    } catch (err) {
      console.warn('[AudioStorage] Failed to persist storage index:', err)
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return
    if (this.hydratingPromise) return this.hydratingPromise

    this.hydratingPromise = (async () => {
      if (!isNativeStorageSupported()) {
        this.hydrated = true
        this.emit()
        return
      }

      try {
        ensureDirectories()

        // 1. Clean orphaned .part temp files left from interrupted/crashed sessions
        const tmpDir = getTmpDir()
        if (tmpDir.exists) {
          for (const item of tmpDir.list()) {
            try {
              item.delete()
            } catch {
              // Ignore
            }
          }
        }

        // 2. Load persisted index
        const indexFile = getIndexFile()
        if (indexFile.exists) {
          const raw = await indexFile.text()
          const parsed = JSON.parse(raw) as Partial<PersistedStorageIndex>
          if (parsed?.settings) {
            if (
              typeof parsed.settings.cacheLimitBytes === 'number' &&
              Number.isFinite(parsed.settings.cacheLimitBytes) &&
              parsed.settings.cacheLimitBytes >= 50 * 1024 * 1024
            ) {
              this.settings.cacheLimitBytes = parsed.settings.cacheLimitBytes
            }
            if (typeof parsed.settings.autoCacheEnabled === 'boolean') {
              this.settings.autoCacheEnabled = parsed.settings.autoCacheEnabled
            }
          }

          if (parsed?.entries && typeof parsed.entries === 'object') {
            const validated: Record<string, StoredBookEntry> = {}
            let dirty = false

            for (const [bookId, entry] of Object.entries(parsed.entries)) {
              if (!entry || !entry.complete || !entry.audioPath) {
                dirty = true
                continue
              }
              const audioFile = new File(entry.audioPath)
              if (!audioFile.exists || getFileSize(audioFile) <= 0) {
                // File was evicted by the OS or corrupted: prune entry cleanly
                safeDeleteDir(getBookDir(entry.tier, bookId))
                dirty = true
                continue
              }
              const jsonFile = entry.jsonPath ? new File(entry.jsonPath) : null
              const pdfFile = entry.pdfPath ? new File(entry.pdfPath) : null
              validated[bookId] = {
                ...entry,
                jsonPath: jsonFile && jsonFile.exists ? entry.jsonPath : null,
                pdfPath: pdfFile && pdfFile.exists ? entry.pdfPath : null,
              }
            }

            this.entries = validated
            if (dirty) {
              await this.persistIndex()
            }
          }
        }
      } catch (err) {
        console.warn('[AudioStorage] Hydrate warning:', err)
      } finally {
        this.hydrated = true
        this.emit()
      }
    })()

    return this.hydratingPromise
  }

  getSnapshot() {
    const entryList = Object.values(this.entries)
    const usage = computeStorageUsage(entryList)
    return {
      entries: { ...this.entries },
      activeDownloads: { ...this.activeDownloads },
      settings: { ...this.settings },
      ...usage,
    }
  }

  getStoredBooks(): StoredBookEntry[] {
    return Object.values(this.entries)
      .filter((e) => e.complete)
      .sort((a, b) => b.lastAccessedAt - a.lastAccessedAt)
  }

  /**
   * Resolves local `file://` assets if the book is already cached or downloaded offline.
   * Updates `lastAccessedAt` (LRU touch) in the background.
   */
  async resolveLocalBookAssets(bookId: string): Promise<LocalBookAssets | null> {
    if (!isNativeStorageSupported() || !bookId) return null
    await this.hydrate()

    const entry = this.entries[bookId]
    if (!entry || !entry.complete || !entry.audioPath) return null

    const audioFile = new File(entry.audioPath)
    if (!audioFile.exists || getFileSize(audioFile) <= 0) {
      delete this.entries[bookId]
      this.emit()
      void this.persistIndex()
      return null
    }

    const jsonFile = entry.jsonPath ? new File(entry.jsonPath) : null
    const pdfFile = entry.pdfPath ? new File(entry.pdfPath) : null

    // Touch LRU timestamp without blocking playback
    this.entries[bookId] = {
      ...entry,
      lastAccessedAt: Date.now(),
    }
    this.emit()
    void this.persistIndex()

    return {
      tier: entry.tier,
      book: entry.book,
      audioUri: audioFile.uri,
      jsonUri: jsonFile && jsonFile.exists ? jsonFile.uri : null,
      pdfUri: pdfFile && pdfFile.exists ? pdfFile.uri : null,
      sizeBytes: entry.sizeBytes,
    }
  }

  async runLruEviction(incomingBytes = 0, extraProtectedIds?: string[]): Promise<number> {
    if (!isNativeStorageSupported()) return 0
    const plan = planLruEviction({
      entries: Object.values(this.entries),
      cacheLimitBytes: this.settings.cacheLimitBytes,
      incomingBytes,
      protectedBookIds: this.getProtectedBookIds(extraProtectedIds),
    })

    if (plan.evictBookIds.length === 0) return 0

    for (const id of plan.evictBookIds) {
      const entry = this.entries[id]
      if (!entry || entry.tier === 'offline') continue
      safeDeleteDir(getBookDir('cache', id))
      delete this.entries[id]
    }

    this.emit()
    await this.persistIndex()
    return plan.reclaimedBytes
  }

  async saveQuickWordMapCache(
    bookId: string,
    words: WordTiming[],
    chapters?: BookMapChapter[]
  ): Promise<void> {
    if (!isNativeStorageSupported() || !bookId || words.length === 0) return
    try {
      ensureDirectories()
      const file = getQuickWordMapFile(bookId)
      const payload = {
        v: 2,
        words,
        chapters: chapters ?? [],
      }
      await file.write(JSON.stringify(payload))
    } catch (err) {
      console.warn('[AudioStorage] Failed to save quick word-map cache:', err)
    }
  }

  async readQuickWordMapCache(
    bookId: string
  ): Promise<{
    words: WordTiming[]
    chapters: BookMapChapter[]
    hasChapterMetadata: boolean
  } | null> {
    if (!isNativeStorageSupported() || !bookId) return null
    try {
      const file = getQuickWordMapFile(bookId)
      if (!file.exists) return null
      const raw = await file.text()
      const cleaned = raw.replace(/^\uFEFF/, '').trim()
      if (!cleaned) return null
      const parsed = JSON.parse(cleaned) as unknown
      const words = sanitizeWordMap(parsed)
      if (!words || words.length === 0) return null
      const chapters = extractMapChapters(parsed, words.length)
      const hasChapterMetadata = Boolean(
        parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed) &&
          ((parsed as { v?: unknown }).v === 2 || 'chapters' in parsed)
      )
      return { words, chapters, hasChapterMetadata }
    } catch {
      return null
    }
  }

  /**
   * Upgrades local word-map cache and (when present) the stored offline/auto-cache `wordmap.json`
   * with versioned `{ v: 2, words, chapters }` metadata so legacy cached books stop re-fetching.
   */
  async updateLocalWordMapJson(
    bookId: string,
    words: WordTiming[],
    chapters: BookMapChapter[]
  ): Promise<void> {
    if (!isNativeStorageSupported() || !bookId || words.length === 0) return
    await this.saveQuickWordMapCache(bookId, words, chapters)

    try {
      await this.hydrate()
      const entry = this.entries[bookId]
      if (!entry?.jsonPath) return
      const jsonFile = new File(entry.jsonPath)
      if (!jsonFile.exists) return
      await jsonFile.write(JSON.stringify({ v: 2, words, chapters }))
    } catch (err) {
      console.warn('[AudioStorage] Failed to refresh local book word-map:', err)
    }
  }

  /**
   * Starts automatic background caching for a book currently being streamed.
   * Does nothing if auto-cache is disabled, already cached/offline, or already downloading.
   */
  async startAutoCache(
    book: BookRecord,
    options?: { preloadedWords?: WordTiming[]; preloadedChapters?: BookMapChapter[] }
  ): Promise<void> {
    if (!isNativeStorageSupported() || !book?.id || !book.audioUrl) return
    await this.hydrate()
    if (!this.settings.autoCacheEnabled) return
    if (this.entries[book.id]?.complete) return
    if (this.running.has(book.id)) return

    void this.runDownloadPipeline(
      book,
      'cache',
      options?.preloadedWords,
      options?.preloadedChapters
    )
  }

  /**
   * Downloads a full book for permanent offline playback (Audio + JSON + PDF + metadata).
   * - If already in `cache/`, promotes instantly to `offline/` with ZERO network usage!
   * - If auto-cache is currently downloading this book, upgrades it to `'offline'` in place!
   */
  async downloadBookOffline(book: BookRecord): Promise<void> {
    if (!isNativeStorageSupported() || !book?.id || !book.audioUrl) return
    await this.hydrate()

    const existing = this.entries[book.id]
    if (existing?.complete) {
      if (existing.tier === 'offline') return
      await this.promoteCacheToOffline(book.id, book)
      return
    }

    const inFlight = this.running.get(book.id)
    if (inFlight) {
      inFlight.targetTier = 'offline'
      const currentState = this.activeDownloads[book.id]
      if (currentState) {
        this.activeDownloads[book.id] = { ...currentState, tier: 'offline' }
        this.emit()
      }
      return
    }

    await this.runDownloadPipeline(book, 'offline')
  }

  private async promoteCacheToOffline(bookId: string, latestBook: BookRecord): Promise<void> {
    const entry = this.entries[bookId]
    if (!entry || entry.tier !== 'cache') return

    ensureDirectories()
    const destDir = getBookDir('offline', bookId)
    destDir.create({ intermediates: true, idempotent: true })

    const srcAudio = new File(entry.audioPath)
    const destAudio = new File(destDir, srcAudio.name)
    await moveOrCopyFile(srcAudio, destAudio)

    let nextJsonPath: string | null = null
    if (entry.jsonPath) {
      const srcJson = new File(entry.jsonPath)
      if (srcJson.exists) {
        const destJson = new File(destDir, 'wordmap.json')
        await moveOrCopyFile(srcJson, destJson)
        nextJsonPath = destJson.uri
      }
    }

    let nextPdfPath: string | null = null
    if (entry.pdfPath) {
      const srcPdf = new File(entry.pdfPath)
      if (srcPdf.exists) {
        const destPdf = new File(destDir, 'book.pdf')
        await moveOrCopyFile(srcPdf, destPdf)
        nextPdfPath = destPdf.uri
      }
    }

    safeDeleteDir(getBookDir('cache', bookId))

    this.entries[bookId] = {
      ...entry,
      tier: 'offline',
      book: latestBook,
      audioPath: destAudio.uri,
      jsonPath: nextJsonPath,
      pdfPath: nextPdfPath,
      lastAccessedAt: Date.now(),
    }

    this.emit()
    await this.persistIndex()
  }

  private async runDownloadPipeline(
    book: BookRecord,
    initialTier: StorageTier,
    preloadedWords?: WordTiming[],
    preloadedChapters?: BookMapChapter[]
  ): Promise<void> {
    const bookId = book.id
    const resolvedAudio = resolveAssetUrl(book.audioUrl)
    const resolvedJson = resolveAssetUrl(book.jsonUrl)
    const resolvedPdf = resolveAssetUrl(book.pdfUrl)
    if (!resolvedAudio) return

    ensureDirectories()
    const abortController = new AbortController()
    const runState: RunningDownload = {
      bookId,
      book,
      targetTier: initialTier,
      task: null,
      abortController,
      cancelled: false,
    }
    this.running.set(bookId, runState)

    this.activeDownloads[bookId] = {
      bookId,
      bookName: book.name,
      tier: initialTier,
      status: 'downloading',
      progress: 0,
      bytesWritten: 0,
      totalBytes: -1,
      error: null,
    }
    this.emit()

    const idPrefix = safeId(bookId)
    const audioExt = guessAudioExtension(resolvedAudio)
    const tmpAudio = new File(getTmpDir(), `${idPrefix}${audioExt}.part`)
    const tmpJson = new File(getTmpDir(), `${idPrefix}.wordmap.part`)
    const tmpPdf = new File(getTmpDir(), `${idPrefix}.pdf.part`)

    safeDeleteFile(tmpAudio)
    safeDeleteFile(tmpJson)
    safeDeleteFile(tmpPdf)

    try {
      // 1. Download main audio file with live progress
      const audioHeaders = await getAssetRequestHeaders(resolvedAudio)
      let lastEmitMs = 0
      let lastEmitPct = -1

      const task = File.createDownloadTask(resolvedAudio, tmpAudio, {
        headers: audioHeaders,
        sessionType: 'background',
        signal: abortController.signal,
        onProgress: ({ bytesWritten, totalBytes }) => {
          const now = Date.now()
          const pct = totalBytes > 0 ? Math.min(0.95, (bytesWritten / totalBytes) * 0.95) : 0
          const roundedPct = Math.floor(pct * 100)
          if (now - lastEmitMs < 180 && roundedPct === lastEmitPct) return
          lastEmitMs = now
          lastEmitPct = roundedPct

          const current = this.activeDownloads[bookId]
          if (current) {
            this.activeDownloads[bookId] = {
              ...current,
              tier: runState.targetTier,
              progress: pct,
              bytesWritten,
              totalBytes,
            }
            this.emit()
          }
        },
      })
      runState.task = task

      const downloadedAudio = await task.downloadAsync()
      if (runState.cancelled || !downloadedAudio || !tmpAudio.exists) {
        throw new Error('Download cancelled')
      }

      const audioBytes = getFileSize(tmpAudio)
      if (audioBytes <= 0) {
        throw new Error('Arquivo de áudio baixado está vazio.')
      }

      // Mark finalizing while downloading lightweight JSON & optional PDF
      const curState = this.activeDownloads[bookId]
      if (curState) {
        this.activeDownloads[bookId] = {
          ...curState,
          tier: runState.targetTier,
          status: 'finalizing',
          progress: 0.96,
        }
        this.emit()
      }

      // 2. Write preloaded word-map JSON (preserving chapters) or download over HTTP
      let hasJson = false
      if (preloadedWords && preloadedWords.length > 0 && !runState.cancelled) {
        try {
          const payload = {
            v: 2,
            words: preloadedWords,
            chapters: preloadedChapters ?? [],
          }
          await tmpJson.write(JSON.stringify(payload))
          hasJson = tmpJson.exists && getFileSize(tmpJson) > 0
        } catch (err) {
          console.warn('[AudioStorage] Failed to write preloaded word-map:', err)
        }
      }
      if (!hasJson && resolvedJson && !runState.cancelled) {
        try {
          const jsonHeaders = await getAssetRequestHeaders(resolvedJson)
          await File.downloadFileAsync(resolvedJson, tmpJson, {
            headers: jsonHeaders,
            idempotent: true,
            signal: abortController.signal,
          })
          hasJson = tmpJson.exists && getFileSize(tmpJson) > 0
        } catch (err) {
          console.warn('[AudioStorage] Word-map offline download skipped:', err)
        }
      }

      // 3. Download PDF (best effort if present)
      let hasPdf = false
      if (resolvedPdf && !runState.cancelled) {
        try {
          const authHeaders = await getAssetRequestHeaders(resolvedPdf)
          await File.downloadFileAsync(resolvedPdf, tmpPdf, {
            headers: {
              Accept: 'application/pdf, */*',
              ...(authHeaders ?? {}),
            },
            idempotent: true,
            signal: abortController.signal,
          })
          hasPdf = tmpPdf.exists && getFileSize(tmpPdf) > 0
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          const isUnavailableOnServer = /status:\s*(404|410|500|502|503)/i.test(msg)
          if (!isUnavailableOnServer && __DEV__) {
            console.warn('[AudioStorage] PDF offline download skipped:', err)
          }
        }
      }

      if (runState.cancelled) {
        throw new Error('Download cancelled')
      }

      const finalTier = runState.targetTier
      const totalBytes =
        audioBytes + (hasJson ? getFileSize(tmpJson) : 0) + (hasPdf ? getFileSize(tmpPdf) : 0)

      // If storing in cache tier, make room via LRU BEFORE committing
      if (finalTier === 'cache') {
        await this.runLruEviction(totalBytes, [bookId])
      }

      // 4. Atomically move completed files into destination book folder
      const destDir = getBookDir(finalTier, bookId)
      safeDeleteDir(destDir)
      destDir.create({ intermediates: true, idempotent: true })

      const finalAudio = new File(destDir, `audio${audioExt}`)
      await moveOrCopyFile(tmpAudio, finalAudio)

      let finalJsonPath: string | null = null
      if (hasJson) {
        const finalJson = new File(destDir, 'wordmap.json')
        await moveOrCopyFile(tmpJson, finalJson)
        finalJsonPath = finalJson.uri
      }

      let finalPdfPath: string | null = null
      if (hasPdf) {
        const finalPdf = new File(destDir, 'book.pdf')
        await moveOrCopyFile(tmpPdf, finalPdf)
        finalPdfPath = finalPdf.uri
      }

      const now = Date.now()
      this.entries[bookId] = {
        bookId,
        tier: finalTier,
        book,
        audioPath: finalAudio.uri,
        jsonPath: finalJsonPath,
        pdfPath: finalPdfPath,
        sizeBytes: totalBytes,
        lastAccessedAt: now,
        createdAt: now,
        complete: true,
      }

      delete this.activeDownloads[bookId]
      this.running.delete(bookId)
      this.emit()
      await this.persistIndex()

      // Post-commit LRU trim for cache tier
      if (finalTier === 'cache') {
        await this.runLruEviction(0, [bookId])
      }
    } catch (err) {
      safeDeleteFile(tmpAudio)
      safeDeleteFile(tmpJson)
      safeDeleteFile(tmpPdf)

      const wasCancelled = runState.cancelled
      this.running.delete(bookId)

      if (wasCancelled || runState.targetTier === 'cache') {
        // Auto-cache errors fail silently so playback is never disturbed
        delete this.activeDownloads[bookId]
      } else {
        const message =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Falha ao baixar audiobook para uso offline.'
        this.activeDownloads[bookId] = {
          bookId,
          bookName: book.name,
          tier: runState.targetTier,
          status: 'error',
          progress: 0,
          bytesWritten: 0,
          totalBytes: -1,
          error: message,
        }
      }
      this.emit()
    }
  }

  cancelDownload(bookId: string): void {
    const running = this.running.get(bookId)
    if (running) {
      running.cancelled = true
      try {
        running.task?.cancel()
      } catch {}
      try {
        running.abortController.abort()
      } catch {}
      this.running.delete(bookId)
    }
    if (this.activeDownloads[bookId]) {
      delete this.activeDownloads[bookId]
      this.emit()
    }
  }

  async removeBook(bookId: string): Promise<void> {
    this.cancelDownload(bookId)
    if (!isNativeStorageSupported()) return
    await this.hydrate()

    safeDeleteFile(getQuickWordMapFile(bookId))

    const entry = this.entries[bookId]
    if (entry) {
      safeDeleteDir(getBookDir(entry.tier, bookId))
      delete this.entries[bookId]
      this.emit()
      await this.persistIndex()
    } else {
      safeDeleteDir(getBookDir('offline', bookId))
      safeDeleteDir(getBookDir('cache', bookId))
    }
  }

  async clearAutoCache(): Promise<number> {
    if (!isNativeStorageSupported()) return 0
    await this.hydrate()

    const protectedIds = this.getProtectedBookIds()
    let reclaimed = 0

    for (const [bookId, entry] of Object.entries(this.entries)) {
      if (entry.tier !== 'cache' || protectedIds.has(bookId)) continue
      safeDeleteDir(getBookDir('cache', bookId))
      reclaimed += entry.sizeBytes
      delete this.entries[bookId]
    }

    const wordmapsDir = getWordmapsDir()
    if (wordmapsDir.exists) {
      const protectedFileNames = new Set(
        Array.from(protectedIds, (id) => `${safeId(id)}.json`)
      )
      for (const item of wordmapsDir.list()) {
        if (protectedFileNames.has(item.name)) continue
        try {
          if (item instanceof File) {
            reclaimed += getFileSize(item)
          }
          item.delete()
        } catch {
          // Ignore deletion errors
        }
      }
    }

    this.emit()
    await this.persistIndex()
    return reclaimed
  }

  async setCacheLimitBytes(limitBytes: number): Promise<void> {
    const safeLimit = Math.max(100 * 1024 * 1024, Math.round(limitBytes))
    this.settings = { ...this.settings, cacheLimitBytes: safeLimit }
    this.emit()
    await this.persistIndex()
    await this.runLruEviction(0)
  }

  async setAutoCacheEnabled(enabled: boolean): Promise<void> {
    this.settings = { ...this.settings, autoCacheEnabled: enabled }
    this.emit()
    await this.persistIndex()
  }

  async readLocalJsonFile(jsonUri: string): Promise<unknown> {
    const file = new File(jsonUri)
    const raw = await file.text()
    const cleaned = raw.replace(/^\uFEFF/, '').trim()
    if (!cleaned) return null
    return JSON.parse(cleaned) as unknown
  }

  async readLocalPdfBase64(pdfUri: string): Promise<string | null> {
    try {
      const file = new File(pdfUri)
      if (!file.exists) return null
      const size = getFileSize(file)
      if (size <= 0 || size > MAX_OFFLINE_PDF_BASE64_BYTES) return null
      return await file.base64()
    } catch {
      return null
    }
  }
}

export const audioStorageManager = new AudioStorageManager()
