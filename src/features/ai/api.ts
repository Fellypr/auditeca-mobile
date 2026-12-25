import { ApiError, apiFetch } from '@/shared/api/client'
import { AI_CONTEXT_LIMITS } from './context'
import type {
  ExplainResponse,
  ExplainSelectionInput,
  GenerateQuizInput,
  StudyQuizResponse,
  TranslateRequest,
  TranslateResponse,
} from './types'

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = 'name' in error ? String((error as { name?: unknown }).name) : ''
  return name === 'AbortError'
}

function extractRetryAfterSeconds(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null
  if ('retryAfterSeconds' in data) {
    const val = Number((data as { retryAfterSeconds?: unknown }).retryAfterSeconds)
    if (Number.isFinite(val) && val > 0) return Math.ceil(val)
  }
  return null
}

function mapAiApiError(error: unknown, fallbackMessage: string, signal?: AbortSignal): Error {
  if (signal?.aborted || isAbortError(error)) {
    const abortErr = new Error('Requisição cancelada.')
    abortErr.name = 'AbortError'
    return abortErr
  }

  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return new Error('Sua sessão expirou. Faça login novamente para usar os recursos de IA.')
    }
    if (error.status === 429) {
      const retrySec = extractRetryAfterSeconds(error.data)
      return new Error(
        retrySec
          ? `Muitas solicitações no momento. Aguarde ${retrySec}s e tente novamente.`
          : 'Muitas solicitações no momento. Aguarde alguns segundos e tente novamente.'
      )
    }
    if (error.status === 0 || error.status === 408) {
      return new Error(
        'Sem conexão com a internet. Verifique sua rede para usar os recursos de IA.'
      )
    }
    return new Error(error.message || fallbackMessage)
  }

  return new Error(error instanceof Error ? error.message : fallbackMessage)
}

export async function requestTranslation(
  input: TranslateRequest,
  signal?: AbortSignal
): Promise<TranslateResponse> {
  const normalized = input.text.replace(/\s+/g, ' ').trim().slice(0, AI_CONTEXT_LIMITS.maxTranslateChars)
  if (!normalized) {
    throw new Error('Selecione uma palavra ou frase para traduzir.')
  }

  try {
    const payload = await apiFetch<TranslateResponse>('/api/translate', {
      method: 'POST',
      timeoutMs: 15000,
      signal,
      body: {
        text: normalized,
        sourceLang: input.sourceLang || 'en',
        targetLang: input.targetLang || 'pt-BR',
      },
    })

    if (!payload || typeof payload.translated !== 'string' || !payload.translated.trim()) {
      throw new Error('Não foi possível traduzir este trecho agora.')
    }

    return payload
  } catch (error) {
    throw mapAiApiError(error, 'Não foi possível traduzir este trecho agora.', signal)
  }
}

export async function requestTutorExplanation(
  input: ExplainSelectionInput,
  signal?: AbortSignal
): Promise<ExplainResponse> {
  const selectedText = input.selectedText
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, AI_CONTEXT_LIMITS.maxExplainSelectedChars)

  if (!selectedText) {
    throw new Error('Selecione um trecho para explicar.')
  }

  try {
    const payload = await apiFetch<ExplainResponse>('/api/ai/explain', {
      method: 'POST',
      timeoutMs: 30000,
      signal,
      body: {
        selectedText,
        surroundingContext:
          input.surroundingContext?.trim().slice(0, AI_CONTEXT_LIMITS.maxExplainContextChars) ?? null,
        bookTitle: input.bookTitle?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) ?? null,
        chapter: input.chapter?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) ?? null,
        skipCache: Boolean(input.skipCache),
      },
    })

    if (!payload || (!payload.data && !payload.rawText)) {
      throw new Error('Não foi possível gerar a explicação agora. Tente novamente.')
    }

    return payload
  } catch (error) {
    throw mapAiApiError(error, 'Não foi possível gerar a explicação agora. Tente novamente.', signal)
  }
}

export async function requestStudyQuiz(
  input: GenerateQuizInput,
  signal?: AbortSignal
): Promise<StudyQuizResponse> {
  const readExcerpt = input.readExcerpt
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, AI_CONTEXT_LIMITS.maxQuizExcerptChars)

  if (readExcerpt.length < AI_CONTEXT_LIMITS.minQuizExcerptChars) {
    throw new Error('Leia um pouco mais da página ou capítulo para gerar perguntas sobre o conteúdo.')
  }

  try {
    const payload = await apiFetch<StudyQuizResponse>('/api/ai/quiz', {
      method: 'POST',
      timeoutMs: 35000,
      signal,
      body: {
        readExcerpt,
        questionCount: input.questionCount ?? 3,
        bookTitle: input.bookTitle?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) ?? null,
        chapter: input.chapter?.trim().slice(0, AI_CONTEXT_LIMITS.maxMetaChars) ?? null,
        highlights: input.highlights?.slice(0, AI_CONTEXT_LIMITS.maxQuizHighlights) ?? null,
        skipCache: Boolean(input.skipCache),
      },
    })

    if (!payload?.quiz || !Array.isArray(payload.quiz.questions) || payload.quiz.questions.length === 0) {
      throw new Error('Não foi possível gerar as perguntas agora. Tente novamente.')
    }

    return payload
  } catch (error) {
    throw mapAiApiError(error, 'Não foi possível gerar as perguntas agora. Tente novamente.', signal)
  }
}
