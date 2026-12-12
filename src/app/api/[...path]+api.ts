const UPSTREAM_API_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://3-d-synchronized-audiobook-reader.vercel.app'
)
  .trim()
  .replace(/\/+$/, '')

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'authorization',
  'cookie',
  'range',
] as const

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'cache-control',
  'etag',
  'last-modified',
  'set-auth-token',
] as const

function rewriteCookieForHttpLocalhost(cookie: string): string {
  const trimmed = cookie.trimStart()
  const requiresSecurePrefix = /^(__Secure-|__Host-)/i.test(trimmed)
  let rewritten = cookie
    .replace(/;\s*Domain=[^;]+/gi, '')
    .replace(/;\s*SameSite=None/gi, '; SameSite=Lax')
  if (!requiresSecurePrefix) {
    rewritten = rewritten.replace(/;\s*Secure\b/gi, '')
  }
  return rewritten
}

function getUpstreamSetCookies(headers: Headers): string[] {
  const maybeGetSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie
  if (typeof maybeGetSetCookie === 'function') {
    return maybeGetSetCookie.call(headers)
  }
  const single = headers.get('set-cookie')
  return single ? [single] : []
}

function normalizeBookFileUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null
  const trimmed = url.trim()
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/api/books/file')
  ) {
    return trimmed
  }
  return `/api/books/file?pathname=${encodeURIComponent(trimmed)}`
}

function sanitizeRscValue(value: unknown): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('$D')) {
      return value.slice(2)
    }
    if (value === '$undefined') {
      return null
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeRscValue)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeRscValue(v)
    }
    return out
  }
  return value
}

function extractJsonArrayAtKey(source: string, keyToken: string): unknown[] | null {
  let searchFrom = 0
  while (searchFrom < source.length) {
    const idx = source.indexOf(keyToken, searchFrom)
    if (idx === -1) return null

    let start = idx + keyToken.length
    while (start < source.length && /\s/.test(source[start])) {
      start++
    }
    if (source[start] !== '[') {
      searchFrom = idx + keyToken.length
      continue
    }

    let depth = 0
    let inString = false
    let escaped = false
    let end = -1

    for (let i = start; i < source.length; i++) {
      const ch = source[i]
      if (inString) {
        if (escaped) {
          escaped = false
        } else if (ch === '\\') {
          escaped = true
        } else if (ch === '"') {
          inString = false
        }
      } else {
        if (ch === '"') {
          inString = true
        } else if (ch === '[') {
          depth++
        } else if (ch === ']') {
          depth--
          if (depth === 0) {
            end = i + 1
            break
          }
        }
      }
    }

    if (end !== -1) {
      const slice = source.slice(start, end)
      try {
        const parsed = JSON.parse(slice)
        if (Array.isArray(parsed)) {
          return sanitizeRscValue(parsed) as unknown[]
        }
      } catch {
        // Continue searching if this match wasn't valid JSON
      }
    }

    searchFrom = idx + keyToken.length
  }
  return null
}

function decodeNextFlightChunks(html: string): string {
  const chunks: string[] = []
  const regex = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(html)) !== null) {
    try {
      const decoded = JSON.parse(`"${match[1]}"`)
      if (typeof decoded === 'string') {
        chunks.push(decoded)
      }
    } catch {
      // Ignore malformed chunks
    }
  }
  return chunks.join('')
}

function normalizeRscBooks(rawBooks: unknown[]): Record<string, unknown>[] {
  return rawBooks
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((row) => ({
      ...row,
      audioUrl: normalizeBookFileUrl(row.audioUrl) ?? '',
      jsonUrl: normalizeBookFileUrl(row.jsonUrl) ?? '',
      pdfUrl: normalizeBookFileUrl(row.pdfUrl),
    }))
}

async function fetchDashboardRscData(
  upstreamHeaders: Headers
): Promise<{ books: Record<string, unknown>[]; progress: Record<string, unknown>[] } | null> {
  const pageHeaders = new Headers()
  const cookie = upstreamHeaders.get('cookie')
  const auth = upstreamHeaders.get('authorization')
  if (cookie) pageHeaders.set('cookie', cookie)
  if (auth) pageHeaders.set('authorization', auth)
  pageHeaders.set('accept', 'text/html,application/xhtml+xml')

  const res = await fetch(`${UPSTREAM_API_URL}/`, {
    method: 'GET',
    headers: pageHeaders,
    redirect: 'manual',
  })

  if (!res.ok) return null
  const html = await res.text()
  const flightPayload = decodeNextFlightChunks(html)
  if (!flightPayload) return null

  const rawBooks = extractJsonArrayAtKey(flightPayload, '"books":')
  const rawProgress = extractJsonArrayAtKey(flightPayload, '"progress":')

  return {
    books: rawBooks ? normalizeRscBooks(rawBooks) : [],
    progress: (rawProgress ?? []).filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
    ),
  }
}

async function proxyRequest(request: Request): Promise<Response> {
  const incomingUrl = new URL(request.url)
  const targetUrl = `${UPSTREAM_API_URL}${incomingUrl.pathname}${incomingUrl.search}`
  const isHttpLocalhost =
    incomingUrl.protocol === 'http:' &&
    (incomingUrl.hostname === 'localhost' || incomingUrl.hostname === '127.0.0.1')

  const upstreamHeaders = new Headers()
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName)
    if (value) {
      upstreamHeaders.set(headerName, value)
    }
  }
  // Ensure better-auth trustedOrigins check succeeds server-side
  upstreamHeaders.set('origin', UPSTREAM_API_URL)

  const method = request.method.toUpperCase()
  let body: ArrayBuffer | undefined
  if (method !== 'GET' && method !== 'HEAD') {
    const buffer = await request.arrayBuffer()
    if (buffer.byteLength > 0) {
      body = buffer
    }
  }

  try {
    const upstreamResponse = await fetch(targetUrl, {
      method,
      headers: upstreamHeaders,
      body,
      redirect: 'manual',
    })

    const responseHeaders = new Headers()
    for (const headerName of FORWARDED_RESPONSE_HEADERS) {
      const value = upstreamResponse.headers.get(headerName)
      if (value) {
        responseHeaders.set(headerName, value)
      }
    }

    const upstreamCookies = getUpstreamSetCookies(upstreamResponse.headers)
    if (upstreamCookies.length > 0) {
      const rewrittenCookies = upstreamCookies.map((cookie) =>
        isHttpLocalhost ? rewriteCookieForHttpLocalhost(cookie) : cookie
      )
      for (const cookie of rewrittenCookies) {
        responseHeaders.append('set-cookie', cookie)
      }
      responseHeaders.set('x-set-cookie', rewrittenCookies.join(', '))
    }

    // Fallback for un-redeployed Vercel: GET /api/books without ?id= returning only { book }
    if (
      method === 'GET' &&
      incomingUrl.pathname === '/api/books' &&
      !incomingUrl.searchParams.get('id') &&
      upstreamResponse.ok
    ) {
      const rawText = await upstreamResponse.text()
      try {
        const parsed = JSON.parse(rawText) as { books?: unknown; book?: Record<string, unknown> | null }
        if (Array.isArray(parsed.books)) {
          return new Response(rawText, {
            status: upstreamResponse.status,
            headers: responseHeaders,
          })
        }
        const rscData = await fetchDashboardRscData(upstreamHeaders)
        const books =
          rscData && rscData.books.length > 0
            ? rscData.books
            : parsed.book
              ? [parsed.book]
              : []
        responseHeaders.delete('content-length')
        responseHeaders.set('content-type', 'application/json')
        return new Response(
          JSON.stringify({ books, book: books[0] ?? parsed.book ?? null }),
          { status: 200, headers: responseHeaders }
        )
      } catch {
        return new Response(rawText, {
          status: upstreamResponse.status,
          headers: responseHeaders,
        })
      }
    }

    // Fallback for un-redeployed Vercel: GET /api/progress without ?bookId=/?bookName= returning 404
    if (
      method === 'GET' &&
      incomingUrl.pathname === '/api/progress' &&
      !incomingUrl.searchParams.get('bookId') &&
      !incomingUrl.searchParams.get('bookName') &&
      upstreamResponse.status === 404
    ) {
      const rscData = await fetchDashboardRscData(upstreamHeaders)
      if (rscData) {
        responseHeaders.delete('content-length')
        responseHeaders.set('content-type', 'application/json')
        return new Response(JSON.stringify({ progress: rscData.progress }), {
          status: 200,
          headers: responseHeaders,
        })
      }
    }

    const responseBody = method === 'HEAD' ? null : await upstreamResponse.arrayBuffer()

    return new Response(responseBody, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro ao conectar com o servidor Auditeca.'
    return Response.json({ error: message }, { status: 502 })
  }
}

export async function GET(request: Request): Promise<Response> {
  return proxyRequest(request)
}

export async function POST(request: Request): Promise<Response> {
  return proxyRequest(request)
}

export async function PUT(request: Request): Promise<Response> {
  return proxyRequest(request)
}

export async function PATCH(request: Request): Promise<Response> {
  return proxyRequest(request)
}

export async function DELETE(request: Request): Promise<Response> {
  return proxyRequest(request)
}

export async function HEAD(request: Request): Promise<Response> {
  return proxyRequest(request)
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204 })
}
