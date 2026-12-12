import type {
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

export function sanitizeWordMap(value: unknown): WordTiming[] | null {
  const rawWords = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && 'words' in value && Array.isArray((value as { words?: unknown }).words)
      ? (value as { words: unknown[] }).words
      : value && typeof value === 'object' && 'mapa' in value && Array.isArray((value as { mapa?: unknown }).mapa)
        ? (value as { mapa: unknown[] }).mapa
        : null

  if (!rawWords || rawWords.length === 0) return null

  const cleaned: WordTiming[] = []
  let previousStart = 0

  for (const entry of rawWords) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Record<string, unknown>

    const rawWord = raw.p ?? raw.palavra ?? raw.word ?? raw.text
    if (typeof rawWord !== 'string') continue
    const p = rawWord.trim()
    if (!p) continue

    const rawStart = Number(raw.i ?? raw.inicio ?? raw.start)
    const rawEnd = Number(raw.f ?? raw.fim ?? raw.end)

    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue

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
