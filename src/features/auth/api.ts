import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import {
  ApiError,
  clearSessionAuth,
  getApiBaseUrl,
  getSessionCookie,
  getSessionToken,
  setSessionCookie,
  setSessionToken,
} from '@/shared/api/client'

export interface AuthUser {
  id: string
  name: string
  email: string
}

export interface AuthSessionResult {
  user: AuthUser
  token: string | null
}

interface BetterAuthUserPayload {
  id?: string
  name?: string | null
  email?: string
}

interface BetterAuthResponsePayload {
  token?: string | null
  user?: BetterAuthUserPayload | null
  session?: {
    token?: string | null
    userId?: string
  } | null
  message?: string
  error?: string | { message?: string }
  code?: string
}

const AUTH_USER_KEY = 'auditeca_auth_user'
const AUTH_DEMO_KEY = 'auditeca_auth_demo'
const AUTH_TIMEOUT_MS = 15_000

const COOKIE_ATTRIBUTES = new Set([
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

const authMemoryCache = new Map<string, string>()

function isWebStorageAvailable(): boolean {
  return Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'localStorage' in globalThis
}

async function secureGet(key: string): Promise<string | null> {
  if (authMemoryCache.has(key)) {
    return authMemoryCache.get(key) ?? null
  }

  try {
    if (isWebStorageAvailable()) {
      const value = globalThis.localStorage.getItem(key)
      if (value !== null) authMemoryCache.set(key, value)
      return value
    }
    const value = await SecureStore.getItemAsync(key)
    if (value !== null) authMemoryCache.set(key, value)
    return value
  } catch {
    return authMemoryCache.get(key) ?? null
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  authMemoryCache.set(key, value)

  try {
    if (isWebStorageAvailable()) {
      globalThis.localStorage.setItem(key, value)
      return
    }
    await SecureStore.setItemAsync(key, value)
  } catch {
    // Keep in-memory fallback when Keychain/SecureStore is unavailable (e.g. SideStore)
  }
}

async function secureDelete(key: string): Promise<void> {
  authMemoryCache.delete(key)

  try {
    if (isWebStorageAvailable()) {
      globalThis.localStorage.removeItem(key)
      return
    }
    await SecureStore.deleteItemAsync(key)
  } catch {
    // Ignore secure storage delete failures
  }
}

/**
 * Extracts `name=value` cookie pairs from a raw `Set-Cookie` header so they can
 * be sent cleanly in subsequent `Cookie` request headers.
 */
function extractCookiePairs(rawSetCookie: string): string | null {
  if (!rawSetCookie.trim()) return null

  const pairs: string[] = []
  // Split multiple Set-Cookie headers while preserving comma inside Expires=Mon, 01 Jan ...
  const entries = rawSetCookie.split(/,(?=\s*[a-zA-Z0-9_.-]+=)/)

  for (const entry of entries) {
    const firstSegment = entry.split(';')[0]?.trim()
    if (!firstSegment || !firstSegment.includes('=')) continue
    const eqIndex = firstSegment.indexOf('=')
    const name = firstSegment.slice(0, eqIndex).trim()
    const value = firstSegment.slice(eqIndex + 1).trim()
    if (!name || COOKIE_ATTRIBUTES.has(name.toLowerCase())) continue
    pairs.push(`${name}=${value}`)
  }

  return pairs.length > 0 ? pairs.join('; ') : null
}

function extractTokenFromCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null
  const match = cookieHeader.match(/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=([^;]+)/i)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function normalizeUser(raw?: BetterAuthUserPayload | null): AuthUser | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.email !== 'string') {
    return null
  }
  return {
    id: raw.id,
    name: (raw.name ?? '').trim() || raw.email.split('@')[0] || 'Leitor',
    email: raw.email.trim(),
  }
}

function parseErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const payload = data as BetterAuthResponsePayload
    if (typeof payload.message === 'string' && payload.message.trim()) {
      return payload.message.trim()
    }
    if (typeof payload.error === 'string' && payload.error.trim()) {
      return payload.error.trim()
    }
    if (
      payload.error &&
      typeof payload.error === 'object' &&
      typeof payload.error.message === 'string' &&
      payload.error.message.trim()
    ) {
      return payload.error.message.trim()
    }
  }

  if (status === 401 || status === 400) {
    return 'E-mail ou senha inválidos. Verifique seus dados e tente novamente.'
  }
  if (status === 409 || status === 422) {
    return 'Não foi possível concluir o cadastro. Verifique os dados informados.'
  }
  if (status === 408) {
    return 'Tempo limite excedido ao conectar ao servidor de autenticação.'
  }
  return 'Não foi possível conectar ao serviço de autenticação. Tente novamente.'
}

async function authRequest<T>(
  path: string,
  options: {
    method: 'GET' | 'POST'
    body?: Record<string, unknown>
    includeStoredAuth?: boolean
  }
): Promise<{ data: T; token: string | null; cookie: string | null }> {
  const baseUrl = await getApiBaseUrl()
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const url = baseUrl ? `${baseUrl}${cleanPath}` : cleanPath

  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (Platform.OS !== 'web' && baseUrl) {
    headers.Origin = baseUrl
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  if (options.includeStoredAuth) {
    const [storedToken, storedCookie] = await Promise.all([
      getSessionToken(),
      getSessionCookie(),
    ])
    if (storedToken) {
      headers.Authorization = `Bearer ${storedToken}`
    }
    if (storedCookie && Platform.OS !== 'web') {
      const sanitizedCookie = extractCookiePairs(storedCookie) ?? storedCookie
      if (sanitizedCookie) {
        headers.Cookie = sanitizedCookie
      }
    }
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      method: options.method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'include',
      signal: controller.signal,
    })

    const rawSetCookie = response.headers.get('set-cookie')
    const parsedCookie = rawSetCookie ? extractCookiePairs(rawSetCookie) : null
    const headerToken =
      response.headers.get('set-auth-token') || extractTokenFromCookie(parsedCookie)

    const contentType = response.headers.get('content-type') || ''
    const data = contentType.includes('application/json')
      ? ((await response.json().catch(() => null)) as T)
      : ((await response.text().catch(() => null)) as unknown as T)

    if (!response.ok) {
      throw new ApiError(parseErrorMessage(data, response.status), response.status, data)
    }

    const payload = (data ?? {}) as BetterAuthResponsePayload
    const token = payload.token ?? payload.session?.token ?? headerToken ?? null

    if (parsedCookie) {
      await setSessionCookie(parsedCookie)
    }
    if (token) {
      await setSessionToken(token)
    }

    return { data, token, cookie: parsedCookie }
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('Tempo limite excedido ao conectar ao servidor de autenticação.', 408)
    }
    throw new ApiError(
      'Não foi possível conectar ao serviço de autenticação. Verifique sua conexão ou use o modo demonstração.',
      0
    )
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function getCachedUser(): Promise<AuthUser | null> {
  const raw = await secureGet(AUTH_USER_KEY)
  if (!raw) return null
  try {
    return normalizeUser(JSON.parse(raw) as BetterAuthUserPayload)
  } catch {
    return null
  }
}

export async function setCachedUser(user: AuthUser | null): Promise<void> {
  if (!user) {
    await secureDelete(AUTH_USER_KEY)
    return
  }
  await secureSet(AUTH_USER_KEY, JSON.stringify(user))
}

export async function getStoredDemoMode(): Promise<boolean> {
  const raw = await secureGet(AUTH_DEMO_KEY)
  return raw === 'true'
}

export async function setStoredDemoMode(enabled: boolean): Promise<void> {
  if (!enabled) {
    await secureDelete(AUTH_DEMO_KEY)
    return
  }
  await secureSet(AUTH_DEMO_KEY, 'true')
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthSessionResult> {
  const { data, token } = await authRequest<BetterAuthResponsePayload>(
    '/api/auth/sign-in/email',
    {
      method: 'POST',
      body: {
        email: email.trim().toLowerCase(),
        password,
      },
    }
  )

  const user = normalizeUser(data?.user)
  if (!user) {
    throw new ApiError(
      'Não foi possível concluir o login. Verifique seus dados e tente novamente.',
      401,
      data
    )
  }

  await Promise.all([setCachedUser(user), setStoredDemoMode(false)])
  return { user, token }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<AuthSessionResult> {
  const { data, token } = await authRequest<BetterAuthResponsePayload>(
    '/api/auth/sign-up/email',
    {
      method: 'POST',
      body: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      },
    }
  )

  const user = normalizeUser(data?.user)
  if (!user) {
    throw new ApiError(
      'Não foi possível criar sua conta. Verifique seus dados e tente novamente.',
      400,
      data
    )
  }

  await Promise.all([setCachedUser(user), setStoredDemoMode(false)])
  return { user, token }
}

export async function fetchSession(): Promise<AuthSessionResult | null> {
  const [storedToken, storedCookie, cachedUser] = await Promise.all([
    getSessionToken(),
    getSessionCookie(),
    getCachedUser(),
  ])

  // On native iOS, NSURLSession may hold an HttpOnly session cookie even when
  // storedCookie is null, so still probe /api/auth/get-session if cachedUser exists.
  if (!storedToken && !storedCookie && !cachedUser) {
    return null
  }

  const { data, token } = await authRequest<BetterAuthResponsePayload | null>(
    '/api/auth/get-session',
    {
      method: 'GET',
      includeStoredAuth: true,
    }
  )

  const user = normalizeUser(data?.user)
  if (!user) {
    return null
  }

  const resolvedToken = token ?? storedToken ?? null
  await setCachedUser(user)
  return { user, token: resolvedToken }
}

export async function signOutSession(): Promise<void> {
  try {
    const [storedToken, storedCookie, cachedUser] = await Promise.all([
      getSessionToken(),
      getSessionCookie(),
      getCachedUser(),
    ])
    if (storedToken || storedCookie || cachedUser || Platform.OS === 'web') {
      await authRequest<unknown>('/api/auth/sign-out', {
        method: 'POST',
        body: {},
        includeStoredAuth: true,
      })
    }
  } catch {
    // Always proceed with local cleanup even if backend is unreachable
  } finally {
    await Promise.all([
      clearSessionAuth(),
      setCachedUser(null),
      setStoredDemoMode(false),
    ])
  }
}

export async function getStoredSessionCredentials(): Promise<{
  token: string | null
  cookie: string | null
}> {
  const [token, cookie] = await Promise.all([getSessionToken(), getSessionCookie()])
  return { token, cookie }
}

export async function clearAllStoredAuth(): Promise<void> {
  await Promise.all([
    clearSessionAuth(),
    setCachedUser(null),
    setStoredDemoMode(false),
  ])
}
