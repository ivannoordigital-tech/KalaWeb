/**
 * Logika proxy same-origin `/undangan/api/editor/*` → CMS internal (Fase 3).
 *
 * Keamanan:
 * - Whitelist path & method editor; selain itu 404/405.
 * - Origin/Sec-Fetch-Site check (tolak CSRF/cross-origin 403).
 * - Batas ukuran body 8 MB (Content-Length + hitung aktual) → 413.
 * - `X-Kala-Proxy-Key` selalu ditimpa dari env Worker; header proxy key klien diabaikan.
 * - Cookie tidak pernah diteruskan; `Authorization` token diteruskan apa adanya.
 * - Respons selalu `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
 *   `X-Robots-Tag: noindex, nofollow`; error generik tanpa membocorkan URL CMS/secret.
 */
import { readInvitationEnv } from './env'
import { DEFAULT_PAYLOAD_URL } from './url'

export const EDITOR_PROXY_MAX_BODY_BYTES = 8 * 1024 * 1024
export const EDITOR_PROXY_TIMEOUT_MS = 10_000
export const EDITOR_PROXY_UPLOAD_TIMEOUT_MS = 20_000

export const EDITOR_PROXY_SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
}

const SAFE_SEGMENT_RE = /^[A-Za-z0-9_-]{1,64}$/

export class EditorProxyHttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'EditorProxyHttpError'
    this.status = status
  }
}

export type EditorProxyRoute =
  | { ok: true; cmsPath: string }
  | { ok: false; status: number; message: string }

/**
 * Normalisasi parameter path `[...path]` menjadi segmen aman.
 * Menolak `..`, backslash, `%`, segmen kosong/karakter aneh.
 */
export function normalizeEditorProxyPath(
  pathParam: unknown,
  pathname?: string
): string[] | null {
  let raw = ''
  if (Array.isArray(pathParam)) {
    raw = pathParam.map((item) => String(item ?? '')).join('/')
  } else if (typeof pathParam === 'string') {
    raw = pathParam
  } else if (typeof pathname === 'string') {
    const prefix = '/undangan/api/editor/'
    if (!pathname.startsWith(prefix)) return null
    raw = pathname.slice(prefix.length)
  } else {
    return null
  }

  raw = raw.replace(/^\/+|\/+$/g, '')
  if (!raw) return null
  if (raw.includes('\\') || raw.includes('..') || raw.includes('%')) return null
  const segments = raw.split('/')
  if (segments.some((segment) => !SAFE_SEGMENT_RE.test(segment))) return null
  return segments
}

/** Whitelist route editor (path + method). */
export function resolveEditorProxyRoute(
  method: string,
  segments: string[] | null
): EditorProxyRoute {
  const upper = String(method || '').toUpperCase()
  if (!segments || segments.length === 0 || segments.length > 2) {
    return { ok: false, status: 404, message: 'Tidak ditemukan.' }
  }

  const allow = (methods: string[], cmsPath: string): EditorProxyRoute => {
    if (!methods.includes(upper)) {
      return { ok: false, status: 405, message: 'Metode tidak diizinkan.' }
    }
    return { ok: true, cmsPath }
  }

  if (segments.length === 1) {
    switch (segments[0]) {
      case 'session':
        return allow(['GET', 'PATCH'], 'session')
      case 'publish':
        return allow(['POST'], 'publish')
      case 'media':
        return allow(['POST'], 'media')
      case 'photos':
        return allow(['PATCH'], 'photos')
      case 'rsvps':
        return allow(['GET'], 'rsvps')
      default:
        return { ok: false, status: 404, message: 'Tidak ditemukan.' }
    }
  }

  if (segments[0] === 'media' && segments[1]) {
    if (!SAFE_SEGMENT_RE.test(segments[1])) {
      return { ok: false, status: 404, message: 'Tidak ditemukan.' }
    }
    return allow(['DELETE'], `media/${segments[1]}`)
  }

  if (segments[0] === 'rsvps' && segments[1]) {
    if (!SAFE_SEGMENT_RE.test(segments[1])) {
      return { ok: false, status: 404, message: 'Tidak ditemukan.' }
    }
    return allow(['DELETE'], `rsvps/${segments[1]}`)
  }

  return { ok: false, status: 404, message: 'Tidak ditemukan.' }
}

/** Tolak request lintas origin / CSRF. */
export function checkEditorProxyOrigin(
  requestOrigin: string,
  headers: Headers
): { ok: true } | { ok: false; status: number; message: string } {
  const origin = headers.get('origin')
  if (origin) {
    let parsedOrigin = ''
    try {
      parsedOrigin = new URL(origin).origin
    } catch {
      parsedOrigin = ''
    }
    if (!parsedOrigin || parsedOrigin !== requestOrigin) {
      return { ok: false, status: 403, message: 'Akses ditolak.' }
    }
  }
  const secFetchSite = headers.get('sec-fetch-site')
  if (secFetchSite && secFetchSite.trim().toLowerCase() !== 'same-origin') {
    return { ok: false, status: 403, message: 'Akses ditolak.' }
  }
  return { ok: true }
}

/** Baca body request dengan batas ukuran (Content-Length + hitung aktual). */
export async function readRequestBodyWithLimit(
  request: Request,
  maxBytes: number = EDITOR_PROXY_MAX_BODY_BYTES
): Promise<Uint8Array> {
  const contentLength = request.headers.get('content-length')
  if (contentLength && /^\d+$/.test(contentLength.trim())) {
    if (Number(contentLength.trim()) > maxBytes) {
      throw new EditorProxyHttpError(413, 'Ukuran permintaan terlalu besar.')
    }
  }

  if (!request.body) return new Uint8Array(0)

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value && value.byteLength > 0) {
        total += value.byteLength
        if (total > maxBytes) {
          try {
            await reader.cancel()
          } catch {
            // abaikan
          }
          throw new EditorProxyHttpError(413, 'Ukuran permintaan terlalu besar.')
        }
        chunks.push(value)
      }
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // abaikan
    }
  }

  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.byteLength
  }
  return output
}

/**
 * Header yang diteruskan ke CMS. `X-Kala-Proxy-Key` selalu dari env Worker,
 * Cookie dan header proxy key klien tidak pernah diteruskan.
 */
export function buildEditorForwardHeaders(
  requestHeaders: Headers,
  proxyKey: string,
  hasBody: boolean
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Kala-Proxy-Key': proxyKey,
  }
  const authorization = requestHeaders.get('authorization')
  if (authorization && /^Bearer\s+[A-Za-z0-9_-]{10,200}$/i.test(authorization.trim())) {
    headers.Authorization = authorization.trim()
  }
  if (hasBody) headers['Content-Type'] = 'application/json'
  return headers
}

function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
}

function proxyJsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...EDITOR_PROXY_SECURITY_HEADERS,
    },
  })
}

export interface HandleEditorProxyOptions {
  request: Request
  url: URL
  pathParam?: string | string[]
  runtimeEnv?: any
  fetchImpl?: typeof fetch
}

export async function handleEditorProxy(
  options: HandleEditorProxyOptions
): Promise<Response> {
  const { request, url } = options
  const method = String(request.method || 'GET').toUpperCase()

  try {
    const segments = normalizeEditorProxyPath(options.pathParam, url.pathname)
    const route = resolveEditorProxyRoute(method, segments)
    if (!route.ok) {
      return proxyJsonResponse({ error: route.message }, route.status)
    }

    const originCheck = checkEditorProxyOrigin(url.origin, request.headers)
    if (!originCheck.ok) {
      return proxyJsonResponse({ error: originCheck.message }, originCheck.status)
    }

    const secret = readInvitationEnv(options.runtimeEnv, 'INVITATION_INTERNAL_SECRET')
    if (!secret) {
      return proxyJsonResponse(
        { error: 'Layanan undangan belum dikonfigurasi.' },
        503
      )
    }

    const payloadUrlRaw = readInvitationEnv(
      options.runtimeEnv,
      'PAYLOAD_URL',
      DEFAULT_PAYLOAD_URL
    )
    let cmsBase = ''
    try {
      const parsed = new URL(payloadUrlRaw)
      const protocolOk =
        parsed.protocol === 'https:' ||
        (parsed.protocol === 'http:' && isLocalHost(parsed.hostname))
      if (!protocolOk || !parsed.hostname) throw new Error('invalid')
      cmsBase = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
    } catch {
      return proxyJsonResponse(
        { error: 'Layanan undangan belum dikonfigurasi.' },
        503
      )
    }

    let bodyBytes: Uint8Array | null = null
    if (method === 'POST' || method === 'PATCH') {
      try {
        bodyBytes = await readRequestBodyWithLimit(
          request,
          EDITOR_PROXY_MAX_BODY_BYTES
        )
      } catch (err) {
        if (err instanceof EditorProxyHttpError) {
          return proxyJsonResponse({ error: err.message }, err.status)
        }
        return proxyJsonResponse({ error: 'Permintaan tidak valid.' }, 400)
      }
    }

    const hasBody = Boolean(bodyBytes && bodyBytes.byteLength > 0)
    const headers = buildEditorForwardHeaders(request.headers, secret, hasBody)
    const cmsUrl = `${cmsBase}/api/invitations/editor/${route.cmsPath}`
    const isUpload = method === 'POST' && route.cmsPath === 'media'
    const timeoutMs = isUpload
      ? EDITOR_PROXY_UPLOAD_TIMEOUT_MS
      : EDITOR_PROXY_TIMEOUT_MS

    const fetchImpl =
      options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined)
    if (!fetchImpl) {
      return proxyJsonResponse(
        { error: 'Layanan undangan sedang tidak dapat dihubungi.' },
        503
      )
    }

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)

    let upstream: Response
    try {
      upstream = await fetchImpl(cmsUrl, {
        method,
        headers,
        body: hasBody ? bodyBytes : undefined,
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'manual',
      })
    } catch {
      console.error(
        '[undangan-proxy] Gagal menghubungi layanan CMS:',
        timedOut ? 'timeout' : 'network'
      )
      return proxyJsonResponse(
        { error: 'Layanan undangan sedang tidak dapat dihubungi. Silakan coba beberapa saat lagi.' },
        503
      )
    } finally {
      clearTimeout(timer)
    }

    const contentType = upstream.headers.get('content-type') || ''
    if (!contentType.toLowerCase().includes('application/json')) {
      console.error(
        `[undangan-proxy] Respons CMS bukan JSON (status HTTP ${upstream.status}).`
      )
      return proxyJsonResponse({ error: 'Respons layanan tidak valid.' }, 502)
    }

    let parsed: any
    try {
      parsed = JSON.parse(await upstream.text())
    } catch {
      return proxyJsonResponse({ error: 'Respons layanan tidak valid.' }, 502)
    }
    if (!parsed || typeof parsed !== 'object') {
      return proxyJsonResponse({ error: 'Respons layanan tidak valid.' }, 502)
    }

    let status = upstream.status
    if (!Number.isInteger(status) || status < 200 || status > 599) {
      status = 502
    } else if (status >= 300 && status < 400) {
      status = 502
    }

    return proxyJsonResponse(parsed, status)
  } catch (err: any) {
    console.error(
      '[undangan-proxy] Kesalahan tak terduga saat memproses permintaan:',
      err?.message || 'unknown error'
    )
    return proxyJsonResponse(
      { error: 'Terjadi kesalahan pada layanan undangan.' },
      500
    )
  }
}
