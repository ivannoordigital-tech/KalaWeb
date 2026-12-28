/**
 * Util murni RSVP publik Undangan Digital Kala (Fase 4, sisi web).
 * Tanpa DOM/fetch agar mudah diuji dengan tsx dan dipakai Worker/Astro.
 *
 * Kontrak keamanan:
 * - Tidak ada IP mentah yang disimpan/dilog: hanya hash SHA-256 (salt + tanggal + IP).
 * - Persetujuan privasi wajib (`consent === true`).
 * - Semua output ditampilkan lewat ekspresi Astro / textContent (tanpa `set:html`/innerHTML).
 */
import { formatTanggalIndonesia, isValidCustomerSlug, normalizeCustomerSlug } from './format'
import { formatDateTimeWib } from './editor-common'

export const RSVP_MAX_NAME = 80
export const RSVP_MAX_MESSAGE = 500
export const RSVP_PUBLIC_LIST_LIMIT = 200
export const RSVP_EDITOR_LIST_LIMIT = 1000
export const RSVP_PROXY_MAX_BODY_BYTES = 32 * 1024
export const RSVP_TURNSTILE_TOKEN_MAX_LENGTH = 2048

export const RSVP_ATTENDANCE_VALUES = ['hadir', 'tidak_hadir'] as const
export type RsvpAttendance = (typeof RSVP_ATTENDANCE_VALUES)[number]

export const RSVP_RATE_LIMITS = {
  perIpPerMinute: 5,
  perSlugPerMinute: 30,
  windowMs: 60_000,
  maxBuckets: 5000,
} as const

export const RSVP_SUBMIT_ALLOWED_KEYS = [
  'slug',
  'guest_name',
  'attendance',
  'message',
  'consent',
  'website',
  'turnstile_token',
] as const
const ALLOWED_KEYS = new Set<string>(RSVP_SUBMIT_ALLOWED_KEYS)

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

// Deteksi tautan jelas di ucapan RSVP (selaras dengan validator CMS).
const RSVP_LINK_RE =
  /(?:https?:\/\/|www\.|\b(?:wa\.me|t\.me|bit\.ly)\/|\b(?:[a-z0-9-]+\.)+(?:com|net|org|id|co|io|ly|me|link|site|online|info|biz|xyz|app|dev)\b)/i

export const RSVP_LINK_ERROR = 'Ucapan tidak boleh berisi tautan.'

/** True bila teks mengandung tautan/URL jelas. */
export function containsRsvpLink(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return RSVP_LINK_RE.test(value)
}

export function isRsvpAttendance(value: unknown): value is RsvpAttendance {
  return typeof value === 'string' && (RSVP_ATTENDANCE_VALUES as readonly string[]).includes(value)
}

export function attendanceLabel(value: unknown): string {
  if (value === 'hadir') return 'Hadir'
  if (value === 'tidak_hadir') return 'Tidak Hadir'
  return ''
}

function cleanText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(CONTROL_CHARS_RE, '').trim()
}

function sliceCodePoints(value: string, max: number): string {
  const chars = Array.from(value)
  if (chars.length <= max) return value
  return chars.slice(0, max).join('')
}

// ---------------------------------------------------------------------------
// DTO publik & editor
// ---------------------------------------------------------------------------

export interface PublicRsvpDto {
  guest_name: string
  attendance: RsvpAttendance
  message: string
  created_at: string | null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** Normalisasi satu entri RSVP publik dari CMS; buang yang tidak valid. */
export function normalizePublicRsvp(raw: any): PublicRsvpDto | null {
  if (!raw || typeof raw !== 'object') return null
  if (!isRsvpAttendance(raw.attendance)) return null
  return {
    guest_name: sliceCodePoints(cleanText(raw.guest_name), RSVP_MAX_NAME),
    attendance: raw.attendance,
    message: sliceCodePoints(cleanText(raw.message), RSVP_MAX_MESSAGE),
    created_at: strOrNull(raw.created_at),
  }
}

export function normalizePublicRsvps(raw: unknown): PublicRsvpDto[] {
  if (!Array.isArray(raw)) return []
  const out: PublicRsvpDto[] = []
  for (const item of raw) {
    const normalized = normalizePublicRsvp(item)
    if (normalized) out.push(normalized)
    if (out.length >= RSVP_PUBLIC_LIST_LIMIT) break
  }
  return out
}

export interface EditorRsvp {
  id: string | number
  guest_name: string
  attendance: RsvpAttendance
  message: string
  consent_at: string | null
  created_at: string | null
}

export function normalizeEditorRsvp(raw: any): EditorRsvp | null {
  if (!raw || typeof raw !== 'object') return null
  const id = raw.id
  if (typeof id !== 'string' && typeof id !== 'number') return null
  if (!isRsvpAttendance(raw.attendance)) return null
  return {
    id,
    guest_name: sliceCodePoints(cleanText(raw.guest_name), RSVP_MAX_NAME),
    attendance: raw.attendance,
    message: sliceCodePoints(cleanText(raw.message), RSVP_MAX_MESSAGE),
    consent_at: strOrNull(raw.consent_at),
    created_at: strOrNull(raw.created_at),
  }
}

export function normalizeEditorRsvpList(raw: unknown): EditorRsvp[] {
  if (!Array.isArray(raw)) return []
  const out: EditorRsvp[] = []
  for (const item of raw) {
    const normalized = normalizeEditorRsvp(item)
    if (normalized) out.push(normalized)
    if (out.length >= RSVP_EDITOR_LIST_LIMIT) break
  }
  return out
}

export interface RsvpCounts {
  hadir: number
  tidak_hadir: number
  total: number
}

export function normalizeRsvpCounts(raw: any): RsvpCounts {
  const num = (value: unknown) => {
    const n = Number(value)
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
  }
  const hadir = num(raw?.hadir)
  const tidakHadir = num(raw?.tidak_hadir)
  const totalRaw = num(raw?.total)
  return { hadir, tidak_hadir: tidakHadir, total: totalRaw || hadir + tidakHadir }
}

// ---------------------------------------------------------------------------
// Validasi form klien & body proxy
// ---------------------------------------------------------------------------

export interface RsvpClientInput {
  guest_name: unknown
  attendance: unknown
  message?: unknown
  consent: unknown
}

export interface RsvpClientValidation {
  valid: boolean
  fieldErrors: Record<string, string>
  normalized: { guest_name: string; attendance: RsvpAttendance | ''; message: string }
}

export function validateRsvpClientInput(input: RsvpClientInput): RsvpClientValidation {
  const fieldErrors: Record<string, string> = {}
  const name = cleanText(input?.guest_name)
  if (!name) {
    fieldErrors.guest_name = 'Nama wajib diisi.'
  } else if (Array.from(name).length > RSVP_MAX_NAME) {
    fieldErrors.guest_name = `Nama maksimal ${RSVP_MAX_NAME} karakter.`
  }

  const attendance = isRsvpAttendance(input?.attendance) ? input.attendance : ''
  if (!attendance) {
    fieldErrors.attendance = 'Pilih status kehadiran.'
  }

  const message = cleanText(input?.message)
  if (Array.from(message).length > RSVP_MAX_MESSAGE) {
    fieldErrors.message = `Ucapan maksimal ${RSVP_MAX_MESSAGE} karakter.`
  } else if (containsRsvpLink(message)) {
    fieldErrors.message = RSVP_LINK_ERROR
  }

  if (input?.consent !== true) {
    fieldErrors.consent = 'Persetujuan privasi wajib dicentang.'
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    normalized: { guest_name: name, attendance, message },
  }
}

export function isRsvpHoneypotFilled(body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const value = (body as any).website
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim() !== ''
  return true
}

export interface ValidatedRsvpProxyBody {
  slug: string
  guest_name: string
  attendance: RsvpAttendance
  message: string
  consent: true
  website: string
  turnstile_token: string | null
}

export type RsvpProxyBodyResult =
  | { ok: true; data: ValidatedRsvpProxyBody }
  | { ok: false; status: number; error: string }

/** Validasi bentuk minimal body POST `/undangan/api/rsvp` sebelum diteruskan ke CMS. */
export function validateRsvpProxyBody(raw: unknown): RsvpProxyBodyResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, status: 400, error: 'Data yang dikirim tidak valid.' }
  }
  const body = raw as Record<string, unknown>
  for (const key of Object.keys(body)) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, status: 400, error: 'Data yang dikirim tidak valid.' }
    }
  }

  if (typeof body.slug !== 'string') {
    return { ok: false, status: 404, error: 'Undangan tidak ditemukan.' }
  }
  const slug = normalizeCustomerSlug(body.slug)
  if (!slug || !isValidCustomerSlug(slug)) {
    return { ok: false, status: 404, error: 'Undangan tidak ditemukan.' }
  }

  const name = cleanText(body.guest_name)
  if (typeof body.guest_name !== 'string' || !name) {
    return { ok: false, status: 400, error: 'Nama wajib diisi.' }
  }
  if (Array.from(name).length > RSVP_MAX_NAME) {
    return { ok: false, status: 400, error: `Nama maksimal ${RSVP_MAX_NAME} karakter.` }
  }

  if (!isRsvpAttendance(body.attendance)) {
    return { ok: false, status: 400, error: 'Status kehadiran tidak valid.' }
  }

  let message = ''
  if (body.message !== undefined && body.message !== null) {
    if (typeof body.message !== 'string') {
      return { ok: false, status: 400, error: 'Ucapan harus berupa teks.' }
    }
    message = cleanText(body.message)
    if (Array.from(message).length > RSVP_MAX_MESSAGE) {
      return { ok: false, status: 400, error: `Ucapan maksimal ${RSVP_MAX_MESSAGE} karakter.` }
    }
    if (containsRsvpLink(message)) {
      return { ok: false, status: 400, error: RSVP_LINK_ERROR }
    }
  }

  if (body.consent !== true) {
    return { ok: false, status: 400, error: 'Persetujuan privasi wajib dicentang.' }
  }

  let turnstileToken: string | null = null
  if (body.turnstile_token !== undefined && body.turnstile_token !== null) {
    if (typeof body.turnstile_token !== 'string') {
      return { ok: false, status: 400, error: 'Data yang dikirim tidak valid.' }
    }
    const token = body.turnstile_token.trim()
    if (token.length > RSVP_TURNSTILE_TOKEN_MAX_LENGTH) {
      return { ok: false, status: 400, error: 'Data yang dikirim tidak valid.' }
    }
    turnstileToken = token || null
  }

  return {
    ok: true,
    data: {
      slug,
      guest_name: name,
      attendance: body.attendance,
      message,
      consent: true,
      website: typeof body.website === 'string' ? body.website : '',
      turnstile_token: turnstileToken,
    },
  }
}

// ---------------------------------------------------------------------------
// Rate limit Worker (in-memory, hash IP + salt + tanggal, tanpa IP mentah)
// ---------------------------------------------------------------------------

const RATE_FALLBACK_SALT = 'kala-rsvp-rate-salt-v1'

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * Hash IP klien dengan SHA-256 (`salt + tanggal + IP`) agar IP mentah tidak
 * pernah disimpan di Map/log. Fallback FNV-1a hanya bila Web Crypto tidak ada.
 */
export async function hashRsvpClientIp(
  ip: unknown,
  salt: string,
  dateKey: string
): Promise<string> {
  const material = `${salt || RATE_FALLBACK_SALT}|${dateKey}|${String(ip ?? '')}`
  const subtle = (globalThis as any)?.crypto?.subtle
  if (subtle && typeof subtle.digest === 'function' && typeof TextEncoder !== 'undefined') {
    try {
      const data = new TextEncoder().encode(material)
      const digest = await subtle.digest('SHA-256', data)
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    } catch {
      // fallback di bawah
    }
  }
  return `fnv-${fnv1aHex(material)}${fnv1aHex(`${material}#2`)}`
}

export function rsvpDateKey(now: number): string {
  try {
    return new Date(now).toISOString().slice(0, 10)
  } catch {
    return '1970-01-01'
  }
}

export interface RsvpRateCheckInput {
  clientIp: string
  slug: string
  salt?: string
  now?: number
}

export interface RsvpRateCheckResult {
  allowed: boolean
  retryAfterSeconds: number
  reason: 'ip' | 'slug' | null
}

export interface RsvpRateLimiter {
  check(input: RsvpRateCheckInput): Promise<RsvpRateCheckResult>
  /** Hanya untuk test: daftar key bucket (berisi hash, bukan IP mentah). */
  snapshotKeys(): string[]
  reset(): void
}

interface RateBucket {
  count: number
  resetAt: number
}

export function createRsvpRateLimiter(
  limits: { perIpPerMinute?: number; perSlugPerMinute?: number; windowMs?: number; maxBuckets?: number } = {}
): RsvpRateLimiter {
  const perIp = limits.perIpPerMinute ?? RSVP_RATE_LIMITS.perIpPerMinute
  const perSlug = limits.perSlugPerMinute ?? RSVP_RATE_LIMITS.perSlugPerMinute
  const windowMs = limits.windowMs ?? RSVP_RATE_LIMITS.windowMs
  const maxBuckets = limits.maxBuckets ?? RSVP_RATE_LIMITS.maxBuckets
  const buckets = new Map<string, RateBucket>()

  function prune(now: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key)
    }
    while (buckets.size > maxBuckets) {
      const first = buckets.keys().next().value
      if (first === undefined) break
      buckets.delete(first)
    }
  }

  async function check(input: RsvpRateCheckInput): Promise<RsvpRateCheckResult> {
    const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now()
    const windowStart = Math.floor(now / windowMs) * windowMs
    const resetAt = windowStart + windowMs
    if (buckets.size > maxBuckets) prune(now)

    const salt = input.salt || RATE_FALLBACK_SALT
    const ipHash = await hashRsvpClientIp(input.clientIp, salt, rsvpDateKey(now))
    const ipKey = `ip:${ipHash}:${windowStart}`
    const slugKey = `slug:${String(input.slug || '')}:${windowStart}`

    const ipBucket = buckets.get(ipKey)
    if (ipBucket && ipBucket.count >= perIp) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
        reason: 'ip',
      }
    }
    if (input.slug) {
      const slugBucket = buckets.get(slugKey)
      if (slugBucket && slugBucket.count >= perSlug) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
          reason: 'slug',
        }
      }
    }

    if (ipBucket) ipBucket.count += 1
    else buckets.set(ipKey, { count: 1, resetAt })
    if (input.slug) {
      const slugBucket = buckets.get(slugKey)
      if (slugBucket) slugBucket.count += 1
      else buckets.set(slugKey, { count: 1, resetAt })
    }
    return { allowed: true, retryAfterSeconds: 0, reason: null }
  }

  return {
    check,
    snapshotKeys: () => Array.from(buckets.keys()),
    reset: () => buckets.clear(),
  }
}

/** Singleton default Worker (bertahan selama isolate hidup). */
export const defaultRsvpRateLimiter: RsvpRateLimiter = createRsvpRateLimiter()

// ---------------------------------------------------------------------------
// Format tampilan
// ---------------------------------------------------------------------------

/** Tanggal batas purge `purge_at` (ISO) → "Sabtu, 27 Februari 2027" (WIB). */
export function formatRsvpPurgeDeadline(purgeAt: unknown): string {
  const raw = strOrNull(purgeAt)
  if (!raw) return ''
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(date)
  } catch {
    return ''
  }
}

export function formatRsvpDateWib(iso: unknown): string {
  return formatDateTimeWib(iso)
}

/** Fallback teks tanggal bila DTO tidak memuat purge_at valid. */
export function rsvpPurgeDeadlineText(purgeAt: unknown): string {
  return formatRsvpPurgeDeadline(purgeAt) || 'tanggal yang ditentukan'
}

// ---------------------------------------------------------------------------
// Pesan error generik
// ---------------------------------------------------------------------------

export function mapRsvpHttpError(status: number): string {
  switch (status) {
    case 400:
      return 'Data belum lengkap atau tidak valid. Periksa kembali isian Anda.'
    case 403:
      return 'Akses ditolak.'
    case 404:
      return 'Undangan tidak ditemukan.'
    case 410:
      return 'Undangan sudah berakhir.'
    case 413:
      return 'Kiriman terlalu besar.'
    case 429:
      return 'Terlalu banyak kiriman. Silakan tunggu sebentar lalu coba lagi.'
    case 0:
      return 'Tidak dapat terhubung ke layanan. Silakan coba lagi.'
    default:
      if (status >= 500) {
        return 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.'
      }
      return 'Permintaan tidak dapat diproses.'
  }
}

export { formatTanggalIndonesia }
