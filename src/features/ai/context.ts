import type {
  ExplainSelectionInput,
  SelectionWordRange,
  TutorBulletItem,
  TutorExplanationData,
} from './types'

export interface WordLike {
  p: string
}

export interface BookmarkLike {
  selectedText: string
  wordIndex: number
  endWordIndex?: number | null
}

export const AI_CONTEXT_LIMITS = {
  maxTranslateChars: 500,
  maxExplainSelectedChars: 350,
  maxExplainContextChars: 600,
  minQuizExcerptChars: 80,
  maxQuizExcerptChars: 2400,
  maxQuizHighlights: 3,
  maxHighlightChars: 160,
  maxMetaChars: 200,
} as const

const SENTENCE_END_RE = /[.!?…]["')\]»”’]*$/

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function isSentenceEndToken(token: string): boolean {
  const trimmed = token.trim()
  if (!trimmed) return false
  return SENTENCE_END_RE.test(trimmed)
}

export function getSelectedTextFromRange(
  words: readonly WordLike[],
  range: SelectionWordRange | null | undefined,
  maxChars?: number
): string {
  if (!range || words.length === 0) return ''
  const start = Math.max(0, Math.min(words.length - 1, Math.min(range.start, range.end)))
  const end = Math.max(0, Math.min(words.length - 1, Math.max(range.start, range.end)))
  const parts: string[] = []
  for (let i = start; i <= end; i++) {
    const token = words[i]?.p?.trim()
    if (token) parts.push(token)
  }
  const joined = normalizeWhitespace(parts.join(' '))
  if (typeof maxChars === 'number' && joined.length > maxChars) {
    return trimAtWordBoundary(joined, maxChars)
  }
  return joined
}

function trimAtWordBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const sliced = text.slice(0, maxChars).trimEnd()
  const lastSpace = sliced.lastIndexOf(' ')
  if (lastSpace > Math.floor(maxChars * 0.6)) {
    return sliced.slice(0, lastSpace).trimEnd()
  }
  return sliced
}

/**
 * Expands a single tapped/long-pressed word index to the enclosing sentence
 * bounded by `.`, `!`, `?`, or `…`, while guaranteeing the resulting text
 * never exceeds `maxChars` (default 350).
 */
export function expandWordToSentenceRange(
  words: readonly WordLike[],
  wordIndex: number,
  maxChars: number = AI_CONTEXT_LIMITS.maxExplainSelectedChars
): SelectionWordRange {
  if (words.length === 0) {
    return { start: 0, end: 0 }
  }

  const clamped = Math.max(0, Math.min(words.length - 1, Math.floor(wordIndex)))
  let start = clamped
  let end = clamped

  // Scan left until the previous token ends a sentence
  while (start > 0 && !isSentenceEndToken(words[start - 1].p)) {
    start--
  }

  // Scan right until the current token ends a sentence
  while (end < words.length - 1 && !isSentenceEndToken(words[end].p)) {
    end++
  }

  // Enforce maxChars while keeping `clamped` inside [start, end]
  while (start < end && getSelectedTextFromRange(words, { start, end }).length > maxChars) {
    const distLeft = clamped - start
    const distRight = end - clamped
    if (distRight >= distLeft && end > clamped) {
      end--
    } else if (start < clamped) {
      start++
    } else {
      break
    }
  }

  return { start, end }
}

function trimToSentenceWindow(text: string, maxChars: number): string {
  const normalized = normalizeWhitespace(text)
  if (normalized.length <= maxChars) return normalized

  // Prefer cutting cleanly at sentence boundaries near the outer edges
  const excess = normalized.length - maxChars
  const leftCutTarget = Math.floor(excess / 2)
  const rightCutTarget = normalized.length - Math.ceil(excess / 2)

  let startIdx = leftCutTarget
  const sentenceStartMatch = normalized.slice(leftCutTarget, Math.min(normalized.length, leftCutTarget + 120)).search(/[.!?…]\s+/)
  if (sentenceStartMatch >= 0) {
    const candidate = leftCutTarget + sentenceStartMatch + 2
    if (rightCutTarget - candidate >= Math.floor(maxChars * 0.55)) {
      startIdx = candidate
    }
  } else {
    const nextSpace = normalized.indexOf(' ', leftCutTarget)
    if (nextSpace > 0 && nextSpace - leftCutTarget < 30) {
      startIdx = nextSpace + 1
    }
  }

  const maxEndIdx = Math.min(normalized.length, startIdx + maxChars)
  let candidate = normalized.slice(startIdx, maxEndIdx).trim()

  if (maxEndIdx < normalized.length) {
    const lastSentenceEnd = Math.max(
      candidate.lastIndexOf('. '),
      candidate.lastIndexOf('! '),
      candidate.lastIndexOf('? '),
      candidate.lastIndexOf('… ')
    )
    if (lastSentenceEnd >= Math.floor(maxChars * 0.6)) {
      candidate = candidate.slice(0, lastSentenceEnd + 1).trim()
    } else {
      candidate = trimAtWordBoundary(candidate, maxChars)
    }
  }

  return candidate.slice(0, maxChars).trim()
}

/**
 * Builds the adaptive surrounding context for POST /api/ai/explain:
 * - 1-2 words: +/- 18 words
 * - 3-12 words: +/- 15 words
 * - 13+ words: +/- 30 words
 * Trimmed cleanly at sentence boundaries and strictly capped at 600 chars.
 */
export function buildSelectionContext(
  words: readonly WordLike[],
  range: SelectionWordRange,
  activeWordIndex: number,
  bookTitle?: string | null,
  chapter?: string | null
): ExplainSelectionInput {
  if (words.length === 0) {
    return {
      selectedText: '',
      surroundingContext: null,
      bookTitle: bookTitle?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || null,
      chapter: chapter?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || null,
    }
  }

  const fallbackIdx = Math.max(0, Math.min(words.length - 1, Math.floor(activeWordIndex || 0)))
  const rawStart = Number.isFinite(range.start) ? range.start : fallbackIdx
  const rawEnd = Number.isFinite(range.end) ? range.end : rawStart
  const start = Math.max(0, Math.min(words.length - 1, Math.min(rawStart, rawEnd)))
  const end = Math.max(0, Math.min(words.length - 1, Math.max(rawStart, rawEnd)))

  const selectedText = getSelectedTextFromRange(
    words,
    { start, end },
    AI_CONTEXT_LIMITS.maxExplainSelectedChars
  )

  const selectedWordCount = end - start + 1
  const radius = selectedWordCount <= 2 ? 18 : selectedWordCount <= 12 ? 15 : 30

  let ctxStart = Math.max(0, start - radius)
  let ctxEnd = Math.min(words.length - 1, end + radius)

  // Snap outer edges toward nearest sentence boundary within a small slack window
  let slackLeft = 0
  while (ctxStart > 0 && slackLeft < 10 && !isSentenceEndToken(words[ctxStart - 1].p)) {
    ctxStart--
    slackLeft++
  }

  let slackRight = 0
  while (ctxEnd < words.length - 1 && slackRight < 10 && !isSentenceEndToken(words[ctxEnd].p)) {
    ctxEnd++
    slackRight++
  }

  const rawContext = getSelectedTextFromRange(words, { start: ctxStart, end: ctxEnd })
  const surroundingContext = rawContext
    ? trimToSentenceWindow(rawContext, AI_CONTEXT_LIMITS.maxExplainContextChars)
    : null

  return {
    selectedText,
    surroundingContext,
    bookTitle: bookTitle?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || null,
    chapter: chapter?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || null,
  }
}

export interface ChapterLike {
  id: string
  title: string
  wordIndex: number
  endWordIndex: number
}

export interface BuildQuizExcerptParams {
  words: readonly WordLike[]
  activeWordIndex: number
  visiblePageEndWordIndex?: number
  bookmarks?: readonly BookmarkLike[]
  bookTitle?: string | null
  chapter?: string | null
  chapters?: readonly ChapterLike[]
  targetChapterId?: string | null
}

export interface BuildQuizExcerptResult {
  readExcerpt: string
  bookTitle: string | null
  chapter: string | null
  highlights: string[]
  maxReadIndex: number
}

/**
 * Builds an anti-spoiler reading excerpt for POST /api/ai/quiz.
 * Never includes any word past `max(activeWordIndex, visiblePageEndWordIndex)`,
 * caps the excerpt at 2400 characters snapped to a sentence boundary when possible,
 * and includes at most 3 recent highlights already read by the user.
 */
export function buildReadExcerptForQuiz({
  words,
  activeWordIndex,
  visiblePageEndWordIndex = 0,
  bookmarks = [],
  bookTitle,
  chapter,
  chapters = [],
  targetChapterId = null,
}: BuildQuizExcerptParams): BuildQuizExcerptResult {
  const cleanTitle = bookTitle?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || null
  let cleanChapter = chapter?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || null

  if (words.length === 0) {
    return {
      readExcerpt: '',
      bookTitle: cleanTitle,
      chapter: cleanChapter,
      highlights: [],
      maxReadIndex: -1,
    }
  }

  const safeActive = Number.isFinite(activeWordIndex) ? Math.floor(activeWordIndex) : 0
  const safePageEnd = Number.isFinite(visiblePageEndWordIndex)
    ? Math.floor(visiblePageEndWordIndex)
    : 0
  const maxReadIndex = Math.max(0, Math.min(words.length - 1, Math.max(safeActive, safePageEnd)))

  // Strictly anti-spoiler chapter boundaries: never cross maxReadIndex
  let minAllowedStart = 0
  let sliceEnd = maxReadIndex

  if (chapters.length > 0) {
    const readChapters = chapters.filter((ch) => ch.wordIndex <= maxReadIndex)

    if (targetChapterId) {
      const target = readChapters.find((ch) => ch.id === targetChapterId)
      if (target) {
        minAllowedStart = Math.max(0, target.wordIndex)
        sliceEnd = Math.min(maxReadIndex, Math.max(minAllowedStart, target.endWordIndex))
        cleanChapter = target.title.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || cleanChapter
      }
    } else if (readChapters.length > 0) {
      // Isolate current chapter so quiz never mixes end of previous chapter
      let currentChapter = readChapters[0]
      for (let i = readChapters.length - 1; i >= 0; i--) {
        if (readChapters[i].wordIndex <= maxReadIndex) {
          currentChapter = readChapters[i]
          break
        }
      }
      const chapterStart = Math.max(0, currentChapter.wordIndex)
      const chapterExcerptChars = getSelectedTextFromRange(words, {
        start: chapterStart,
        end: maxReadIndex,
      }).length
      if (chapterExcerptChars >= AI_CONTEXT_LIMITS.minQuizExcerptChars) {
        minAllowedStart = chapterStart
        cleanChapter =
          currentChapter.title.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) || cleanChapter
      }
    }
  }

  // Walk backwards from sliceEnd down to minAllowedStart collecting up to maxQuizExcerptChars
  const collected: string[] = []
  let totalChars = 0
  let startIdx = sliceEnd

  for (let i = sliceEnd; i >= minAllowedStart; i--) {
    const token = words[i]?.p?.trim()
    if (!token) {
      startIdx = i
      continue
    }
    const nextLength = totalChars === 0 ? token.length : totalChars + 1 + token.length
    if (nextLength > AI_CONTEXT_LIMITS.maxQuizExcerptChars) {
      break
    }
    collected.push(token)
    totalChars = nextLength
    startIdx = i
  }

  collected.reverse()
  let readExcerpt = normalizeWhitespace(collected.join(' '))

  // If we hit the cap before minAllowedStart, trim leading partial sentence cleanly
  if (startIdx > minAllowedStart && readExcerpt.length >= AI_CONTEXT_LIMITS.minQuizExcerptChars) {
    const firstSentenceBreak = readExcerpt.search(/[.!?…]\s+/)
    if (firstSentenceBreak >= 0) {
      const candidate = readExcerpt.slice(firstSentenceBreak + 2).trim()
      if (candidate.length >= AI_CONTEXT_LIMITS.minQuizExcerptChars) {
        readExcerpt = candidate
      }
    }
  }

  if (readExcerpt.length > AI_CONTEXT_LIMITS.maxQuizExcerptChars) {
    readExcerpt = readExcerpt.slice(readExcerpt.length - AI_CONTEXT_LIMITS.maxQuizExcerptChars).trim()
  }

  // Only include highlights strictly within the selected & already-read frontier (anti-spoiler)
  const seenHighlights = new Set<string>()
  const highlights = bookmarks
    .filter((b) => {
      const endIdx = b.endWordIndex != null ? Math.max(b.wordIndex, b.endWordIndex) : b.wordIndex
      return (
        b.wordIndex >= minAllowedStart &&
        endIdx <= sliceEnd &&
        Boolean(b.selectedText?.trim())
      )
    })
    .sort((a, b) => b.wordIndex - a.wordIndex)
    .map((b) => normalizeWhitespace(b.selectedText).slice(0, AI_CONTEXT_LIMITS.maxHighlightChars))
    .filter((text) => {
      if (!text) return false
      const key = text.toLowerCase()
      if (seenHighlights.has(key)) return false
      seenHighlights.add(key)
      return true
    })
    .slice(0, AI_CONTEXT_LIMITS.maxQuizHighlights)

  return {
    readExcerpt,
    bookTitle: cleanTitle,
    chapter: cleanChapter,
    highlights,
    maxReadIndex,
  }
}

function stripMarkdownBold(value: string): string {
  return value.replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1').trim()
}

/**
 * Resilient parser that turns free-form / markdown AI responses into structured
 * `TutorExplanationData` when the backend returns `data: null` with `rawText`.
 */
export function parseRawTextToTutorData(
  rawText: string | null | undefined
): TutorExplanationData | null {
  if (!rawText || !rawText.trim()) return null

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json|markdown|md)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  // 1. Try JSON extraction first in case the model wrapped valid JSON
  const firstBrace = cleaned.indexOf('{')
  const lastBrace = cleaned.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        const headline = typeof parsed.headline === 'string' ? parsed.headline.trim() : undefined
        const intro = typeof parsed.intro === 'string' ? parsed.intro.trim() : undefined
        const conclusion =
          typeof parsed.conclusion === 'string' ? parsed.conclusion.trim() : undefined
        const bullets: TutorBulletItem[] | undefined = Array.isArray(parsed.bullets)
          ? parsed.bullets
              .map((item): TutorBulletItem | null => {
                if (!item || typeof item !== 'object') return null
                const record = item as Record<string, unknown>
                const text = typeof record.text === 'string' ? record.text.trim() : ''
                if (!text) return null
                const label =
                  typeof record.label === 'string' && record.label.trim()
                    ? record.label.trim()
                    : undefined
                return label ? { label, text } : { text }
              })
              .filter((x): x is TutorBulletItem => x !== null)
          : undefined

        if (headline || intro || (bullets && bullets.length > 0) || conclusion) {
          return {
            ...(headline ? { headline } : {}),
            ...(intro ? { intro } : {}),
            ...(bullets && bullets.length > 0 ? { bullets } : {}),
            ...(conclusion ? { conclusion } : {}),
          }
        }
      }
    } catch {
      // Fall through to markdown/plain-text parser
    }
  }

  // 2. Parse markdown headings, bullet lists, and paragraphs
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (lines.length === 0) return null

  const preBulletParagraphs: string[] = []
  const bullets: TutorBulletItem[] = []
  const postBulletParagraphs: string[] = []
  let seenBullet = false

  for (const line of lines) {
    const bulletMatch = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/)
    if (bulletMatch) {
      seenBullet = true
      const body = bulletMatch[1].trim()
      const boldLabelMatch = body.match(/^\*\*(.+?)\*\*[:\s—–-]+(.+)$/)
      if (boldLabelMatch) {
        bullets.push({
          label: boldLabelMatch[1].replace(/:$/, '').trim(),
          text: stripMarkdownBold(boldLabelMatch[2]),
        })
      } else {
        const plainLabelMatch = body.match(/^([^:]{2,55}):\s+(.+)$/)
        if (plainLabelMatch) {
          bullets.push({
            label: stripMarkdownBold(plainLabelMatch[1]),
            text: stripMarkdownBold(plainLabelMatch[2]),
          })
        } else {
          bullets.push({ text: stripMarkdownBold(body) })
        }
      }
      continue
    }

    const cleanLine = stripMarkdownBold(line.replace(/^#+\s*/, ''))
    if (!cleanLine) continue

    if (seenBullet) {
      postBulletParagraphs.push(cleanLine)
    } else {
      preBulletParagraphs.push(cleanLine)
    }
  }

  let headline: string | undefined
  let intro: string | undefined
  let conclusion: string | undefined

  if (preBulletParagraphs.length === 1) {
    if (bullets.length > 0 && preBulletParagraphs[0].length <= 160) {
      headline = preBulletParagraphs[0]
    } else if (preBulletParagraphs[0].length <= 120) {
      headline = preBulletParagraphs[0]
    } else {
      intro = preBulletParagraphs[0]
    }
  } else if (preBulletParagraphs.length >= 2) {
    headline = preBulletParagraphs[0]
    if (bullets.length > 0) {
      intro = preBulletParagraphs.slice(1).join(' ')
    } else if (preBulletParagraphs.length === 2) {
      intro = preBulletParagraphs[1]
    } else {
      intro = preBulletParagraphs.slice(1, -1).join(' ')
      conclusion = preBulletParagraphs[preBulletParagraphs.length - 1]
    }
  }

  if (postBulletParagraphs.length > 0) {
    conclusion = postBulletParagraphs.join(' ')
  }

  if (!headline && !intro && bullets.length === 0 && !conclusion) {
    return null
  }

  return {
    ...(headline ? { headline } : {}),
    ...(intro ? { intro } : {}),
    ...(bullets.length > 0 ? { bullets } : {}),
    ...(conclusion ? { conclusion } : {}),
  }
}
