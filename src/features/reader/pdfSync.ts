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
  startWordIndex: number // -1 when page has no spoken words (image-only / front-matter)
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

export interface PreparedAudioIndex {
  words: WordTiming[]
  audioTokens: AudioToken[]
  /** Normalized token -> sorted list of indices in `audioTokens` */
  indexByNorm: Map<string, number[]>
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

/**
 * Pre-builds audio token list and inverted index once per book so page anchor
 * searches run in sub-millisecond time even on 500-page books on mobile CPUs.
 */
export function prepareAudioIndex(words: WordTiming[]): PreparedAudioIndex {
  const audioTokens: AudioToken[] = []
  const indexByNorm = new Map<string, number[]>()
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
      const bucket = indexByNorm.get(norm)
      if (bucket) {
        bucket.push(idx)
      } else {
        indexByNorm.set(norm, [idx])
      }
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

  return { words, audioTokens, indexByNorm, firstAudioIdxByWord }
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

/**
 * Flags running headers, running footers, and isolated page numbers in the top/bottom
 * edge bands (< 8.5% or > 91.5%) so they do not pull page anchors backwards into the
 * previous page when those headers are not spoken in the audiobook.
 */
function markRunningHeadersAndFooters(pages: { pageNumber: number; tokens: PageTokenBox[] }[]) {
  const topLineSignatures = new Map<string, number>()
  const bottomLineSignatures = new Map<string, number>()

  const getEdgeLineSig = (lineTokens: PageTokenBox[]): string =>
    lineTokens
      .filter((t) => !/^\d+$/.test(t.norm))
      .map((t) => t.norm)
      .join(' ')
      .trim()

  const pageLines = pages.map((p) => groupIntoVisualLines(p.tokens))

  if (pages.length >= 4) {
    for (let i = 0; i < pages.length; i++) {
      const lines = pageLines[i]
      const seenTop = new Set<string>()
      const seenBottom = new Set<string>()
      for (const line of lines) {
        if (line.top < 8.5) {
          const sig = getEdgeLineSig(line.tokens)
          if (sig && !seenTop.has(sig)) {
            seenTop.add(sig)
            topLineSignatures.set(sig, (topLineSignatures.get(sig) ?? 0) + 1)
          }
        } else if (line.top > 91.5) {
          const sig = getEdgeLineSig(line.tokens)
          if (sig && !seenBottom.has(sig)) {
            seenBottom.add(sig)
            bottomLineSignatures.set(sig, (bottomLineSignatures.get(sig) ?? 0) + 1)
          }
        }
      }
    }
  }

  const repeatThreshold = Math.max(3, Math.floor(pages.length * 0.25))

  for (let i = 0; i < pages.length; i++) {
    const lines = pageLines[i]
    for (const line of lines) {
      const isTopEdge = line.top < 8.5
      const isBottomEdge = line.top > 91.5
      if (!isTopEdge && !isBottomEdge) continue

      const allNumeric =
        line.tokens.length <= 2 &&
        line.tokens.every((t) => /^\d+$/.test(t.norm) || /^[ivxlcdm]+$/.test(t.norm))

      if (allNumeric) {
        for (const t of line.tokens) t.isEdgeChrome = true
        continue
      }

      if (pages.length >= 4) {
        const sig = getEdgeLineSig(line.tokens)
        const count = isTopEdge
          ? (topLineSignatures.get(sig) ?? 0)
          : (bottomLineSignatures.get(sig) ?? 0)
        if (sig && count >= repeatThreshold) {
          for (const t of line.tokens) t.isEdgeChrome = true
        }
      }
    }
  }
}

function isLineBreakHyphenPair(curr: PageTokenBox, next: PageTokenBox): boolean {
  if (!curr || !next) return false
  if (!/[\-\u2010\u00AD]$/.test(curr.text) || /[-—–]{2,}$/.test(curr.text)) return false
  if (!curr.norm || !next.norm) return false
  return next.topPercent > curr.topPercent + 0.5
}

interface CollapsedToken {
  norm: string
  /** Index into the original `pageTokens` array */
  origIndex: number
}

function buildAnchorSequence(pageTokens: PageTokenBox[]): CollapsedToken[] {
  const nonChrome: { token: PageTokenBox; origIndex: number }[] = []
  for (let i = 0; i < pageTokens.length; i++) {
    if (!pageTokens[i].isEdgeChrome) {
      nonChrome.push({ token: pageTokens[i], origIndex: i })
    }
  }
  const source = nonChrome.length >= 2 ? nonChrome : pageTokens.map((t, idx) => ({ token: t, origIndex: idx }))

  const collapsed: CollapsedToken[] = []
  for (let i = 0; i < source.length; i++) {
    const curr = source[i]
    const next = source[i + 1]
    if (next && isLineBreakHyphenPair(curr.token, next.token)) {
      const joinedNorm = normalizeToken(curr.token.text.slice(0, -1) + next.token.text)
      if (joinedNorm) {
        collapsed.push({ norm: joinedNorm, origIndex: curr.origIndex })
        i++
        continue
      }
    }
    collapsed.push({ norm: curr.token.norm, origIndex: curr.origIndex })
  }
  return collapsed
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

interface AnchorMatch {
  /** Audio token index where the matched n-gram starts */
  audioTokenIdx: number
  /** Audio wordIndex at the start of the matched n-gram */
  wordIndex: number
  /** Estimated page start audioTokenIdx (never below minSearch) */
  estimatedStartAudioIdx: number
  /** Estimated page start wordIndex */
  estimatedStartWordIndex: number
  /** Matched position in `seq` */
  seqOffset: number
  /** Index in original `pageTokens` where anchor starts */
  origTokenIndex: number
  /** Match strength: 4 (4-gram), 3 (3-gram), 2 (2-gram), 1 (density) */
  strength: number
}

function findNgramAnchor(
  seq: CollapsedToken[],
  prepared: PreparedAudioIndex,
  minSearch: number,
  maxSearch: number,
  n: 4 | 3 | 2
): AnchorMatch | null {
  const { audioTokens, indexByNorm } = prepared
  if (seq.length < n || audioTokens.length < n || minSearch >= maxSearch) return null

  const maxOffset = seq.length - n
  // Dense scan in the first 80 tokens, then step 2 across the rest of the page so we never
  // miss an anchor after a long table, heading, or un-narrated sidebar.
  for (let pOffset = 0; pOffset <= maxOffset; pOffset += pOffset < 80 ? 1 : 2) {
    if (n === 2) {
      if (seq[pOffset].norm.length < 4 || seq[pOffset + 1].norm.length < 4) continue
    }

    // Pick the rarest token in this n-gram to make lookup near-O(1)
    let rarestPos = 0
    let rarestList: number[] | undefined
    let valid = true
    for (let k = 0; k < n; k++) {
      const norm = seq[pOffset + k].norm
      if (!norm) {
        valid = false
        break
      }
      const list = indexByNorm.get(norm)
      if (!list || list.length === 0) {
        valid = false
        break
      }
      if (!rarestList || list.length < rarestList.length) {
        rarestList = list
        rarestPos = k
      }
    }
    if (!valid || !rarestList) continue

    const searchFrom = minSearch + rarestPos
    const searchTo = maxSearch - (n - 1 - rarestPos)
    const startIdx = lowerBound(rarestList, searchFrom)

    for (let r = startIdx; r < rarestList.length; r++) {
      const pos = rarestList[r]
      if (pos >= searchTo) break
      const candidateStart = pos - rarestPos
      if (candidateStart < minSearch || candidateStart + n > maxSearch) continue

      let allMatch = true
      for (let k = 0; k < n; k++) {
        if (audioTokens[candidateStart + k].norm !== seq[pOffset + k].norm) {
          allMatch = false
          break
        }
      }

      if (allMatch) {
        const estAudioIdx = Math.max(minSearch, candidateStart - pOffset)
        return {
          audioTokenIdx: candidateStart,
          wordIndex: audioTokens[candidateStart].wordIndex,
          estimatedStartAudioIdx: estAudioIdx,
          estimatedStartWordIndex: audioTokens[estAudioIdx].wordIndex,
          seqOffset: pOffset,
          origTokenIndex: seq[pOffset].origIndex,
          strength: n,
        }
      }
    }
  }

  return null
}

/**
 * Fallback density matcher for short or noisy pages (e.g., where numbers were spoken
 * in full by TTS or OCR differed slightly on adjacent words).
 */
function findDensityAnchor(
  seq: CollapsedToken[],
  prepared: PreparedAudioIndex,
  minSearch: number,
  maxSearch: number
): AnchorMatch | null {
  const { audioTokens, indexByNorm } = prepared
  if (seq.length < 3 || audioTokens.length === 0 || minSearch >= maxSearch) return null

  // Select up to 24 distinctive tokens from the page
  const distinctive: { norm: string; seqIdx: number; origIndex: number }[] = []
  const seenNorm = new Set<string>()
  const maxFreq = Math.max(25, Math.floor(audioTokens.length * 0.008))

  for (let i = 0; i < seq.length && distinctive.length < 24; i++) {
    const norm = seq[i].norm
    if (norm.length < 4 || seenNorm.has(norm)) continue
    const list = indexByNorm.get(norm)
    if (!list || list.length === 0 || list.length > maxFreq) continue
    seenNorm.add(norm)
    distinctive.push({ norm, seqIdx: i, origIndex: seq[i].origIndex })
  }

  if (distinctive.length < 3) return null

  const bucketSize = Math.max(40, Math.min(260, seq.length))
  const bucketHits = new Map<
    number,
    { count: number; earliestAudioIdx: number; earliestSeqIdx: number; earliestOrigIndex: number }
  >()

  for (const item of distinctive) {
    const list = indexByNorm.get(item.norm)
    if (!list) continue
    const startIdx = lowerBound(list, minSearch)
    for (let r = startIdx; r < list.length; r++) {
      const pos = list[r]
      if (pos >= maxSearch) break
      const bucket = Math.floor(pos / bucketSize)
      for (const b of [bucket, bucket - 1]) {
        if (b < 0) continue
        const existing = bucketHits.get(b)
        if (!existing) {
          bucketHits.set(b, {
            count: 1,
            earliestAudioIdx: pos,
            earliestSeqIdx: item.seqIdx,
            earliestOrigIndex: item.origIndex,
          })
        } else {
          existing.count++
          if (pos < existing.earliestAudioIdx) {
            existing.earliestAudioIdx = pos
            existing.earliestSeqIdx = item.seqIdx
            existing.earliestOrigIndex = item.origIndex
          }
        }
      }
    }
  }

  const requiredHits = Math.max(3, Math.ceil(distinctive.length * 0.42))
  let best: {
    count: number
    earliestAudioIdx: number
    earliestSeqIdx: number
    earliestOrigIndex: number
  } | null = null

  for (const hit of bucketHits.values()) {
    if (hit.count < requiredHits) continue
    if (
      !best ||
      hit.count > best.count ||
      (hit.count === best.count && hit.earliestAudioIdx < best.earliestAudioIdx)
    ) {
      best = hit
    }
  }

  if (!best) return null

  const estAudioIdx = Math.max(minSearch, best.earliestAudioIdx - best.earliestSeqIdx)
  return {
    audioTokenIdx: best.earliestAudioIdx,
    wordIndex: audioTokens[best.earliestAudioIdx].wordIndex,
    estimatedStartAudioIdx: estAudioIdx,
    estimatedStartWordIndex: audioTokens[estAudioIdx].wordIndex,
    seqOffset: best.earliestSeqIdx,
    origTokenIndex: best.earliestOrigIndex,
    strength: 1,
  }
}

function findPageAnchor(
  pageTokens: PageTokenBox[],
  prepared: PreparedAudioIndex,
  minSearch: number,
  maxLookahead: number
): AnchorMatch | null {
  if (pageTokens.length < 2 || prepared.audioTokens.length === 0) return null

  const seq = buildAnchorSequence(pageTokens)
  if (seq.length < 2) return null

  const safeMin = Math.max(0, minSearch)
  const localMax = Math.min(prepared.audioTokens.length, safeMin + maxLookahead)

  const m4 = findNgramAnchor(seq, prepared, safeMin, localMax, 4)
  if (m4) return m4

  const m3 = findNgramAnchor(seq, prepared, safeMin, localMax, 3)
  if (m3) return m3

  const m2 = findNgramAnchor(seq, prepared, safeMin, localMax, 2)
  if (m2) return m2

  const density = findDensityAnchor(seq, prepared, safeMin, localMax)
  if (density) return density

  // Wide recovery pass (e.g., after a long un-narrated preface or chapter illustration block):
  // require a strong 4-gram match to avoid false jumps.
  if (localMax < prepared.audioTokens.length) {
    const wideMax = Math.min(
      prepared.audioTokens.length,
      safeMin + Math.max(maxLookahead * 4, Math.ceil(prepared.audioTokens.length * 0.35))
    )
    const wide4 = findNgramAnchor(seq, prepared, localMax - 3, wideMax, 4)
    if (wide4) return wide4
  }

  return null
}

/**
 * Aligns audio words in `[startWordIndex, endWordIndex]` to a page's PDF token boxes.
 * Includes hyphenated line-break matching, expanded lookahead on mismatches, and local
 * 2-gram re-anchoring so a footnote or expanded number never derails the rest of the page.
 */
function alignWordsToPageTokens(
  tokens: PageTokenBox[],
  words: WordTiming[],
  startWordIndex: number,
  endWordIndex: number,
  anchorHint?: { tokenIndex: number; wordIndex: number }
): {
  positions: WordPosition[]
  matchedMinWord: number
  matchedMaxWord: number
  matchedCount: number
} {
  if (tokens.length === 0 || words.length === 0 || startWordIndex < 0) {
    return { positions: [], matchedMinWord: -1, matchedMaxWord: -1, matchedCount: 0 }
  }

  const safeStart = Math.max(0, Math.min(words.length - 1, startWordIndex))
  const safeEnd = Math.max(safeStart, Math.min(words.length - 1, endWordIndex))

  const tokenToWordIndex = new Map<number, number>()
  const runSegment = (
    wFrom: number,
    wTo: number,
    tMin: number,
    tMaxExclusive: number
  ) => {
    let tokenCursor = tMin
    let consecutiveMisses = 0

    for (let wIdx = wFrom; wIdx <= wTo; wIdx++) {
      const audioWord = words[wIdx]
      const parts = audioWord.p.split(/\s+/).filter(Boolean)

      for (const part of parts) {
        const normPart = normalizeToken(part)
        if (!normPart) continue

        const lookahead = consecutiveMisses >= 3 ? 28 : 14
        const searchStart = Math.max(tMin, tokenCursor - 1)
        const searchEnd = Math.min(tMaxExclusive, tokenCursor + lookahead)

        let matchedIdx = -1
        let matchedSpan = 1

        // Pass 1: exact match (preferring non-edge-chrome tokens, with hyphenated pair support)
        for (let t = searchStart; t < searchEnd; t++) {
          if (tokenToWordIndex.has(t)) continue
          if (tokens[t].isEdgeChrome && consecutiveMisses < 4) continue
          if (tokens[t].norm === normPart) {
            matchedIdx = t
            matchedSpan = 1
            break
          }
          if (
            t + 1 < tMaxExclusive &&
            !tokenToWordIndex.has(t + 1) &&
            isLineBreakHyphenPair(tokens[t], tokens[t + 1])
          ) {
            const joinedNorm = normalizeToken(tokens[t].text.slice(0, -1) + tokens[t + 1].text)
            if (joinedNorm === normPart) {
              matchedIdx = t
              matchedSpan = 2
              break
            }
          }
        }

        // Pass 2: safe partial match for longer words (>= 5 chars)
        if (matchedIdx < 0) {
          for (let t = searchStart; t < searchEnd; t++) {
            if (tokenToWordIndex.has(t)) continue
            if (tokens[t].isEdgeChrome && consecutiveMisses < 4) continue
            if (
              t + 1 < tMaxExclusive &&
              !tokenToWordIndex.has(t + 1) &&
              isLineBreakHyphenPair(tokens[t], tokens[t + 1])
            ) {
              const joinedNorm = normalizeToken(tokens[t].text.slice(0, -1) + tokens[t + 1].text)
              if (isTokenMatch(joinedNorm, normPart)) {
                matchedIdx = t
                matchedSpan = 2
                break
              }
            }
            if (isTokenMatch(tokens[t].norm, normPart)) {
              matchedIdx = t
              matchedSpan = 1
              break
            }
          }
        }

        // Pass 3: local 2-gram re-anchor further down the page after sustained drift
        if (matchedIdx < 0 && consecutiveMisses >= 5 && wIdx + 1 <= wTo) {
          const nextWordNorm = normalizeToken(words[wIdx + 1].p.split(/\s+/)[0] ?? '')
          if (normPart.length >= 3 && nextWordNorm.length >= 3) {
            const reanchorEnd = Math.min(tMaxExclusive - 1, tokenCursor + 90)
            for (let t = searchEnd; t < reanchorEnd; t++) {
              if (tokenToWordIndex.has(t) || tokenToWordIndex.has(t + 1)) continue
              if (tokens[t].norm === normPart && tokens[t + 1].norm === nextWordNorm) {
                matchedIdx = t
                matchedSpan = 1
                break
              }
            }
          }
        }

        if (matchedIdx >= 0) {
          tokenToWordIndex.set(matchedIdx, wIdx)
          if (matchedSpan === 2) {
            tokenToWordIndex.set(matchedIdx + 1, wIdx)
          }
          tokenCursor = matchedIdx + matchedSpan
          consecutiveMisses = 0
        } else {
          consecutiveMisses++
        }
      }
    }
  }

  if (
    anchorHint &&
    anchorHint.tokenIndex > 0 &&
    anchorHint.tokenIndex < tokens.length &&
    anchorHint.wordIndex >= safeStart &&
    anchorHint.wordIndex <= safeEnd
  ) {
    // Strictly isolate pre-anchor tokens from body tokens so words from the previous page
    // cannot skip past the anchor and falsely match repeated words inside this page.
    if (safeStart < anchorHint.wordIndex) {
      runSegment(safeStart, anchorHint.wordIndex - 1, 0, anchorHint.tokenIndex)
    }
    runSegment(anchorHint.wordIndex, safeEnd, anchorHint.tokenIndex, tokens.length)
  } else {
    runSegment(safeStart, safeEnd, 0, tokens.length)
  }

  const matchedEntries = Array.from(tokenToWordIndex.entries()).sort((a, b) => a[0] - b[0])
  const positions: WordPosition[] = []

  let matchedMinWord = -1
  let matchedMaxWord = -1

  if (matchedEntries.length > 0) {
    matchedMinWord = Infinity
    matchedMaxWord = -Infinity
    for (let k = 0; k < matchedEntries.length; k++) {
      const wIdx = matchedEntries[k][1]
      if (wIdx < matchedMinWord) matchedMinWord = wIdx
      if (wIdx > matchedMaxWord) matchedMaxWord = wIdx
    }

    let anchorPtr = 0
    for (let t = 0; t < tokens.length; t++) {
      while (anchorPtr < matchedEntries.length && matchedEntries[anchorPtr][0] < t) {
        anchorPtr++
      }

      let resolvedWordIndex: number
      const directMatch = tokenToWordIndex.get(t)
      if (directMatch !== undefined) {
        resolvedWordIndex = directMatch
      } else {
        const prevAnchor = anchorPtr > 0 ? matchedEntries[anchorPtr - 1] : null
        const nextAnchor = anchorPtr < matchedEntries.length ? matchedEntries[anchorPtr] : null

        if (prevAnchor && nextAnchor) {
          const ratio = (t - prevAnchor[0]) / Math.max(1, nextAnchor[0] - prevAnchor[0])
          resolvedWordIndex = Math.round(prevAnchor[1] + ratio * (nextAnchor[1] - prevAnchor[1]))
        } else if (prevAnchor) {
          resolvedWordIndex = prevAnchor[1]
        } else {
          resolvedWordIndex = nextAnchor![1]
        }
      }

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
  } else {
    // Graceful proportional fallback strictly within [safeStart, safeEnd] so the page
    // remains clickable/highlightable even if text matching failed on an OCR edge case.
    const span = Math.max(0, safeEnd - safeStart)
    for (let t = 0; t < tokens.length; t++) {
      const ratio = tokens.length > 1 ? t / (tokens.length - 1) : 0
      const box = tokens[t]
      positions.push({
        wordIndex: safeStart + Math.round(ratio * span),
        text: box.text,
        leftPercent: box.leftPercent,
        topPercent: box.topPercent,
        widthPercent: box.widthPercent,
        heightPercent: box.heightPercent,
      })
    }
  }

  return {
    positions,
    matchedMinWord,
    matchedMaxWord,
    matchedCount: matchedEntries.length,
  }
}

/**
 * Aligns all currently extracted PDF pages against the prepared audio word map.
 * Produces strictly monotonic, gap-free `pageRanges` for all text pages and exact
 * `WordPosition[]` overlays per page.
 */
export function alignPdfPagesToWords(
  extractedPages: ExtractedPdfPage[],
  prepared: PreparedAudioIndex,
  totalPdfPages: number
): PdfSyncResult {
  const { words, audioTokens } = prepared
  const pageRanges: PageWordRange[] = []
  const pageWordPositions = new Map<number, WordPosition[]>()

  if (words.length === 0 || extractedPages.length === 0 || totalPdfPages <= 0) {
    return { pageRanges, pageWordPositions }
  }

  // Sort extracted pages by pageNumber
  const sortedExtracted = [...extractedPages].sort((a, b) => a.pageNumber - b.pageNumber)

  const pageData = sortedExtracted.map((p) => {
    const expanded = expandCompactTokens(p.tokens)
    const sorted = sortTokensInReadingOrder(expanded)
    return {
      pageNumber: p.pageNumber,
      tokens: sorted,
      isImageOnly: sorted.length < 3,
      anchor: null as AnchorMatch | null,
      startWordIndex: -1,
      endWordIndex: -1,
    }
  })

  // Step 1: Mark running headers, footers, and isolated page numbers
  markRunningHeadersAndFooters(pageData)

  // Step 2: Sequential anchor discovery (strictly monotonic lower bound!)
  const maxLookahead = Math.max(4500, Math.ceil(audioTokens.length * 0.1))
  let lastAudioCursor = 0

  for (let i = 0; i < pageData.length; i++) {
    const entry = pageData[i]
    if (entry.isImageOnly) continue

    // Small tolerance (-8) only to allow slight boundary overlap while preventing
    // retroactive matches from stealing words deep inside previous pages.
    const minSearch = Math.max(0, lastAudioCursor - 8)
    const match = findPageAnchor(entry.tokens, prepared, minSearch, maxLookahead)
    if (match) {
      entry.anchor = match
      entry.startWordIndex = match.estimatedStartWordIndex
      // Advance cursor to the actual matched n-gram position so the next page starts after it
      lastAudioCursor = Math.max(lastAudioCursor, match.audioTokenIdx + 1)
    }
  }

  // Step 3: Resolve initial [startWordIndex, endWordIndex] ranges for anchored pages
  // and proportionally assign unanchored middle text pages (never falsely marking them as image-only).
  const firstAnchoredIdx = pageData.findIndex((p) => p.anchor !== null)

  if (firstAnchoredIdx === -1) {
    // No anchor found at all (e.g., scanned PDF with OCR mismatch): distribute across text pages only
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
      const aligned = alignWordsToPageTokens(entry.tokens, words, start, end)
      pageRanges.push({
        pageNumber: entry.pageNumber,
        startWordIndex: start,
        endWordIndex: end,
        isImageOnly: false,
        isAnchored: false,
      })
      pageWordPositions.set(entry.pageNumber, aligned.positions)
    }
    return { pageRanges, pageWordPositions }
  }

  // Establish preliminary bounds for anchored pages
  for (let i = firstAnchoredIdx; i < pageData.length; i++) {
    const entry = pageData[i]
    if (!entry.anchor) continue

    const start = entry.startWordIndex
    let end = words.length - 1
    for (let j = i + 1; j < pageData.length; j++) {
      if (pageData[j].anchor && pageData[j].startWordIndex > start) {
        end = pageData[j].startWordIndex - 1
        break
      }
    }
    entry.endWordIndex = Math.max(start, end)
  }

  // Interpolate unanchored text pages that sit BETWEEN two anchored pages
  for (let i = firstAnchoredIdx + 1; i < pageData.length; i++) {
    if (pageData[i].isImageOnly || pageData[i].anchor) continue

    // Find run of unanchored text pages between prevAnchored and nextAnchored
    let prevAnchoredIdx = -1
    for (let j = i - 1; j >= firstAnchoredIdx; j--) {
      if (pageData[j].anchor) {
        prevAnchoredIdx = j
        break
      }
    }
    let nextAnchoredIdx = -1
    for (let j = i + 1; j < pageData.length; j++) {
      if (pageData[j].anchor) {
        nextAnchoredIdx = j
        break
      }
    }
    if (prevAnchoredIdx < 0 || nextAnchoredIdx < 0) continue

    const group: number[] = [prevAnchoredIdx]
    for (let j = prevAnchoredIdx + 1; j < nextAnchoredIdx; j++) {
      if (!pageData[j].isImageOnly) group.push(j)
    }

    const totalWordStart = pageData[prevAnchoredIdx].startWordIndex
    const totalWordEnd = Math.max(totalWordStart, pageData[nextAnchoredIdx].startWordIndex - 1)
    const spanWords = totalWordEnd - totalWordStart + 1
    const totalGroupTokens = group.reduce((sum, idx) => sum + pageData[idx].tokens.length, 0)

    if (spanWords >= group.length && totalGroupTokens > 0) {
      let cursor = totalWordStart
      for (let g = 0; g < group.length; g++) {
        const idx = group[g]
        const isLast = g === group.length - 1
        const share = isLast
          ? totalWordEnd - cursor + 1
          : Math.max(1, Math.round((pageData[idx].tokens.length / totalGroupTokens) * spanWords))
        const start = Math.min(totalWordEnd, cursor)
        const end = isLast ? totalWordEnd : Math.min(totalWordEnd, start + share - 1)
        pageData[idx].startWordIndex = start
        pageData[idx].endWordIndex = Math.max(start, end)
        cursor = pageData[idx].endWordIndex + 1
      }
    }

    i = nextAnchoredIdx
  }

  // Step 4: Fine intra-page word alignment + range refinement from actual matched words
  for (let i = 0; i < pageData.length; i++) {
    const entry = pageData[i]

    if (entry.isImageOnly || entry.startWordIndex < 0) {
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

    // Allow a small +10 word buffer at the tail of an anchored page during fine matching
    // in case the next page's estimated start pulled slightly early.
    const fineEnd = Math.min(words.length - 1, entry.endWordIndex + 10)
    const aligned = alignWordsToPageTokens(
      entry.tokens,
      words,
      entry.startWordIndex,
      fineEnd,
      entry.anchor
        ? { tokenIndex: entry.anchor.origTokenIndex, wordIndex: entry.anchor.wordIndex }
        : undefined
    )

    let refinedStart = entry.startWordIndex
    let refinedEnd = entry.endWordIndex

    if (aligned.matchedCount >= 2 && aligned.matchedMinWord >= 0 && aligned.matchedMaxWord >= 0) {
      refinedStart = aligned.matchedMinWord
      refinedEnd = Math.max(refinedStart, Math.min(aligned.matchedMaxWord, fineEnd))
    }

    pageRanges.push({
      pageNumber: entry.pageNumber,
      startWordIndex: refinedStart,
      endWordIndex: refinedEnd,
      isImageOnly: false,
      isAnchored: entry.anchor !== null,
    })
    pageWordPositions.set(entry.pageNumber, aligned.positions)
  }

  // Step 5: Enforce strict monotonicity & close small gaps between consecutive text pages
  // so no spoken word falls into limbo and page N never overlaps page N-1.
  let prevValidIdx = -1
  for (let i = 0; i < pageRanges.length; i++) {
    const curr = pageRanges[i]
    if (curr.startWordIndex < 0) continue

    if (prevValidIdx >= 0) {
      const prev = pageRanges[prevValidIdx]
      if (curr.startWordIndex <= prev.startWordIndex) {
        curr.startWordIndex = Math.min(words.length - 1, prev.endWordIndex + 1)
        curr.endWordIndex = Math.max(curr.startWordIndex, curr.endWordIndex)
      }
      if (prev.endWordIndex >= curr.startWordIndex) {
        prev.endWordIndex = Math.max(prev.startWordIndex, curr.startWordIndex - 1)
      } else if (curr.startWordIndex > prev.endWordIndex + 1) {
        // Close gap seamlessly by extending previous page's end right up to curr.startWordIndex - 1
        prev.endWordIndex = curr.startWordIndex - 1
      }
    }

    prevValidIdx = i
  }

  // Extend the last valid page to the end of the book if all pages have been extracted
  if (prevValidIdx >= 0 && pageData.length >= totalPdfPages) {
    pageRanges[prevValidIdx].endWordIndex = Math.max(
      pageRanges[prevValidIdx].endWordIndex,
      words.length - 1
    )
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
  const { words, audioTokens, firstAudioIdxByWord } = prepared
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

  const clampedWord = Math.max(0, Math.min(words.length - 1, approxWordIndex))
  const centerAudioIdx = firstAudioIdxByWord[clampedWord] ?? 0
  const localMin = Math.max(0, centerAudioIdx - 3500)
  const localMax = Math.min(audioTokens.length, centerAudioIdx + 3500)

  let match = findPageAnchor(sorted, prepared, localMin, localMax - localMin)
  if (!match && (localMin > 0 || localMax < audioTokens.length)) {
    match = findPageAnchor(sorted, prepared, 0, audioTokens.length)
  }
  if (!match) return null

  const approxEnd = Math.min(
    words.length - 1,
    match.estimatedStartWordIndex + Math.max(sorted.length + 40, Math.round(sorted.length * 1.35))
  )
  const aligned = alignWordsToPageTokens(
    sorted,
    words,
    match.estimatedStartWordIndex,
    approxEnd,
    { tokenIndex: match.origTokenIndex, wordIndex: match.wordIndex }
  )
  const startWordIndex =
    aligned.matchedCount >= 2 && aligned.matchedMinWord >= 0
      ? aligned.matchedMinWord
      : match.estimatedStartWordIndex
  const endWordIndex =
    aligned.matchedCount >= 2 && aligned.matchedMaxWord >= 0
      ? Math.max(startWordIndex, aligned.matchedMaxWord)
      : approxEnd

  return {
    range: {
      pageNumber: extractedPage.pageNumber,
      startWordIndex,
      endWordIndex,
      isImageOnly: false,
      isAnchored: true,
    },
    positions: aligned.positions,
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
  const validRanges = pageRanges.filter((r) => r.startWordIndex >= 0 && r.endWordIndex >= r.startWordIndex)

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
    Math.min(totalWords - 1, Math.floor(((pageNumber - 1) / Math.max(1, totalPdfPages)) * totalWords))
  )
}
