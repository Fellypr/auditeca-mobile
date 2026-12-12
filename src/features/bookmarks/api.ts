import { apiFetch } from '@/shared/api/client'
import type {
  BookmarkItem,
  CreateBookmarkPayload,
  UpdateBookmarkPayload,
} from '@/types'

export async function fetchBookmarks(
  bookId?: string | null,
  bookName?: string | null
): Promise<BookmarkItem[]> {
  const params = new URLSearchParams()
  if (bookId?.trim()) params.set('bookId', bookId.trim())
  if (bookName?.trim()) params.set('bookName', bookName.trim())

  const query = params.toString()
  const path = query ? `/api/bookmarks?${query}` : '/api/bookmarks'
  const data = await apiFetch<BookmarkItem[]>(path, { method: 'GET' })
  return Array.isArray(data) ? data : []
}

export async function createBookmark(
  payload: CreateBookmarkPayload
): Promise<BookmarkItem> {
  return apiFetch<BookmarkItem>('/api/bookmarks', {
    method: 'POST',
    body: payload,
  })
}

export async function updateBookmark(
  payload: UpdateBookmarkPayload
): Promise<BookmarkItem> {
  return apiFetch<BookmarkItem>('/api/bookmarks', {
    method: 'PATCH',
    body: payload,
  })
}

export async function deleteBookmark(
  id: string
): Promise<{ success: boolean; id: string }> {
  const params = new URLSearchParams({ id })
  return apiFetch<{ success: boolean; id: string }>(
    `/api/bookmarks?${params.toString()}`,
    { method: 'DELETE' }
  )
}
