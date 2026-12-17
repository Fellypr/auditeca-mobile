import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { buildDashboardBooks } from '@/shared/utils/format'
import { useAuthStore } from '@/features/auth/store'
import { deleteBook, fetchLibraryData, type LibraryDataResponse } from './api'

export const LIBRARY_QUERY_KEY = ['library', 'data'] as const

export function useLibraryData() {
  const userId = useAuthStore((state) => state.user?.id ?? null)
  const isDemoMode = useAuthStore((state) => state.isDemoMode)

  const query = useQuery<LibraryDataResponse>({
    queryKey: [...LIBRARY_QUERY_KEY, userId ?? 'anon', isDemoMode],
    queryFn: fetchLibraryData,
    staleTime: 30_000,
    retry: 1,
  })

  const books = useMemo(() => query.data?.books ?? [], [query.data?.books])
  const progress = useMemo(() => query.data?.progress ?? [], [query.data?.progress])
  const isDemoFallback = query.data?.isDemoFallback ?? false
  const isOfflineFallback = query.data?.isOfflineFallback ?? false

  const dashboardBooks = useMemo(
    () => buildDashboardBooks(books, progress),
    [books, progress]
  )

  return {
    ...query,
    books,
    progress,
    dashboardBooks,
    isDemoFallback,
    isOfflineFallback,
  }
}

export function useDeleteBook() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (bookId: string) => deleteBook(bookId),
    onSuccess: (_data, bookId) => {
      queryClient.setQueriesData<LibraryDataResponse>(
        { queryKey: LIBRARY_QUERY_KEY },
        (prev) => {
          if (!prev) return prev
          return {
            ...prev,
            books: prev.books.filter((b) => b.id !== bookId),
            progress: prev.progress.filter((p) => p.bookId !== bookId),
          }
        }
      )
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ['profile-stats'] })
    },
  })
}
