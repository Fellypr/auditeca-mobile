import type {
  BookMapChapter,
  BookReadingState,
  BookRecord,
  DashboardBook,
  ProgressRecord,
  WordTiming,
} from '@/types'

function toDate(value: string | Date | null | undefined): Date {
  if (value instanceof Date) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return new Date(0)
}

export function getProgressPercent(
  currentTime: number,
  durationSeconds: number | null | undefined
): number | null {
  if (!Number.isFinite(durationSeconds) || !durationSeconds || durationSeconds <= 0) {
    return null
  }
  return Math.min(100, Math.max(0, Math.round((currentTime / durationSeconds) * 100)))
}

export function getBookReadingState(
  book: Pick<DashboardBook, 'currentTime' | 'durationSeconds'>
): BookReadingState {
  if (book.currentTime <= 0) return 'not-started'
  if (book.durationSeconds && book.currentTime >= book.durationSeconds) return 'completed'
  return 'in-progress'
}

export function formatPosition(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(safeSeconds / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const remainder = safeSeconds % 60

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
  }
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

export function formatClock(seconds: number): string {
  return formatPosition(seconds)
}

export function formatDuration(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(safeSeconds / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const remainder = safeSeconds % 60

  if (hours > 0 && minutes > 0) return `${hours} h ${minutes} min`
  if (hours > 0) return `${hours} h`
  if (minutes > 0) return `${minutes} min`
  return `${remainder} s`
}

export function formatBookCount(count: number): string {
  return `${count} ${count === 1 ? 'livro' : 'livros'}`
}

export function buildDashboardBooks(
  books: BookRecord[],
  progress: ProgressRecord[]
): DashboardBook[] {
  const progressById = new Map<string, ProgressRecord>()
  const legacyProgressByName = new Map<string, ProgressRecord>()

  for (const entry of progress) {
    const entryDate = toDate(entry.updatedAt)
    if (entry.bookId) {
      const existing = progressById.get(entry.bookId)
      if (!existing || toDate(existing.updatedAt).getTime() < entryDate.getTime()) {
        progressById.set(entry.bookId, entry)
      }
    } else {
      const existing = legacyProgressByName.get(entry.bookName)
      if (!existing || toDate(existing.updatedAt).getTime() < entryDate.getTime()) {
        legacyProgressByName.set(entry.bookName, entry)
      }
    }
  }

  return books
    .map((item) => {
      const saved = progressById.get(item.id) ?? legacyProgressByName.get(item.name)
      const currentTime = Math.max(0, saved?.currentTime ?? 0)
      return {
        ...item,
        currentTime,
        listenedSeconds: Math.max(0, saved?.listenedSeconds ?? 0),
        progressPercent: getProgressPercent(currentTime, item.durationSeconds),
        lastReadAt: saved && currentTime > 0 ? toDate(saved.updatedAt) : null,
      }
    })
    .sort((first, second) => {
      if (first.lastReadAt && second.lastReadAt) {
        return second.lastReadAt.getTime() - first.lastReadAt.getTime()
      }
      if (first.lastReadAt) return -1
      if (second.lastReadAt) return 1
      return toDate(second.updatedAt).getTime() - toDate(first.updatedAt).getTime()
    })
}

/**
 * O(log N) binary search locating the active word index for a given playback time (in seconds).
 * Returns -1 if words is empty or playback hasn't reached the first word.
 */
export function findWordIndex(words: WordTiming[], currentTime: number): number {
  const len = words.length
  if (len === 0 || !Number.isFinite(currentTime)) return -1
  if (currentTime < words[0].i) return -1
  if (currentTime >= words[len - 1].i) return len - 1

  let low = 0
  let high = len - 1
  let result = -1

  while (low <= high) {
    const mid = (low + high) >>> 1
    const word = words[mid]

    if (currentTime >= word.i && currentTime <= word.f) {
      return mid
    }

    if (currentTime < word.i) {
      high = mid - 1
    } else {
      result = mid
      low = mid + 1
    }
  }

  return result
}

function extractRawWordEntries(value: unknown, depth = 0): unknown[] | null {
  if (depth > 3 || value == null) return null

  if (typeof value === 'string') {
    const cleaned = value.replace(/^\uFEFF/, '').trim()
    if (!cleaned) return null
    try {
      return extractRawWordEntries(JSON.parse(cleaned) as unknown, depth + 1)
    } catch {
      return null
    }
  }

  if (Array.isArray(value)) {
    return value
  }

  if (typeof value !== 'object') return null
  const obj = value as Record<string, unknown>

  const directKeys = [
    'words',
    'mapa',
    'palavras',
    'items',
    'tokens',
    'timings',
    'entries',
    'wordTimings',
    'word_timings',
  ]
  for (const key of directKeys) {
    if (Array.isArray(obj[key])) {
      return obj[key] as unknown[]
    }
  }

  if (obj.data !== undefined) {
    const nested = extractRawWordEntries(obj.data, depth + 1)
    if (nested && nested.length > 0) return nested
  }

  const groupKeys = ['segments', 'pages', 'chapters', 'paragraphs']
  for (const key of groupKeys) {
    const groups = obj[key]
    if (!Array.isArray(groups)) continue
    const flattened: unknown[] = []
    for (const group of groups) {
      const groupWords = extractRawWordEntries(group, depth + 1)
      if (groupWords) {
        flattened.push(...groupWords)
      }
    }
    if (flattened.length > 0) return flattened
  }

  return null
}

export function sanitizeWordMap(value: unknown): WordTiming[] | null {
  const rawWords = extractRawWordEntries(value)
  if (!rawWords || rawWords.length === 0) return null

  const cleaned: WordTiming[] = []
  let previousStart = 0

  for (const entry of rawWords) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Record<string, unknown>

    const rawWord = raw.p ?? raw.palavra ?? raw.word ?? raw.text ?? raw.t ?? raw.w
    const wordStr =
      typeof rawWord === 'string'
        ? rawWord
        : typeof rawWord === 'number' && Number.isFinite(rawWord)
          ? String(rawWord)
          : null
    if (!wordStr) continue
    const p = wordStr.trim()
    if (!p) continue

    const startCandidate =
      raw.i ?? raw.inicio ?? raw.start ?? raw.startTime ?? raw.start_time ?? raw.offset ?? raw.s
    const rawStart = Number(startCandidate)
    if (!Number.isFinite(rawStart)) continue

    const endCandidate = raw.f ?? raw.fim ?? raw.end ?? raw.endTime ?? raw.end_time ?? raw.e
    let rawEnd = endCandidate !== undefined && endCandidate !== null ? Number(endCandidate) : NaN

    if (!Number.isFinite(rawEnd)) {
      const durCandidate = raw.d ?? raw.dur ?? raw.duration
      const rawDur = durCandidate !== undefined && durCandidate !== null ? Number(durCandidate) : NaN
      rawEnd = Number.isFinite(rawDur) && rawDur >= 0 ? rawStart + rawDur : rawStart + 0.35
    }

    let i = Math.max(0, rawStart)
    if (i < previousStart) {
      i = previousStart
    }

    let f = Math.max(i, rawEnd)
    i = Math.round(i * 1000) / 1000
    f = Math.round(f * 1000) / 1000

    previousStart = i
    cleaned.push({ p, i, f })
  }

  return cleaned.length > 0 ? cleaned : null
}

/**
 * Extracts and sanitizes real chapter metadata from `{ words, chapters }` map JSON payloads.
 * Returns `[]` safely for legacy flat `WordTiming[]` maps.
 */
export function extractMapChapters(value: unknown, totalWords?: number): BookMapChapter[] {
  let payload: unknown = value
  if (typeof payload === 'string') {
    const cleaned = payload.replace(/^\uFEFF/, '').trim()
    if (!cleaned) return []
    try {
      payload = JSON.parse(cleaned) as unknown
    } catch {
      return []
    }
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return []
  }

  const obj = payload as Record<string, unknown>
  const rawChapters = Array.isArray(obj.chapters)
    ? obj.chapters
    : obj.data && typeof obj.data === 'object' && Array.isArray((obj.data as Record<string, unknown>).chapters)
      ? ((obj.data as Record<string, unknown>).chapters as unknown[])
      : null

  if (!rawChapters || rawChapters.length === 0) return []

  const maxWordIndex =
    typeof totalWords === 'number' && Number.isFinite(totalWords) && totalWords > 0
      ? Math.floor(totalWords) - 1
      : null

  const normalized: BookMapChapter[] = []
  let prevWordIndex = 0

  for (let i = 0; i < rawChapters.length; i++) {
    const entry = rawChapters[i]
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Record<string, unknown>

    const title = typeof raw.title === 'string' ? raw.title.replace(/\s+/g, ' ').trim() : ''
    if (!title) continue

    const rawWordIdx = Number(raw.wordIndex ?? raw.word_index)
    if (!Number.isFinite(rawWordIdx) || rawWordIdx < 0) continue

    let wordIndex = Math.max(prevWordIndex, Math.floor(rawWordIdx))
    if (maxWordIndex !== null) {
      wordIndex = Math.min(maxWordIndex, wordIndex)
    }

    const rawEndIdx = Number(raw.endWordIndex ?? raw.end_word_index)
    let endWordIndex = Number.isFinite(rawEndIdx) ? Math.max(wordIndex, Math.floor(rawEndIdx)) : wordIndex
    if (maxWordIndex !== null) {
      endWordIndex = Math.min(maxWordIndex, endWordIndex)
    }

    const rawStartTime = Number(raw.startTime ?? raw.start_time ?? 0)
    const startTime = Number.isFinite(rawStartTime) && rawStartTime >= 0
      ? Math.round(rawStartTime * 1000) / 1000
      : 0

    const rawPage = raw.page != null ? Number(raw.page) : NaN
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : null
    const source = raw.source === 'outline' ? 'outline' : raw.source === 'heading' ? 'heading' : undefined
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `ch-${normalized.length + 1}`

    prevWordIndex = wordIndex
    normalized.push({
      id,
      title,
      wordIndex,
      endWordIndex,
      startTime,
      page,
      ...(source ? { source } : {}),
    })
  }

  // Ensure endWordIndex cleanly reaches right before the next chapter
  for (let i = 0; i < normalized.length; i++) {
    if (i + 1 < normalized.length) {
      normalized[i].endWordIndex = Math.max(
        normalized[i].wordIndex,
        normalized[i + 1].wordIndex - 1
      )
    } else if (maxWordIndex !== null) {
      normalized[i].endWordIndex = Math.max(normalized[i].wordIndex, maxWordIndex)
    }
  }

  return normalized
}
