import type { BookIndexItem, WordTiming } from '@/types'

type WordItem = Pick<WordTiming, 'p'> & Partial<Pick<WordTiming, 'i' | 'f'>>

export interface TextAnchor {
  selectedText: string
  textPrefix: string
  textSuffix: string
}

/**
 * Intelligent fallback generator when a PDF does not provide an internal TOC/outline.
 * Partitions pages into logical chapters and subsection groupings.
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

  const targetChapters = Math.min(10, Math.max(4, Math.round(totalPages / 15)))
  const pagesPerChapter = Math.max(4, Math.ceil(totalPages / targetChapters))

  const items: BookIndexItem[] = []
  let chapterIndex = 1

  for (let startPage = 1; startPage <= totalPages; startPage += pagesPerChapter) {
    const endPage = Math.min(totalPages, startPage + pagesPerChapter - 1)
    const chapterId = `ch-${chapterIndex}`

    const subItems: BookIndexItem[] = []
    if (endPage - startPage >= 7) {
      const midPage = startPage + Math.floor((endPage - startPage) / 2)
      subItems.push({
        id: `${chapterId}-part1`,
        title: `Parte 1 (Págs. ${startPage}–${midPage - 1})`,
        pageNumber: startPage,
      })
      subItems.push({
        id: `${chapterId}-part2`,
        title: `Parte 2 (Págs. ${midPage}–${endPage})`,
        pageNumber: midPage,
      })
    }

    items.push({
      id: chapterId,
      title: `Capítulo ${String(chapterIndex).padStart(2, '0')}`,
      pageNumber: startPage,
      items: subItems.length > 0 ? subItems : undefined,
    })

    chapterIndex++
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
 * Identifies the active chapter and subsection title for a given 1-based pageNumber.
 */
export function findActiveChapterAndSection(
  outline: BookIndexItem[],
  pageNumber: number
): { chapter: string | null; section: string | null } {
  if (!outline || outline.length === 0 || !pageNumber || pageNumber <= 0) {
    return { chapter: null, section: null }
  }

  let activeChapter: BookIndexItem | null = null
  let activeSection: BookIndexItem | null = null

  for (let i = 0; i < outline.length; i++) {
    const cur = outline[i]
    const next = outline[i + 1]
    const nextStart = next ? next.pageNumber : Infinity

    if (pageNumber >= cur.pageNumber && pageNumber < nextStart) {
      activeChapter = cur

      if (cur.items && cur.items.length > 0) {
        for (let j = 0; j < cur.items.length; j++) {
          const sub = cur.items[j]
          const nextSub = cur.items[j + 1]
          const nextSubStart = nextSub ? nextSub.pageNumber : nextStart

          if (pageNumber >= sub.pageNumber && pageNumber < nextSubStart) {
            activeSection = sub
            break
          }
        }
      }
      break
    }
  }

  return {
    chapter: activeChapter ? activeChapter.title : null,
    section: activeSection ? activeSection.title : null,
  }
}
