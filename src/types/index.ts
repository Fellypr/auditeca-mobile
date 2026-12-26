export type BookStatus = 'processando' | 'concluido' | 'erro' | string

export interface BookRecord {
  id: string
  userId: string
  name: string
  audioUrl: string
  jsonUrl: string
  pdfUrl: string | null
  coverUrl: string | null
  accentColor: string | null
  durationSeconds: number | null
  status: BookStatus
  jobId: string | null
  completedParts: number | null
  totalParts: number | null
  createdAt: string | Date
  updatedAt: string | Date
}

export interface ProgressRecord {
  id: string
  userId: string
  bookId: string | null
  bookName: string
  currentTime: number
  listenedSeconds: number | null
  updatedAt: string | Date
}

export type DashboardBook = BookRecord & {
  currentTime: number
  listenedSeconds: number
  progressPercent: number | null
  lastReadAt: Date | null
}

export type BookReadingState = 'not-started' | 'in-progress' | 'completed'

export interface WordTiming {
  p: string
  i: number
  f: number
}

export interface PageWordRange {
  pageNumber: number // 1-indexed
  startWordIndex: number
  endWordIndex: number
}

export interface WordPosition {
  wordIndex: number
  text: string
  leftPercent: number
  topPercent: number
  widthPercent: number
  heightPercent: number
}

export interface BookMapChapter {
  id: string
  title: string
  wordIndex: number
  endWordIndex: number
  startTime: number
  page?: number | null
  source?: 'outline' | 'heading'
}

export interface BookIndexItem {
  id: string
  title: string
  pageNumber: number // 1-based page number
  wordIndex?: number
  startTime?: number
  items?: BookIndexItem[]
}

export interface BookOutlineResult {
  items: BookIndexItem[]
  hasOutline: boolean
}

export type BookmarkCategoryId =
  | 'conceito'
  | 'ideia'
  | 'duvida'
  | 'ponto-chave'
  | 'colorido'

export interface BookmarkCategoryConfig {
  id: BookmarkCategoryId
  label: string
  description: string
  color: string
  bgColor: string
  borderColor: string
  textColor: string
}

export const BOOKMARK_CATEGORIES: BookmarkCategoryConfig[] = [
  {
    id: 'conceito',
    label: 'Conceito',
    description: 'Uma teoria que quero estudar',
    color: '#3882C7',
    bgColor: 'rgba(56, 130, 199, 0.28)',
    borderColor: '#3882C7',
    textColor: '#6DB3F2',
  },
  {
    id: 'ideia',
    label: 'Ideia',
    description: 'Algo que quero aplicar',
    color: '#3FB950',
    bgColor: 'rgba(63, 185, 80, 0.28)',
    borderColor: '#3FB950',
    textColor: '#6FE07E',
  },
  {
    id: 'duvida',
    label: 'Dúvida',
    description: 'Algo que não compreendi',
    color: '#A855F7',
    bgColor: 'rgba(168, 85, 247, 0.28)',
    borderColor: '#A855F7',
    textColor: '#C88CFF',
  },
  {
    id: 'ponto-chave',
    label: 'Ponto-chave',
    description: 'Uma conclusão importante',
    color: '#E09F4C',
    bgColor: 'rgba(224, 159, 76, 0.30)',
    borderColor: '#E09F4C',
    textColor: '#F3BA55',
  },
  {
    id: 'colorido',
    label: 'Texto colorido',
    description: 'Destaque personalizado',
    color: '#EC4899',
    bgColor: 'rgba(236, 72, 153, 0.28)',
    borderColor: '#EC4899',
    textColor: '#F472B6',
  },
]

export function getCategoryConfig(categoryId?: string | null): BookmarkCategoryConfig {
  return (
    BOOKMARK_CATEGORIES.find((c) => c.id === categoryId) ?? BOOKMARK_CATEGORIES[3]
  )
}

export interface BookmarkItem {
  id: string
  userId: string
  bookId: string | null
  bookName: string
  chapter: string | null
  section: string | null
  pageNumber: number | null
  wordIndex: number
  endWordIndex: number | null
  title: string | null
  category: BookmarkCategoryId | string
  color: string
  selectedText: string
  textPrefix: string | null
  textSuffix: string | null
  audioTimeSeconds: number | null
  note: string | null
  createdAt: string | Date
  updatedAt: string | Date
}

export interface CreateBookmarkPayload {
  bookId?: string | null
  bookName: string
  chapter?: string | null
  section?: string | null
  pageNumber?: number | null
  wordIndex: number
  endWordIndex?: number | null
  title?: string | null
  category?: BookmarkCategoryId | string
  color?: string
  selectedText: string
  textPrefix?: string | null
  textSuffix?: string | null
  audioTimeSeconds?: number | null
  note?: string | null
}

export interface UpdateBookmarkPayload {
  id: string
  title?: string | null
  note?: string | null
  category?: BookmarkCategoryId | string
  color?: string
}

export type ReadingTheme = 'sepia' | 'light' | 'night'

export type HighlightStyle = 'blue' | 'underline' | 'focus'

export type ReaderViewMode = 'sheet' | 'text'

export interface AudioPlayerState {
  bookId: string | null
  time: number
  duration: number
  playing: boolean
  speed: number
  page: number
  totalPages: number
  title: string
  coverUrl?: string | null
  audioUrl?: string | null
  isAudioReady?: boolean
  sleepTimerMinutes?: number | null
  listenedSeconds?: number
}
