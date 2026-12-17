import type { StoredBookEntry } from './types'

export interface LruEvictionInput {
  entries: StoredBookEntry[]
  cacheLimitBytes: number
  incomingBytes?: number
  /** Book IDs that must NEVER be evicted (currently playing, open in reader, active download, etc.) */
  protectedBookIds?: Iterable<string>
  /** Minimum age (ms) before a recently accessed cache entry becomes eligible for eviction */
  recentProtectionWindowMs?: number
  /** Current wall clock timestamp in ms (injectable for deterministic unit tests) */
  nowMs?: number
}

export interface LruEvictionPlan {
  evictBookIds: string[]
  reclaimedBytes: number
  cacheUsedBytes: number
  offlineUsedBytes: number
  projectedCacheBytes: number
}

export interface StorageUsageSummary {
  cacheUsedBytes: number
  cacheCount: number
  offlineUsedBytes: number
  offlineCount: number
  totalUsedBytes: number
}

export function computeStorageUsage(entries: StoredBookEntry[]): StorageUsageSummary {
  let cacheUsedBytes = 0
  let cacheCount = 0
  let offlineUsedBytes = 0
  let offlineCount = 0

  for (const entry of entries) {
    if (!entry.complete) continue
    const size = Math.max(0, Number.isFinite(entry.sizeBytes) ? entry.sizeBytes : 0)
    if (entry.tier === 'offline') {
      offlineUsedBytes += size
      offlineCount++
    } else {
      cacheUsedBytes += size
      cacheCount++
    }
  }

  return {
    cacheUsedBytes,
    cacheCount,
    offlineUsedBytes,
    offlineCount,
    totalUsedBytes: cacheUsedBytes + offlineUsedBytes,
  }
}

/**
 * Pure LRU eviction planner.
 *
 * Strict invariants:
 * 1. NEVER evicts `tier === 'offline'` (manual permanent downloads).
 * 2. NEVER evicts any bookId in `protectedBookIds` (currently playing, open in reader, queued next).
 * 3. Avoids evicting recently used items (within `recentProtectionWindowMs`) unless strictly necessary
 *    to fit an incoming item when cache is over limit.
 * 4. Removes oldest `lastAccessedAt` first until projected cache usage fits under the target ceiling
 *    (90% of `cacheLimitBytes` when trimming so we don't thrash on every open).
 */
export function planLruEviction(input: LruEvictionInput): LruEvictionPlan {
  const {
    entries,
    cacheLimitBytes,
    incomingBytes = 0,
    protectedBookIds = [],
    recentProtectionWindowMs = 10 * 60 * 1000, // 10 min
    nowMs = Date.now(),
  } = input

  const protectedSet = new Set(protectedBookIds)
  const usage = computeStorageUsage(entries)
  const safeLimit = Math.max(1, cacheLimitBytes)
  const safeIncoming = Math.max(0, Number.isFinite(incomingBytes) ? incomingBytes : 0)

  const projectedBefore = usage.cacheUsedBytes + safeIncoming
  const triggerThreshold = safeLimit * 0.95

  if (projectedBefore <= triggerThreshold) {
    return {
      evictBookIds: [],
      reclaimedBytes: 0,
      cacheUsedBytes: usage.cacheUsedBytes,
      offlineUsedBytes: usage.offlineUsedBytes,
      projectedCacheBytes: projectedBefore,
    }
  }

  // Target 88% of limit when trimming so we leave breathing room for upcoming streams
  const targetCeiling = Math.max(0, Math.floor(safeLimit * 0.88))

  // Candidates: ONLY `tier === 'cache'` and NOT in `protectedSet`
  const eligible = entries.filter(
    (entry) => entry.complete && entry.tier === 'cache' && !protectedSet.has(entry.bookId)
  )

  // Partition into older candidates (outside recent window) and recent candidates
  const olderCandidates: StoredBookEntry[] = []
  const recentCandidates: StoredBookEntry[] = []

  for (const entry of eligible) {
    const ageMs = nowMs - entry.lastAccessedAt
    if (ageMs >= recentProtectionWindowMs) {
      olderCandidates.push(entry)
    } else {
      recentCandidates.push(entry)
    }
  }

  const byOldestAccess = (a: StoredBookEntry, b: StoredBookEntry) =>
    a.lastAccessedAt - b.lastAccessedAt || a.createdAt - b.createdAt

  olderCandidates.sort(byOldestAccess)
  recentCandidates.sort(byOldestAccess)

  const evictBookIds: string[] = []
  let reclaimedBytes = 0
  let projected = projectedBefore

  // Pass 1: Evict oldest entries outside the recent protection window down to targetCeiling
  for (const entry of olderCandidates) {
    if (projected <= targetCeiling) break
    const size = Math.max(0, entry.sizeBytes)
    evictBookIds.push(entry.bookId)
    reclaimedBytes += size
    projected = Math.max(0, projected - size)
  }

  // Pass 2: Only if we STILL exceed hard `safeLimit`, evict oldest recent unprotected entries
  if (projected > safeLimit) {
    for (const entry of recentCandidates) {
      if (projected <= safeLimit) break
      const size = Math.max(0, entry.sizeBytes)
      evictBookIds.push(entry.bookId)
      reclaimedBytes += size
      projected = Math.max(0, projected - size)
    }
  }

  return {
    evictBookIds,
    reclaimedBytes,
    cacheUsedBytes: usage.cacheUsedBytes,
    offlineUsedBytes: usage.offlineUsedBytes,
    projectedCacheBytes: projected,
  }
}

export function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0)
  if (safe < 1024) return `${Math.round(safe)} B`
  const kb = safe / 1024
  if (kb < 1024) return `${kb.toFixed(0)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB`
  const gb = mb / 1024
  return `${gb.toFixed(2)} GB`
}
