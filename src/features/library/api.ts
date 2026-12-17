import { ApiError, apiFetch } from '@/shared/api/client'
import { kv } from '@/shared/storage/kv'
import { useAuthStore } from '@/features/auth/store'
import { audioStorageManager } from '@/features/offline'
import type { BookRecord, ProgressRecord } from '@/types'

export interface LibraryDataResponse {
  books: BookRecord[]
  progress: ProgressRecord[]
  isDemoFallback: boolean
  isOfflineFallback?: boolean
}

type BooksApiResponse =
  | BookRecord[]
  | { books?: BookRecord[]; book?: BookRecord | null }
  | null
  | undefined

type ProgressListApiResponse =
  | ProgressRecord[]
  | { progress?: ProgressRecord[] }
  | null
  | undefined

interface SingleProgressPayload {
  id?: string
  userId?: string
  bookId?: string | null
  bookName?: string
  currentTime?: number | null
  listenedSeconds?: number | null
  updatedAt?: string | Date | null
  progress?: SingleProgressPayload | null
}

const now = Date.now()
const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString()

const INITIAL_DEMO_BOOKS: BookRecord[] = [
  {
    id: 'demo-dom-casmurro',
    userId: 'demo-user',
    name: 'Dom Casmurro',
    audioUrl: '',
    jsonUrl: '',
    pdfUrl: null,
    coverUrl: null,
    accentColor: '#3B2818',
    durationSeconds: 18420, // 5 h 7 min
    status: 'concluido',
    jobId: null,
    completedParts: null,
    totalParts: null,
    createdAt: hoursAgo(96),
    updatedAt: hoursAgo(2),
  },
  {
    id: 'demo-habitos-atomicos',
    userId: 'demo-user',
    name: 'Hábitos Atômicos',
    audioUrl: '',
    jsonUrl: '',
    pdfUrl: null,
    coverUrl: null,
    accentColor: '#1B3142',
    durationSeconds: 21600, // 6 h
    status: 'concluido',
    jobId: null,
    completedParts: null,
    totalParts: null,
    createdAt: hoursAgo(144),
    updatedAt: hoursAgo(18),
  },
  {
    id: 'demo-sapiens',
    userId: 'demo-user',
    name: 'Sapiens: Uma Breve História da Humanidade',
    audioUrl: '',
    jsonUrl: '',
    pdfUrl: null,
    coverUrl: null,
    accentColor: '#2E2338',
    durationSeconds: 32400, // 9 h
    status: 'processando',
    jobId: 'demo-job-1',
    completedParts: 5,
    totalParts: 12,
    createdAt: hoursAgo(6),
    updatedAt: hoursAgo(1),
  },
  {
    id: 'demo-o-alquimista',
    userId: 'demo-user',
    name: 'O Alquimista',
    audioUrl: '',
    jsonUrl: '',
    pdfUrl: null,
    coverUrl: null,
    accentColor: '#1E3329',
    durationSeconds: 14400, // 4 h
    status: 'concluido',
    jobId: null,
    completedParts: null,
    totalParts: null,
    createdAt: hoursAgo(240),
    updatedAt: hoursAgo(72),
  },
]

const INITIAL_DEMO_PROGRESS: ProgressRecord[] = [
  {
    id: 'demo-prog-1',
    userId: 'demo-user',
    bookId: 'demo-dom-casmurro',
    bookName: 'Dom Casmurro',
    currentTime: 6447, // ~35%
    listenedSeconds: 7120,
    updatedAt: hoursAgo(2),
  },
  {
    id: 'demo-prog-2',
    userId: 'demo-user',
    bookId: 'demo-habitos-atomicos',
    bookName: 'Hábitos Atômicos',
    currentTime: 15120, // 70%
    listenedSeconds: 15600,
    updatedAt: hoursAgo(18),
  },
  {
    id: 'demo-prog-3',
    userId: 'demo-user',
    bookId: 'demo-o-alquimista',
    bookName: 'O Alquimista',
    currentTime: 14400, // 100%
    listenedSeconds: 14850,
    updatedAt: hoursAgo(72),
  },
]

const deletedDemoIds = new Set<string>()

function getDemoLibraryData(): LibraryDataResponse {
  const books = INITIAL_DEMO_BOOKS.filter((b) => !deletedDemoIds.has(b.id))
  const progress = INITIAL_DEMO_PROGRESS.filter(
    (p) => !p.bookId || !deletedDemoIds.has(p.bookId)
  )
  return {
    books,
    progress,
    isDemoFallback: true,
  }
}

function parseBooksResponse(res: BooksApiResponse): BookRecord[] {
  if (Array.isArray(res)) return res
  if (res && Array.isArray(res.books)) return res.books
  if (res && res.book) return [res.book]
  return []
}

function mapSingleProgressToRecord(
  book: BookRecord,
  raw: SingleProgressPayload | null | undefined
): ProgressRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const payload = raw.progress && typeof raw.progress === 'object' ? raw.progress : raw
  const currentTime = Number(payload.currentTime ?? 0)
  const listenedSeconds =
    payload.listenedSeconds !== null && payload.listenedSeconds !== undefined
      ? Number(payload.listenedSeconds)
      : null

  if (!Number.isFinite(currentTime) && listenedSeconds === null) {
    return null
  }

  return {
    id: payload.id ?? `progress-${book.id}`,
    userId: payload.userId ?? book.userId,
    bookId: payload.bookId ?? book.id,
    bookName: payload.bookName ?? book.name,
    currentTime: Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0,
    listenedSeconds:
      listenedSeconds !== null && Number.isFinite(listenedSeconds)
        ? Math.max(0, listenedSeconds)
        : null,
    updatedAt: payload.updatedAt ?? book.updatedAt ?? new Date().toISOString(),
  }
}

async function fetchProgressForBooks(books: BookRecord[]): Promise<ProgressRecord[]> {
  if (books.length === 0) return []

  try {
    const progressRes = await apiFetch<ProgressListApiResponse>('/api/progress?all=1', {
      timeoutMs: 12000,
    })

    if (Array.isArray(progressRes)) {
      return progressRes
    }
    if (progressRes && Array.isArray(progressRes.progress)) {
      return progressRes.progress
    }
  } catch {
    // Fall back to per-book progress requests when /api/progress?all=1 is not supported (e.g. 404)
  }

  const results = await Promise.allSettled(
    books.map(async (book) => {
      const singleRes = await apiFetch<SingleProgressPayload>(
        `/api/progress?bookId=${encodeURIComponent(book.id)}`,
        { timeoutMs: 10000 }
      )
      return mapSingleProgressToRecord(book, singleRes)
    })
  )

  const records: ProgressRecord[] = []
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value) {
      records.push(result.value)
    }
  }
  return records
}

async function getLocalOfflineLibraryFallback(): Promise<LibraryDataResponse | null> {
  await audioStorageManager.hydrate()
  const stored = audioStorageManager.getStoredBooks()
  if (stored.length === 0) return null

  const books = stored.map((entry) => entry.book)
  const progress: ProgressRecord[] = []

  for (const entry of stored) {
    const key = `auditeca_progress_${(entry.book.id || entry.book.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
    const localTime = Number(await kv.getItem(key))
    if (Number.isFinite(localTime) && localTime > 0) {
      progress.push({
        id: `local-progress-${entry.bookId}`,
        userId: entry.book.userId,
        bookId: entry.bookId,
        bookName: entry.book.name,
        currentTime: localTime,
        listenedSeconds: null,
        updatedAt: new Date(entry.lastAccessedAt).toISOString(),
      })
    }
  }

  return {
    books,
    progress,
    isDemoFallback: false,
    isOfflineFallback: true,
  }
}

export async function fetchLibraryData(): Promise<LibraryDataResponse> {
  if (useAuthStore.getState().isDemoMode) {
    return getDemoLibraryData()
  }

  try {
    const booksRes = await apiFetch<BooksApiResponse>('/api/books?all=1', {
      timeoutMs: 12000,
    })
    const books = parseBooksResponse(booksRes)
    const progress = await fetchProgressForBooks(books)

    return {
      books,
      progress,
      isDemoFallback: false,
      isOfflineFallback: false,
    }
  } catch (err) {
    const isNetworkIssue =
      err instanceof ApiError ? err.status === 0 || err.status === 408 : true
    if (isNetworkIssue) {
      const localFallback = await getLocalOfflineLibraryFallback()
      if (localFallback) {
        return localFallback
      }
    }
    throw err
  }
}

export async function deleteBook(bookId: string): Promise<void> {
  if (bookId.startsWith('demo-')) {
    deletedDemoIds.add(bookId)
    return
  }

  await apiFetch<{ ok?: boolean }>(`/api/books?id=${encodeURIComponent(bookId)}`, {
    method: 'DELETE',
  })
  await audioStorageManager.removeBook(bookId)
}
