/**
 * Proxy same-origin RPU publik Undangan Digital Kala (Fase 4):
 *   POST /undangan/api/rsvp        → CMS POST /api/invitations/public/rsvp
 *   GET  /undangan/api/rsvp?slug=  → CMS GET  /api/invitations/public/rsvps
 *
 * Keamanan:
 * - Origin / Sec-Fetch-Site check (tolak CSRF/cross-origin 403).
 * - Batas body 32 KB (Content-Length + hitung aktual) → 413.
 * - Rate limit in-memory per IP (hash salt+tanggal, tanpa IP mentah) 5/menit
 *   dan per slug 30/menit → 429 + `Retry-After`.
 * - Honeypot terisi → sukses palsu 200 tanpa memanggil CMS.
 * - `X-Kala-Proxy-Key` selalu dari env Worker; Cookie/Authorization/IP klien
 *   tidak pernah diteruskan. Body RSVP/secret tidak pernah dilog.
 * - Respons selalu `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
 *   `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`.
 */
import { readInvitationEnv } from './env'
import { DEFAULT_PAYLOAD_URL } from './url'
import {
  EditorProxyHttpError,
  checkEditorProxyOrigin,
  readRequestBodyWithLimit,
} from './editor-proxy'
import { isValidCustomerSlug, normalizeCustomerSlug } from './format'
import {
  RSVP_PROXY_MAX_BODY_BYTES,
  defaultRsvpRateLimiter,
  isRsvpHoneypotFilled,
  normalizePublicRsvps,
  validateRsvpProxyBody,
  type RsvpRateLimiter,
} from './rsvp'

export const RSVP_PROXY_TIMEOUT_MS = 10_000

export const RSVP_PROXY_SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
}

function proxyJson(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...RSVP_PROXY_SECURITY_HEADERS,
      ...extra,
    },
  })
}

function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
}

function resolveCmsBase(runtimeEnv: any): string {
  const raw = readInvitationEnv(runtimeEnv, 'PAYLOAD_URL', DEFAULT_PAYLOAD_URL)
  try {
    const parsed = new URL(raw)
    const protocolOk =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && isLocalHost(parsed.hostname))
    if (!protocolOk || !parsed.hostname) return ''
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

export interface HandleRsvpProxyOptions {
  request: Request
  url: URL
  runtimeEnv?: any
  fetchImpl?: typeof fetch
  limiter?: RsvpRateLimiter
  now?: number
}

async function callCms(
  cmsBase: string,
  secret: string,
  fetchImpl: typeof fetch,
  path: string,
  init: { method: 'GET' | 'POST'; body?: string }
): Promise<{ ok: true; status: number; parsed: any; retryAfter: string | null } | { ok: false; response: Response }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), RSVP_PROXY_TIMEOUT_MS)
  let upstream: Response
  try {
    upstream = await fetchImpl(`${cmsBase}${path}`, {
      method: init.method,
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        'X-Kala-Proxy-Key': secret,
      },
      body: init.body,
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'manual',
    })
  } catch {
    console.error('[undangan-rsvp] Gagal menghubungi layanan CMS.')
    return {
      ok: false,
      response: proxyJson(
        { error: 'Layanan undangan sedang tidak dapat dihubungi. Silakan coba beberapa saat lagi.' },
        503
      ),
    }
  } finally {
    clearTimeout(timer)
  }

  const contentType = upstream.headers.get('content-type') || ''
  if (!contentType.toLowerCase().includes('application/json')) {
    console.error(`[undangan-rsvp] Respons CMS bukan JSON (status HTTP ${upstream.status}).`)
    return { ok: false, response: proxyJson({ error: 'Respons layanan tidak valid.' }, 502) }
  }

  let parsed: any
  try {
    parsed = JSON.parse(await upstream.text())
  } catch {
    return { ok: false, response: proxyJson({ error: 'Respons layanan tidak valid.' }, 502) }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, response: proxyJson({ error: 'Respons layanan tidak valid.' }, 502) }
  }

  let status = upstream.status
  if (!Number.isInteger(status) || status < 200 || status > 599) status = 502
  else if (status >= 300 && status < 400) status = 502

  const retryAfter = upstream.headers.get('retry-after')
  return {
    ok: true,
    status,
    parsed,
    retryAfter: retryAfter && /^\d{1,6}$/.test(retryAfter.trim()) ? retryAfter.trim() : null,
  }
}

async function handlePost(
  options: HandleRsvpProxyOptions,
  cmsBase: string,
  secret: string,
  fetchImpl: typeof fetch
): Promise<Response> {
  const { request, url } = options

  const originCheck = checkEditorProxyOrigin(url.origin, request.headers)
  if (!originCheck.ok) {
    return proxyJson({ error: originCheck.message }, originCheck.status)
  }

  let rawBytes: Uint8Array
  try {
    rawBytes = await readRequestBodyWithLimit(request, RSVP_PROXY_MAX_BODY_BYTES)
  } catch (err) {
    if (err instanceof EditorProxyHttpError) {
      return proxyJson({ error: err.status === 413 ? 'Kiriman terlalu besar.' : err.message }, err.status)
    }
    return proxyJson({ error: 'Permintaan tidak valid.' }, 400)
  }
  if (!rawBytes || rawBytes.byteLength === 0) {
    return proxyJson({ error: 'Data yang dikirim tidak valid.' }, 400)
  }

  let rawBody: any
  try {
    rawBody = JSON.parse(new TextDecoder().decode(rawBytes))
  } catch {
    return proxyJson({ error: 'Data yang dikirim tidak valid.' }, 400)
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return proxyJson({ error: 'Data yang dikirim tidak valid.' }, 400)
  }

  const slugForRate =
    typeof rawBody.slug === 'string'
      ? normalizeCustomerSlug(rawBody.slug).slice(0, 40)
      : ''
  const clientIp = (request.headers.get('cf-connecting-ip') || '').trim() || 'unknown'
  const limiter = options.limiter || defaultRsvpRateLimiter
  const now = typeof options.now === 'number' ? options.now : Date.now()
  const rate = await limiter.check({
    clientIp,
    slug: slugForRate,
    salt: readInvitationEnv(options.runtimeEnv, 'RSVP_RATE_SALT', ''),
    now,
  })
  if (!rate.allowed) {
    return proxyJson(
      { error: 'Terlalu banyak kiriman. Silakan tunggu sebentar lalu coba lagi.' },
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    )
  }

  // Honeypot terisi → sukses palsu tanpa memanggil CMS/menyimpan apa pun.
  if (isRsvpHoneypotFilled(rawBody)) {
    return proxyJson({ status: 'ok' }, 200)
  }

  const validation = validateRsvpProxyBody(rawBody)
  if (!validation.ok) {
    if (validation.status === 404) {
      return proxyJson({ status: 'not_found' }, 404)
    }
    return proxyJson({ error: validation.error }, validation.status)
  }
  const data = validation.data
  const forwardBody: Record<string, unknown> = {
    slug: data.slug,
    guest_name: data.guest_name,
    attendance: data.attendance,
    message: data.message,
    consent: true,
    website: data.website,
  }
  if (data.turnstile_token) forwardBody.turnstile_token = data.turnstile_token

  const upstream = await callCms(
    cmsBase,
    secret,
    fetchImpl,
    '/api/invitations/public/rsvp',
    { method: 'POST', body: JSON.stringify(forwardBody) }
  )
  if (!upstream.ok) return upstream.response

  const { status, parsed } = upstream
  if (status >= 200 && status < 300 && parsed.status === 'ok') {
    const rsvpList = parsed.rsvp ? normalizePublicRsvps([parsed.rsvp]) : []
    return proxyJson(
      { status: 'ok', ...(parsed.rsvp ? { rsvp: rsvpList[0] || null } : {}) },
      status
    )
  }
  if (status === 404 || parsed.status === 'not_found') {
    return proxyJson({ status: 'not_found' }, 404)
  }
  if (status === 410 || parsed.status === 'gone') {
    return proxyJson({ status: 'gone' }, 410)
  }
  const extra: Record<string, string> = {}
  if (status === 429 && upstream.retryAfter) extra['Retry-After'] = upstream.retryAfter
  if (status === 400 && typeof parsed.error === 'string' && parsed.error.trim()) {
    return proxyJson({ error: parsed.error.trim().slice(0, 240) }, 400)
  }
  return proxyJson(
    {
      error:
        status === 429
          ? 'Terlalu banyak kiriman. Silakan tunggu sebentar lalu coba lagi.'
          : 'Permintaan tidak dapat diproses.',
    },
    status === 429 ? 429 : status >= 400 && status < 500 ? status : 502,
    extra
  )
}

async function handleGet(
  options: HandleRsvpProxyOptions,
  cmsBase: string,
  secret: string,
  fetchImpl: typeof fetch
): Promise<Response> {
  const { url } = options
  const rawSlug = (url.searchParams.get('slug') || '').trim()
  const slug = normalizeCustomerSlug(rawSlug)
  if (!slug || !isValidCustomerSlug(slug)) {
    return proxyJson({ status: 'not_found' }, 404)
  }

  const upstream = await callCms(
    cmsBase,
    secret,
    fetchImpl,
    `/api/invitations/public/rsvps?slug=${encodeURIComponent(slug)}`,
    { method: 'GET' }
  )
  if (!upstream.ok) return upstream.response

  const { status, parsed } = upstream
  if (status === 200 && parsed.status === 'ok') {
    return proxyJson({ status: 'ok', rsvps: normalizePublicRsvps(parsed.rsvps) }, 200)
  }
  if (status === 410 || parsed.status === 'gone') {
    return proxyJson({ status: 'gone' }, 410)
  }
  if (status === 404 || parsed.status === 'not_found') {
    return proxyJson({ status: 'not_found' }, 404)
  }
  return proxyJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 503)
}

export async function handleRsvpProxy(options: HandleRsvpProxyOptions): Promise<Response> {
  const method = String(options.request.method || 'GET').toUpperCase()
  try {
    if (method !== 'GET' && method !== 'POST') {
      return proxyJson({ error: 'Metode tidak diizinkan.' }, 405, { Allow: 'GET, POST' })
    }

    const secret = readInvitationEnv(options.runtimeEnv, 'INVITATION_INTERNAL_SECRET')
    if (!secret) {
      return proxyJson({ error: 'Layanan undangan belum dikonfigurasi.' }, 503)
    }
    const cmsBase = resolveCmsBase(options.runtimeEnv)
    if (!cmsBase) {
      return proxyJson({ error: 'Layanan undangan belum dikonfigurasi.' }, 503)
    }
    const fetchImpl =
      options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined)
    if (!fetchImpl) {
      return proxyJson(
        { error: 'Layanan undangan sedang tidak dapat dihubungi.' },
        503
      )
    }

    if (method === 'GET') {
      return await handleGet(options, cmsBase, secret, fetchImpl)
    }
    return await handlePost(options, cmsBase, secret, fetchImpl)
  } catch (err: any) {
    console.error(
      '[undangan-rsvp] Kesalahan tak terduga saat memproses permintaan:',
      err?.message || 'unknown error'
    )
    return proxyJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 500)
  }
}
