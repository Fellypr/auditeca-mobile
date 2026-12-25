export type AiOptionAction = 'highlight' | 'explain' | 'translate'

export interface SelectionWordRange {
  start: number
  end: number
}

export type TranslationStatus = 'idle' | 'loading' | 'success' | 'error'

export type TranslationSourceLang = 'en' | 'auto'

export interface TranslateRequest {
  text: string
  sourceLang?: TranslationSourceLang | string
  targetLang?: string
}

export interface TranslateResponse {
  original: string
  translated: string
  sourceLang: string
  targetLang: string
  cached?: boolean
}

export interface TutorBulletItem {
  label?: string
  text: string
}

export interface TutorExplanationData {
  headline?: string
  intro?: string
  bullets?: TutorBulletItem[]
  conclusion?: string
}

export interface ExplainSelectionInput {
  selectedText: string
  surroundingContext?: string | null
  bookTitle?: string | null
  chapter?: string | null
  skipCache?: boolean
}

export interface ExplainResponse {
  data: TutorExplanationData | null
  rawText: string | null
  cached?: boolean
  mode?: 'short' | 'medium' | string
}

export interface StudyQuizQuestion {
  id: string
  question: string
  options: [string, string, string, string]
  correctIndex: 0 | 1 | 2 | 3
  explanation: string
}

export interface StudyQuizData {
  topic: string
  questions: StudyQuizQuestion[]
}

export type StudyQuizStatus = 'idle' | 'loading' | 'quiz' | 'summary' | 'error'

export type StudyQuestionCount = 3 | 4 | 5

export interface GenerateQuizInput {
  readExcerpt: string
  bookTitle?: string | null
  chapter?: string | null
  highlights?: string[] | null
  questionCount?: StudyQuestionCount
  skipCache?: boolean
}

export interface StudyQuizResponse {
  quiz: StudyQuizData
  cached?: boolean
}
