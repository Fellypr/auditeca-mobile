import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  AlertCircle,
  AlignLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  Download,
  GraduationCap,
  Highlighter,
  List,
  Maximize2,
  Minimize2,
  RotateCw,
} from 'lucide-react-native'
import { BookIcon } from '@/shared/components'
import { useAuthStore } from '@/features/auth/store'
import { useAudioStore } from '@/features/audio/store'
import { useAudioController } from '@/features/audio/useAudioController'
import { AudioPlayerDock } from '@/features/audio/components/AudioPlayerDock'
import {
  audioStorageManager,
  isNativeStorageSupported,
  useOfflineStore,
} from '@/features/offline'
import { LIBRARY_QUERY_KEY, type LibraryDataResponse } from '@/features/library'
import {
  BookIndexSheet,
  BookmarkDetailSheet,
  HighlighterBar,
  buildOutlineFromMapChapters,
  buildStudyChaptersFromOutline,
  extractRangeAnchor,
  extractTextAnchor,
  findActiveChapterAndSection,
  generateFallbackOutline,
  resolveBookmarkWordIndex,
  resolvePdfOutlineItems,
  useBookmarks,
  useCreateBookmark,
  useDeleteBookmark,
  useUpdateBookmark,
} from '@/features/bookmarks'
import { useReaderStore } from '@/features/reader/store'
import {
  TextPageCanvas,
  type TextHighlightRange,
} from '@/features/reader/components/TextPageCanvas'
import {
  PdfPageCanvas,
  type PdfHighlightRange,
} from '@/features/reader/components/PdfPageCanvas'
import {
  alignPdfPagesToWords,
  alignSinglePageNearWord,
  getPageStartWordIndex,
  prepareAudioIndex,
  resolvePdfPageForWord,
  type ExtractedPdfPage,
  type PageWordRange,
  type WordPosition,
} from '@/features/reader/pdfSync'
import { ReadingSettingsSheet } from '@/features/reader/components/ReadingSettingsSheet'
import { ResumePromptBanner } from '@/features/reader/components/ResumePromptBanner'
import {
  AiOptionsBar,
  StudyModeSheet,
  TutorExplanationCard,
  buildReadExcerptForQuiz,
  buildSelectionContext,
  expandWordToSentenceRange,
  getSelectedTextFromRange,
  useStudyQuiz,
  useTranslation,
  useTutorExplain,
  type SelectionWordRange,
} from '@/features/ai'
import {
  ApiError,
  apiFetch,
  fetchAssetJson,
  getApiBaseUrl,
  getAssetRequestHeaders,
  resolveAssetUrl,
} from '@/shared/api/client'
import { kv } from '@/shared/storage/kv'
import {
  colors,
  radii,
  readingThemes,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import { extractMapChapters, sanitizeWordMap } from '@/shared/utils/format'
import {
  getCategoryConfig,
  type BookIndexItem,
  type BookMapChapter,
  type BookRecord,
  type BookmarkCategoryId,
  type BookmarkItem,
  type ProgressRecord,
  type UpdateBookmarkPayload,
  type WordTiming,
} from '@/types'

const DEMO_FALLBACK_TEXT =
  'A leitura sincronizada transforma cada página em uma experiência imersiva de áudio e texto. ' +
  'Enquanto a narração avança, cada palavra é destacada com precisão para acompanhar seu ritmo natural de compreensão. ' +
  'Você pode tocar em qualquer palavra da página para saltar o áudio diretamente para aquele trecho, ' +
  'alternar entre a Folha Real do documento e o Texto Corrido adaptável, ajustar o tema visual entre Âmbar Sepia, Papel Claro e Dark Velvet, ' +
  'e criar marcações coloridas organizadas por conceito, ideia, dúvida ou ponto-chave. ' +
  'No modo foco, os controles recolhem discretamente para que toda a atenção permaneça na obra.'

function makeDemoWords(text: string): WordTiming[] {
  return (
    text.match(/\S+/g)?.map((p, idx) => ({
      p,
      i: Math.round(idx * 0.48 * 100) / 100,
      f: Math.round((idx * 0.48 + 0.42) * 100) / 100,
    })) ?? []
  )
}

export default function ReaderScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const params = useLocalSearchParams<{ id?: string | string[] }>()
  const bookId = Array.isArray(params.id) ? params.id[0] ?? null : params.id ?? null

  const hydrateReaderPrefs = useReaderStore((s) => s.hydrate)
  const theme = useReaderStore((s) => s.theme)
  const fontSize = useReaderStore((s) => s.fontSize)
  const lineHeight = useReaderStore((s) => s.lineHeight)
  const viewMode = useReaderStore((s) => s.viewMode)
  const setViewMode = useReaderStore((s) => s.setViewMode)

  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<{ title: string; message: string } | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const [title, setTitle] = useState('Carregando livro...')
  const [currentBookRecord, setCurrentBookRecord] = useState<BookRecord | null>(null)
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [pdfBase64, setPdfBase64] = useState<string | null>(null)
  const [pdfHeaders, setPdfHeaders] = useState<Record<string, string> | undefined>(undefined)
  const [initialDuration, setInitialDuration] = useState<number | null>(null)
  const [initialListenedSeconds, setInitialListenedSeconds] = useState(0)
  const [words, setWords] = useState<WordTiming[]>([])
  const [mapChapters, setMapChapters] = useState<BookMapChapter[]>([])
  const [pdfOutlineItems, setPdfOutlineItems] = useState<BookIndexItem[]>([])
  const [selectedStudyChapterId, setSelectedStudyChapterId] = useState<string | null>(null)
  const activeWordIndex = useAudioStore((s) => s.activeWordIndex)

  const [currentPage, setCurrentPage] = useState(1)
  const [pdfTotalPages, setPdfTotalPages] = useState<number | null>(null)
  const [pdfPageRanges, setPdfPageRanges] = useState<PageWordRange[]>([])
  const [pdfWordPositions, setPdfWordPositions] = useState<Map<number, WordPosition[]>>(
    () => new Map()
  )
  const [pdfIndexedPages, setPdfIndexedPages] = useState(0)
  const [autoPausedOnImage, setAutoPausedOnImage] = useState(false)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [indexOpen, setIndexOpen] = useState(false)
  const [highlighterOpen, setHighlighterOpen] = useState(false)
  const [activePen, setActivePen] = useState<BookmarkCategoryId | null>(null)
  const [selectedBookmark, setSelectedBookmark] = useState<BookmarkItem | null>(null)
  const [bookmarkToast, setBookmarkToast] = useState<string | null>(null)
  const [recentlyBookmarked, setRecentlyBookmarked] = useState(false)

  const [focusMode, setFocusMode] = useState(false)
  const [focusChromeVisible, setFocusChromeVisible] = useState(true)
  const [resumeSeconds, setResumeSeconds] = useState<number | null>(null)

  const [aiSelectionState, setAiSelectionState] = useState<{
    range: SelectionWordRange
    expanded: boolean
    contextKey: string
  } | null>(null)
  const [studyModeBookKey, setStudyModeBookKey] = useState<string | null>(null)
  const studyQuizBookKeyRef = useRef<string | null>(null)

  const translation = useTranslation()
  const tutorExplain = useTutorExplain()
  const studyQuiz = useStudyQuiz()

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoPausedOnImageRef = useRef(false)
  const currentPageRef = useRef(currentPage)
  const pdfTotalPagesRef = useRef<number | null>(pdfTotalPages)
  const pdfPageRangesRef = useRef<PageWordRange[]>(pdfPageRanges)
  const extractedPagesRef = useRef<Map<number, ExtractedPdfPage>>(new Map())
  const pauseAudioRef = useRef<(() => void) | null>(null)
  const userInteractedWithPlaybackRef = useRef(false)

  useEffect(() => {
    autoPausedOnImageRef.current = autoPausedOnImage
  }, [autoPausedOnImage])

  useEffect(() => {
    currentPageRef.current = currentPage
  }, [currentPage])

  useEffect(() => {
    pdfTotalPagesRef.current = pdfTotalPages
  }, [pdfTotalPages])

  useEffect(() => {
    pdfPageRangesRef.current = pdfPageRanges
  }, [pdfPageRanges])

  useEffect(() => {
    void hydrateReaderPrefs()
  }, [hydrateReaderPrefs])

  // Protect the open book from LRU cache eviction while the reader is mounted
  useEffect(() => {
    audioStorageManager.setActiveReaderBookId(bookId)
    return () => {
      audioStorageManager.setActiveReaderBookId(null)
    }
  }, [bookId])

  const storedEntry = useOfflineStore((s) => (bookId ? s.entries[bookId] ?? null : null))
  const activeDownload = useOfflineStore((s) =>
    bookId ? s.activeDownloads[bookId] ?? null : null
  )
  const downloadOffline = useOfflineStore((s) => s.downloadOffline)
  const cancelDownload = useOfflineStore((s) => s.cancelDownload)
  const removeOfflineBook = useOfflineStore((s) => s.removeOfflineBook)

  // Load book metadata, word-map JSON, and saved progress
  useEffect(() => {
    let cancelled = false
    let autoCacheTimer: ReturnType<typeof setTimeout> | null = null

    type BooksApiResponse =
      | BookRecord[]
      | BookRecord
      | { books?: BookRecord[]; book?: BookRecord | null }
      | null

    function extractBooks(raw: BooksApiResponse): BookRecord[] {
      if (!raw) return []
      if (Array.isArray(raw)) return raw
      if ('books' in raw && Array.isArray(raw.books)) return raw.books
      if ('book' in raw && raw.book) return [raw.book]
      if ('id' in raw && typeof raw.id === 'string') return [raw as BookRecord]
      return []
    }

    function matchesRawId(candidateId: string, targetId: string): boolean {
      if (candidateId === targetId) return true
      try {
        return candidateId === decodeURIComponent(targetId)
      } catch {
        return false
      }
    }

    function matchesBookId(candidate: BookRecord, targetId: string): boolean {
      return matchesRawId(candidate.id, targetId)
    }

    async function loadBook() {
      setIsLoading(true)
      setLoadError(null)
      setCurrentBookRecord(null)
      setCurrentPage(1)
      setPdfTotalPages(null)
      setPdfPageRanges([])
      setPdfWordPositions(new Map())
      setPdfIndexedPages(0)
      setPdfBase64(null)
      setPdfHeaders(undefined)
      setAutoPausedOnImage(false)
      setResumeSeconds(null)
      setInitialListenedSeconds(0)
      setMapChapters([])
      setPdfOutlineItems([])
      setSelectedStudyChapterId(null)
      userInteractedWithPlaybackRef.current = false
      extractedPagesRef.current.clear()

      const isDemoSession =
        useAuthStore.getState().isDemoMode || Boolean(bookId?.startsWith('demo-'))

      try {
        if (isDemoSession) {
          if (cancelled) return
          setTitle('Auditeca · Leitura de Demonstração')
          setAudioUrl(null)
          setPdfUrl(null)
          setCoverUrl(null)
          setInitialDuration(null)
          setViewMode('text')
          setWords(makeDemoWords(DEMO_FALLBACK_TEXT))
          return
        }

        await getApiBaseUrl()

        // 1. Check local cache / offline storage first (instant & 100% offline-ready)
        const localAssets = bookId
          ? await audioStorageManager.resolveLocalBookAssets(bookId)
          : null

        if (cancelled) return

        let book: BookRecord | null = localAssets?.book ?? null
        let cachedProgress: ProgressRecord | null = null
        let fetchBookError: unknown = null

        // 2. Look up BookRecord and ProgressRecord from React Query Library cache
        const cachedLibraries = queryClient.getQueriesData<LibraryDataResponse>({
          queryKey: LIBRARY_QUERY_KEY,
        })
        for (const [, libData] of cachedLibraries) {
          if (!libData) continue
          if (!book && Array.isArray(libData.books)) {
            book = bookId
              ? libData.books.find((b) => matchesBookId(b, bookId)) ?? null
              : libData.books[0] ?? null
          }
          if (!cachedProgress && Array.isArray(libData.progress)) {
            const targetId = book?.id ?? bookId
            const targetName = book?.name ?? null
            if (targetId || targetName) {
              cachedProgress =
                libData.progress.find(
                  (p) =>
                    (targetId && p.bookId != null && matchesRawId(p.bookId, targetId)) ||
                    (targetName != null && p.bookName === targetName)
                ) ?? null
            }
          }
          if (book && cachedProgress) break
        }

        // 3. Only hit remote /api/books if not found in local storage or React Query cache
        if (!book) {
          if (bookId) {
            try {
              const singleRes = await apiFetch<BooksApiResponse>(
                `/api/books?id=${encodeURIComponent(bookId)}`
              )
              const singleList = extractBooks(singleRes)
              book = singleList.find((b) => matchesBookId(b, bookId)) ?? null
            } catch (err) {
              fetchBookError = err
              console.warn(`[Reader] Falha ao buscar livro por id (${bookId}):`, err)
            }
          }

          if (!book) {
            try {
              const rawBooks = await apiFetch<BooksApiResponse>('/api/books?all=1')
              const bookList = extractBooks(rawBooks)
              if (bookId) {
                book = bookList.find((b) => matchesBookId(b, bookId)) ?? null
              } else {
                book = bookList[0] ?? null
              }
              if (book) {
                fetchBookError = null
              }
            } catch (err) {
              fetchBookError = err
              console.warn('[Reader] Falha ao buscar lista de livros (/api/books?all=1):', err)
            }
          }
        }

        if (cancelled) return

        if (!book) {
          setTitle('Erro ao carregar')
          setAudioUrl(null)
          setPdfUrl(null)
          setCoverUrl(null)
          setWords([])

          if (fetchBookError instanceof ApiError) {
            if (fetchBookError.status === 401 || fetchBookError.status === 403) {
              setLoadError({
                title: 'Sessão expirada',
                message:
                  'Sua sessão expirou ou você não tem permissão para acessar este livro. Faça login novamente e tente de novo.',
              })
            } else if (fetchBookError.status === 0 || fetchBookError.status === 408) {
              setLoadError({
                title: 'Sem conexão com o servidor',
                message:
                  'Não foi possível conectar ao servidor da Auditeca. Verifique sua internet e tente novamente.',
              })
            } else {
              setLoadError({
                title: 'Não foi possível carregar o livro',
                message:
                  fetchBookError.message ||
                  'Ocorreu um erro ao buscar os dados deste livro na biblioteca.',
              })
            }
          } else {
            console.warn('[Reader] Livro não encontrado para bookId:', bookId)
            setLoadError({
              title: 'Livro não encontrado',
              message:
                'Não foi possível localizar este livro na sua biblioteca. Volte para a biblioteca e atualize a lista.',
            })
          }
          return
        }

        setCurrentBookRecord(book)

        const resolvedAudio = localAssets?.audioUri ?? resolveAssetUrl(book.audioUrl)
        const resolvedPdf = localAssets?.pdfUri ?? resolveAssetUrl(book.pdfUrl)
        const resolvedCover = resolveAssetUrl(book.coverUrl)
        const resolvedJson = resolveAssetUrl(book.jsonUrl)
        const resolvedPdfBase64 = localAssets?.pdfUri
          ? await audioStorageManager.readLocalPdfBase64(localAssets.pdfUri)
          : null
        const resolvedPdfHeaders =
          !resolvedPdfBase64 && resolvedPdf && !resolvedPdf.startsWith('file://')
            ? await getAssetRequestHeaders(resolvedPdf)
            : undefined

        if (cancelled) return

        setTitle(book.name)
        setAudioUrl(resolvedAudio)
        setPdfUrl(resolvedPdf)
        setPdfBase64(resolvedPdfBase64)
        setPdfHeaders(resolvedPdfHeaders)
        setCoverUrl(resolvedCover)
        setInitialDuration(book.durationSeconds ?? null)

        let loadedWords: WordTiming[] = []
        let loadedChapters: BookMapChapter[] = []
        let needsChapterRefresh = false
        let wordMapError: unknown = null

        if (localAssets?.jsonUri) {
          try {
            const rawLocalJson = await audioStorageManager.readLocalJsonFile(localAssets.jsonUri)
            loadedWords = sanitizeWordMap(rawLocalJson) ?? []
            loadedChapters = extractMapChapters(rawLocalJson, loadedWords.length)
            const hasChapterMeta = Boolean(
              rawLocalJson &&
                typeof rawLocalJson === 'object' &&
                !Array.isArray(rawLocalJson) &&
                ((rawLocalJson as { v?: unknown }).v === 2 || 'chapters' in rawLocalJson)
            )
            if (loadedWords.length > 0 && !hasChapterMeta) {
              needsChapterRefresh = true
            }
          } catch (err) {
            console.warn('[Reader] Falha ao ler mapa de palavras local:', err)
          }
        } else {
          try {
            const quickCached = await audioStorageManager.readQuickWordMapCache(book.id)
            if (quickCached && quickCached.words.length > 0) {
              loadedWords = quickCached.words
              loadedChapters = quickCached.chapters
              if (!quickCached.hasChapterMetadata) {
                needsChapterRefresh = true
              }
            }
          } catch (err) {
            console.warn('[Reader] Falha ao ler cache rápido de palavras:', err)
          }
        }

        if (loadedWords.length === 0 && resolvedJson) {
          try {
            const rawJson = await fetchAssetJson(resolvedJson, { timeoutMs: 45000 })
            loadedWords = sanitizeWordMap(rawJson) ?? []
            loadedChapters = extractMapChapters(rawJson, loadedWords.length)
            if (loadedWords.length > 0) {
              void audioStorageManager.saveQuickWordMapCache(
                book.id,
                loadedWords,
                loadedChapters
              )
            } else {
              wordMapError = new Error('Mapa de palavras vazio ou em formato não reconhecido.')
              console.warn(
                '[Reader] Mapa de palavras retornou vazio ou formato inválido:',
                resolvedJson
              )
            }
          } catch (err) {
            wordMapError = err
            console.warn('[Reader] Falha ao carregar mapa de palavras:', resolvedJson, err)
          }
        } else if (loadedWords.length === 0) {
          console.warn('[Reader] Livro sem jsonUrl configurada:', book.id, book.name)
        }

        if (cancelled) return

        if (loadedWords.length === 0 && !resolvedPdf) {
          setAudioUrl(null)
          setWords([])
          if (book.status === 'processando') {
            setLoadError({
              title: 'Livro em processamento',
              message:
                'Este audiolivro ainda está sendo gerado. Aguarde a conclusão na aba Tarefas e tente novamente.',
            })
          } else if (wordMapError instanceof ApiError && (wordMapError.status === 401 || wordMapError.status === 403)) {
            setLoadError({
              title: 'Acesso negado ao conteúdo',
              message:
                'Não foi possível autenticar o download do texto sincronizado. Tente entrar novamente na sua conta.',
            })
          } else if (wordMapError) {
            setLoadError({
              title: 'Não foi possível carregar o texto',
              message:
                'O mapa de palavras sincronizado deste livro falhou ao carregar. Verifique sua conexão e tente novamente.',
            })
          } else {
            setLoadError({
              title: 'Conteúdo indisponível',
              message:
                'Este livro ainda não possui texto sincronizado ou arquivo PDF disponível para leitura.',
            })
          }
          return
        }

        if (loadedWords.length === 0 && resolvedPdf) {
          setViewMode('sheet')
        } else if (!resolvedPdf) {
          setViewMode('text')
        }

        setWords(loadedWords)
        setMapChapters(loadedChapters)

        const targetBook = book
        const estDuration =
          targetBook.durationSeconds ??
          (loadedWords.length > 0 ? loadedWords[loadedWords.length - 1].f + 0.5 : 0)

        const hasUserInteracted = () => {
          if (userInteractedWithPlaybackRef.current) return true
          const audioState = useAudioStore.getState()
          return (
            audioState.bookId === targetBook.id && (audioState.playing || audioState.time > 1)
          )
        }

        const applySavedProgress = (savedTime: number, savedListened: number) => {
          if (cancelled || hasUserInteracted()) return
          setInitialListenedSeconds(savedListened)
          if (savedTime > 5 && (estDuration <= 0 || savedTime < estDuration - 5)) {
            setResumeSeconds(savedTime)
          }
        }

        // Apply cached progress from React Query or local kv immediately (non-blocking)
        let appliedImmediateProgress = false
        if (cachedProgress) {
          const cachedTime = Math.max(0, cachedProgress.currentTime || 0)
          const cachedListened = Math.max(0, cachedProgress.listenedSeconds || 0)
          if (cachedTime > 0 || cachedListened > 0) {
            applySavedProgress(cachedTime, cachedListened)
            appliedImmediateProgress = true
          }
        }

        if (!appliedImmediateProgress) {
          try {
            const key = `auditeca_progress_${(targetBook.id || targetBook.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
            const localVal = Number(await kv.getItem(key))
            if (Number.isFinite(localVal) && localVal > 0) {
              applySavedProgress(localVal, 0)
            }
          } catch {
            // Ignore local kv read failures
          }
        }

        if (cancelled) return

        // Release the loading spinner immediately once words/PDF and cached progress are ready
        setIsLoading(false)

        // Silently refresh legacy cached word-maps in the background to pick up real chapters
        if (needsChapterRefresh && loadedWords.length > 0 && resolvedJson) {
          const cachedWordSnapshot = loadedWords
          void (async () => {
            try {
              const rawJson = await fetchAssetJson(resolvedJson, { timeoutMs: 25000 })
              if (cancelled) return
              const refreshedWords = sanitizeWordMap(rawJson)
              const targetWordCount = refreshedWords?.length ?? cachedWordSnapshot.length
              const refreshedChapters = extractMapChapters(rawJson, targetWordCount)
              if (refreshedChapters.length > 0) {
                setMapChapters(refreshedChapters)
              }
              void audioStorageManager.updateLocalWordMapJson(
                targetBook.id,
                cachedWordSnapshot,
                refreshedChapters
              )
            } catch {
              // Best-effort refresh; keep working seamlessly offline
            }
          })()
        }

        // Defer progressive background audio caching so it never competes with initial JSON/PDF load
        if (!localAssets && targetBook.audioUrl) {
          const preloadedWords = loadedWords.length > 0 ? loadedWords : undefined
          const preloadedChapters = loadedChapters.length > 0 ? loadedChapters : undefined
          autoCacheTimer = setTimeout(() => {
            if (cancelled) return
            void audioStorageManager.startAutoCache(
              targetBook,
              preloadedWords ? { preloadedWords, preloadedChapters } : undefined
            )
          }, 1500)
        }

        // Refresh remote progress in the background without blocking initial render
        void (async () => {
          try {
            type ProgressApiResponse =
              | ProgressRecord[]
              | {
                  progress?: ProgressRecord[] | ProgressRecord | null
                  currentTime?: number
                  listenedSeconds?: number | null
                }
              | null
            const rawProgress = await apiFetch<ProgressApiResponse>(
              `/api/progress?bookId=${encodeURIComponent(targetBook.id)}`
            ).catch(() => apiFetch<ProgressApiResponse>('/api/progress?all=1'))

            if (cancelled || hasUserInteracted()) return

            const progressList: ProgressRecord[] = Array.isArray(rawProgress)
              ? rawProgress
              : Array.isArray(rawProgress?.progress)
                ? rawProgress.progress
                : rawProgress?.progress
                  ? [rawProgress.progress]
                  : []

            const match = progressList.find(
              (p) => p.bookId === targetBook.id || p.bookName === targetBook.name
            )

            let remoteTime = 0
            let remoteListened = 0
            if (match) {
              remoteTime = Math.max(0, match.currentTime || 0)
              remoteListened = Math.max(0, match.listenedSeconds || 0)
            } else if (
              rawProgress &&
              !Array.isArray(rawProgress) &&
              typeof rawProgress.currentTime === 'number'
            ) {
              remoteTime = Math.max(0, rawProgress.currentTime)
              remoteListened = Math.max(0, rawProgress.listenedSeconds || 0)
            } else {
              return
            }

            if (remoteTime > 0 || remoteListened > 0) {
              applySavedProgress(remoteTime, remoteListened)
            }
          } catch {
            // Background progress refresh is best-effort
          }
        })()
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadBook()
    return () => {
      cancelled = true
      if (autoCacheTimer) {
        clearTimeout(autoCacheTimer)
      }
    }
  }, [bookId, queryClient, retryNonce, setViewMode])

  const isSheetMode = Boolean(pdfUrl && viewMode === 'sheet')

  const preparedAudio = useMemo(() => prepareAudioIndex(words), [words])

  const wordsPerPage = useMemo(
    () => Math.max(55, Math.round(115 - (fontSize - 16) * 3.2 - (lineHeight - 1.5) * 18)),
    [fontSize, lineHeight]
  )

  const textTotalPages = useMemo(
    () => Math.max(1, Math.ceil(words.length / wordsPerPage)),
    [words.length, wordsPerPage]
  )

  const totalPages = isSheetMode && pdfTotalPages ? pdfTotalPages : textTotalPages

  // Derived clamped page number during render (avoids setState in useEffect)
  const safeCurrentPage = Math.max(1, Math.min(totalPages, currentPage))

  const runFullPdfAlignment = useCallback(
    (explicitTotalPages?: number) => {
      const total = explicitTotalPages ?? pdfTotalPagesRef.current ?? extractedPagesRef.current.size
      if (total <= 0 || preparedAudio.words.length === 0 || extractedPagesRef.current.size === 0) {
        return
      }
      const pagesArr = Array.from(extractedPagesRef.current.values())
      const result = alignPdfPagesToWords(pagesArr, preparedAudio, total)
      pdfPageRangesRef.current = result.pageRanges
      setPdfPageRanges(result.pageRanges)
      setPdfWordPositions(result.pageWordPositions)

      if (!autoPausedOnImageRef.current && result.pageRanges.length > 0) {
        const activeIdx = useAudioStore.getState().activeWordIndex
        const targetPage = resolvePdfPageForWord(
          result.pageRanges,
          activeIdx,
          total,
          preparedAudio.words.length
        )
        setCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
      }
    },
    [preparedAudio]
  )

  // Re-run alignment if words finished loading after PDF pages were already extracted
  useEffect(() => {
    if (preparedAudio.words.length > 0 && extractedPagesRef.current.size > 0) {
      runFullPdfAlignment()
    }
  }, [preparedAudio, runFullPdfAlignment])

  // Keep currentPage aligned to activeWordIndex when toggling sheet <-> text or changing typography
  useEffect(() => {
    if (words.length === 0 || autoPausedOnImageRef.current) return
    const activeIdx = useAudioStore.getState().activeWordIndex
    if (isSheetMode) {
      if (!pdfTotalPages) return
      const targetPage = resolvePdfPageForWord(
        pdfPageRangesRef.current,
        activeIdx,
        pdfTotalPages,
        words.length
      )
      setCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
    } else {
      const targetPage = Math.max(
        1,
        Math.min(textTotalPages, Math.floor(activeIdx / wordsPerPage) + 1)
      )
      setCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
    }
  }, [isSheetMode, pdfTotalPages, textTotalPages, words.length, wordsPerPage])

  const handlePagesExtracted = useCallback(
    (batch: ExtractedPdfPage[], isPriority: boolean) => {
      for (const page of batch) {
        extractedPagesRef.current.set(page.pageNumber, page)
      }
      const indexedCount = extractedPagesRef.current.size
      setPdfIndexedPages(indexedCount)

      if (preparedAudio.words.length === 0) return

      const total = pdfTotalPagesRef.current ?? indexedCount

      // Fast path: align the currently displayed page immediately (<150ms) before full scan completes
      const priorityPage = isPriority ? batch[0] : null
      const priorityAlreadyAnchored =
        priorityPage != null &&
        pdfPageRangesRef.current.some(
          (r) => r.pageNumber === priorityPage.pageNumber && r.isAnchored
        )
      if (priorityPage && !priorityAlreadyAnchored && indexedCount < total) {
        const quick = alignSinglePageNearWord(
          priorityPage,
          preparedAudio,
          useAudioStore.getState().activeWordIndex
        )
        if (quick) {
          setPdfWordPositions((prev) => {
            const next = new Map(prev)
            next.set(quick.range.pageNumber, quick.positions)
            return next
          })
        }
        return
      }

      // Run incremental alignment at an adaptive cadence on large books, and guaranteed final pass at 100%
      const syncBatchStride = total > 200 ? 64 : total > 80 ? 32 : 16
      if (
        indexedCount >= total ||
        indexedCount === 8 ||
        indexedCount === 16 ||
        indexedCount % syncBatchStride === 0
      ) {
        runFullPdfAlignment(total)
      }
    },
    [preparedAudio, runFullPdfAlignment]
  )

  const hasRealChapters = mapChapters.length > 0 || pdfOutlineItems.length > 0

  const outlineItems = useMemo(() => {
    if (mapChapters.length > 0) {
      return buildOutlineFromMapChapters(
        mapChapters,
        isSheetMode ? pdfPageRanges : undefined,
        wordsPerPage,
        { isSheetMode }
      )
    }
    if (pdfOutlineItems.length > 0) {
      return resolvePdfOutlineItems(pdfOutlineItems, pdfPageRanges, wordsPerPage, isSheetMode)
    }
    return generateFallbackOutline(totalPages)
  }, [isSheetMode, mapChapters, pdfOutlineItems, pdfPageRanges, totalPages, wordsPerPage])

  const effectiveStudyChapters = useMemo(() => {
    if (mapChapters.length > 0) return mapChapters
    if (pdfOutlineItems.length > 0 && pdfPageRanges.length > 0) {
      return buildStudyChaptersFromOutline(outlineItems, words.length)
    }
    return []
  }, [mapChapters, outlineItems, pdfOutlineItems.length, pdfPageRanges.length, words.length])

  const activeChapterInfo = useMemo(
    () => findActiveChapterAndSection(outlineItems, safeCurrentPage, activeWordIndex),
    [activeWordIndex, outlineItems, safeCurrentPage]
  )

  const handleWordChange = useCallback(
    (wordIndex: number) => {
      if (autoPausedOnImageRef.current) return
      if (isSheetMode && pdfTotalPages && words.length > 0) {
        const ranges = pdfPageRangesRef.current
        const targetPage = resolvePdfPageForWord(ranges, wordIndex, pdfTotalPages, words.length)

        // During continuous playback, pause gracefully if crossing an illustrated-only page
        if (useAudioStore.getState().playing && targetPage > currentPageRef.current + 1) {
          const nextPage = currentPageRef.current + 1
          const nextRange = ranges.find((r) => r.pageNumber === nextPage)
          if (nextRange?.isImageOnly) {
            pauseAudioRef.current?.()
            setAutoPausedOnImage(true)
            setCurrentPage(nextPage)
            return
          }
        }

        setCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
      } else {
        const targetPage = Math.max(
          1,
          Math.min(textTotalPages, Math.floor(wordIndex / wordsPerPage) + 1)
        )
        setCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
      }
    },
    [isSheetMode, pdfTotalPages, textTotalPages, words.length, wordsPerPage]
  )

  const handleDurationResolved = useCallback(
    (durationSeconds: number) => {
      if (!bookId || (initialDuration && initialDuration > 0)) return
      void apiFetch('/api/books', {
        method: 'PATCH',
        body: { bookId, durationSeconds: Math.round(durationSeconds) },
      }).catch(() => {})
    },
    [bookId, initialDuration]
  )

  const controller = useAudioController({
    bookId,
    title,
    coverUrl,
    audioUrl,
    words,
    initialDuration,
    initialListenedSeconds,
    onWordChange: handleWordChange,
    onDurationResolved: handleDurationResolved,
  })

  useEffect(() => {
    pauseAudioRef.current = controller.pause
  }, [controller.pause])

  // Bookmarks hooks from @/features/bookmarks
  const { data: bookmarks = [] } = useBookmarks(bookId, title)
  const createBookmarkMutation = useCreateBookmark(bookId, title)
  const updateBookmarkMutation = useUpdateBookmark(bookId, title)
  const deleteBookmarkMutation = useDeleteBookmark(bookId, title)

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setBookmarkToast(msg)
    toastTimerRef.current = setTimeout(() => {
      setBookmarkToast(null)
      setRecentlyBookmarked(false)
    }, 2400)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  // Highlights formatted for TextPageCanvas and PdfPageCanvas
  const textHighlights = useMemo<TextHighlightRange[]>(() => {
    return bookmarks.map((b) => {
      const start = resolveBookmarkWordIndex(words, b)
      const end = b.endWordIndex != null ? Math.max(start, b.endWordIndex) : start
      const color = b.color || getCategoryConfig(b.category).color
      return { bookmark: b, start, end, color }
    })
  }, [bookmarks, words])

  const pdfHighlights = useMemo<PdfHighlightRange[]>(
    () =>
      textHighlights.map((h) => ({
        start: h.start,
        end: h.end,
        color: h.color,
        bookmarkId: h.bookmark.id,
      })),
    [textHighlights]
  )

  const activePenColor = useMemo(
    () => (activePen ? getCategoryConfig(activePen).color : null),
    [activePen]
  )

  const handleBackToLibrary = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    controller.saveProgressNow()
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace('/(tabs)')
    }
  }, [controller, router])

  const handleWordTap = useCallback(
    (wordIndex: number) => {
      userInteractedWithPlaybackRef.current = true
      setAutoPausedOnImage(false)
      controller.seekToWord(wordIndex, { forcePlay: true })
    },
    [controller]
  )

  const goToPage = useCallback(
    (nextPage: number, shouldSeek = true) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage))
      setCurrentPage(clamped)
      const wasPausedOnImage = autoPausedOnImageRef.current

      if (isSheetMode) {
        const targetWordIdx = getPageStartWordIndex(
          pdfPageRangesRef.current,
          clamped,
          totalPages,
          words.length
        )
        if (targetWordIdx < 0) {
          // Confirmed image-only or un-narrated front-matter page: pause instead of seeking randomly
          if (useAudioStore.getState().playing) {
            controller.pause()
            setAutoPausedOnImage(true)
          }
          return
        }

        setAutoPausedOnImage(false)
        if (shouldSeek && words.length > 0) {
          controller.seekToWord(
            targetWordIdx,
            wasPausedOnImage ? { forcePlay: true } : { preservePause: true }
          )
        }
        return
      }

      setAutoPausedOnImage(false)
      if (shouldSeek && words.length > 0) {
        const targetWordIdx = Math.min(words.length - 1, (clamped - 1) * wordsPerPage)
        controller.seekToWord(
          targetWordIdx,
          wasPausedOnImage ? { forcePlay: true } : { preservePause: true }
        )
      }
    },
    [controller, isSheetMode, totalPages, words.length, wordsPerPage]
  )

  const handleNextPage = useCallback(() => {
    if (safeCurrentPage < totalPages) {
      goToPage(safeCurrentPage + 1)
    }
  }, [goToPage, safeCurrentPage, totalPages])

  const handlePrevPage = useCallback(() => {
    if (safeCurrentPage > 1) {
      goToPage(safeCurrentPage - 1)
    }
  }, [goToPage, safeCurrentPage])

  const handleImageOnlyPage = useCallback(
    (pageNum: number, isImageOnly: boolean) => {
      if (!isImageOnly) {
        setAutoPausedOnImage(false)
        return
      }
      // Only auto-pause on confirmed image-only pages once sync ranges exist,
      // so initial cover renders never block auto-jumping to page 1 of narration.
      const range = pdfPageRangesRef.current.find((r) => r.pageNumber === pageNum)
      if (range?.isImageOnly && useAudioStore.getState().playing) {
        controller.pause()
        setAutoPausedOnImage(true)
      }
    },
    [controller]
  )

  const handleQuickBookmark = useCallback(async () => {
    if (createBookmarkMutation.isPending) return
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    const activeWordIdx = useAudioStore.getState().activeWordIndex
    const anchor = extractTextAnchor(words, activeWordIdx)
    const cat = getCategoryConfig(activePen ?? 'ponto-chave')

    try {
      await createBookmarkMutation.mutateAsync({
        bookId,
        bookName: title,
        chapter: activeChapterInfo.chapter,
        section: activeChapterInfo.section,
        pageNumber: safeCurrentPage,
        wordIndex: activeWordIdx,
        category: cat.id,
        color: cat.color,
        selectedText: anchor.selectedText || `Página ${safeCurrentPage}`,
        textPrefix: anchor.textPrefix,
        textSuffix: anchor.textSuffix,
        audioTimeSeconds: controller.getCurrentTime(),
      })
      setRecentlyBookmarked(true)
      showToast(
        activeChapterInfo.chapter
          ? `Salvo em ${activeChapterInfo.chapter}`
          : `Marcador salvo · pág. ${safeCurrentPage}`
      )
    } catch {
      showToast('Não foi possível salvar o marcador')
    }
  }, [
    activeChapterInfo.chapter,
    activeChapterInfo.section,
    activePen,
    bookId,
    controller,
    createBookmarkMutation,
    safeCurrentPage,
    showToast,
    title,
    words,
  ])

  const handleCreateHighlightRange = useCallback(
    async (startIdx: number, endIdx: number) => {
      const cat = getCategoryConfig(activePen ?? 'ponto-chave')
      const anchor = extractRangeAnchor(words, startIdx, endIdx)

      try {
        await createBookmarkMutation.mutateAsync({
          bookId,
          bookName: title,
          chapter: activeChapterInfo.chapter,
          section: activeChapterInfo.section,
          pageNumber: safeCurrentPage,
          wordIndex: startIdx,
          endWordIndex: endIdx,
          category: cat.id,
          color: cat.color,
          selectedText: anchor.selectedText || `Trecho na pág. ${safeCurrentPage}`,
          textPrefix: anchor.textPrefix,
          textSuffix: anchor.textSuffix,
          audioTimeSeconds: words[startIdx]?.i ?? controller.getCurrentTime(),
        })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
        showToast(`Destaque "${cat.label}" salvo`)
      } catch {
        showToast('Erro ao salvar destaque')
      }
    },
    [
      activeChapterInfo.chapter,
      activeChapterInfo.section,
      activePen,
      bookId,
      controller,
      createBookmarkMutation,
      safeCurrentPage,
      showToast,
      title,
      words,
    ]
  )

  const handleSelectBookmark = useCallback(
    (bookmark: BookmarkItem) => {
      const targetWordIdx = resolveBookmarkWordIndex(words, bookmark)
      const targetTime =
        bookmark.audioTimeSeconds != null
          ? bookmark.audioTimeSeconds
          : (words[targetWordIdx]?.i ?? 0)

      controller.seekTo(targetTime, { preservePause: true })
      useAudioStore.getState().setActiveWordIndex(targetWordIdx)

      if (isSheetMode && pdfTotalPages && pdfPageRangesRef.current.length > 0) {
        const resolvedPage = resolvePdfPageForWord(
          pdfPageRangesRef.current,
          targetWordIdx,
          pdfTotalPages,
          words.length
        )
        setCurrentPage(resolvedPage)
      } else if (bookmark.pageNumber && bookmark.pageNumber >= 1) {
        setCurrentPage(Math.min(totalPages, bookmark.pageNumber))
      } else {
        setCurrentPage(
          Math.max(1, Math.min(totalPages, Math.floor(targetWordIdx / wordsPerPage) + 1))
        )
      }
      setIndexOpen(false)
      setSelectedBookmark(null)
    },
    [controller, isSheetMode, pdfTotalPages, totalPages, words, wordsPerPage]
  )

  const handleUpdateBookmark = useCallback(
    async (payload: UpdateBookmarkPayload) => {
      const updated = await updateBookmarkMutation.mutateAsync(payload)
      setSelectedBookmark(updated)
    },
    [updateBookmarkMutation]
  )

  const handleDeleteBookmark = useCallback(
    async (id: string) => {
      await deleteBookmarkMutation.mutateAsync(id)
      setSelectedBookmark((prev) => (prev?.id === id ? null : prev))
    },
    [deleteBookmarkMutation]
  )

  const handleToggleFocusMode = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    setFocusMode((prev) => {
      const next = !prev
      setFocusChromeVisible(!next)
      return next
    })
  }, [])

  const handleCanvasTap = useCallback(() => {
    if (!focusMode) return
    setFocusChromeVisible((prev) => !prev)
  }, [focusMode])

  const pageStartIndex = (safeCurrentPage - 1) * wordsPerPage
  const pageEndIndex = Math.min(words.length, pageStartIndex + wordsPerPage)

  const currentBookKey = bookId ?? '__default__'
  const aiSelectionContextKey = `${currentBookKey}|${viewMode}|${safeCurrentPage}`
  const aiSelection =
    activePen === null && aiSelectionState?.contextKey === aiSelectionContextKey
      ? aiSelectionState.range
      : null
  const aiSentenceExpanded = Boolean(aiSelection && aiSelectionState?.expanded)
  const studyModeOpen = studyModeBookKey === currentBookKey

  const clearAiSelection = useCallback(() => {
    setAiSelectionState(null)
    translation.reset()
    tutorExplain.reset()
  }, [translation, tutorExplain])

  const selectedAiText = useMemo(
    () => getSelectedTextFromRange(words, aiSelection),
    [words, aiSelection]
  )

  const visiblePageEndWordIndex = useMemo(() => {
    if (isSheetMode) {
      const range = pdfPageRanges.find((r) => r.pageNumber === safeCurrentPage)
      if (range && range.endWordIndex >= 0) {
        return range.endWordIndex
      }
    }
    return Math.max(0, pageEndIndex - 1)
  }, [isSheetMode, pageEndIndex, pdfPageRanges, safeCurrentPage])

  const handleWordLongPressForAi = useCallback(
    (wordIndex: number) => {
      setAiSelectionState({
        range: { start: wordIndex, end: wordIndex },
        expanded: false,
        contextKey: aiSelectionContextKey,
      })
      translation.reset()
      tutorExplain.reset()
    },
    [aiSelectionContextKey, translation, tutorExplain]
  )

  const handleExtendAiSelection = useCallback(
    (wordIndex: number) => {
      setAiSelectionState((prev) => {
        if (!prev || prev.contextKey !== aiSelectionContextKey) {
          return {
            range: { start: wordIndex, end: wordIndex },
            expanded: false,
            contextKey: aiSelectionContextKey,
          }
        }
        return {
          range: {
            start: Math.min(prev.range.start, wordIndex),
            end: Math.max(prev.range.end, wordIndex),
          },
          expanded: false,
          contextKey: aiSelectionContextKey,
        }
      })
      translation.reset()
      tutorExplain.reset()
    },
    [aiSelectionContextKey, translation, tutorExplain]
  )

  const handleExpandAiSentence = useCallback(() => {
    if (!aiSelection) return
    const expanded = expandWordToSentenceRange(words, aiSelection.start)
    setAiSelectionState({
      range: expanded,
      expanded: true,
      contextKey: aiSelectionContextKey,
    })
    translation.reset()
    tutorExplain.reset()
  }, [aiSelection, aiSelectionContextKey, translation, tutorExplain, words])

  const handleAiHighlight = useCallback(() => {
    if (!aiSelection) return
    const { start, end } = aiSelection
    clearAiSelection()
    void handleCreateHighlightRange(start, end)
  }, [aiSelection, clearAiSelection, handleCreateHighlightRange])

  const handleAiExplain = useCallback(
    (options?: { skipCache?: boolean }) => {
      if (!aiSelection) return
      translation.reset()
      const ctx = buildSelectionContext(
        words,
        aiSelection,
        useAudioStore.getState().activeWordIndex,
        title,
        hasRealChapters ? activeChapterInfo.chapter : null
      )
      void tutorExplain.explain(ctx, options)
    },
    [activeChapterInfo.chapter, aiSelection, hasRealChapters, title, translation, tutorExplain, words]
  )

  const handleAiTranslate = useCallback(() => {
    if (!selectedAiText) return
    tutorExplain.reset()
    void translation.translate(selectedAiText)
  }, [selectedAiText, translation, tutorExplain])

  const handleToggleTranslateSourceLang = useCallback(() => {
    const nextLang = translation.sourceLang === 'en' ? 'auto' : 'en'
    if (selectedAiText) {
      void translation.translate(selectedAiText, nextLang)
    } else {
      translation.setSourceLang(nextLang)
    }
  }, [selectedAiText, translation])

  const availableStudyChapters = useMemo(() => {
    if (effectiveStudyChapters.length === 0 || words.length === 0) return []
    const readFrontier = Math.max(activeWordIndex, visiblePageEndWordIndex)
    return effectiveStudyChapters
      .filter((ch) => ch.wordIndex <= readFrontier)
      .map((ch) => ({ id: ch.id, title: ch.title }))
  }, [activeWordIndex, effectiveStudyChapters, visiblePageEndWordIndex, words.length])

  const effectiveSelectedStudyChapterId = useMemo(() => {
    if (!selectedStudyChapterId) return null
    return availableStudyChapters.some((ch) => ch.id === selectedStudyChapterId)
      ? selectedStudyChapterId
      : null
  }, [availableStudyChapters, selectedStudyChapterId])

  const studyChapterLabel = useMemo(() => {
    if (effectiveSelectedStudyChapterId) {
      const selected = availableStudyChapters.find(
        (ch) => ch.id === effectiveSelectedStudyChapterId
      )
      if (selected) return selected.title
    }
    return activeChapterInfo.chapter || title
  }, [activeChapterInfo.chapter, availableStudyChapters, effectiveSelectedStudyChapterId, title])

  const handleGenerateStudyQuiz = useCallback(
    (options?: { skipCache?: boolean }) => {
      const ctx = buildReadExcerptForQuiz({
        words,
        activeWordIndex: useAudioStore.getState().activeWordIndex,
        visiblePageEndWordIndex,
        bookmarks,
        bookTitle: title,
        chapter: hasRealChapters ? activeChapterInfo.chapter : null,
        chapters: effectiveStudyChapters,
        targetChapterId: effectiveSelectedStudyChapterId,
      })
      void studyQuiz.generateQuiz(
        {
          readExcerpt: ctx.readExcerpt,
          bookTitle: ctx.bookTitle,
          chapter: ctx.chapter,
          highlights: ctx.highlights,
          questionCount: studyQuiz.questionCount,
        },
        options
      )
    },
    [
      activeChapterInfo.chapter,
      bookmarks,
      effectiveSelectedStudyChapterId,
      effectiveStudyChapters,
      hasRealChapters,
      studyQuiz,
      title,
      visiblePageEndWordIndex,
      words,
    ]
  )

  const handleSelectIndexChapter = useCallback(
    (pageNum: number, wordIndex?: number) => {
      if (typeof wordIndex === 'number' && Number.isFinite(wordIndex) && words.length > 0) {
        const clampedWord = Math.max(0, Math.min(words.length - 1, Math.floor(wordIndex)))
        userInteractedWithPlaybackRef.current = true
        setAutoPausedOnImage(false)
        controller.seekToWord(clampedWord, { preservePause: true })
        useAudioStore.getState().setActiveWordIndex(clampedWord)

        if (isSheetMode && pdfTotalPages && pdfPageRangesRef.current.length > 0) {
          const resolvedPage = resolvePdfPageForWord(
            pdfPageRangesRef.current,
            clampedWord,
            pdfTotalPages,
            words.length
          )
          setCurrentPage(resolvedPage)
        } else {
          setCurrentPage(
            Math.max(1, Math.min(totalPages, Math.floor(clampedWord / wordsPerPage) + 1))
          )
        }
        setIndexOpen(false)
        return
      }
      goToPage(pageNum)
      setIndexOpen(false)
    },
    [controller, goToPage, isSheetMode, pdfTotalPages, totalPages, words.length, wordsPerPage]
  )

  const percentCompleted = totalPages > 0 ? Math.round((safeCurrentPage / totalPages) * 100) : 0
  const showChrome = !focusMode || focusChromeVisible
  const pageThemeTokens = readingThemes[theme]
  const currentPdfWordPositions = useMemo(
    () => pdfWordPositions.get(safeCurrentPage) ?? [],
    [pdfWordPositions, safeCurrentPage]
  )
  const pdfSyncProgress = useMemo(
    () =>
      pdfTotalPages && pdfIndexedPages < pdfTotalPages
        ? { indexed: pdfIndexedPages, total: pdfTotalPages }
        : null,
    [pdfIndexedPages, pdfTotalPages]
  )

  return (
    <SafeAreaView
      style={[
        styles.safeRoot,
        { backgroundColor: showChrome ? colors.background : pageThemeTokens.background },
      ]}
      edges={['top']}
    >
      <StatusBar
        barStyle={showChrome || theme === 'night' ? 'light-content' : 'dark-content'}
      />

      {/* Primary Header */}
      {showChrome ? (
        <View style={styles.header}>
          <Pressable
            onPress={handleBackToLibrary}
            accessibilityRole="button"
            accessibilityLabel="Voltar para biblioteca"
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <ChevronLeft size={22} color={colors.ink} />
          </Pressable>

          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>

          {!loadError ? (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  setIndexOpen(true)
                }}
                accessibilityRole="button"
                accessibilityLabel="Abrir índice e marcadores"
                style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
              >
                <List size={20} color={colors.ink} />
              </Pressable>

              {pdfUrl && words.length > 0 ? (
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {})
                    setViewMode(viewMode === 'sheet' ? 'text' : 'sheet')
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    viewMode === 'sheet'
                      ? 'Alternar para Texto Corrido'
                      : 'Alternar para Folha Real'
                  }
                  style={({ pressed }) => [
                    styles.iconBtn,
                    viewMode === 'sheet' && styles.iconBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  {viewMode === 'sheet' ? (
                    <BookIcon size={20} />
                  ) : (
                    <AlignLeft size={19} color={colors.ink} />
                  )}
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  setSettingsOpen(true)
                }}
                accessibilityRole="button"
                accessibilityLabel="Configurações de leitura"
                style={({ pressed }) => [styles.aaBtn, pressed && styles.pressed]}
              >
                <Text style={styles.aaText}>Aa</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Subheader: Chapter, % completed, Focus Mode, Highlighter, Quick Bookmark */}
      {showChrome && !loadError ? (
        <View style={styles.subheader}>
          <View style={styles.chapterMeta}>
            <Text style={styles.chapterText} numberOfLines={1}>
              {activeChapterInfo.chapter || `Página ${safeCurrentPage}`}
            </Text>
            <Text style={[styles.percentBadge, typography.tabularNums]}>
              {percentCompleted}%
            </Text>
          </View>

          <View style={styles.subActions}>
            {words.length > 0 ? (
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  if (studyQuizBookKeyRef.current !== currentBookKey) {
                    studyQuizBookKeyRef.current = currentBookKey
                    studyQuiz.resetQuiz()
                  }
                  setStudyModeBookKey(currentBookKey)
                }}
                accessibilityRole="button"
                accessibilityLabel="Abrir Modo Estudo com IA"
                style={({ pressed }) => [
                  styles.subIconBtn,
                  studyModeOpen && styles.iconBtnActive,
                  pressed && styles.pressed,
                ]}
              >
                <GraduationCap
                  size={18}
                  color={studyModeOpen ? colors.accent : colors.muted}
                />
              </Pressable>
            ) : null}

            {isNativeStorageSupported() && currentBookRecord ? (
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  if (activeDownload && activeDownload.status !== 'error') {
                    cancelDownload(currentBookRecord.id)
                    showToast('Download offline cancelado')
                  } else if (storedEntry?.tier === 'offline') {
                    void removeOfflineBook(currentBookRecord.id).then(() => {
                      showToast('Download offline removido')
                    })
                  } else {
                    showToast(
                      storedEntry?.tier === 'cache'
                        ? 'Salvo para ouvir offline'
                        : 'Baixando para ouvir offline...'
                    )
                    void downloadOffline(currentBookRecord)
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  activeDownload && activeDownload.status !== 'error'
                    ? 'Cancelar download offline'
                    : storedEntry?.tier === 'offline'
                      ? 'Remover download offline'
                      : 'Baixar para ouvir offline'
                }
                style={({ pressed }) => [
                  styles.subIconBtn,
                  storedEntry?.tier === 'offline' && styles.iconBtnActive,
                  pressed && styles.pressed,
                ]}
              >
                {activeDownload && activeDownload.status !== 'error' ? (
                  <Text style={[styles.percentBadge, typography.tabularNums]}>
                    {Math.round(activeDownload.progress * 100)}%
                  </Text>
                ) : storedEntry?.tier === 'offline' ? (
                  <CheckCircle2 size={18} color={colors.success} />
                ) : (
                  <Download size={18} color={colors.muted} />
                )}
              </Pressable>
            ) : null}

            <Pressable
              onPress={handleToggleFocusMode}
              accessibilityRole="button"
              accessibilityLabel={focusMode ? 'Sair do modo foco' : 'Ativar modo foco'}
              style={({ pressed }) => [
                styles.subIconBtn,
                focusMode && styles.iconBtnActive,
                pressed && styles.pressed,
              ]}
            >
              {focusMode ? (
                <Minimize2 size={18} color={colors.accent} />
              ) : (
                <Maximize2 size={18} color={colors.muted} />
              )}
            </Pressable>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                setHighlighterOpen((prev) => {
                  const next = !prev
                  if (!next) setActivePen(null)
                  return next
                })
              }}
              accessibilityRole="button"
              accessibilityLabel="Abrir marca-texto"
              style={({ pressed }) => [
                styles.subIconBtn,
                (highlighterOpen || activePen !== null) && styles.iconBtnActive,
                pressed && styles.pressed,
              ]}
            >
              <Highlighter
                size={18}
                color={activePenColor || (highlighterOpen ? colors.accent : colors.muted)}
              />
            </Pressable>

            <Pressable
              onPress={() => void handleQuickBookmark()}
              accessibilityRole="button"
              accessibilityLabel="Salvar marcador rápido"
              style={({ pressed }) => [
                styles.subIconBtn,
                recentlyBookmarked && styles.iconBtnActive,
                pressed && styles.pressed,
              ]}
            >
              {recentlyBookmarked ? (
                <BookmarkCheck size={18} color={colors.accent} />
              ) : (
                <Bookmark size={18} color={colors.muted} />
              )}
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Highlighter Bar */}
      {showChrome && highlighterOpen ? (
        <HighlighterBar activePen={activePen} onSelectPen={setActivePen} />
      ) : null}

      {/* Resume Prompt Banner */}
      {showChrome && resumeSeconds !== null ? (
        <ResumePromptBanner
          savedSeconds={resumeSeconds}
          onResume={() => {
            userInteractedWithPlaybackRef.current = true
            const target = resumeSeconds
            setResumeSeconds(null)
            setAutoPausedOnImage(false)
            controller.seekTo(target, { forcePlay: true })
          }}
          onStartFromBeginning={() => {
            userInteractedWithPlaybackRef.current = true
            setResumeSeconds(null)
            setAutoPausedOnImage(false)
            controller.seekTo(0, { forcePlay: true })
          }}
          onDismiss={() => {
            userInteractedWithPlaybackRef.current = true
            setResumeSeconds(null)
          }}
        />
      ) : null}

      {/* Bookmark feedback toast */}
      {bookmarkToast ? (
        <View style={styles.toastWrap} pointerEvents="none">
          <View style={styles.toastPill}>
            <BookmarkCheck size={14} color={colors.accent} />
            <Text style={styles.toastText}>{bookmarkToast}</Text>
          </View>
        </View>
      ) : null}

      {/* Main Reading Canvas */}
      <View style={styles.canvasWrap}>
        {isLoading ? (
          <View style={[styles.loadingState, { backgroundColor: pageThemeTokens.background }]}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[styles.loadingLabel, { color: pageThemeTokens.muted }]}>
              Sincronizando texto e áudio...
            </Text>
          </View>
        ) : loadError ? (
          <View style={styles.errorState}>
            <View style={styles.errorCard}>
              <View style={styles.errorIconWrap}>
                <AlertCircle size={28} color={colors.danger} />
              </View>
              <Text style={styles.errorTitle}>{loadError.title}</Text>
              <Text style={styles.errorMessage}>{loadError.message}</Text>
              <View style={styles.errorActions}>
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {})
                    setRetryNonce((n) => n + 1)
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Tentar novamente"
                  style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
                >
                  <RotateCw size={16} color={colors.accentForeground} />
                  <Text style={styles.retryBtnText}>Tentar novamente</Text>
                </Pressable>
                <Pressable
                  onPress={handleBackToLibrary}
                  accessibilityRole="button"
                  accessibilityLabel="Voltar para biblioteca"
                  style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.backBtnText}>Voltar</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : isSheetMode && pdfUrl ? (
          <PdfPageCanvas
            pdfUrl={pdfUrl}
            pdfBase64={pdfBase64}
            pdfHeaders={pdfHeaders}
            wordPositions={currentPdfWordPositions}
            pageNumber={safeCurrentPage}
            totalPages={totalPages}
            syncProgress={pdfSyncProgress}
            highlights={pdfHighlights}
            activePenColor={activePenColor}
            aiSelectionRange={aiSelection}
            autoPausedOnImage={autoPausedOnImage}
            onWordTap={handleWordTap}
            onWordLongPressForAi={handleWordLongPressForAi}
            onExtendAiSelection={handleExtendAiSelection}
            onPageCount={(num) => {
              pdfTotalPagesRef.current = num
              setPdfTotalPages(num)
            }}
            onOutlineExtracted={setPdfOutlineItems}
            onPagesExtracted={handlePagesExtracted}
            onImageOnlyPage={handleImageOnlyPage}
            onCreateHighlightRange={(s, e) => void handleCreateHighlightRange(s, e)}
            onNextPage={handleNextPage}
            onPrevPage={handlePrevPage}
            onCanvasTap={handleCanvasTap}
            onFatalPdfError={() => {
              if (words.length > 0) {
                setViewMode('text')
                showToast('Folha PDF indisponível · alternado para Texto Corrido')
              }
            }}
          />
        ) : (
          <TextPageCanvas
            words={words}
            pageStartIndex={pageStartIndex}
            pageEndIndex={pageEndIndex}
            pageNumber={safeCurrentPage}
            totalPages={textTotalPages}
            highlights={textHighlights}
            activePenColor={activePenColor}
            aiSelectionRange={aiSelection}
            onWordTap={handleWordTap}
            onWordLongPressForAi={handleWordLongPressForAi}
            onExtendAiSelection={handleExtendAiSelection}
            onCreateHighlightRange={(s, e) => void handleCreateHighlightRange(s, e)}
            onBookmarkTap={(bm) => setSelectedBookmark(bm)}
            onNextPage={handleNextPage}
            onPrevPage={handlePrevPage}
            onCanvasTap={handleCanvasTap}
          />
        )}
      </View>

      {/* Floating AI Tutor Card & Options Bar above Audio Player Dock */}
      {!loadError && aiSelection && selectedAiText ? (
        <>
          <TutorExplanationCard
            isLoading={tutorExplain.isExplaining}
            data={tutorExplain.tutorData}
            rawText={tutorExplain.tutorRawText}
            error={tutorExplain.tutorError}
            onRetry={() => handleAiExplain({ skipCache: true })}
            onClose={tutorExplain.reset}
          />
          <AiOptionsBar
            selectedText={selectedAiText}
            isSentenceExpanded={aiSentenceExpanded}
            isExplaining={tutorExplain.isExplaining}
            hasExplanation={Boolean(tutorExplain.tutorData || tutorExplain.tutorRawText)}
            translationStatus={translation.status}
            translatedText={translation.translatedText}
            translationError={translation.error}
            sourceLang={translation.sourceLang}
            onHighlight={handleAiHighlight}
            onExplain={() => handleAiExplain()}
            onTranslate={handleAiTranslate}
            onRetryTranslate={handleAiTranslate}
            onToggleSourceLang={handleToggleTranslateSourceLang}
            onExpandSentence={handleExpandAiSentence}
            onClose={clearAiSelection}
          />
        </>
      ) : null}

      {/* Bottom Ergonomic Audio Player Dock */}
      {!loadError ? (
        <AudioPlayerDock
          onTogglePlay={() => {
            userInteractedWithPlaybackRef.current = true
            if (autoPausedOnImageRef.current) {
              setAutoPausedOnImage(false)
              if (isSheetMode && pdfTotalPages && words.length > 0) {
                const target = resolvePdfPageForWord(
                  pdfPageRangesRef.current,
                  useAudioStore.getState().activeWordIndex,
                  pdfTotalPages,
                  words.length
                )
                setCurrentPage(target)
              }
            }
            controller.togglePlayback()
          }}
          onSeek={(sec) => {
            userInteractedWithPlaybackRef.current = true
            setAutoPausedOnImage(false)
            controller.seekTo(sec, { preservePause: !useAudioStore.getState().playing })
          }}
          onSkip={(delta) => {
            userInteractedWithPlaybackRef.current = true
            setAutoPausedOnImage(false)
            controller.skip(delta)
          }}
          onCycleSpeed={controller.cycleSpeed}
          onCycleSleepTimer={controller.cycleSleepTimer}
          focusMode={focusMode}
          collapsed={focusMode && !focusChromeVisible}
          onToggleCollapse={() => setFocusChromeVisible((prev) => !prev)}
          subtitle={activeChapterInfo.chapter || title}
        />
      ) : null}

      {/* Reading Settings Bottom Sheet */}
      <ReadingSettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        hasPdf={Boolean(pdfUrl)}
      />

      {/* Book Index & Bookmarks Sheet */}
      <BookIndexSheet
        visible={indexOpen}
        onClose={() => setIndexOpen(false)}
        items={outlineItems}
        hasRealChapters={hasRealChapters}
        currentPage={safeCurrentPage}
        activeWordIndex={activeWordIndex}
        totalPages={totalPages}
        onSelectPage={handleSelectIndexChapter}
        bookmarks={bookmarks}
        onSelectBookmark={handleSelectBookmark}
        onDeleteBookmark={handleDeleteBookmark}
        isDeletingBookmarkId={
          deleteBookmarkMutation.isPending ? deleteBookmarkMutation.variables ?? null : null
        }
      />

      {/* Bookmark Detail Sheet */}
      <BookmarkDetailSheet
        bookmark={selectedBookmark}
        onClose={() => setSelectedBookmark(null)}
        onGoToBookmark={handleSelectBookmark}
        onUpdateBookmark={handleUpdateBookmark}
        onDeleteBookmark={handleDeleteBookmark}
      />

      {/* AI Study Mode Sheet */}
      <StudyModeSheet
        visible={studyModeOpen}
        onClose={() => setStudyModeBookKey(null)}
        chapterLabel={studyChapterLabel}
        availableChapters={availableStudyChapters}
        selectedChapterId={effectiveSelectedStudyChapterId}
        onSelectChapter={setSelectedStudyChapterId}
        status={studyQuiz.status}
        questionCount={studyQuiz.questionCount}
        onSelectQuestionCount={studyQuiz.setQuestionCount}
        quiz={studyQuiz.quiz}
        currentIndex={studyQuiz.currentIndex}
        answers={studyQuiz.answers}
        score={studyQuiz.score}
        error={studyQuiz.error}
        onGenerate={handleGenerateStudyQuiz}
        onSelectAnswer={studyQuiz.selectAnswer}
        onNextQuestion={studyQuiz.nextQuestion}
        onReset={studyQuiz.resetQuiz}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
    gap: spacing.xs,
  },
  headerTitle: {
    flex: 1,
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.md,
    marginHorizontal: spacing.xs,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  iconBtn: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    backgroundColor: colors.accentMuted,
  },
  aaBtn: {
    minWidth: touchTargets.minIOS,
    height: touchTargets.minIOS,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aaText: {
    color: colors.accent,
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.md,
  },
  subheader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.xxs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
    minHeight: touchTargets.minIOS,
  },
  chapterMeta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginRight: spacing.sm,
  },
  chapterText: {
    flexShrink: 1,
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  percentBadge: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    backgroundColor: colors.accentMuted,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  subActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  subIconBtn: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastWrap: {
    position: 'absolute',
    top: 112,
    left: spacing.base,
    right: spacing.base,
    zIndex: 40,
    alignItems: 'center',
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.accent,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
  },
  toastText: {
    color: colors.ink,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  canvasWrap: {
    flex: 1,
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: '500',
  },
  errorState: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  errorCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  errorIconWrap: {
    width: 56,
    height: 56,
    borderRadius: radii.full,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: {
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.lg,
    textAlign: 'center',
  },
  errorMessage: {
    color: colors.muted,
    fontSize: typography.sizes.sm,
    lineHeight: 21,
    textAlign: 'center',
  },
  errorActions: {
    width: '100%',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: touchTargets.minAndroid,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
  },
  retryBtnText: {
    color: colors.accentForeground,
    fontSize: typography.sizes.sm,
    fontWeight: '700',
  },
  backBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touchTargets.minAndroid,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
  },
  backBtnText: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.72,
  },
})
