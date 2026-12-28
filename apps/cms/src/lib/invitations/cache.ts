import { getInvitationPublicBaseUrl } from './url'

/**
 * Invalidasi cache Cloudflare untuk Undangan Digital Kala (Fase 3).
 *
 * - Halaman publik dasar: purge URL `https://<domain>/undangan/<slug>` (+ trailing slash).
 *   Halaman dengan segmen nama tamu (`/undangan/<slug>/<tamu>`) memakai
 *   `Cache-Control: no-store` di middleware web sehingga tidak perlu di-purge.
 * - Media: purge URL absolut original/thumbnail/hero di domain media/CDN.
 * - Env: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID`.
 * - Bila env tidak lengkap: lewati tanpa error fatal (TTL fallback tetap berlaku).
 * - Token TIDAK pernah dilog. Error dicatat generik (tanpa header/token).
 */

export interface CloudflarePurgeResult {
  ok: boolean
  skipped: boolean
  purged: number
  reason?: string
  status?: number
}

export interface PurgeCloudflareOptions {
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

const DEFAULT_PURGE_TIMEOUT_MS = 8000
const CLOUDFLARE_PURGE_BASE = 'https://api.cloudflare.com/client/v4'

function cleanUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of urls) {
    if (typeof raw !== 'string') continue
    const value = raw.trim()
    if (!value) continue
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      continue
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue
    if (parsed.username || parsed.password) continue
    if (!seen.has(parsed.href)) {
      seen.add(parsed.href)
      out.push(parsed.href)
    }
    if (out.length >= 100) break
  }
  return out
}

/**
 * Purge daftar URL ke Cloudflare Cache Purge API.
 * Tidak pernah melempar error; kegagalan hanya dikembalikan sebagai hasil.
 */
export async function purgeCloudflareUrls(
  urls: unknown,
  options: PurgeCloudflareOptions = {}
): Promise<CloudflarePurgeResult> {
  const env = options.env || process.env
  const files = cleanUrls(urls)
  if (files.length === 0) {
    return { ok: true, skipped: true, purged: 0, reason: 'no_urls' }
  }

  const token = String(env.CLOUDFLARE_API_TOKEN || '').trim()
  const zoneId = String(env.CLOUDFLARE_ZONE_ID || '').trim()
  if (!token || !zoneId) {
    return { ok: false, skipped: true, purged: 0, reason: 'config_missing' }
  }

  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined)
  if (!fetchImpl) {
    return { ok: false, skipped: true, purged: 0, reason: 'fetch_unavailable' }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_PURGE_TIMEOUT_MS)
  try {
    const res = await fetchImpl(`${CLOUDFLARE_PURGE_BASE}/zones/${encodeURIComponent(zoneId)}/purge_cache`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ files }),
      signal: controller.signal,
    })

    let body: any = null
    try {
      body = await res.json()
    } catch {
      body = null
    }

    if (!res.ok || !body || body.success === false) {
      console.error(
        `[invitations] Purge cache Cloudflare gagal (status HTTP ${res.status}).`
      )
      return {
        ok: false,
        skipped: false,
        purged: 0,
        reason: 'http_error',
        status: res.status,
      }
    }
    return { ok: true, skipped: false, purged: files.length, status: res.status }
  } catch (err: any) {
    console.error(
      '[invitations] Purge cache Cloudflare gagal:',
      err?.name === 'AbortError' ? 'timeout' : err?.message || 'unknown error'
    )
    return { ok: false, skipped: false, purged: 0, reason: 'network_error' }
  } finally {
    clearTimeout(timer)
  }
}

/** URL halaman publik yang perlu di-purge saat undangan berubah. */
export function buildInvitationPurgeUrls(
  customerSlug: unknown,
  env: Record<string, string | undefined> = process.env
): string[] {
  const slug = typeof customerSlug === 'string' ? customerSlug.trim() : ''
  if (!slug) return []
  const base = getInvitationPublicBaseUrl(env as NodeJS.ProcessEnv).replace(/\/+$/, '')
  const url = `${base}/undangan/${encodeURIComponent(slug)}`
  return [`${url}`, `${url}/`]
}

function isSafeMediaFilename(filename: unknown): filename is string {
  if (typeof filename !== 'string') return false
  const value = filename.trim()
  if (!value || value.length > 255) return false
  if (value.includes('/') || value.includes('\\') || value.includes('..')) return false
  if (/[\u0000-\u001F\u007F]/.test(value)) return false
  return true
}

function resolveMediaBasePath(env: Record<string, string | undefined>): string {
  const raw = String(env.MEDIA_CDN_URL || env.MEDIA_PUBLIC_URL || '').trim()
  if (!raw) return ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

/**
 * URL cache media (original + `thumbnail` + `hero`) berdasarkan nama file.
 * Basis: `MEDIA_CDN_URL` -> `MEDIA_PUBLIC_URL`; kosong -> tidak ada URL.
 */
export function buildMediaCacheUrls(
  filenames: unknown,
  env: Record<string, string | undefined> = process.env
): string[] {
  if (!Array.isArray(filenames)) return []
  const base = resolveMediaBasePath(env)
  if (!base) return []
  const urls: string[] = []
  const seen = new Set<string>()
  for (const filename of filenames) {
    if (!isSafeMediaFilename(filename)) continue
    const url = `${base}/media/${encodeURIComponent(filename.trim())}`
    if (!seen.has(url)) {
      seen.add(url)
      urls.push(url)
    }
  }
  return urls
}

/**
 * Kumpulkan URL absolut media dari dokumen `media` (url + sizes) untuk purge cache.
 * Dokumen lokal Payload memakai URL relatif `/media/<file>`; digabung dengan basis CDN.
 */
export function collectMediaPurgeUrls(
  media: any,
  env: Record<string, string | undefined> = process.env
): string[] {
  if (!media || typeof media !== 'object') return []
  const base = resolveMediaBasePath(env)
  const candidates: string[] = []
  const add = (raw: unknown) => {
    if (typeof raw !== 'string') return
    const value = raw.trim()
    if (!value) return
    if (/^https?:\/\//i.test(value)) {
      candidates.push(value)
      return
    }
    if (base && value.startsWith('/') && !value.startsWith('//')) {
      candidates.push(`${base}${value}`)
    }
  }

  add(media.url)
  add(media.sizes?.thumbnail?.url)
  add(media.sizes?.hero?.url)

  // Fallback: bentuk URL dari nama file bila `url` tidak tersedia.
  const filenames = [
    media.filename,
    media.sizes?.thumbnail?.filename,
    media.sizes?.hero?.filename,
  ]
  for (const url of buildMediaCacheUrls(filenames, env)) {
    candidates.push(url)
  }

  return cleanUrls(candidates)
}

/** Purge cache halaman publik `/undangan/<slug>` (non-fatal). */
export async function purgeInvitationCache(
  customerSlug: unknown,
  options: PurgeCloudflareOptions = {}
): Promise<CloudflarePurgeResult> {
  const env = options.env || process.env
  const urls = buildInvitationPurgeUrls(customerSlug, env)
  return purgeCloudflareUrls(urls, { ...options, env })
}

/** Purge cache URL media yang sudah absolut (non-fatal). */
export async function purgeMediaCache(
  urls: unknown,
  options: PurgeCloudflareOptions = {}
): Promise<CloudflarePurgeResult> {
  return purgeCloudflareUrls(urls, options)
}
