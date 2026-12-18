import type { WordTiming } from '@/types'

/**
 * Compact tuple transferred over the WebView -> React Native bridge:
 * [text, leftPercent, topPercent, widthPercent, heightPercent]
 */
export type CompactPageToken = [string, number, number, number, number]

export interface ExtractedPdfPage {
  pageNumber: number // 1-indexed
  tokens: CompactPageToken[]
}

export interface PageTokenBox {
  text: string
  norm: string
  leftPercent: number
  topPercent: number
  widthPercent: number
  heightPercent: number
  isEdgeChrome?: boolean
}

export interface PageWordRange {
  pageNumber: number // 1-indexed
  startWordIndex: number // -1 when page has no spoken words (image-only / front-matter / missing audio)
  endWordIndex: number // -1 when page has no spoken words
  isImageOnly: boolean
  isAnchored: boolean
}

export interface WordPosition {
  wordIndex: number
  text: string
  leftPercent: number
  topPercent: number
  widthPercent: number
  heightPercent: number
}

export interface PdfSyncResult {
  pageRanges: PageWordRange[]
  pageWordPositions: Map<number, WordPosition[]>
}

interface AudioToken {
  norm: string
  wordIndex: number
  text: string
}

type PostingList = number | number[]

interface AudioNgramIndex {
  audioTokens: AudioToken[]
  index4: Map<string, PostingList>
  getIndex3: () => Map<string, PostingList>
  getIndex2: () => Map<string, PostingList>
}

export interface PreparedAudioIndex {
  words: WordTiming[]
  audioTokens: AudioToken[]
  /** Compact inverted n-gram index over `audioTokens` (4-gram eager, 3/2-gram lazy) */
  ngramIndex: AudioNgramIndex
  /** wordIndex -> first index in `audioTokens` */
  firstAudioIdxByWord: Int32Array
}

/**
 * Normalizes text for matching by applying NFKD compatibility decomposition
 * (expanding PDF ligatures like ﬁ, ﬂ, ﬀ, ﬃ, ﬄ), stripping diacritics,
 * removing non-alphanumeric characters, and lowercasing.
 */
export function normalizeToken(str: string): string {
  return (str || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/**
 * Strict token matching that prevents short words ("a", "e", "o", "de")
 * from falsely matching inside longer words via .includes().
 */
function isTokenMatch(tokenNorm: string, audioNorm: string): boolean {
  if (!tokenNorm || !audioNorm) return false
  if (tokenNorm === audioNorm) return true

  if (tokenNorm.length >= 5 && audioNorm.length >= 5) {
    const minLen = Math.min(tokenNorm.length, audioNorm.length)
    const maxLen = Math.max(tokenNorm.length, audioNorm.length)
    if (minLen / maxLen >= 0.7) {
      return tokenNorm.includes(audioNorm) || audioNorm.includes(tokenNorm)
    }
  }

  return false
}

function addPosting(map: Map<string, PostingList>, key: string, pos: number): void {
  const existing = map.get(key)
  if (existing === undefined) {
    map.set(key, pos)
  } else if (typeof existing === 'number') {
    map.set(key, [existing, pos])
  } else {
    existing.push(pos)
  }
}

function lowerBound(arr: number[], target: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (arr[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

function createAudioNgramIndex(audioTokens: AudioToken[]): AudioNgramIndex {
  const index4 = new Map<string, PostingList>()
  const len = audioTokens.length

  for (let i = 0; i <= len - 4; i++) {
    const a0 = audioTokens[i].norm
    const a1 = audioTokens[i + 1].norm
    const a2 = audioTokens[i + 2].norm
    const a3 = audioTokens[i + 3].norm
    if (!a0 || !a1 || !a2 || !a3) continue
    addPosting(index4, `${a0}|${a1}|${a2}|${a3}`, i)
  }

  let index3: Map<string, PostingList> | null = null
  let index2: Map<string, PostingList> | null = null

  return {
    audioTokens,
    index4,
    getIndex3: () => {
      if (!index3) {
        index3 = new Map<string, PostingList>()
        for (let i = 0; i <= len - 3; i++) {
          const a0 = audioTokens[i].norm
          const a1 = audioTokens[i + 1].norm
          const a2 = audioTokens[i + 2].norm
          if (!a0 || !a1 || !a2) continue
          addPosting(index3, `${a0}|${a1}|${a2}`, i)
        }
      }
      return index3
    },
    getIndex2: () => {
      if (!index2) {
        index2 = new Map<string, PostingList>()
        for (let i = 0; i <= len - 2; i++) {
          const a0 = audioTokens[i].norm
          const a1 = audioTokens[i + 1].norm
          if (a0.length < 4 || a1.length < 4) continue
          addPosting(index2, `${a0}|${a1}`, i)
        }
      }
      return index2
    },
  }
}

/**
 * Pre-builds audio token list and inverted n-gram index once per book so page anchor
 * searches run in sub-millisecond time even on 900-page books on mobile CPUs.
 */
export function prepareAudioIndex(words: WordTiming[]): PreparedAudioIndex {
  const audioTokens: AudioToken[] = []
  const firstAudioIdxByWord = new Int32Array(words.length).fill(-1)

  for (let i = 0; i < words.length; i++) {
    const parts = words[i].p.split(/\s+/).filter(Boolean)
    for (const part of parts) {
      const norm = normalizeToken(part)
      if (!norm) continue
      const idx = audioTokens.length
      if (firstAudioIdxByWord[i] === -1) {
        firstAudioIdxByWord[i] = idx
      }
      audioTokens.push({ norm, wordIndex: i, text: part })
    }
  }

  // Fill any word indices whose tokens were punctuation-only using nearest valid token
  let lastValid = 0
  for (let i = 0; i < firstAudioIdxByWord.length; i++) {
    if (firstAudioIdxByWord[i] >= 0) {
      lastValid = firstAudioIdxByWord[i]
    } else {
      firstAudioIdxByWord[i] = lastValid
    }
  }

  const ngramIndex = createAudioNgramIndex(audioTokens)
  return { words, audioTokens, ngramIndex, firstAudioIdxByWord }
}

/**
 * Expands compact bridge tuples into normalized PageTokenBox objects.
 */
export function expandCompactTokens(compact: CompactPageToken[]): PageTokenBox[] {
  const boxes: PageTokenBox[] = []
  for (let i = 0; i < compact.length; i++) {
    const entry = compact[i]
    if (!entry || typeof entry[0] !== 'string') continue
    const text = entry[0].trim()
    if (!text) continue
    const norm = normalizeToken(text)
    if (!norm) continue
    boxes.push({
      text,
      norm,
      leftPercent: clampPercent(entry[1]),
      topPercent: clampPercent(entry[2]),
      widthPercent: Math.max(0.6, clampPercent(entry[3])),
      heightPercent: Math.max(0.8, clampPercent(entry[4])),
    })
  }
  return boxes
}

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Math.max(0, Math.min(100, val))
}

function sortSingleColumn(tokens: PageTokenBox[]): PageTokenBox[] {
  return [...tokens].sort((a, b) => {
    if (Math.abs(a.topPercent - b.topPercent) <= 1.2) {
      return a.leftPercent - b.leftPercent
    }
    return a.topPercent - b.topPercent
  })
}

interface VisualLine {
  top: number
  tokens: PageTokenBox[]
}

function groupIntoVisualLines(tokens: PageTokenBox[]): VisualLine[] {
  const byTop = [...tokens].sort(
    (a, b) => a.topPercent - b.topPercent || a.leftPercent - b.leftPercent
  )
  const lines: VisualLine[] = []
  for (const token of byTop) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(token.topPercent - last.top) <= 1.2) {
      last.tokens.push(token)
    } else {
      lines.push({ top: token.topPercent, tokens: [token] })
    }
  }
  return lines
}

function detectTwoColumnLayout(
  tokens: PageTokenBox[],
  lines: VisualLine[]
): { splitX: number; overlapStart: number; overlapEnd: number } | null {
  if (tokens.length < 8 || lines.length < 2) return null

  const candidates = [50, 49, 51, 48, 52]
  let best: {
    splitX: number
    overlapStart: number
    overlapEnd: number
    bodyCrossingCount: number
    totalCrossingCount: number
  } | null = null

  for (const splitX of candidates) {
    const gutterLeft = splitX - 1.25
    const gutterRight = splitX + 1.25

    const cleanLeft: PageTokenBox[] = []
    const cleanRight: PageTokenBox[] = []
    let totalCrossingCount = 0

    for (const line of lines) {
      let lineCrosses = false
      for (const t of line.tokens) {
        const right = Math.min(100, t.leftPercent + t.widthPercent)
        if (t.leftPercent < gutterRight && right > gutterLeft) {
          lineCrosses = true
          totalCrossingCount++
        }
      }
      if (lineCrosses) continue

      for (const t of line.tokens) {
        const right = Math.min(100, t.leftPercent + t.widthPercent)
        if (right <= gutterLeft) {
          cleanLeft.push(t)
        } else if (t.leftPercent >= gutterRight) {
          cleanRight.push(t)
        }
      }
    }

    const totalClean = cleanLeft.length + cleanRight.length
    if (cleanLeft.length < 4 || cleanRight.length < 4) continue
    if (totalClean < tokens.length * 0.5) continue
    if (cleanLeft.length < totalClean * 0.12 || cleanRight.length < totalClean * 0.12) continue

    let leftMinTop = Infinity
    let leftMaxTop = -Infinity
    let hasClearLeft = false
    for (const t of cleanLeft) {
      if (t.topPercent < leftMinTop) leftMinTop = t.topPercent
      if (t.topPercent > leftMaxTop) leftMaxTop = t.topPercent
      if (t.leftPercent < 48) hasClearLeft = true
    }

    let rightMinTop = Infinity
    let rightMaxTop = -Infinity
    let rightMinLeft = Infinity
    let rightMaxRight = -Infinity
    let rightNumericCount = 0
    let hasClearRight = false
    for (const t of cleanRight) {
      if (t.topPercent < rightMinTop) rightMinTop = t.topPercent
      if (t.topPercent > rightMaxTop) rightMaxTop = t.topPercent
      if (t.leftPercent < rightMinLeft) rightMinLeft = t.leftPercent
      const right = Math.min(100, t.leftPercent + t.widthPercent)
      if (right > rightMaxRight) rightMaxRight = right
      if (t.leftPercent > 52) hasClearRight = true
      if (/^\d+$/.test(t.norm)) rightNumericCount++
    }

    if (!hasClearLeft || !hasClearRight) continue

    const rightSpan = rightMaxRight - rightMinLeft
    if (rightNumericCount / cleanRight.length > 0.7 && rightSpan < 10 && rightMinLeft > 72) {
      continue
    }
    if (rightSpan < 6 && rightMinLeft > 78) continue

    const overlapStart = Math.max(leftMinTop, rightMinTop)
    const overlapEnd = Math.min(leftMaxTop, rightMaxTop)
    if (overlapEnd - overlapStart < 4) continue

    let leftOverlapLines = 0
    let rightOverlapLines = 0
    let bodyTotalCount = 0
    let bodyCrossingCount = 0
    for (const line of lines) {
      if (line.top < overlapStart - 1.2 || line.top > overlapEnd + 1.2) continue
      let hasLeft = false
      let hasRight = false
      for (const t of line.tokens) {
        bodyTotalCount++
        const right = Math.min(100, t.leftPercent + t.widthPercent)
        if (t.leftPercent < gutterRight && right > gutterLeft) {
          bodyCrossingCount++
        } else if (right <= gutterLeft) {
          hasLeft = true
        } else if (t.leftPercent >= gutterRight) {
          hasRight = true
        }
      }
      if (hasLeft) leftOverlapLines++
      if (hasRight) rightOverlapLines++
    }

    if (leftOverlapLines < 2 || rightOverlapLines < 2) continue
    if (bodyCrossingCount / Math.max(1, bodyTotalCount) > 0.05) continue

    if (
      !best ||
      bodyCrossingCount < best.bodyCrossingCount ||
      (bodyCrossingCount === best.bodyCrossingCount &&
        totalCrossingCount < best.totalCrossingCount)
    ) {
      best = {
        splitX,
        overlapStart,
        overlapEnd,
        bodyCrossingCount,
        totalCrossingCount,
      }
    }
  }

  return best
    ? { splitX: best.splitX, overlapStart: best.overlapStart, overlapEnd: best.overlapEnd }
    : null
}

/**
 * Sorts extracted PDF tokens in natural visual reading order (1-column or 2-column).
 */
export function sortTokensInReadingOrder(tokens: PageTokenBox[]): PageTokenBox[] {
  if (tokens.length < 8) {
    return sortSingleColumn(tokens)
  }

  const lines = groupIntoVisualLines(tokens)
  const layout = detectTwoColumnLayout(tokens, lines)
  if (!layout) {
    return sortSingleColumn(tokens)
  }

  const { splitX, overlapStart, overlapEnd } = layout
  const gutterLeft = splitX - 1.25
  const gutterRight = splitX + 1.25

  let topBandEnd = -Infinity
  let bottomBandStart = Infinity

  for (const line of lines) {
    const lineCrosses = line.tokens.some((t) => {
      const right = Math.min(100, t.leftPercent + t.widthPercent)
      return t.leftPercent < gutterRight && right > gutterLeft
    })
    if (!lineCrosses) continue

    if (line.top < overlapStart && line.top > topBandEnd) {
      topBandEnd = line.top
    } else if (line.top > overlapEnd && line.top < bottomBandStart) {
      bottomBandStart = line.top
    }
  }

  const topTokens: PageTokenBox[] = []
  const bodyLeft: PageTokenBox[] = []
  const bodyRight: PageTokenBox[] = []
  const bottomTokens: PageTokenBox[] = []

  for (const line of lines) {
    if (line.top <= topBandEnd) {
      topTokens.push(...line.tokens)
    } else if (line.top >= bottomBandStart) {
      bottomTokens.push(...line.tokens)
    } else {
      for (const t of line.tokens) {
        const centerX = t.leftPercent + t.widthPercent / 2
        if (centerX < splitX) {
          bodyLeft.push(t)
        } else {
          bodyRight.push(t)
        }
      }
    }
  }

  return [
    ...sortSingleColumn(topTokens),
    ...sortSingleColumn(bodyLeft),
    ...sortSingleColumn(bodyRight),
    ...sortSingleColumn(bottomTokens),
  ]
}

function isLineBreakHyphenPair(curr: PageTokenBox, next: PageTokenBox): boolean {
  if (!curr || !next) return false
  if (!/[\-\u2010\u00AD]$/.test(curr.text) || /[-—–]{2,}$/.test(curr.text)) return false
  if (!curr.norm || !next.norm) return false
  return next.topPercent > curr.topPercent + 0.5
}

/**
 * Detects repetitive running headers/footers (including per-chapter headers repeating on >= 3 pages)
 * and standalone page numbers in the top/bottom bands so they cannot hijack page anchoring.
 */
function detectRunningChromeByPage(pageTokensList: PageTokenBox[][]): boolean[][] {
  const numPages = pageTokensList.length
  const chromeMasks: boolean[][] = pageTokensList.map((tokens) =>
    new Array<boolean>(tokens.length).fill(false)
  )

  if (numPages < 6) {
    return chromeMasks
  }

  const signaturePages = new Map<string, Set<number>>()
  const signatureOccurrences = new Map<string, Array<{ pageIdx: number; tokenIndices: number[] }>>()

  for (let p = 0; p < numPages; p++) {
    const tokens = pageTokensList[p]
    if (tokens.length === 0) continue

    const indexed = tokens.map((token, idx) => ({ token, idx }))
    indexed.sort(
      (a, b) => a.token.topPercent - b.token.topPercent || a.token.leftPercent - b.token.leftPercent
    )

    // Slightly wider vertical tolerance (1.6%) to keep small-caps header letters on one line
    const lines: Array<{ top: number; items: Array<{ token: PageTokenBox; idx: number }> }> = []
    for (const entry of indexed) {
      const last = lines[lines.length - 1]
      if (last && Math.abs(entry.token.topPercent - last.top) <= 1.6) {
        last.items.push(entry)
      } else {
        lines.push({ top: entry.token.topPercent, items: [entry] })
      }
    }

    const candidates: Array<{
      band: 'top' | 'bottom'
      items: Array<{ token: PageTokenBox; idx: number }>
    }> = []

    const topCount = Math.min(2, lines.length)
    for (let i = 0; i < topCount; i++) {
      if (lines[i].top <= 14) {
        candidates.push({ band: 'top', items: lines[i].items })
      }
    }

    const bottomStart = Math.max(topCount, lines.length - 2)
    for (let i = bottomStart; i < lines.length; i++) {
      if (lines[i].top >= 86) {
        candidates.push({ band: 'bottom', items: lines[i].items })
      }
    }

    for (const { band, items } of candidates) {
      const sortedItems = [...items].sort((a, b) => a.token.leftPercent - b.token.leftPercent)
      const tokenIndices = sortedItems.map((x) => x.idx)
      const nonDigitNorms = sortedItems
        .map((x) => x.token.norm)
        .filter((n) => n && !/^\d+$/.test(n))

      // Standalone page numbers in top/bottom margin
      if (nonDigitNorms.length === 0) {
        if (sortedItems.length <= 3) {
          for (const idx of tokenIndices) {
            chromeMasks[p][idx] = true
          }
        }
        continue
      }

      if (nonDigitNorms.length > 14) continue

      // Strip leading/trailing Roman numeral page numbers for header signature grouping
      let sigNorms = nonDigitNorms
      if (sigNorms.length >= 2 && /^[ivxlcdm]+$/.test(sigNorms[0])) {
        sigNorms = sigNorms.slice(1)
      }
      if (sigNorms.length >= 2 && /^[ivxlcdm]+$/.test(sigNorms[sigNorms.length - 1])) {
        sigNorms = sigNorms.slice(0, -1)
      }
      if (sigNorms.length === 0) continue

      const key = `${band}:${sigNorms.join('|')}`
      let pages = signaturePages.get(key)
      if (!pages) {
        pages = new Set<number>()
        signaturePages.set(key, pages)
      }
      pages.add(p)

      let occs = signatureOccurrences.get(key)
      if (!occs) {
        occs = []
        signatureOccurrences.set(key, occs)
      }
      occs.push({ pageIdx: p, tokenIndices })
    }
  }

  for (const [key, pages] of signaturePages.entries()) {
    if (pages.size < 3) continue
    const occs = signatureOccurrences.get(key)
    if (!occs) continue
    for (const occ of occs) {
      for (const idx of occ.tokenIndices) {
        chromeMasks[occ.pageIdx][idx] = true
      }
    }
  }

  return chromeMasks
}

interface CollapsedToken {
  norm: string
  origStart: number
  origEnd: number
  isChrome: boolean
}

interface AnchorCluster {
  nGram: number
  matchedBodyTokens: number
  totalWeight: number
  bestGlobalFreq: number
  minBIdx: number
  maxBIdx: number
  minAudioIdx: number
  maxAudioIdx: number
  medianDelta: number
}

interface PageAnchorCandidate {
  anchorAudioIdx: number
  endAudioIdx: number
  cluster: AnchorCluster
  bodyLen: number
}

interface Vote {
  bIdx: number
  audioIdx: number
  delta: number
  weight: number
  globalFreq: number
}

function buildCollapsedSequence(
  pageTokens: PageTokenBox[],
  chromeMask: boolean[]
): CollapsedToken[] {
  const collapsed: CollapsedToken[] = []
  for (let i = 0; i < pageTokens.length; i++) {
    const curr = pageTokens[i]
    const next = pageTokens[i + 1]
    const currChrome = chromeMask[i] ?? false
    const nextChrome = chromeMask[i + 1] ?? false
    if (next && currChrome === nextChrome && isLineBreakHyphenPair(curr, next)) {
      const joinedNorm = normalizeToken(curr.text.slice(0, -1) + next.text)
      if (joinedNorm) {
        collapsed.push({
          norm: joinedNorm,
          origStart: i,
          origEnd: i + 1,
          isChrome: currChrome,
        })
        i++
        continue
      }
    }
    collapsed.push({
      norm: curr.norm,
      origStart: i,
      origEnd: i,
      isChrome: currChrome,
    })
  }
  return collapsed
}

function buildRawSequence(pageTokens: PageTokenBox[], chromeMask: boolean[]): CollapsedToken[] {
  return pageTokens.map((t, i) => ({
    norm: t.norm,
    origStart: i,
    origEnd: i,
    isChrome: chromeMask[i] ?? false,
  }))
}

function summarizeClusterVotes(
  votes: Vote[],
  nGram: number,
  prevEndAudioIdx: number
): AnchorCluster {
  const deltas = votes.map((v) => v.delta).sort((a, b) => a - b)
  const medianDelta = deltas[deltas.length >> 1]

  const byBIdx = new Map<number, Vote>()
  for (const v of votes) {
    const existing = byBIdx.get(v.bIdx)
    if (
      !existing ||
      v.weight > existing.weight ||
      (v.weight === existing.weight &&
        Math.abs(v.delta - medianDelta) < Math.abs(existing.delta - medianDelta))
    ) {
      byBIdx.set(v.bIdx, v)
    }
  }

  let uniqueVotes = Array.from(byBIdx.values()).sort((a, b) => a.bIdx - b.bIdx)

  // Trim discontinuous stray edge votes without cutting off smooth delta drift
  if (uniqueVotes.length >= 6) {
    let startTrim = 0
    const maxLeadTrim = Math.min(3, uniqueVotes.length - 4)
    for (let k = maxLeadTrim; k >= 1; k--) {
      const deltaGap = Math.abs(uniqueVotes[k].delta - uniqueVotes[k - 1].delta)
      const posGap = uniqueVotes[k].bIdx - uniqueVotes[k - 1].bIdx
      const audioGap = uniqueVotes[k].audioIdx - uniqueVotes[k - 1].audioIdx
      if (deltaGap >= 10 || (k === 1 && posGap > 60 && audioGap > 60)) {
        startTrim = k
        break
      }
    }

    let endTrim = uniqueVotes.length
    const maxTrailTrim = Math.min(3, endTrim - startTrim - 4)
    for (let k = 1; k <= maxTrailTrim; k++) {
      const idx = endTrim - k
      const deltaGap = Math.abs(uniqueVotes[idx].delta - uniqueVotes[idx - 1].delta)
      const posGap = uniqueVotes[idx].bIdx - uniqueVotes[idx - 1].bIdx
      const audioGap = uniqueVotes[idx].audioIdx - uniqueVotes[idx - 1].audioIdx
      if (deltaGap >= 10 || (k === 1 && posGap > 60 && audioGap > 60)) {
        endTrim = idx
        break
      }
    }

    if (startTrim > 0 || endTrim < uniqueVotes.length) {
      uniqueVotes = uniqueVotes.slice(startTrim, endTrim)
    }
  }

  // Trim leading overlap into the previous page when the cluster body lies cleanly after it
  if (prevEndAudioIdx >= 0 && uniqueVotes.length >= 4 && uniqueVotes[0].audioIdx <= prevEndAudioIdx) {
    let firstAfterPrev = 0
    while (
      firstAfterPrev < uniqueVotes.length &&
      uniqueVotes[firstAfterPrev].audioIdx <= prevEndAudioIdx
    ) {
      firstAfterPrev++
    }
    if (
      firstAfterPrev > 0 &&
      uniqueVotes.length - firstAfterPrev >= Math.max(3, Math.ceil(uniqueVotes.length * 0.7))
    ) {
      uniqueVotes = uniqueVotes.slice(firstAfterPrev)
    }
  }

  let matchedBodyTokens = 0
  let coveredEnd = -1
  let totalWeight = 0
  let bestGlobalFreq = Infinity
  let minAudioIdx = Infinity
  let maxAudioIdx = -1

  for (const v of uniqueVotes) {
    const start = v.bIdx
    const end = v.bIdx + nGram - 1
    if (start > coveredEnd) {
      matchedBodyTokens += nGram
    } else if (end > coveredEnd) {
      matchedBodyTokens += end - coveredEnd
    }
    if (end > coveredEnd) coveredEnd = end

    totalWeight += v.weight
    if (v.globalFreq < bestGlobalFreq) bestGlobalFreq = v.globalFreq
    if (v.audioIdx < minAudioIdx) minAudioIdx = v.audioIdx
    const audioEnd = v.audioIdx + nGram - 1
    if (audioEnd > maxAudioIdx) maxAudioIdx = audioEnd
  }

  const trimmedDeltas = uniqueVotes.map((v) => v.delta).sort((a, b) => a - b)
  const finalMedianDelta = trimmedDeltas[trimmedDeltas.length >> 1]

  return {
    nGram,
    matchedBodyTokens,
    totalWeight,
    bestGlobalFreq,
    minBIdx: uniqueVotes[0].bIdx,
    maxBIdx: uniqueVotes[uniqueVotes.length - 1].bIdx,
    minAudioIdx,
    maxAudioIdx,
    medianDelta: finalMedianDelta,
  }
}

function clusterVotesByDelta(
  votes: Vote[],
  nGram: number,
  bodyLen: number,
  prevEndAudioIdx: number
): AnchorCluster[] {
  if (votes.length === 0) return []

  const sorted = [...votes].sort((a, b) => a.delta - b.delta || a.bIdx - b.bIdx)
  const gapThreshold = 20
  const maxSpan = Math.max(44, Math.min(84, Math.round(bodyLen * 0.14)))

  const components: Vote[][] = []
  let current: Vote[] = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].delta - sorted[i - 1].delta <= gapThreshold) {
      current.push(sorted[i])
    } else {
      components.push(current)
      current = [sorted[i]]
    }
  }
  components.push(current)

  const clusters: AnchorCluster[] = []
  for (const comp of components) {
    const span = comp[comp.length - 1].delta - comp[0].delta
    if (span <= maxSpan) {
      clusters.push(summarizeClusterVotes(comp, nGram, prevEndAudioIdx))
    } else {
      let bestStart = 0
      let bestEnd = 0
      let bestScore = -1
      let right = 0
      let winWeight = 0
      for (let left = 0; left < comp.length; left++) {
        while (right < comp.length && comp[right].delta - comp[left].delta <= maxSpan) {
          winWeight += comp[right].weight
          right++
        }
        if (winWeight > bestScore) {
          bestScore = winWeight
          bestStart = left
          bestEnd = right
        }
        winWeight -= comp[left].weight
      }
      if (bestEnd > bestStart) {
        clusters.push(summarizeClusterVotes(comp.slice(bestStart, bestEnd), nGram, prevEndAudioIdx))
      }
    }
  }

  return clusters
}

function collectClustersForNgram(
  bodySeq: CollapsedToken[],
  ngramIndex: AudioNgramIndex,
  nGram: 4 | 3 | 2,
  minAudioIdx: number,
  maxAudioIdx: number,
  prevEndAudioIdx: number
): AnchorCluster[] {
  const bodyLen = bodySeq.length
  if (bodyLen < nGram || minAudioIdx > maxAudioIdx) return []

  const map =
    nGram === 4
      ? ngramIndex.index4
      : nGram === 3
        ? ngramIndex.getIndex3()
        : ngramIndex.getIndex2()
  const maxGlobalFreq = nGram === 4 ? 20 : nGram === 3 ? 12 : 4
  const maxWindowHits = nGram === 4 ? 4 : nGram === 3 ? 3 : 1
  const maxHitStart = maxAudioIdx - (nGram - 1)
  if (maxHitStart < minAudioIdx) return []

  const votes: Vote[] = []

  for (let bIdx = 0; bIdx <= bodyLen - nGram; bIdx++) {
    let key: string
    if (nGram === 4) {
      const t0 = bodySeq[bIdx].norm
      const t1 = bodySeq[bIdx + 1].norm
      const t2 = bodySeq[bIdx + 2].norm
      const t3 = bodySeq[bIdx + 3].norm
      if (!t0 || !t1 || !t2 || !t3) continue
      key = `${t0}|${t1}|${t2}|${t3}`
    } else if (nGram === 3) {
      const t0 = bodySeq[bIdx].norm
      const t1 = bodySeq[bIdx + 1].norm
      const t2 = bodySeq[bIdx + 2].norm
      if (!t0 || !t1 || !t2) continue
      key = `${t0}|${t1}|${t2}`
    } else {
      const t0 = bodySeq[bIdx].norm
      const t1 = bodySeq[bIdx + 1].norm
      if (t0.length < 4 || t1.length < 4) continue
      key = `${t0}|${t1}`
    }

    const posting = map.get(key)
    if (posting === undefined) continue

    if (typeof posting === 'number') {
      if (posting < minAudioIdx || posting > maxHitStart) continue
      const weight = nGram === 4 ? 4.0 : nGram === 3 ? 2.2 : 1.5
      votes.push({
        bIdx,
        audioIdx: posting,
        delta: posting - bIdx,
        weight,
        globalFreq: 1,
      })
    } else {
      const globalFreq = posting.length
      if (globalFreq > maxGlobalFreq) continue
      const lo = lowerBound(posting, minAudioIdx)
      if (lo >= globalFreq || posting[lo] > maxHitStart) continue
      const hi = lowerBound(posting, maxHitStart + 1)
      const windowHits = hi - lo
      if (windowHits <= 0 || windowHits > maxWindowHits) continue

      const weight =
        nGram === 4
          ? globalFreq <= 3
            ? 2.5
            : windowHits === 1
              ? 1.5
              : 0.8
          : nGram === 3
            ? globalFreq <= 3
              ? 1.4
              : 0.8
            : 0.9

      for (let k = lo; k < hi; k++) {
        const audioIdx = posting[k]
        votes.push({
          bIdx,
          audioIdx,
          delta: audioIdx - bIdx,
          weight,
          globalFreq,
        })
      }
    }
  }

  return clusterVotesByDelta(votes, nGram, bodyLen, prevEndAudioIdx)
}

function isClusterValid(
  cluster: AnchorCluster,
  bodyLen: number,
  distanceFromExpected: number
): boolean {
  const { nGram, matchedBodyTokens, totalWeight, bestGlobalFreq } = cluster

  if (nGram === 4) {
    if (distanceFromExpected <= 1500) {
      const minTokens = Math.min(10, Math.max(4, Math.ceil(bodyLen * 0.05)))
      return matchedBodyTokens >= minTokens
    }
    if (distanceFromExpected <= 6000) {
      const minTokens = Math.min(18, Math.max(6, Math.ceil(bodyLen * 0.12)))
      return matchedBodyTokens >= minTokens && totalWeight >= 8
    }
    const minTokens = Math.min(30, Math.max(10, Math.ceil(bodyLen * 0.25)))
    return matchedBodyTokens >= minTokens && totalWeight >= 16
  }

  if (nGram === 3) {
    if (distanceFromExpected > 4500) return false
    const minTokens = Math.min(9, Math.max(3, Math.ceil(bodyLen * 0.2)))
    if (distanceFromExpected <= 1500) {
      return matchedBodyTokens >= minTokens && (bestGlobalFreq <= 3 || matchedBodyTokens >= 6)
    }
    return matchedBodyTokens >= Math.max(minTokens, 9) && totalWeight >= 8
  }

  // nGram === 2: only for short pages near expected position
  if (bodyLen > 30 || distanceFromExpected > 1200) return false
  const minTokens = Math.min(4, Math.max(2, Math.ceil(bodyLen * 0.3)))
  return matchedBodyTokens >= minTokens && bestGlobalFreq <= 3
}

function scoreCluster(cluster: AnchorCluster, distanceFromExpected: number): number {
  const nGramBonus = cluster.nGram === 4 ? 1.0 : cluster.nGram === 3 ? 0.65 : 0.4
  return (
    ((cluster.totalWeight + cluster.matchedBodyTokens * 1.5) * nGramBonus) /
    (1 + distanceFromExpected / 1200)
  )
}

function findAnchorCandidateInSequence(
  seq: CollapsedToken[],
  ngramIndex: AudioNgramIndex,
  minAudioIdx: number,
  maxAudioIdx: number,
  expectedNextAudioIdx: number,
  prevEndAudioIdx: number,
  unanchoredStreak: number
): PageAnchorCandidate | null {
  const bodySeq = seq.filter((t) => !t.isChrome && t.norm.length > 0)
  const bodyLen = bodySeq.length
  if (bodyLen < 2 || minAudioIdx > maxAudioIdx) return null

  const leadingChromeCount = seq.findIndex((t) => !t.isChrome)
  const safeLeadingChrome = leadingChromeCount >= 0 ? leadingChromeCount : 0

  // Pass A: 4-grams
  let allClusters = collectClustersForNgram(
    bodySeq,
    ngramIndex,
    4,
    minAudioIdx,
    maxAudioIdx,
    prevEndAudioIdx
  )

  const pickBest = (clusters: AnchorCluster[]): { best: AnchorCluster; score: number } | null => {
    let best: AnchorCluster | null = null
    let bestScore = -1
    for (const c of clusters) {
      const approxStart = Math.max(minAudioIdx, c.minAudioIdx - Math.min(c.minBIdx, 15))
      const forwardDist = Math.max(0, approxStart - expectedNextAudioIdx)
      if (!isClusterValid(c, bodyLen, forwardDist)) continue
      const effectiveDist =
        approxStart >= expectedNextAudioIdx
          ? approxStart - expectedNextAudioIdx
          : (expectedNextAudioIdx - approxStart) * 4
      const s = scoreCluster(c, effectiveDist)
      if (s > bestScore) {
        bestScore = s
        best = c
      }
    }
    return best ? { best, score: bestScore } : null
  }

  let picked = pickBest(allClusters)

  // Pass B: 3-gram fallback if 4-grams did not yield a valid cluster
  if (!picked) {
    const clusters3 = collectClustersForNgram(
      bodySeq,
      ngramIndex,
      3,
      minAudioIdx,
      Math.min(maxAudioIdx, expectedNextAudioIdx + 4500 + bodyLen),
      prevEndAudioIdx
    )
    picked = pickBest(clusters3)
    if (picked) {
      allClusters = clusters3
    }
  }

  // Pass C: Distinctive 2-gram fallback for short pages near expected position
  if (!picked && bodyLen <= 30) {
    const clusters2 = collectClustersForNgram(
      bodySeq,
      ngramIndex,
      2,
      minAudioIdx,
      Math.min(maxAudioIdx, expectedNextAudioIdx + 1200 + bodyLen),
      prevEndAudioIdx
    )
    picked = pickBest(clusters2)
    if (picked) {
      allClusters = clusters2
    }
  }

  if (!picked) return null

  const best = picked.best

  // Detect leading reordered block (e.g., top-of-page diagram/table read at end of page in audio)
  let reorderedLeadingTokens = 0
  for (const other of allClusters) {
    if (other === best) continue
    if (
      other.matchedBodyTokens >= 4 &&
      other.minAudioIdx > best.maxAudioIdx &&
      other.maxBIdx < best.minBIdx
    ) {
      reorderedLeadingTokens += other.matchedBodyTokens
    }
  }

  const unclaimedLeading = Math.max(0, best.minBIdx - reorderedLeadingTokens)
  const maxBackProject = Math.min(unclaimedLeading, unanchoredStreak === 0 ? 15 : 10)
  const rawProjectedStart = Math.max(minAudioIdx, best.minAudioIdx - maxBackProject)

  let anchorAudioIdx: number
  if (prevEndAudioIdx >= 0 && best.minAudioIdx >= prevEndAudioIdx) {
    const afterPrev = Math.max(minAudioIdx, prevEndAudioIdx + 1)
    const gapToCluster = best.minAudioIdx - afterPrev
    if (
      unanchoredStreak === 0 &&
      gapToCluster >= 0 &&
      gapToCluster <= safeLeadingChrome + Math.min(unclaimedLeading, 40) + 10
    ) {
      anchorAudioIdx = afterPrev
    } else {
      anchorAudioIdx = Math.min(best.minAudioIdx, Math.max(afterPrev, rawProjectedStart))
    }
  } else {
    anchorAudioIdx = Math.max(minAudioIdx, rawProjectedStart)
  }

  // Include valid reordered page blocks spoken immediately before main body (e.g., bottom CIP box read first)
  for (const other of allClusters) {
    if (other === best) continue
    if (
      other.matchedBodyTokens >= 10 &&
      other.minAudioIdx >= minAudioIdx &&
      (prevEndAudioIdx < 0 || other.minAudioIdx > prevEndAudioIdx) &&
      other.maxAudioIdx < anchorAudioIdx &&
      anchorAudioIdx - other.maxAudioIdx <= 40 &&
      other.minBIdx >= best.maxBIdx - 30
    ) {
      anchorAudioIdx = other.minAudioIdx
    }
  }

  anchorAudioIdx = Math.max(
    minAudioIdx,
    Math.min(ngramIndex.audioTokens.length - 1, anchorAudioIdx)
  )

  // Compute robust endAudioIdx, extending only for a genuine leading reordered block
  let endAudioIdx = best.maxAudioIdx
  if (best.minBIdx >= 8) {
    for (const other of allClusters) {
      if (other === best) continue
      if (
        other.matchedBodyTokens >= 10 &&
        other.minBIdx < best.minBIdx &&
        other.maxBIdx <= best.minBIdx + 10 &&
        other.minAudioIdx > best.maxAudioIdx &&
        other.minAudioIdx - best.maxAudioIdx <= 25 &&
        other.maxAudioIdx - other.minAudioIdx <= best.minBIdx + 25
      ) {
        if (other.maxAudioIdx > endAudioIdx) {
          endAudioIdx = other.maxAudioIdx
        }
      }
    }
  }
  endAudioIdx = Math.max(
    anchorAudioIdx,
    Math.min(ngramIndex.audioTokens.length - 1, endAudioIdx)
  )

  return {
    anchorAudioIdx,
    endAudioIdx,
    cluster: best,
    bodyLen,
  }
}

function findPageAnchorCandidate(
  collapsedSeq: CollapsedToken[],
  rawSeq: CollapsedToken[],
  ngramIndex: AudioNgramIndex,
  minAudioIdx: number,
  maxAudioIdx: number,
  expectedNextAudioIdx: number,
  prevEndAudioIdx: number,
  unanchoredStreak: number
): PageAnchorCandidate | null {
  const collapsedCand = findAnchorCandidateInSequence(
    collapsedSeq,
    ngramIndex,
    minAudioIdx,
    maxAudioIdx,
    expectedNextAudioIdx,
    prevEndAudioIdx,
    unanchoredStreak
  )

  if (collapsedSeq.length === rawSeq.length) {
    return collapsedCand
  }

  const rawCand = findAnchorCandidateInSequence(
    rawSeq,
    ngramIndex,
    minAudioIdx,
    maxAudioIdx,
    expectedNextAudioIdx,
    prevEndAudioIdx,
    unanchoredStreak
  )

  if (!collapsedCand) return rawCand
  if (!rawCand) return collapsedCand

  const collapsedDist =
    collapsedCand.anchorAudioIdx >= expectedNextAudioIdx
      ? collapsedCand.anchorAudioIdx - expectedNextAudioIdx
      : (expectedNextAudioIdx - collapsedCand.anchorAudioIdx) * 4
  const rawDist =
    rawCand.anchorAudioIdx >= expectedNextAudioIdx
      ? rawCand.anchorAudioIdx - expectedNextAudioIdx
      : (expectedNextAudioIdx - rawCand.anchorAudioIdx) * 4
  return scoreCluster(rawCand.cluster, rawDist) > scoreCluster(collapsedCand.cluster, collapsedDist)
    ? rawCand
    : collapsedCand
}

/**
 * Matches a page's audio token slice to PDF token boxes with local sliding window
 * plus fast 2/3-gram local anchor resync to recover cleanly across reordered blocks,
 * stripped running headers, or partial-page audio.
 */
function matchPageTokensToAudio(
  tokens: PageTokenBox[],
  chromeMask: boolean[],
  words: WordTiming[],
  startWordIndex: number,
  endWordIndex: number
): WordPosition[] {
  const tokenCount = tokens.length
  if (tokenCount === 0 || startWordIndex < 0 || endWordIndex < startWordIndex) {
    return []
  }

  const pageAudio: Array<{ norm: string; wordIndex: number }> = []
  const safeEnd = Math.min(words.length - 1, endWordIndex)
  for (let wIdx = startWordIndex; wIdx <= safeEnd; wIdx++) {
    const parts = words[wIdx].p.split(/\s+/).filter(Boolean)
    for (const part of parts) {
      const norm = normalizeToken(part)
      if (norm) {
        pageAudio.push({ norm, wordIndex: wIdx })
      }
    }
  }
  if (pageAudio.length === 0) return []

  const hyphenJoinNorm = new Array<string | null>(tokenCount).fill(null)
  for (let t = 0; t < tokenCount - 1; t++) {
    if (isLineBreakHyphenPair(tokens[t], tokens[t + 1])) {
      const joined = normalizeToken(tokens[t].text.slice(0, -1) + tokens[t + 1].text)
      if (joined) hyphenJoinNorm[t] = joined
    }
  }

  const page2Gram = new Map<string, number[]>()
  const add2Gram = (k: string, t: number) => {
    let arr = page2Gram.get(k)
    if (!arr) {
      arr = []
      page2Gram.set(k, arr)
    }
    arr.push(t)
  }

  for (let t = 0; t < tokenCount - 1; t++) {
    const n0 = tokens[t].norm
    const n1 = tokens[t + 1].norm
    if (n0 && n1) {
      add2Gram(`${n0}|${n1}`, t)
    }
    const j0 = hyphenJoinNorm[t]
    if (j0 && t + 2 < tokenCount && tokens[t + 2].norm) {
      add2Gram(`${j0}|${tokens[t + 2].norm}`, t)
    }
    if (n0 && t + 1 < tokenCount - 1 && hyphenJoinNorm[t + 1]) {
      add2Gram(`${n0}|${hyphenJoinNorm[t + 1]}`, t)
    }
  }

  const tokenToWordIndex = new Map<number, number>()

  const measureForwardRun = (aIdx: number, tStart: number, maxSteps: number): number => {
    let matched = 0
    let t = tStart
    let a = aIdx
    while (matched < maxSteps && a < pageAudio.length && t < tokenCount) {
      if (tokenToWordIndex.has(t)) break
      const audioNorm = pageAudio[a].norm
      if (tokens[t].norm === audioNorm) {
        matched++
        t += 1
        a += 1
      } else if (
        hyphenJoinNorm[t] === audioNorm &&
        t + 1 < tokenCount &&
        !tokenToWordIndex.has(t + 1)
      ) {
        matched++
        t += 2
        a += 1
      } else {
        break
      }
    }
    return matched
  }

  const tryResync = (aIdx: number, currentCursor: number, allowWide: boolean): number => {
    if (aIdx + 1 >= pageAudio.length) return -1
    const n0 = pageAudio[aIdx].norm
    const n1 = pageAudio[aIdx + 1].norm
    const candidates = page2Gram.get(`${n0}|${n1}`)
    if (!candidates || candidates.length === 0) return -1

    let bestT = -1
    let bestRun = 0
    let bestPenalty = Infinity

    for (const t of candidates) {
      if (tokenToWordIndex.has(t)) continue
      const step0 = tokens[t].norm === n0 ? 1 : hyphenJoinNorm[t] === n0 ? 2 : 0
      if (step0 === 0) continue
      if (step0 === 2 && tokenToWordIndex.has(t + 1)) continue

      const isForward = t >= currentCursor
      const dist = Math.abs(t - currentCursor)
      if (!allowWide && (!isForward || dist > 60)) continue

      const run = measureForwardRun(aIdx, t, 4)
      if (run < 2) continue

      if (!isForward || dist > 60) {
        const isUniqueDistinctive = candidates.length === 1 && n0.length >= 4 && n1.length >= 4
        if (run < 3 && !isUniqueDistinctive) continue
      } else if (run === 2 && candidates.length > 1 && n0.length < 4 && n1.length < 4) {
        continue
      }

      const penalty = dist + (isForward ? 0 : 120)
      if (run > bestRun || (run === bestRun && penalty < bestPenalty)) {
        bestRun = run
        bestPenalty = penalty
        bestT = t
      }
    }

    return bestT
  }

  let tokenCursor = 0

  let initialLocalHit = false
  const probeLimit = Math.min(16, tokenCount)
  for (let a = 0; a < Math.min(4, pageAudio.length) && !initialLocalHit; a++) {
    const an = pageAudio[a].norm
    for (let t = 0; t < probeLimit; t++) {
      if (tokens[t].norm === an || hyphenJoinNorm[t] === an) {
        initialLocalHit = true
        break
      }
    }
  }
  if (!initialLocalHit) {
    for (let a = 0; a < Math.min(8, pageAudio.length - 1); a++) {
      const snapped = tryResync(a, 0, true)
      if (snapped >= 0) {
        tokenCursor = snapped
        break
      }
    }
  }

  let consecutiveMisses = 0

  for (let a = 0; a < pageAudio.length; a++) {
    const { norm: normPart, wordIndex: wIdx } = pageAudio[a]

    let matchedIdx = -1
    let matchedSpan = 1
    const searchStart = Math.max(0, tokenCursor - 2)
    const searchEnd = Math.min(tokenCount, tokenCursor + 16)

    // Pass 1: Exact match (including joined line-break hyphenation pairs)
    for (let t = searchStart; t < searchEnd; t++) {
      if (tokenToWordIndex.has(t)) continue
      if (tokens[t].norm === normPart) {
        matchedIdx = t
        matchedSpan = 1
        break
      }
      if (
        hyphenJoinNorm[t] === normPart &&
        t + 1 < tokenCount &&
        !tokenToWordIndex.has(t + 1)
      ) {
        matchedIdx = t
        matchedSpan = 2
        break
      }
    }

    // Pass 2: Safe partial match for longer words (>= 5 chars)
    if (matchedIdx < 0) {
      for (let t = searchStart; t < searchEnd; t++) {
        if (tokenToWordIndex.has(t)) continue
        const jNorm = hyphenJoinNorm[t]
        if (
          jNorm &&
          t + 1 < tokenCount &&
          !tokenToWordIndex.has(t + 1) &&
          isTokenMatch(jNorm, normPart)
        ) {
          matchedIdx = t
          matchedSpan = 2
          break
        }
        if (isTokenMatch(tokens[t].norm, normPart)) {
          matchedIdx = t
          matchedSpan = 1
          break
        }
      }
    }

    // Pass 3: Local anchor resync on persistent misses
    if (matchedIdx < 0) {
      consecutiveMisses++
      if (consecutiveMisses >= 2) {
        const resyncT = tryResync(a, tokenCursor, true)
        if (resyncT >= 0) {
          matchedIdx = resyncT
          matchedSpan = tokens[resyncT].norm === normPart ? 1 : 2
        }
      }
    }

    if (matchedIdx >= 0) {
      tokenToWordIndex.set(matchedIdx, wIdx)
      if (matchedSpan === 2 && matchedIdx + 1 < tokenCount) {
        tokenToWordIndex.set(matchedIdx + 1, wIdx)
      }
      tokenCursor = matchedIdx + matchedSpan
      consecutiveMisses = 0
    }
  }

  const matchedEntries = Array.from(tokenToWordIndex.entries()).sort((a, b) => a[0] - b[0])
  const positions: WordPosition[] = []

  if (matchedEntries.length === 0) {
    return positions
  }

  let anchorPtr = 0
  for (let t = 0; t < tokenCount; t++) {
    while (anchorPtr < matchedEntries.length && matchedEntries[anchorPtr][0] < t) {
      anchorPtr++
    }

    let resolvedWordIndex: number | null = null
    const directMatch = tokenToWordIndex.get(t)
    if (directMatch !== undefined) {
      resolvedWordIndex = directMatch
    } else {
      const prevAnchor = anchorPtr > 0 ? matchedEntries[anchorPtr - 1] : null
      const nextAnchor = anchorPtr < matchedEntries.length ? matchedEntries[anchorPtr] : null
      const isChrome = chromeMask[t] ?? false

      if (prevAnchor && nextAnchor) {
        if (prevAnchor[1] <= nextAnchor[1]) {
          const tokenGap = nextAnchor[0] - prevAnchor[0]
          const wordGap = nextAnchor[1] - prevAnchor[1]
          if (
            tokenGap <= 8 ||
            (wordGap >= Math.floor(tokenGap * 0.4) && wordGap <= tokenGap * 4)
          ) {
            const ratio = (t - prevAnchor[0]) / Math.max(1, tokenGap)
            resolvedWordIndex = Math.round(prevAnchor[1] + ratio * wordGap)
          }
        } else if (!isChrome) {
          const distPrev = t - prevAnchor[0]
          const distNext = nextAnchor[0] - t
          if (Math.min(distPrev, distNext) <= 2) {
            resolvedWordIndex = distPrev <= distNext ? prevAnchor[1] : nextAnchor[1]
          }
        }
      } else if (prevAnchor) {
        if (!isChrome && t - prevAnchor[0] <= 4) {
          resolvedWordIndex = prevAnchor[1]
        }
      } else if (nextAnchor) {
        if (!isChrome && nextAnchor[0] - t <= 4) {
          resolvedWordIndex = nextAnchor[1]
        }
      }
    }

    if (resolvedWordIndex === null) continue

    const box = tokens[t]
    positions.push({
      wordIndex: resolvedWordIndex,
      text: box.text,
      leftPercent: box.leftPercent,
      topPercent: box.topPercent,
      widthPercent: box.widthPercent,
      heightPercent: box.heightPercent,
    })
  }

  return positions
}

/**
 * Aligns all currently extracted PDF pages against the prepared audio word map.
 * Uses inverted n-gram delta consensus, running header/footer filtering, lookahead guards,
 * strict monotonicity, and bounded tail capping so large books never skip or freeze pages.
 */
export function alignPdfPagesToWords(
  extractedPages: ExtractedPdfPage[],
  prepared: PreparedAudioIndex,
  totalPdfPages: number
): PdfSyncResult {
  const { words, audioTokens, ngramIndex } = prepared
  const pageRanges: PageWordRange[] = []
  const pageWordPositions = new Map<number, WordPosition[]>()

  if (words.length === 0 || extractedPages.length === 0 || totalPdfPages <= 0) {
    return { pageRanges, pageWordPositions }
  }

  const sortedExtracted = [...extractedPages].sort((a, b) => a.pageNumber - b.pageNumber)

  const pageData = sortedExtracted.map((p) => {
    const expanded = expandCompactTokens(p.tokens)
    const sorted = sortTokensInReadingOrder(expanded)
    return {
      pageNumber: p.pageNumber,
      tokens: sorted,
      isImageOnly: sorted.length < 3,
      anchorAudioIdx: -1,
      endAudioIdx: -1,
      anchorWordIndex: -1,
      endMatchedWordIndex: -1,
      hasOwnAnchor: false,
    }
  })

  if (audioTokens.length === 0) {
    for (const entry of pageData) {
      pageRanges.push({
        pageNumber: entry.pageNumber,
        startWordIndex: -1,
        endWordIndex: -1,
        isImageOnly: entry.isImageOnly,
        isAnchored: false,
      })
      pageWordPositions.set(entry.pageNumber, [])
    }
    return { pageRanges, pageWordPositions }
  }

  // Step 1: Detect repetitive running headers/footers and standalone page numbers
  const chromeMasks = detectRunningChromeByPage(pageData.map((p) => p.tokens))
  for (let p = 0; p < pageData.length; p++) {
    const mask = chromeMasks[p]
    const tokens = pageData[p].tokens
    for (let t = 0; t < tokens.length; t++) {
      if (mask[t]) tokens[t].isEdgeChrome = true
    }
  }

  // Step 2: Strictly monotonic multi-anchor discovery in audioTokens space
  const collapsedSeqs = pageData.map((p, idx) => buildCollapsedSequence(p.tokens, chromeMasks[idx]))
  const rawSeqs = pageData.map((p, idx) => buildRawSequence(p.tokens, chromeMasks[idx]))

  let hasAnchoredAny = false
  let lastAnchoredPageNum = -1
  let lastAnchorAudioIdx = -1
  let lastEndAudioIdx = -1
  let expectedNextAudioIdx = 0
  let unanchoredStreak = 0

  for (let i = 0; i < pageData.length; i++) {
    const entry = pageData[i]
    if (entry.tokens.length < 2) {
      continue
    }

    const pageGap = hasAnchoredAny ? Math.max(0, entry.pageNumber - lastAnchoredPageNum - 1) : 0
    const effectiveGap = Math.max(unanchoredStreak, pageGap)

    const minAudioIdx = hasAnchoredAny
      ? Math.max(lastAnchorAudioIdx + 1, lastEndAudioIdx - 25)
      : 0
    const baseWindow = hasAnchoredAny ? 4000 : 8000
    const forwardWindow = Math.min(audioTokens.length, baseWindow + effectiveGap * 1800)
    const maxAudioIdx = Math.min(
      audioTokens.length - 1,
      expectedNextAudioIdx + forwardWindow + entry.tokens.length
    )

    if (minAudioIdx > maxAudioIdx) {
      unanchoredStreak++
      continue
    }

    const candidate = findPageAnchorCandidate(
      collapsedSeqs[i],
      rawSeqs[i],
      ngramIndex,
      minAudioIdx,
      maxAudioIdx,
      expectedNextAudioIdx,
      lastEndAudioIdx,
      effectiveGap
    )

    if (!candidate) {
      unanchoredStreak++
      continue
    }

    // Lookahead guard against false forward jumps (large TOC/cross-reference jumps
    // and shorter weak clusters that would skip over a much stronger subsequent page)
    let rejectedByLookahead = false
    const proposedJump = candidate.anchorAudioIdx - expectedNextAudioIdx
    const candidateCoverage = candidate.cluster.matchedBodyTokens / Math.max(1, candidate.bodyLen)
    const isWeakCandidate =
      candidate.cluster.nGram < 4 ||
      candidate.cluster.matchedBodyTokens < 20 ||
      candidateCoverage < 0.25

    if (proposedJump > 2500 || (isWeakCandidate && proposedJump > 15)) {
      const peekMaxAudio = Math.min(candidate.anchorAudioIdx - 1, expectedNextAudioIdx + 2500)
      if (peekMaxAudio > minAudioIdx) {
        let checkedTextPages = 0
        for (let q = i + 1; q < pageData.length && checkedTextPages < 4; q++) {
          if (pageData[q].pageNumber - entry.pageNumber > 6) break
          if (pageData[q].tokens.length < 10) continue
          checkedTextPages++
          const nextCand = findPageAnchorCandidate(
            collapsedSeqs[q],
            rawSeqs[q],
            ngramIndex,
            minAudioIdx,
            Math.min(audioTokens.length - 1, peekMaxAudio + pageData[q].tokens.length),
            expectedNextAudioIdx,
            lastEndAudioIdx,
            0
          )
          if (nextCand && nextCand.anchorAudioIdx < candidate.anchorAudioIdx) {
            const isMuchStronger =
              nextCand.cluster.matchedBodyTokens >=
              Math.max(15, candidate.cluster.matchedBodyTokens * 2)
            if (proposedJump > 2500 || isMuchStronger) {
              rejectedByLookahead = true
              break
            }
          }
        }
      }
    }

    if (rejectedByLookahead) {
      unanchoredStreak++
      continue
    }

    entry.anchorAudioIdx = candidate.anchorAudioIdx
    entry.endAudioIdx = candidate.endAudioIdx
    entry.anchorWordIndex = audioTokens[candidate.anchorAudioIdx].wordIndex
    entry.endMatchedWordIndex = audioTokens[candidate.endAudioIdx].wordIndex
    entry.hasOwnAnchor = true

    hasAnchoredAny = true
    lastAnchoredPageNum = entry.pageNumber
    lastAnchorAudioIdx = candidate.anchorAudioIdx
    lastEndAudioIdx = candidate.endAudioIdx
    expectedNextAudioIdx = Math.min(audioTokens.length - 1, candidate.endAudioIdx + 1)
    unanchoredStreak = 0
  }

  // Fallback when zero pages anchored (e.g., fully scanned PDF with severe OCR mismatch)
  if (!hasAnchoredAny) {
    const textPages = pageData.filter((p) => !p.isImageOnly)
    const totalTokens = textPages.reduce((sum, p) => sum + p.tokens.length, 0)
    let wordCursor = 0
    for (let i = 0; i < pageData.length; i++) {
      const entry = pageData[i]
      if (entry.isImageOnly || totalTokens === 0) {
        pageRanges.push({
          pageNumber: entry.pageNumber,
          startWordIndex: -1,
          endWordIndex: -1,
          isImageOnly: entry.isImageOnly,
          isAnchored: false,
        })
        pageWordPositions.set(entry.pageNumber, [])
        continue
      }
      const share = Math.max(1, Math.round((entry.tokens.length / totalTokens) * words.length))
      const start = Math.min(words.length - 1, wordCursor)
      const end = Math.min(words.length - 1, start + share - 1)
      wordCursor = end + 1
      const positions = matchPageTokensToAudio(entry.tokens, chromeMasks[i], words, start, end)
      pageRanges.push({
        pageNumber: entry.pageNumber,
        startWordIndex: start,
        endWordIndex: end,
        isImageOnly: false,
        isAnchored: false,
      })
      pageWordPositions.set(entry.pageNumber, positions)
    }
    return { pageRanges, pageWordPositions }
  }

  // Step 3: Enforce strict monotonicity in wordIndex space (guards legacy collapsed multi-word entries)
  let prevAnchorWordIdx = -1
  for (let i = 0; i < pageData.length; i++) {
    if (!pageData[i].hasOwnAnchor) continue
    if (pageData[i].anchorWordIndex <= prevAnchorWordIdx) {
      if (pageData[i].endMatchedWordIndex > prevAnchorWordIdx) {
        pageData[i].anchorWordIndex = prevAnchorWordIdx + 1
      } else {
        pageData[i].hasOwnAnchor = false
        pageData[i].anchorWordIndex = -1
        pageData[i].endMatchedWordIndex = -1
        continue
      }
    }
    prevAnchorWordIdx = pageData[i].anchorWordIndex
  }

  // Step 4: Establish strictly non-overlapping page ranges and match individual word positions
  const hasFullBook = pageData.length >= totalPdfPages

  for (let i = 0; i < pageData.length; i++) {
    const entry = pageData[i]
    const pageNum = entry.pageNumber

    if (entry.isImageOnly || entry.tokens.length === 0 || !entry.hasOwnAnchor) {
      pageRanges.push({
        pageNumber: pageNum,
        startWordIndex: -1,
        endWordIndex: -1,
        isImageOnly: entry.isImageOnly,
        isAnchored: false,
      })
      pageWordPositions.set(pageNum, [])
      continue
    }

    const startWordIndex = entry.anchorWordIndex
    const endMatchedWordIndex = Math.max(startWordIndex, entry.endMatchedWordIndex)
    const reasonableTail = Math.max(150, Math.round(entry.tokens.length * 1.25))

    let nextAnchoredIdx = -1
    for (let j = i + 1; j < pageData.length; j++) {
      if (pageData[j].hasOwnAnchor && pageData[j].anchorWordIndex > startWordIndex) {
        nextAnchoredIdx = j
        break
      }
    }

    let endWordIndex: number
    if (nextAnchoredIdx >= 0) {
      const untilNext = pageData[nextAnchoredIdx].anchorWordIndex - 1
      const isImmediatelyNextPage =
        nextAnchoredIdx === i + 1 && pageData[nextAnchoredIdx].pageNumber === pageNum + 1
      if (isImmediatelyNextPage) {
        // Immediately consecutive anchored page: partition seamlessly with zero gaps
        endWordIndex = untilNext
      } else {
        // Followed by unanchored/missing or not-yet-extracted page(s): cap tail
        const maxReasonableEnd = Math.min(words.length - 1, endMatchedWordIndex + reasonableTail)
        endWordIndex = Math.min(untilNext, maxReasonableEnd)
      }
    } else {
      const remaining = words.length - 1 - endMatchedWordIndex
      if (
        (hasFullBook || pageNum >= totalPdfPages) &&
        remaining <= Math.max(250, entry.tokens.length * 2)
      ) {
        endWordIndex = words.length - 1
      } else {
        endWordIndex = Math.min(words.length - 1, endMatchedWordIndex + reasonableTail)
      }
    }

    endWordIndex = Math.max(startWordIndex, endWordIndex)

    pageRanges.push({
      pageNumber: pageNum,
      startWordIndex,
      endWordIndex,
      isImageOnly: false,
      isAnchored: true,
    })

    const positions = matchPageTokensToAudio(
      entry.tokens,
      chromeMasks[i],
      words,
      startWordIndex,
      endWordIndex
    )
    pageWordPositions.set(pageNum, positions)
  }

  return { pageRanges, pageWordPositions }
}

/**
 * Fast single-page alignment near an approximate wordIndex so the currently visible page
 * gets immediate word-level highlight while the full PDF streams in the background.
 */
export function alignSinglePageNearWord(
  extractedPage: ExtractedPdfPage,
  prepared: PreparedAudioIndex,
  approxWordIndex: number
): { range: PageWordRange; positions: WordPosition[] } | null {
  const { words, audioTokens, ngramIndex, firstAudioIdxByWord } = prepared
  if (words.length === 0 || audioTokens.length === 0) return null

  const expanded = expandCompactTokens(extractedPage.tokens)
  const sorted = sortTokensInReadingOrder(expanded)
  if (sorted.length < 3) {
    return {
      range: {
        pageNumber: extractedPage.pageNumber,
        startWordIndex: -1,
        endWordIndex: -1,
        isImageOnly: true,
        isAnchored: false,
      },
      positions: [],
    }
  }

  const chromeMask = new Array<boolean>(sorted.length).fill(false)
  const collapsedSeq = buildCollapsedSequence(sorted, chromeMask)
  const rawSeq = buildRawSequence(sorted, chromeMask)

  const clampedWord = Math.max(0, Math.min(words.length - 1, approxWordIndex))
  const centerAudioIdx = firstAudioIdxByWord[clampedWord] ?? 0
  const localMin = Math.max(0, centerAudioIdx - 4000)
  const localMax = Math.min(audioTokens.length - 1, centerAudioIdx + 4000 + sorted.length)

  let candidate = findPageAnchorCandidate(
    collapsedSeq,
    rawSeq,
    ngramIndex,
    localMin,
    localMax,
    centerAudioIdx,
    -1,
    0
  )

  // If the visible page isn't near approxWordIndex (e.g. user jumped far ahead),
  // run a full-book 4-gram consensus pass requiring high cluster confidence.
  if (!candidate && (localMin > 0 || localMax < audioTokens.length - 1)) {
    const fullCand = findPageAnchorCandidate(
      collapsedSeq,
      rawSeq,
      ngramIndex,
      0,
      audioTokens.length - 1,
      centerAudioIdx,
      -1,
      2
    )
    if (
      fullCand &&
      fullCand.cluster.nGram === 4 &&
      fullCand.cluster.matchedBodyTokens >= Math.min(20, Math.max(8, Math.ceil(fullCand.bodyLen * 0.2)))
    ) {
      candidate = fullCand
    }
  }

  if (!candidate) return null

  const startWordIndex = audioTokens[candidate.anchorAudioIdx].wordIndex
  const matchedEndWord = audioTokens[candidate.endAudioIdx].wordIndex
  const reasonableTail = Math.max(40, Math.round(sorted.length * 0.35))
  const endWordIndex = Math.max(
    startWordIndex,
    Math.min(words.length - 1, matchedEndWord + reasonableTail)
  )

  const positions = matchPageTokensToAudio(sorted, chromeMask, words, startWordIndex, endWordIndex)

  return {
    range: {
      pageNumber: extractedPage.pageNumber,
      startWordIndex,
      endWordIndex,
      isImageOnly: false,
      isAnchored: true,
    },
    positions,
  }
}

/**
 * Deterministically resolves which 1-indexed PDF page owns `wordIndex`.
 * Never falls back to text-mode `wordsPerPage`.
 */
export function resolvePdfPageForWord(
  pageRanges: PageWordRange[],
  wordIndex: number,
  totalPdfPages: number,
  totalWords: number
): number {
  const safeTotal = Math.max(1, totalPdfPages)
  const validRanges = pageRanges.filter(
    (r) => r.startWordIndex >= 0 && r.endWordIndex >= r.startWordIndex
  )

  if (validRanges.length === 0) {
    if (totalWords <= 0) return 1
    return Math.max(1, Math.min(safeTotal, Math.floor((wordIndex / totalWords) * safeTotal) + 1))
  }

  // Binary search over strictly monotonic validRanges
  let lo = 0
  let hi = validRanges.length - 1

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const r = validRanges[mid]
    if (wordIndex >= r.startWordIndex && wordIndex <= r.endWordIndex) {
      return r.pageNumber
    }
    if (wordIndex < r.startWordIndex) {
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }

  // Before first anchored spoken word (e.g. cover/front-matter skipped by audio)
  if (hi < 0) {
    return validRanges[0].pageNumber
  }

  // In a small gap between validRanges[hi] and validRanges[lo]: stay on validRanges[hi]
  // until the first word of validRanges[lo] actually begins.
  if (lo < validRanges.length) {
    return validRanges[hi].pageNumber
  }

  // Past the last indexed range so far (e.g. while background indexing is still streaming)
  const lastRange = validRanges[validRanges.length - 1]
  if (lastRange.pageNumber >= safeTotal) {
    return lastRange.pageNumber
  }
  const remainingWords = Math.max(1, totalWords - lastRange.endWordIndex)
  const remainingPages = Math.max(1, safeTotal - lastRange.pageNumber)
  const offsetPages = Math.floor(
    ((wordIndex - lastRange.endWordIndex) / remainingWords) * remainingPages
  )
  return Math.max(
    lastRange.pageNumber,
    Math.min(safeTotal, lastRange.pageNumber + Math.max(1, offsetPages))
  )
}

/**
 * Returns the starting wordIndex for a manual page jump in PDF sheet mode,
 * or -1 if the target page is confirmed image-only / has no spoken words.
 */
export function getPageStartWordIndex(
  pageRanges: PageWordRange[],
  pageNumber: number,
  totalPdfPages: number,
  totalWords: number
): number {
  const exact = pageRanges.find((r) => r.pageNumber === pageNumber)
  if (exact) {
    return exact.startWordIndex // -1 for image-only or front-matter without narration
  }
  if (totalWords <= 0) return -1
  return Math.max(
    0,
    Math.min(
      totalWords - 1,
      Math.floor(((pageNumber - 1) / Math.max(1, totalPdfPages)) * totalWords)
    )
  )
}
