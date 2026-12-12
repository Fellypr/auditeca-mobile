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
  generateFallbackOutline,
  extractTextAnchor,
  extractRangeAnchor,
  resolveBookmarkWordIndex,
  findActiveChapterAndSection,
  type TextAnchor,
} from './utils'
