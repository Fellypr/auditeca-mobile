import type { BookIndexItem, BookMapChapter, PageWordRange, WordTiming } from '@/types'

type WordItem = Pick<WordTiming, 'p'> & Partial<Pick<WordTiming, 'i' | 'f'>>

export interface TextAnchor {
  selectedText: string
  textPrefix: string
  textSuffix: string
}

export interface BuildOutlineOptions {
  /** When false (Texto Corrido), resolve page numbers purely from `wordsPerPage` instead of PDF page numbers. */
  isSheetMode?: boolean
}

/**
 * Builds BookIndexItem entries from real chapter metadata generated in `{ words, chapters }`.
 * Preserves exact `wordIndex` and `startTime` even when multiple chapters share the same page.
 */
export function buildOutlineFromMapChapters(
  chapters: readonly BookMapChapter[],
  pdfPageRanges?: readonly PageWordRange[],
  wordsPerPage?: number,
  options?: BuildOutlineOptions
): BookIndexItem[] {
  if (!Array.isArray(chapters) || chapters.length === 0) return []

  const isSheetMode = options?.isSheetMode ?? true
  const validRanges =
    isSheetMode && Array.isArray(pdfPageRanges)
      ? pdfPageRanges.filter((r) => r.startWordIndex >= 0 && r.endWordIndex >= r.startWordIndex)
      : []

  const resolvePageNumber = (chapter: BookMapChapter): number => {
    const wordIdx = Math.max(0, Math.floor(chapter.wordIndex))

    if (!isSheetMode) {
      if (typeof wordsPerPage === 'number' && Number.isFinite(wordsPerPage) && wordsPerPage > 0) {
        return Math.floor(wordIdx / wordsPerPage) + 1
      }
      return 1
    }

    if (validRanges.length > 0) {
      const exactRange = validRanges.find(
        (r) => wordIdx >= r.startWordIndex && wordIdx <= r.endWordIndex
      )
      if (exactRange) return exactRange.pageNumber

      const nextRange = validRanges.find((r) => r.startWordIndex >= wordIdx)
      if (nextRange) return nextRange.pageNumber

      const lastRange = validRanges[validRanges.length - 1]
      if (lastRange) return lastRange.pageNumber
    }

    if (typeof chapter.page === 'number' && Number.isFinite(chapter.page) && chapter.page >= 1) {
      return Math.floor(chapter.page)
    }

    if (typeof wordsPerPage === 'number' && Number.isFinite(wordsPerPage) && wordsPerPage > 0) {
      return Math.floor(wordIdx / wordsPerPage) + 1
    }

    return 1
  }

  return chapters.map((chapter, index) => {
    const pageNumber = resolvePageNumber(chapter)
    return {
      id: chapter.id?.trim() || `map-ch-${index + 1}`,
      title: chapter.title?.trim() || `Página ${pageNumber}`,
      pageNumber,
      wordIndex: chapter.wordIndex,
      startTime: chapter.startTime,
    }
  })
}

/**
 * Adapts a native PDF outline (extracted via `pdfDoc.getOutline()`) to the current reading mode,
 * enriching each entry with its synced `wordIndex` when `pdfPageRanges` is available.
 */
export function resolvePdfOutlineItems(
  rawOutline: readonly BookIndexItem[],
  pdfPageRanges: readonly PageWordRange[],
  wordsPerPage: number,
  isSheetMode: boolean
): BookIndexItem[] {
  if (!Array.isArray(rawOutline) || rawOutline.length === 0) return []

  const validRanges = Array.isArray(pdfPageRanges)
    ? pdfPageRanges.filter((r) => r.startWordIndex >= 0 && r.endWordIndex >= r.startWordIndex)
    : []

  const findStartWordForPdfPage = (pdfPage: number): number | undefined => {
    if (validRanges.length === 0) return undefined
    const exact = validRanges.find((r) => r.pageNumber === pdfPage)
    if (exact) return exact.startWordIndex
    const next = validRanges.find((r) => r.pageNumber > pdfPage)
    if (next) return next.startWordIndex
    return validRanges[validRanges.length - 1]?.startWordIndex
  }

  const mapNode = (item: BookIndexItem): BookIndexItem => {
    const pdfPage = Math.max(1, Math.floor(item.pageNumber || 1))
    const wordIndex =
      typeof item.wordIndex === 'number' && Number.isFinite(item.wordIndex)
        ? Math.max(0, Math.floor(item.wordIndex))
        : findStartWordForPdfPage(pdfPage)

    const displayPage =
      !isSheetMode &&
      typeof wordIndex === 'number' &&
      Number.isFinite(wordsPerPage) &&
      wordsPerPage > 0
        ? Math.floor(wordIndex / wordsPerPage) + 1
        : pdfPage

    const children =
      item.items && item.items.length > 0 ? item.items.map(mapNode) : undefined

    return {
      id: item.id,
      title: item.title?.trim() || `Página ${displayPage}`,
      pageNumber: displayPage,
      ...(typeof wordIndex === 'number' ? { wordIndex } : {}),
      ...(children && children.length > 0 ? { items: children } : {}),
    }
  }

  return rawOutline.map(mapNode)
}

/**
 * Converts top-level outline items that carry a `wordIndex` (e.g. from a native PDF outline)
 * into `BookMapChapter[]` ranges so Study Mode can filter by real already-read chapters.
 */
export function buildStudyChaptersFromOutline(
  items: readonly BookIndexItem[],
  totalWords: number
): BookMapChapter[] {
  if (!Array.isArray(items) || items.length === 0 || totalWords <= 0) return []

  const maxWordIndex = Math.max(0, totalWords - 1)
  const anchored = items
    .filter(
      (item): item is BookIndexItem & { wordIndex: number } =>
        typeof item.wordIndex === 'number' &&
        Number.isFinite(item.wordIndex) &&
        Boolean(item.title?.trim())
    )
    .map((item) => ({
      id: item.id,
      title: item.title.trim(),
      wordIndex: Math.max(0, Math.min(maxWordIndex, Math.floor(item.wordIndex))),
      page: item.pageNumber,
    }))
    .sort((a, b) => a.wordIndex - b.wordIndex)

  if (anchored.length === 0) return []

  return anchored.map((ch, idx) => {
    const next = anchored[idx + 1]
    const endWordIndex = next
      ? Math.max(ch.wordIndex, next.wordIndex - 1)
      : maxWordIndex
    return {
      id: ch.id,
      title: ch.title,
      wordIndex: ch.wordIndex,
      endWordIndex,
      startTime: 0,
      page: ch.page,
      source: 'outline',
    }
  })
}

function formatPageRangeLabel(startPage: number, endPage: number): string {
  return startPage === endPage
    ? `Página ${startPage}`
    : `Páginas ${startPage}–${endPage}`
}

/**
 * Fallback navigation index when neither the audio word-map nor the PDF provides real chapters.
 * Partitions the book into honest page ranges ("Páginas 1–15", etc.) instead of generic "Capítulo 01".
 */
export function generateFallbackOutline(totalPages: number): BookIndexItem[] {
  if (totalPages <= 0) return []

  if (totalPages <= 4) {
    return Array.from({ length: totalPages }, (_, i) => ({
      id: `p-${i + 1}`,
      title: `Página ${i + 1}`,
      pageNumber: i + 1,
    }))
  }

  const targetRanges = Math.min(10, Math.max(4, Math.round(totalPages / 15)))
  const pagesPerRange = Math.max(4, Math.ceil(totalPages / targetRanges))

  const items: BookIndexItem[] = []
  let rangeIndex = 1

  for (let startPage = 1; startPage <= totalPages; startPage += pagesPerRange) {
    const endPage = Math.min(totalPages, startPage + pagesPerRange - 1)
    const rangeId = `pages-${rangeIndex}`

    const subItems: BookIndexItem[] = []
    if (endPage - startPage >= 11) {
      const midPage = startPage + Math.floor((endPage - startPage) / 2)
      subItems.push({
        id: `${rangeId}-a`,
        title: formatPageRangeLabel(startPage, midPage - 1),
        pageNumber: startPage,
      })
      subItems.push({
        id: `${rangeId}-b`,
        title: formatPageRangeLabel(midPage, endPage),
        pageNumber: midPage,
      })
    }

    items.push({
      id: rangeId,
      title: formatPageRangeLabel(startPage, endPage),
      pageNumber: startPage,
      items: subItems.length > 0 ? subItems : undefined,
    })

    rangeIndex++
  }

  return items
}

function cleanWordText(word: WordItem | undefined): string {
  if (!word || !word.p) return ''
  return word.p.replace(/\r?\n+/g, ' ').trim()
}

/**
 * Generates selectedText (3-4 words), textPrefix (~40 chars) and textSuffix (~40 chars)
 * starting from `wordIndex`.
 */
export function extractTextAnchor(words: WordItem[], wordIndex: number): TextAnchor {
  if (!words || words.length === 0) {
    return {
      selectedText: '',
      textPrefix: '',
      textSuffix: '',
    }
  }

  const safeIndex = Math.max(0, Math.min(words.length - 1, wordIndex))

  const wordCount = Math.min(4, words.length - safeIndex)
  const selectedWordsList: string[] = []
  for (let i = 0; i < wordCount; i++) {
    const text = cleanWordText(words[safeIndex + i])
    if (text) {
      selectedWordsList.push(text)
    }
  }
  const selectedText =
    selectedWordsList.join(' ').trim() || cleanWordText(words[safeIndex]) || 'Marcação'

  const prefixWords: string[] = []
  let prefixChars = 0
  for (let i = safeIndex - 1; i >= 0 && prefixChars < 40; i--) {
    const text = cleanWordText(words[i])
    if (text) {
      prefixWords.unshift(text)
      prefixChars += text.length + 1
    }
  }
  let textPrefix = prefixWords.join(' ').trim()
  if (textPrefix.length > 50) {
    textPrefix = textPrefix.slice(-50).trim()
  }

  const suffixWords: string[] = []
  let suffixChars = 0
  for (let i = safeIndex + wordCount; i < words.length && suffixChars < 40; i++) {
    const text = cleanWordText(words[i])
    if (text) {
      suffixWords.push(text)
      suffixChars += text.length + 1
    }
  }
  let textSuffix = suffixWords.join(' ').trim()
  if (textSuffix.length > 50) {
    textSuffix = textSuffix.slice(0, 50).trim()
  }

  return {
    selectedText,
    textPrefix,
    textSuffix,
  }
}

/**
 * Extracts selectedText, textPrefix and textSuffix for a word range [startIdx..endIdx].
 */
export function extractRangeAnchor(
  words: WordItem[],
  startIdx: number,
  endIdx: number
): TextAnchor {
  if (!words || words.length === 0) {
    return { selectedText: '', textPrefix: '', textSuffix: '' }
  }

  const minIdx = Math.max(0, Math.min(words.length - 1, Math.min(startIdx, endIdx)))
  const maxIdx = Math.max(minIdx, Math.min(words.length - 1, Math.max(startIdx, endIdx)))

  const selectedWordsList: string[] = []
  for (let i = minIdx; i <= maxIdx; i++) {
    const text = cleanWordText(words[i])
    if (text) selectedWordsList.push(text)
  }
  const selectedText =
    selectedWordsList.join(' ').trim() || cleanWordText(words[minIdx]) || 'Trecho destacado'

  const prefixWords: string[] = []
  let prefixChars = 0
  for (let i = minIdx - 1; i >= 0 && prefixChars < 40; i--) {
    const text = cleanWordText(words[i])
    if (text) {
      prefixWords.unshift(text)
      prefixChars += text.length + 1
    }
  }
  const textPrefix = prefixWords.join(' ').trim().slice(-50).trim()

  const suffixWords: string[] = []
  let suffixChars = 0
  for (let i = maxIdx + 1; i < words.length && suffixChars < 40; i++) {
    const text = cleanWordText(words[i])
    if (text) {
      suffixWords.push(text)
      suffixChars += text.length + 1
    }
  }
  const textSuffix = suffixWords.join(' ').trim().slice(0, 50).trim()

  return { selectedText, textPrefix, textSuffix }
}

/**
 * Resolves the exact wordIndex by matching selectedText near bookmark.wordIndex,
 * with graceful fallback if words changed or are empty.
 */
export function resolveBookmarkWordIndex(
  words: WordItem[],
  bookmark: {
    wordIndex: number
    selectedText?: string | null
    textPrefix?: string | null
    textSuffix?: string | null
  }
): number {
  if (!words || words.length === 0) {
    return bookmark.wordIndex ?? 0
  }

  const fallbackIndex = Math.max(0, Math.min(words.length - 1, bookmark.wordIndex ?? 0))
  const targetText = bookmark.selectedText?.trim().toLowerCase()

  if (!targetText) {
    return fallbackIndex
  }

  const cleanWords = words.map((w) => cleanWordText(w).toLowerCase())
  const targetWords = targetText.split(/\s+/).filter(Boolean)

  if (targetWords.length === 0) {
    return fallbackIndex
  }

  const windowRadius = 60
  const searchStart = Math.max(0, fallbackIndex - windowRadius)
  const searchEnd = Math.min(words.length, fallbackIndex + windowRadius + 1)

  for (let i = searchStart; i < searchEnd; i++) {
    let match = true
    for (let j = 0; j < targetWords.length; j++) {
      if (cleanWords[i + j] !== targetWords[j]) {
        match = false
        break
      }
    }
    if (match) return i
  }

  for (let i = 0; i < words.length; i++) {
    let match = true
    for (let j = 0; j < targetWords.length; j++) {
      if (cleanWords[i + j] !== targetWords[j]) {
        match = false
        break
      }
    }
    if (match) return i
  }

  const firstWord = targetWords[0]
  let bestCandidate = fallbackIndex
  let minDistance = Infinity

  for (let i = searchStart; i < searchEnd; i++) {
    if (cleanWords[i] === firstWord) {
      const dist = Math.abs(i - fallbackIndex)
      if (dist < minDistance) {
        minDistance = dist
        bestCandidate = i
      }
    }
  }

  return minDistance !== Infinity ? bestCandidate : fallbackIndex
}

/**
 * Identifies the active chapter and subsection title using exact `wordIndex` when available
 * (reverse scan so multiple chapters on the same page are never skipped), falling back to `pageNumber`.
 */
export function findActiveChapterAndSection(
  outline: BookIndexItem[],
  pageNumber: number,
  activeWordIndex?: number
): { chapter: string | null; section: string | null } {
  if (!outline || outline.length === 0) {
    return { chapter: null, section: null }
  }

  const hasWordIndices =
    typeof activeWordIndex === 'number' &&
    Number.isFinite(activeWordIndex) &&
    outline.some((it) => typeof it.wordIndex === 'number')

  let activeChapter: BookIndexItem | null = null
  let activeSection: BookIndexItem | null = null

  if (hasWordIndices && typeof activeWordIndex === 'number') {
    for (let i = outline.length - 1; i >= 0; i--) {
      const cur = outline[i]
      if (typeof cur.wordIndex === 'number' && activeWordIndex >= cur.wordIndex) {
        activeChapter = cur
        break
      }
    }
    if (!activeChapter) {
      activeChapter = outline[0]
    }
  } else {
    if (!pageNumber || pageNumber <= 0) {
      return { chapter: null, section: null }
    }
    for (let i = outline.length - 1; i >= 0; i--) {
      if (pageNumber >= outline[i].pageNumber) {
        activeChapter = outline[i]
        break
      }
    }
  }

  if (activeChapter?.items && activeChapter.items.length > 0) {
    const subs = activeChapter.items
    if (
      typeof activeWordIndex === 'number' &&
      Number.isFinite(activeWordIndex) &&
      subs.some((s) => typeof s.wordIndex === 'number')
    ) {
      for (let j = subs.length - 1; j >= 0; j--) {
        const sub = subs[j]
        if (typeof sub.wordIndex === 'number' && activeWordIndex >= sub.wordIndex) {
          activeSection = sub
          break
        }
      }
    } else if (pageNumber > 0) {
      for (let j = subs.length - 1; j >= 0; j--) {
        if (pageNumber >= subs[j].pageNumber) {
          activeSection = subs[j]
          break
        }
      }
    }
  }

  return {
    chapter: activeChapter ? activeChapter.title : null,
    section: activeSection ? activeSection.title : null,
  }
}
