export {
  BookIndexSheet,
  type BookIndexSheetProps,
} from './components/BookIndexSheet'

export {
  HighlighterBar,
  type HighlighterBarProps,
} from './components/HighlighterBar'

export {
  BookmarkDetailSheet,
  type BookmarkDetailSheetProps,
} from './components/BookmarkDetailSheet'

export {
  bookmarksKeys,
  useBookmarks,
  useCreateBookmark,
  useUpdateBookmark,
  useDeleteBookmark,
} from './hooks'

export {
  fetchBookmarks,
  createBookmark,
  updateBookmark,
  deleteBookmark,
} from './api'

export {
  buildOutlineFromMapChapters,
  buildStudyChaptersFromOutline,
  resolvePdfOutlineItems,
  generateFallbackOutline,
  extractTextAnchor,
  extractRangeAnchor,
  resolveBookmarkWordIndex,
  findActiveChapterAndSection,
  type BuildOutlineOptions,
  type TextAnchor,
} from './utils'
