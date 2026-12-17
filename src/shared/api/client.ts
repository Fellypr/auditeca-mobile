import { Platform } from 'react-native'
import { kv } from '@/shared/storage/kv'

export const AUTH_TOKEN_KEY = 'auditeca_session_token'
export const AUTH_COOKIE_KEY = 'auditeca_session_cookie'
export const API_URL_STORAGE_KEY = 'auditeca_api_base_url'

export const DEFAULT_API_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL?.trim()) ||
  'https://3-d-synchronized-audiobook-reader.vercel.app'

export const DEFAULT_AUDIOBOOK_API_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_AUDIOBOOK_API_URL?.trim()) ||
  'https://auditeca-api.duckdns.org'

const STALE_DEFAULT_URLS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://10.0.2.2:3000',
  'https://auditeca.vercel.app',
])

let cachedBaseUrl: string | null = null

function normalizeBaseUrl(url: string): string {
  let normalized = url.trim().replace(/\/+$/, '')
  if (Platform.OS === 'android') {
    normalized = normalized.replace(
      /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i,
      '$110.0.2.2$3$4'
    )
  }
  return normalized
}

function isStaleDefaultUrl(url: string | null): boolean {
  if (!url) return false
  const normalized = url.trim().replace(/\/+$/, '').toLowerCase()
  const defaultIsRemote = /^https:\/\//i.test(DEFAULT_API_URL) && !STALE_DEFAULT_URLS.has(DEFAULT_API_URL.toLowerCase())
  return defaultIsRemote && STALE_DEFAULT_URLS.has(normalized)
}

function isWebLocalhost(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location) {
    return false
  }
  const host = window.location.hostname
  return host === 'localhost' || host === '127.0.0.1'
}

function shouldUseWebProxy(resolvedUrl: string): boolean {
  if (!isWebLocalhost()) return false
  return resolvedUrl === normalizeBaseUrl(DEFAULT_API_URL)
}

export async function getApiBaseUrl(): Promise<string> {
  if (cachedBaseUrl !== null) return cachedBaseUrl
  const stored = await kv.getItem(API_URL_STORAGE_KEY)
  if (isStaleDefaultUrl(stored)) {
    await kv.removeItem(API_URL_STORAGE_KEY)
    const defaultNormalized = normalizeBaseUrl(DEFAULT_API_URL)
    cachedBaseUrl = shouldUseWebProxy(defaultNormalized) ? '' : defaultNormalized
    return cachedBaseUrl
  }
  const resolved = normalizeBaseUrl(stored || DEFAULT_API_URL)
  cachedBaseUrl = shouldUseWebProxy(resolved) ? '' : resolved
  return cachedBaseUrl
}

export function getApiBaseUrlSync(): string {
  if (cachedBaseUrl !== null) return cachedBaseUrl
  const stored = kv.getSync(API_URL_STORAGE_KEY)
  if (isStaleDefaultUrl(stored)) {
    const defaultNormalized = normalizeBaseUrl(DEFAULT_API_URL)
    return shouldUseWebProxy(defaultNormalized) ? '' : defaultNormalized
  }
  const resolved = normalizeBaseUrl(stored || DEFAULT_API_URL)
  return shouldUseWebProxy(resolved) ? '' : resolved
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const normalized = normalizeBaseUrl(url || DEFAULT_API_URL)
  cachedBaseUrl = shouldUseWebProxy(normalized) ? '' : normalized
  await kv.setItem(API_URL_STORAGE_KEY, normalized)
  return normalized
}

export async function getSessionToken(): Promise<string | null> {
  return kv.getItem(AUTH_TOKEN_KEY)
}

export async function setSessionToken(token: string | null): Promise<void> {
  if (!token) {
    await kv.removeItem(AUTH_TOKEN_KEY)
    return
  }
  await kv.setItem(AUTH_TOKEN_KEY, token)
}

export async function getSessionCookie(): Promise<string | null> {
  return kv.getItem(AUTH_COOKIE_KEY)
}

export async function setSessionCookie(cookie: string | null): Promise<void> {
  if (!cookie) {
    await kv.removeItem(AUTH_COOKIE_KEY)
    return
  }
  await kv.setItem(AUTH_COOKIE_KEY, cookie)
}

export async function clearSessionAuth(): Promise<void> {
  await Promise.all([kv.removeItem(AUTH_TOKEN_KEY), kv.removeItem(AUTH_COOKIE_KEY)])
}

export function resolveAssetUrl(pathOrUrl: string | null | undefined): string | null {
  const trimmed = pathOrUrl?.trim()
  if (!trimmed) return null
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    const defaultNormalized = normalizeBaseUrl(DEFAULT_API_URL)
    if (shouldUseWebProxy(defaultNormalized) && trimmed.startsWith(`${defaultNormalized}/`)) {
      return trimmed.slice(defaultNormalized.length)
    }
    return trimmed
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`
  }
  const base = getApiBaseUrlSync()
  if (trimmed.startsWith('/')) {
    return `${base}${trimmed}`
  }
  if (trimmed.startsWith('api/')) {
    return `${base}/${trimmed}`
  }
  return `${base}/api/books/file?pathname=${encodeURIComponent(trimmed)}`
}

export async function getAssetRequestHeaders(
  url: string
): Promise<Record<string, string> | undefined> {
  if (!url) return undefined
  const baseUrl = await getApiBaseUrl()
  const isRelative = url.startsWith('/')
  const targetUrl = isRelative && baseUrl ? `${baseUrl}${url}` : url

  const defaultNormalized = normalizeBaseUrl(DEFAULT_API_URL)
  const isSameApi =
    isRelative ||
    (Boolean(baseUrl) && targetUrl.startsWith(baseUrl)) ||
    targetUrl.startsWith(`${defaultNormalized}/`)

  if (!isSameApi) return undefined

  const headers: Record<string, string> = {}
  const [token, cookie] = await Promise.all([getSessionToken(), getSessionCookie()])
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (Platform.OS !== 'web' && cookie) {
    const cleanCookie = extractCookiePairs(cookie)
    if (cleanCookie) {
      headers.Cookie = cleanCookie
    }
  }
  return Object.keys(headers).length > 0 ? headers : undefined
}

export async function fetchAssetJson(
  url: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<unknown> {
  const { timeoutMs = 45000, signal: externalSignal } = options
  const baseUrl = await getApiBaseUrl()
  const isRelative = url.startsWith('/')
  const targetUrl = isRelative && baseUrl ? `${baseUrl}${url}` : url

  const defaultNormalized = normalizeBaseUrl(DEFAULT_API_URL)
  const isSameApi =
    isRelative ||
    (Boolean(baseUrl) && targetUrl.startsWith(baseUrl)) ||
    targetUrl.startsWith(`${defaultNormalized}/`)

  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
  }

  if (isSameApi) {
    const [token, cookie] = await Promise.all([getSessionToken(), getSessionCookie()])
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
    if (Platform.OS !== 'web' && cookie) {
      const cleanCookie = extractCookiePairs(cookie)
      if (cleanCookie) {
        headers.Cookie = cleanCookie
      }
    }
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      credentials: isSameApi
        ? Platform.OS === 'web'
          ? 'same-origin'
          : 'include'
        : 'omit',
      headers,
      signal: externalSignal ?? controller.signal,
    })

    if (!response.ok) {
      throw new ApiError(`Falha ao baixar arquivo (${response.status})`, response.status)
    }

    const rawText = await response.text()
    const cleaned = rawText.replace(/^\uFEFF/, '').trim()
    if (!cleaned) {
      return null
    }
    return JSON.parse(cleaned) as unknown
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('Tempo limite excedido ao baixar o conteúdo do livro.', 408)
    }
    throw new ApiError(
      error instanceof Error ? error.message : 'Falha ao baixar o conteúdo do livro.',
      0
    )
  } finally {
    clearTimeout(timeoutId)
  }
}

export class ApiError extends Error {
  status: number
  data: unknown

  constructor(message: string, status: number, data?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  timeoutMs?: number
  skipAuth?: boolean
}

const COOKIE_ATTRIBUTE_NAMES = new Set([
  'path',
  'domain',
  'expires',
  'max-age',
  'secure',
  'httponly',
  'samesite',
  'priority',
  'partitioned',
])

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Extracts clean `name=value` cookie pairs from a raw `Set-Cookie` header (or
 * already-formatted `Cookie` header), safely preserving commas inside `Expires=Mon, ...`
 * and stripping all cookie attributes (`Path`, `Domain`, `HttpOnly`, `Secure`, `SameSite`, etc.).
 */
export function extractCookiePairs(rawSetCookie: string): string | null {
  if (!rawSetCookie || !rawSetCookie.trim()) return null

  // Split on commas that start a new cookie (not commas inside Expires=Day, DD Mon YYYY ...)
  const cookieEntries = rawSetCookie.split(/,(?=\s*[^;=,\s]+=)/g)
  const pairs: string[] = []
  const seen = new Set<string>()

  for (const entry of cookieEntries) {
    const segments = entry.split(';')
    for (const rawSeg of segments) {
      const seg = rawSeg.trim()
      if (!seg) continue
      const eqIdx = seg.indexOf('=')
      if (eqIdx <= 0) continue
      const name = seg.slice(0, eqIdx).trim()
      const lowerName = name.toLowerCase()
      if (!name || COOKIE_ATTRIBUTE_NAMES.has(lowerName)) continue
      const value = seg.slice(eqIdx + 1).trim()
      if (!seen.has(name)) {
        seen.add(name)
        pairs.push(`${name}=${value}`)
      }
    }
  }

  return pairs.length > 0 ? pairs.join('; ') : null
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const { body, timeoutMs = 20000, skipAuth = false, headers: customHeaders, ...rest } = options

  const baseUrl = await getApiBaseUrl()
  const url = /^https?:\/\//i.test(path)
    ? path
    : `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(customHeaders as Record<string, string> | undefined),
  }

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  if (body !== undefined && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }

  const method = (rest.method ?? 'GET').toUpperCase()
  if (Platform.OS !== 'web' && baseUrl && MUTATING_METHODS.has(method) && !headers.Origin) {
    headers.Origin = baseUrl
  }

  if (!skipAuth) {
    const [token, cookie] = await Promise.all([getSessionToken(), getSessionCookie()])
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`
    }
    if (Platform.OS !== 'web' && cookie && !headers.Cookie) {
      const cleanCookie = extractCookiePairs(cookie)
      if (cleanCookie) {
        headers.Cookie = cleanCookie
      }
    }
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, {
      ...rest,
      credentials: rest.credentials ?? (Platform.OS === 'web' ? 'same-origin' : 'include'),
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData || typeof body === 'string'
            ? (body as BodyInit)
            : JSON.stringify(body),
      signal: rest.signal ?? controller.signal,
    })

    const setAuthTokenHeader = response.headers.get('set-auth-token')
    if (setAuthTokenHeader?.trim()) {
      await setSessionToken(setAuthTokenHeader.trim())
    }

    const setCookieHeader = response.headers.get('set-cookie')
    if (setCookieHeader) {
      const parsedCookies = extractCookiePairs(setCookieHeader)
      if (parsedCookies) {
        await setSessionCookie(parsedCookies)
      }
    }

    const contentType = response.headers.get('content-type') || ''
    const isJson = contentType.includes('application/json')
    const data = isJson ? await response.json().catch(() => null) : await response.text().catch(() => '')

    if (!response.ok) {
      const errorMessage =
        (data && typeof data === 'object' && ('error' in data || 'message' in data)
          ? String((data as { error?: unknown; message?: unknown }).error ?? (data as { message?: unknown }).message)
          : null) ||
        `Erro na requisição (${response.status})`
      throw new ApiError(errorMessage, response.status, data)
    }

    return data as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('Tempo limite excedido ao conectar com o servidor.', 408)
    }
    throw new ApiError(
      error instanceof Error ? error.message : 'Falha de conexão com o servidor.',
      0
    )
  } finally {
    clearTimeout(timeoutId)
  }
}
