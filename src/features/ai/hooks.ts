import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { requestStudyQuiz, requestTranslation, requestTutorExplanation } from './api'
import { AI_CONTEXT_LIMITS, parseRawTextToTutorData } from './context'
import type {
  ExplainSelectionInput,
  GenerateQuizInput,
  StudyQuestionCount,
  StudyQuizData,
  StudyQuizStatus,
  TranslationSourceLang,
  TranslationStatus,
  TutorExplanationData,
} from './types'

const MAX_TRANSLATION_CACHE = 200
const translationCache = new Map<string, string>()

function getCachedTranslation(key: string): string | undefined {
  const value = translationCache.get(key)
  if (value !== undefined) {
    translationCache.delete(key)
    translationCache.set(key, value)
  }
  return value
}

function setCachedTranslation(key: string, value: string): void {
  if (translationCache.size >= MAX_TRANSLATION_CACHE) {
    const oldest = translationCache.keys().next().value
    if (oldest !== undefined) translationCache.delete(oldest)
  }
  translationCache.set(key, value)
}

interface CachedExplanation {
  data: TutorExplanationData | null
  rawText: string | null
}

const MAX_EXPLAIN_CACHE = 100
const explanationCache = new Map<string, CachedExplanation>()

function normalizeKeyPart(value?: string | null): string {
  if (!value) return ''
  return value
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '')
    .toLowerCase()
}

function buildExplainCacheKey(input: ExplainSelectionInput): string {
  const book = normalizeKeyPart(input.bookTitle)
  const chapter = normalizeKeyPart(input.chapter)
  const text = normalizeKeyPart(input.selectedText)
  return `${book}|${chapter}|${text}`
}

function getCachedExplanation(key: string): CachedExplanation | undefined {
  const entry = explanationCache.get(key)
  if (entry) {
    explanationCache.delete(key)
    explanationCache.set(key, entry)
  }
  return entry
}

function setCachedExplanation(key: string, value: CachedExplanation): void {
  if (explanationCache.size >= MAX_EXPLAIN_CACHE) {
    const oldest = explanationCache.keys().next().value
    if (oldest !== undefined) explanationCache.delete(oldest)
  }
  explanationCache.set(key, value)
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'AbortError')
}

export function useTranslation() {
  const [status, setStatus] = useState<TranslationStatus>('idle')
  const [sourceLang, setSourceLang] = useState<TranslationSourceLang>('en')
  const [translatedText, setTranslatedText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const reset = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setStatus('idle')
    setTranslatedText(null)
    setError(null)
  }, [])

  const translate = useCallback(
    async (text: string, overrideSourceLang?: TranslationSourceLang) => {
      const normalized = text.replace(/\s+/g, ' ').trim()
      if (!normalized) return

      const effectiveSource = overrideSourceLang ?? sourceLang
      if (overrideSourceLang && overrideSourceLang !== sourceLang) {
        setSourceLang(overrideSourceLang)
      }

      const cacheKey = `${effectiveSource}|pt-BR|${normalized.toLowerCase()}`
      const cached = getCachedTranslation(cacheKey)
      if (cached) {
        setError(null)
        setTranslatedText(cached)
        setStatus('success')
        return
      }

      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      setStatus('loading')
      setError(null)
      setTranslatedText(null)

      try {
        const res = await requestTranslation(
          {
            text: normalized,
            sourceLang: effectiveSource,
            targetLang: 'pt-BR',
          },
          controller.signal
        )

        setCachedTranslation(cacheKey, res.translated)
        setTranslatedText(res.translated)
        setStatus('success')
      } catch (err: unknown) {
        if (controller.signal.aborted || isAbortError(err)) return
        setError(err instanceof Error ? err.message : 'Erro ao conectar com o serviço de tradução.')
        setStatus('error')
      }
    },
    [sourceLang]
  )

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  return {
    status,
    sourceLang,
    setSourceLang,
    translatedText,
    error,
    translate,
    reset,
  }
}

export function useTutorExplain() {
  const [isExplaining, setIsExplaining] = useState(false)
  const [tutorData, setTutorData] = useState<TutorExplanationData | null>(null)
  const [tutorRawText, setTutorRawText] = useState<string | null>(null)
  const [tutorError, setTutorError] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const reset = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setIsExplaining(false)
    setTutorData(null)
    setTutorRawText(null)
    setTutorError(null)
  }, [])

  const explain = useCallback(
    async (input: ExplainSelectionInput, options?: { skipCache?: boolean }) => {
      const selectedText = input.selectedText.replace(/\s+/g, ' ').trim()
      if (!selectedText) return

      const cacheKey = buildExplainCacheKey({ ...input, selectedText })
      if (!options?.skipCache) {
        const cached = getCachedExplanation(cacheKey)
        if (cached) {
          setTutorError(null)
          setTutorData(cached.data)
          setTutorRawText(cached.rawText)
          setIsExplaining(false)
          return
        }
      }

      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      setIsExplaining(true)
      setTutorError(null)
      setTutorData(null)
      setTutorRawText(null)

      try {
        const payload = await requestTutorExplanation(
          {
            ...input,
            selectedText,
            skipCache: Boolean(options?.skipCache),
          },
          controller.signal
        )

        const resolvedData = payload.data ?? parseRawTextToTutorData(payload.rawText)
        const result: CachedExplanation = {
          data: resolvedData,
          rawText: resolvedData ? null : payload.rawText ?? null,
        }

        setCachedExplanation(cacheKey, result)
        setTutorData(result.data)
        setTutorRawText(result.rawText)
      } catch (err: unknown) {
        if (controller.signal.aborted || isAbortError(err)) return
        setTutorError(err instanceof Error ? err.message : 'Erro ao conectar com o Tutor de IA.')
      } finally {
        if (abortControllerRef.current === controller) {
          setIsExplaining(false)
        }
      }
    },
    []
  )

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  return {
    isExplaining,
    tutorData,
    tutorRawText,
    tutorError,
    explain,
    reset,
  }
}

export function useStudyQuiz() {
  const [status, setStatus] = useState<StudyQuizStatus>('idle')
  const [questionCount, setQuestionCount] = useState<StudyQuestionCount>(3)
  const [quiz, setQuiz] = useState<StudyQuizData | null>(null)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [error, setError] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const resetQuiz = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setStatus('idle')
    setQuiz(null)
    setCurrentIndex(0)
    setAnswers({})
    setError(null)
  }, [])

  const generateQuiz = useCallback(
    async (input: GenerateQuizInput, options?: { skipCache?: boolean }) => {
      const cleanedExcerpt = input.readExcerpt.replace(/\s+/g, ' ').trim()
      if (cleanedExcerpt.length < AI_CONTEXT_LIMITS.minQuizExcerptChars) {
        setError(
          'Leia um pouco mais da página ou capítulo para gerar perguntas sobre o conteúdo.'
        )
        setStatus('error')
        return
      }

      const targetCount = input.questionCount ?? questionCount
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      setStatus('loading')
      setError(null)
      setQuiz(null)
      setCurrentIndex(0)
      setAnswers({})

      try {
        const payload = await requestStudyQuiz(
          {
            ...input,
            readExcerpt: cleanedExcerpt,
            questionCount: targetCount,
            skipCache: Boolean(options?.skipCache),
          },
          controller.signal
        )

        setQuiz(payload.quiz)
        setStatus('quiz')
      } catch (err: unknown) {
        if (controller.signal.aborted || isAbortError(err)) return
        setError(err instanceof Error ? err.message : 'Erro ao conectar com o Tutor de IA.')
        setStatus('error')
      }
    },
    [questionCount]
  )

  const selectAnswer = useCallback(
    (optionIndex: number) => {
      if (status !== 'quiz' || !quiz) return
      setAnswers((prev) => {
        if (prev[currentIndex] !== undefined) return prev
        return { ...prev, [currentIndex]: optionIndex }
      })
    },
    [currentIndex, quiz, status]
  )

  const nextQuestion = useCallback(() => {
    if (!quiz) return
    if (currentIndex + 1 < quiz.questions.length) {
      setCurrentIndex((prev) => prev + 1)
    } else {
      setStatus('summary')
    }
  }, [currentIndex, quiz])

  const score = useMemo(() => {
    if (!quiz) return 0
    return quiz.questions.reduce((acc, q, idx) => {
      return acc + (answers[idx] === q.correctIndex ? 1 : 0)
    }, 0)
  }, [answers, quiz])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  return {
    status,
    isGenerating: status === 'loading',
    questionCount,
    setQuestionCount,
    quiz,
    currentIndex,
    answers,
    score,
    error,
    generateQuiz,
    selectAnswer,
    nextQuestion,
    resetQuiz,
  }
}
