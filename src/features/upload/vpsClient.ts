import { Platform } from 'react-native'
import { File as ExpoFile, UploadTask, UploadType } from 'expo-file-system'
import { ApiError, apiFetch } from '@/shared/api/client'
import { kv } from '@/shared/storage/kv'
import { useAuthStore } from '@/features/auth/store'
import type { BookRecord } from '@/types'

export const DEFAULT_VPS_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_AUDIOBOOK_API_URL?.trim()) ||
  'https://auditeca-api.duckdns.org'
export const VPS_URL_STORAGE_KEY = 'auditeca_vps_url'
export const TRACKED_TASKS_KEY = 'auditeca_tracked_tasks'

export interface VoiceOption {
  id: string
  name: string
  shortLabel: string
  description: string
  locale: 'PT-BR' | 'PT-PT'
}

export const VOZES_DISPONIVEIS: VoiceOption[] = [
  {
    id: 'pt-BR-AntonioNeural',
    name: 'Antônio',
    shortLabel: 'Antônio',
    description: 'Masculino · Natural e expressivo',
    locale: 'PT-BR',
  },
  {
    id: 'pt-BR-FranciscaNeural',
    name: 'Francisca',
    shortLabel: 'Francisca',
    description: 'Feminino · Fluido e profissional',
    locale: 'PT-BR',
  },
  {
    id: 'pt-BR-ThalitaNeural',
    name: 'Thalita',
    shortLabel: 'Thalita',
    description: 'Feminino · Expressivo e jovem',
    locale: 'PT-BR',
  },
  {
    id: 'pt-PT-DuarteNeural',
    name: 'Duarte',
    shortLabel: 'Duarte',
    description: 'Masculino · Português de Portugal',
    locale: 'PT-PT',
  },
  {
    id: 'pt-PT-RaquelNeural',
    name: 'Raquel',
    shortLabel: 'Raquel',
    description: 'Feminino · Português de Portugal',
    locale: 'PT-PT',
  },
]

export interface SpeedOption {
  value: string
  label: string
}

export const SPEED_OPTIONS: SpeedOption[] = [
  { value: '-20%', label: '-20%' },
  { value: '-10%', label: '-10%' },
  { value: '+0%', label: 'Normal' },
  { value: '+10%', label: '+10%' },
  { value: '+20%', label: '+20%' },
  { value: '+30%', label: '+30%' },
]

export interface PickedFile {
  uri: string
  name: string
  mimeType?: string | null
  size?: number | null
  file?: File | null
}

export interface VpsLogEntry {
  id: string
  tempo: string
  nivel: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS' | string
  mensagem: string
}

export interface StartAiJobParams {
  file: PickedFile
  voz: string
  rate: string
  pitch?: string
  termoCabecalho?: string
  paginaInicial?: number
  paginaFinal?: number
  vpsUrl?: string
  signal?: AbortSignal
}

export interface StartAiJobResponse {
  jobId: string
  nomeLivro: string
  totalPartes: number
  statusUrl: string
  audioUrl: string
  mapaUrl: string
}

export interface VpsJobStatusResponse {
  status: string
  progresso?: number
  partes_concluidas?: number
  total_partes?: number
  mensagem?: string
  liberado_parcial?: boolean
  download_audio_url?: string
  download_mapa_url?: string
  duracao_segundos?: number
  duracao_minutos?: number
  logs_recentes?: {
    tipo?: string
    nivel?: string
    tempo?: string
    mensagem?: string
    partes_concluidas?: number
  }[]
}

export interface RegisterBookPayload {
  name: string
  audioUrl: string
  jsonUrl: string
  pdfUrl?: string | null
  coverUrl?: string | null
  accentColor?: string | null
  replaceExisting?: boolean
  status?: 'processando' | 'concluido'
  jobId?: string | null
  completedParts?: number
  totalParts?: number
  durationSeconds?: number | null
}

export interface SyncJobResult {
  success: boolean
  updated?: boolean
  status?: string
  completedParts?: number
  totalParts?: number
  durationSeconds?: number | null
  book?: BookRecord
  error?: string
}

export class BookConflictError extends Error {
  existingBook: { id: string; name: string }

  constructor(message: string, existingBook: { id: string; name: string }) {
    super(message)
    this.name = 'BookConflictError'
    this.existingBook = existingBook
  }
}

export function cleanFileNameToTitle(fileName: string): string {
  return fileName
    .replace(/\.(json|mp3|wav|m4a|aac|ogg|flac|opus|pdf|docx)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
}

export function normalizeVpsUrl(url?: string | null): string {
  let raw = (url || DEFAULT_VPS_URL).trim()
  if (!raw) raw = DEFAULT_VPS_URL
  if (raw.includes('147.15.26.202')) {
    raw = raw.replace(/^https?:\/\/147\.15\.26\.202(:\d+)?/i, DEFAULT_VPS_URL)
  }
  return raw.replace(/\/+$/, '')
}

export function resolveVpsUrl(baseUrl: string, pathOrUrl?: string | null): string {
  if (!pathOrUrl) return ''
  let resolved = pathOrUrl.trim()
  if (resolved.includes('147.15.26.202')) {
    resolved = resolved.replace(/^https?:\/\/147\.15\.26\.202(:\d+)?/i, DEFAULT_VPS_URL)
  }
  if (/^https?:\/\//i.test(resolved)) {
    if (resolved.startsWith('http://') && baseUrl.startsWith('https://')) {
      return resolved.replace(/^http:\/\//i, 'https://')
    }
    return resolved
  }
  const cleanBase = normalizeVpsUrl(baseUrl)
  const cleanPath = resolved.startsWith('/') ? resolved : `/${resolved}`
  return `${cleanBase}${cleanPath}`
}

async function appendPickedFileWeb(
  formData: FormData,
  field: string,
  picked: PickedFile,
  fallbackType: string
): Promise<void> {
  const mime = picked.mimeType || fallbackType
  if (picked.file) {
    formData.append(field, picked.file, picked.name)
    return
  }
  const res = await fetch(picked.uri)
  const blob = await res.blob()
  if (typeof File !== 'undefined') {
    formData.append(
      field,
      new File([blob], picked.name, { type: blob.type || mime }),
      picked.name
    )
  } else {
    formData.append(field, blob, picked.name)
  }
}

interface NativeMultipartOptions {
  url: string
  picked: PickedFile
  fieldName: string
  fallbackMimeType: string
  parameters: Record<string, string>
  signal?: AbortSignal
}

/**
 * Native iOS & Android multipart upload using Expo SDK 58 `UploadTask` + `ExpoFile`.
 * Avoids `expo/src/winter/fetch/convertFormData` rejecting legacy RN `{ uri, name, type }` parts.
 */
async function uploadMultipartNative<T>(
  options: NativeMultipartOptions
): Promise<T> {
  const { url, picked, fieldName, fallbackMimeType, parameters, signal } = options
  const mimeType = picked.mimeType || fallbackMimeType

  const task = new UploadTask(new ExpoFile(picked.uri), url, {
    httpMethod: 'POST',
    uploadType: UploadType.MULTIPART,
    fieldName,
    mimeType,
    parameters,
    sessionType: 'foreground',
    signal,
  })

  try {
    const result = await task.uploadAsync()

    let parsedBody: unknown = null
    if (result.body) {
      try {
        parsedBody = JSON.parse(result.body)
      } catch {
        parsedBody = null
      }
    }

    if (result.status < 200 || result.status >= 300) {
      let errorMsg = `Erro na VPS: ${result.status}`
      if (parsedBody && typeof parsedBody === 'object') {
        const errObj = parsedBody as {
          detail?: string
          mensagem?: string
          error?: string
        }
        errorMsg = errObj.detail || errObj.mensagem || errObj.error || errorMsg
      } else if (result.body?.trim()) {
        errorMsg = `Erro na VPS (${result.status}): ${result.body.slice(0, 160)}`
      }
      throw new Error(errorMsg)
    }

    if (parsedBody === null) {
      throw new Error('A VPS retornou uma resposta inválida (JSON esperado).')
    }

    return parsedBody as T
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err
    }
    if (err instanceof Error && err.message.startsWith('Erro na VPS')) {
      throw err
    }
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`Falha no envio para a VPS (${url}): ${msg}`)
  } finally {
    task.release()
  }
}

/**
 * Starts an Edge-TTS synthesis job on the Auditeca VPS (`POST /processar-livro/`).
 */
export async function startAiGenerationJob(
  params: StartAiJobParams
): Promise<StartAiJobResponse> {
  const baseUrl = normalizeVpsUrl(params.vpsUrl)
  const endpoint = `${baseUrl}/processar-livro/`

  const parameters: Record<string, string> = {
    voz: params.voz || 'pt-BR-AntonioNeural',
    rate: params.rate || '+0%',
    pitch: params.pitch || '+0Hz',
    retornar_mapa_inline: 'false',
  }
  if (params.termoCabecalho?.trim()) {
    parameters.termo_cabecalho = params.termoCabecalho.trim()
  }
  if (params.paginaInicial && params.paginaInicial > 0) {
    parameters.pagina_inicial = String(params.paginaInicial)
  }
  if (params.paginaFinal && params.paginaFinal > 0) {
    parameters.pagina_final = String(params.paginaFinal)
  }

  type RawJobResponse = {
    job_id?: string
    nome_livro?: string
    total_partes?: number
    status_url?: string
    download_audio_url?: string
    download_mapa_url?: string
  }

  let jobData: RawJobResponse

  if (Platform.OS !== 'web') {
    jobData = await uploadMultipartNative<RawJobResponse>({
      url: endpoint,
      picked: params.file,
      fieldName: 'file',
      fallbackMimeType: 'application/pdf',
      parameters,
      signal: params.signal,
    })
  } else {
    const formData = new FormData()
    await appendPickedFileWeb(formData, 'file', params.file, 'application/pdf')
    for (const [key, value] of Object.entries(parameters)) {
      formData.append(key, value)
    }

    let response: Response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        body: formData,
        signal: params.signal,
      })
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err
      }
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(`Falha de conexão com a VPS (${baseUrl}): ${msg}`)
    }

    if (!response.ok) {
      let errorMsg = `Erro na VPS: ${response.status} ${response.statusText}`
      try {
        const errJson = (await response.json()) as {
          detail?: string
          mensagem?: string
          error?: string
        }
        errorMsg = errJson.detail || errJson.mensagem || errJson.error || errorMsg
      } catch {
        // ignore non-json error body
      }
      throw new Error(errorMsg)
    }

    jobData = (await response.json()) as RawJobResponse
  }

  const jobId = jobData.job_id || ''
  if (!jobId) {
    throw new Error('A VPS não retornou o identificador da tarefa (job_id).')
  }

  return {
    jobId,
    nomeLivro: jobData.nome_livro || cleanFileNameToTitle(params.file.name),
    totalPartes: Number(jobData.total_partes) || 0,
    statusUrl: resolveVpsUrl(baseUrl, jobData.status_url || `/status/${jobId}`),
    audioUrl: resolveVpsUrl(
      baseUrl,
      jobData.download_audio_url || `/download/${jobId}/audio`
    ),
    mapaUrl: resolveVpsUrl(
      baseUrl,
      jobData.download_mapa_url || `/download/${jobId}/mapa`
    ),
  }
}

/**
 * Uploads a single file (PDF, audio, or JSON) to the permanent VPS library (`POST /biblioteca/upload`).
 */
export async function uploadFileToVpsBiblioteca(
  file: PickedFile,
  targetFilename: string,
  userId = 'default',
  vpsUrl?: string,
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = normalizeVpsUrl(vpsUrl)
  const endpoint = `${baseUrl}/biblioteca/upload`
  const parameters: Record<string, string> = {
    user_id: userId || 'default',
    filename: targetFilename,
  }

  let data: { url?: string }

  if (Platform.OS !== 'web') {
    data = await uploadMultipartNative<{ url?: string }>({
      url: endpoint,
      picked: file,
      fieldName: 'file',
      fallbackMimeType: 'application/octet-stream',
      parameters,
      signal,
    })
  } else {
    const formData = new FormData()
    formData.append('user_id', parameters.user_id)
    formData.append('filename', parameters.filename)
    await appendPickedFileWeb(formData, 'file', file, 'application/octet-stream')

    const response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
      signal,
    })

    if (!response.ok) {
      throw new Error(`Falha ao enviar ${targetFilename} para a VPS (${response.status})`)
    }

    data = (await response.json()) as { url?: string }
  }

  if (!data.url) {
    throw new Error(`A VPS não retornou a URL do arquivo ${targetFilename}.`)
  }
  return resolveVpsUrl(baseUrl, data.url)
}

/**
 * Fetches live status and recent logs for a VPS job (`GET /status/{jobId}`).
 */
export async function fetchVpsJobStatus(
  jobId: string,
  vpsUrl?: string,
  signal?: AbortSignal
): Promise<VpsJobStatusResponse> {
  const baseUrl = normalizeVpsUrl(vpsUrl)
  const url = `${baseUrl}/status/${encodeURIComponent(jobId)}?_t=${Date.now()}`
  const response = await fetch(url, {
    method: 'GET',
    headers: { 'Cache-Control': 'no-cache' },
    signal,
  })

  if (!response.ok) {
    throw new Error(`VPS retornou status ${response.status}`)
  }

  return (await response.json()) as VpsJobStatusResponse
}

/**
 * Registers or updates a book record in the Auditeca backend (`POST /api/books`).
 * Throws `BookConflictError` on HTTP 409 `BOOK_EXISTS`.
 */
export async function registerBookInBackend(
  payload: RegisterBookPayload
): Promise<BookRecord> {
  try {
    const res = await apiFetch<{ book: BookRecord }>('/api/books', {
      method: 'POST',
      body: payload,
      timeoutMs: 30_000,
    })
    return res.book
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      const data = err.data as {
        code?: string
        error?: string
        book?: { id: string; name: string }
      } | null
      if (data?.book) {
        throw new BookConflictError(
          data.error || `Já existe um livro chamado "${data.book.name}".`,
          data.book
        )
      }
    }
    throw err
  }
}

export interface ManualUploadParams {
  audio: PickedFile
  wordMap: PickedFile
  pdf?: PickedFile | null
  title: string
  coverUrl?: string
  replaceExisting?: boolean
  userId?: string
  vpsUrl?: string
  onStatus?: (status: string) => void
  signal?: AbortSignal
}

/**
 * Uploads manual audiobook files (audio + word-map JSON + optional PDF) to VPS
 * and registers the book in `/api/books`.
 */
export async function uploadManualBook(
  params: ManualUploadParams
): Promise<BookRecord> {
  const sanitized = params.title.trim().replace(/[^a-z0-9_-]+/gi, '_') || 'audiolivro'
  const audioExt = params.audio.name.split('.').pop()?.toLowerCase() || 'mp3'

  let pdfUrl: string | null = null
  if (params.pdf) {
    params.onStatus?.('Enviando PDF original...')
    const pdfExt = params.pdf.name.split('.').pop()?.toLowerCase() || 'pdf'
    pdfUrl = await uploadFileToVpsBiblioteca(
      params.pdf,
      `${sanitized}.${pdfExt}`,
      params.userId,
      params.vpsUrl,
      params.signal
    )
  }

  params.onStatus?.('Enviando mapa de palavras (JSON)...')
  const jsonUrl = await uploadFileToVpsBiblioteca(
    params.wordMap,
    `${sanitized}.json`,
    params.userId,
    params.vpsUrl,
    params.signal
  )

  params.onStatus?.('Enviando arquivo de áudio...')
  const audioUrl = await uploadFileToVpsBiblioteca(
    params.audio,
    `${sanitized}.${audioExt}`,
    params.userId,
    params.vpsUrl,
    params.signal
  )

  params.onStatus?.('Registrando livro na sua biblioteca...')
  return registerBookInBackend({
    name: params.title.trim(),
    audioUrl,
    jsonUrl,
    pdfUrl,
    coverUrl: params.coverUrl?.trim() || null,
    replaceExisting: Boolean(params.replaceExisting),
    status: 'concluido',
  })
}

/**
 * Polls `/api/books/sync-job` to sync a processing book's progress in the backend DB.
 */
export async function syncBookJob(
  bookId: string,
  jobId: string,
  apiUrl?: string
): Promise<SyncJobResult> {
  return apiFetch<SyncJobResult>('/api/books/sync-job', {
    method: 'POST',
    body: {
      bookId,
      jobId,
      apiUrl: normalizeVpsUrl(apiUrl),
    },
    timeoutMs: 15_000,
  })
}

/**
 * Local task persistence so jobs started on this device are immediately visible in Tasks.
 */
export async function getTrackedTasks(): Promise<BookRecord[]> {
  const stored = await kv.getJSON<BookRecord[]>(TRACKED_TASKS_KEY)
  return Array.isArray(stored) ? stored : []
}

export async function saveTrackedTask(book: BookRecord): Promise<void> {
  const existing = await getTrackedTasks()
  const filtered = existing.filter((b) => b.id !== book.id)
  const next = [book, ...filtered].slice(0, 20)
  await kv.setJSON(TRACKED_TASKS_KEY, next)
}

export async function updateTrackedTask(
  bookId: string,
  patch: Partial<BookRecord>
): Promise<void> {
  const existing = await getTrackedTasks()
  const next = existing.map((b) =>
    b.id === bookId ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b
  )
  await kv.setJSON(TRACKED_TASKS_KEY, next)
}

/**
 * Fetches books for the Tasks screen, merging backend books with any locally tracked tasks.
 */
export async function fetchBooksForTasks(): Promise<BookRecord[]> {
  const localTasks = await getTrackedTasks()
  const { isDemoMode } = useAuthStore.getState()

  if (isDemoMode) {
    return localTasks
  }

  try {
    const res = await apiFetch<
      BookRecord[] | { books?: BookRecord[]; book?: BookRecord | null }
    >('/api/books?all=1', { method: 'GET', timeoutMs: 12_000 })

    let remoteBooks: BookRecord[] = []
    if (Array.isArray(res)) {
      remoteBooks = res
    } else if (res && Array.isArray(res.books)) {
      remoteBooks = res.books
    } else if (res && res.book) {
      remoteBooks = [res.book]
    }

    const mergedMap = new Map<string, BookRecord>()
    for (const item of remoteBooks) {
      mergedMap.set(item.id, item)
    }
    for (const local of localTasks) {
      if (local.status === 'processando' && !mergedMap.has(local.id)) {
        mergedMap.set(local.id, local)
      }
    }

    return Array.from(mergedMap.values()).sort((a, b) => {
      const timeA = new Date(a.updatedAt).getTime() || 0
      const timeB = new Date(b.updatedAt).getTime() || 0
      return timeB - timeA
    })
  } catch {
    return localTasks
  }
}
