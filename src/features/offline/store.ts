import { create } from 'zustand'
import type { BookRecord, WordTiming } from '@/types'
import { computeStorageUsage } from './lruEngine'
import { audioStorageManager } from './storageManager'
import {
  DEFAULT_CACHE_LIMIT_BYTES,
  type ActiveDownloadState,
  type StorageSettings,
  type StoredBookEntry,
} from './types'

export interface OfflineStoreState {
  hydrated: boolean
  entries: Record<string, StoredBookEntry>
  activeDownloads: Record<string, ActiveDownloadState>
  settings: StorageSettings
  cacheUsedBytes: number
  cacheCount: number
  offlineUsedBytes: number
  offlineCount: number

  hydrate: () => Promise<void>
  downloadOffline: (book: BookRecord) => Promise<void>
  startAutoCache: (book: BookRecord, options?: { preloadedWords?: WordTiming[] }) => Promise<void>
  cancelDownload: (bookId: string) => void
  removeOfflineBook: (bookId: string) => Promise<void>
  clearAutoCache: () => Promise<number>
  setCacheLimitMb: (mb: number) => Promise<void>
  setAutoCacheEnabled: (enabled: boolean) => Promise<void>
}

export const useOfflineStore = create<OfflineStoreState>((set) => {
  // Keep Zustand store reactively synced with storageManager
  audioStorageManager.subscribe(({ entries, activeDownloads, settings }) => {
    const usage = computeStorageUsage(Object.values(entries))
    set({
      entries,
      activeDownloads,
      settings,
      cacheUsedBytes: usage.cacheUsedBytes,
      cacheCount: usage.cacheCount,
      offlineUsedBytes: usage.offlineUsedBytes,
      offlineCount: usage.offlineCount,
    })
  })

  return {
    hydrated: false,
    entries: {},
    activeDownloads: {},
    settings: {
      cacheLimitBytes: DEFAULT_CACHE_LIMIT_BYTES,
      autoCacheEnabled: true,
    },
    cacheUsedBytes: 0,
    cacheCount: 0,
    offlineUsedBytes: 0,
    offlineCount: 0,

    hydrate: async () => {
      await audioStorageManager.hydrate()
      const snap = audioStorageManager.getSnapshot()
      set({
        hydrated: true,
        entries: snap.entries,
        activeDownloads: snap.activeDownloads,
        settings: snap.settings,
        cacheUsedBytes: snap.cacheUsedBytes,
        cacheCount: snap.cacheCount,
        offlineUsedBytes: snap.offlineUsedBytes,
        offlineCount: snap.offlineCount,
      })
    },

    downloadOffline: (book) => audioStorageManager.downloadBookOffline(book),
    startAutoCache: (book, options) => audioStorageManager.startAutoCache(book, options),
    cancelDownload: (bookId) => audioStorageManager.cancelDownload(bookId),
    removeOfflineBook: (bookId) => audioStorageManager.removeBook(bookId),
    clearAutoCache: () => audioStorageManager.clearAutoCache(),
    setCacheLimitMb: (mb) => audioStorageManager.setCacheLimitBytes(mb * 1024 * 1024),
    setAutoCacheEnabled: (enabled) => audioStorageManager.setAutoCacheEnabled(enabled),
  }
})
