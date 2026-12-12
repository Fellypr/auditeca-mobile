import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  BookmarkItem,
  CreateBookmarkPayload,
  UpdateBookmarkPayload,
} from '@/types'
import {
  createBookmark,
  deleteBookmark,
  fetchBookmarks,
  updateBookmark,
} from './api'

export const bookmarksKeys = {
  all: ['bookmarks'] as const,
  byBook: (bookId?: string | null, bookName?: string | null) =>
    ['bookmarks', bookId ?? null, bookName ?? null] as const,
}

export function useBookmarks(
  bookId?: string | null,
  bookName?: string | null
) {
  const enabled = Boolean(bookId?.trim() || bookName?.trim())
  return useQuery<BookmarkItem[]>({
    queryKey: bookmarksKeys.byBook(bookId, bookName),
    queryFn: () => fetchBookmarks(bookId, bookName),
    enabled,
    staleTime: 30_000,
  })
}

export function useCreateBookmark(
  bookId?: string | null,
  bookName?: string | null
) {
  const queryClient = useQueryClient()
  const key = bookmarksKeys.byBook(bookId, bookName)

  return useMutation<BookmarkItem, Error, CreateBookmarkPayload>({
    mutationFn: (payload) => createBookmark(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<BookmarkItem[]>(key, (prev) =>
        prev ? [created, ...prev] : [created]
      )
      void queryClient.invalidateQueries({ queryKey: bookmarksKeys.all })
    },
  })
}

export function useUpdateBookmark(
  bookId?: string | null,
  bookName?: string | null
) {
  const queryClient = useQueryClient()
  const key = bookmarksKeys.byBook(bookId, bookName)

  return useMutation<BookmarkItem, Error, UpdateBookmarkPayload>({
    mutationFn: (payload) => updateBookmark(payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<BookmarkItem[]>(key, (prev) =>
        prev ? prev.map((item) => (item.id === updated.id ? updated : item)) : [updated]
      )
      void queryClient.invalidateQueries({ queryKey: bookmarksKeys.all })
    },
  })
}

export function useDeleteBookmark(
  bookId?: string | null,
  bookName?: string | null
) {
  const queryClient = useQueryClient()
  const key = bookmarksKeys.byBook(bookId, bookName)

  return useMutation<{ success: boolean; id: string }, Error, string>({
    mutationFn: (id) => deleteBookmark(id),
    onSuccess: (_res, deletedId) => {
      queryClient.setQueryData<BookmarkItem[]>(key, (prev) =>
        prev ? prev.filter((item) => item.id !== deletedId) : []
      )
      void queryClient.invalidateQueries({ queryKey: bookmarksKeys.all })
    },
  })
}
