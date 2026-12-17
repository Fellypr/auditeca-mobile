import type { BookRecord } from '@/types'

export type StorageTier = 'cache' | 'offline'

export const CACHE_LIMIT_PRESETS_MB = [250, 500, 1024, 2048] as const
export type CacheLimitPresetMb = (typeof CACHE_LIMIT_PRESETS_MB)[number]

export const DEFAULT_CACHE_LIMIT_BYTES = 500 * 1024 * 1024 // 500 MB

export interface StoredBookEntry {
  bookId: string
  tier: StorageTier
  book: BookRecord
  audioPath: string
  jsonPath: string | null
  pdfPath: string | null
  sizeBytes: number
  lastAccessedAt: number
  createdAt: number
  complete: boolean
}

export type ActiveDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'finalizing'
  | 'error'

export interface ActiveDownloadState {
  bookId: string
  bookName: string
  tier: StorageTier
  status: ActiveDownloadStatus
  /** Normalized 0..1 progress */
  progress: number
  bytesWritten: number
  totalBytes: number
  error?: string | null
}

export interface StorageSettings {
  cacheLimitBytes: number
  autoCacheEnabled: boolean
}

export interface PersistedStorageIndex {
  version: 1
  settings: StorageSettings
  entries: Record<string, StoredBookEntry>
}

export interface LocalBookAssets {
  tier: StorageTier
  book: BookRecord
  audioUri: string
  jsonUri: string | null
  pdfUri: string | null
  sizeBytes: number
}
