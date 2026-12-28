import {
  INVITATION_LIMITS,
  INVITATION_RSVPS_COLLECTION,
  INVITATION_TOMBSTONES_COLLECTION,
  INVITATION_COLLECTION_SLUG,
  RSVP_ATTENDANCE_VALUES,
  type RsvpAttendance,
} from './constants'
import { isValidSlug } from './slug'
import { sanitizeText, validateGuestName, validateRsvpMessage } from './validators'

/**
 * Helper RSVP publik Undangan Digital Kala (Fase 4).
 *
 * Prinsip:
 * - Tanpa PII berlebih: tidak pernah menerima/menyimpan IP, email, atau telepon.
 * - Schema ketat: field asing ditolak; teks disanitasi (tanpa HTML/karakter kontrol).
 * - Persetujuan privasi wajib (`consent === true`), `consent_at` diisi server.
 * - Hard delete (tanpa `deleted_at`/soft delete).
 * - DTO publik hanya `guest_name`, `attendance`, `message`, `created_at` (tanpa id internal).
 */

export const RSVP_PUBLIC_LIST_LIMIT = 200
export const RSVP_EDITOR_LIST_LIMIT = 1000
export const RSVP_SLUG_RATE_LIMIT_PER_MINUTE = 30
export const RSVP_RATE_WINDOW_MS = 60_000
export const RSVP_TURNSTILE_TOKEN_MAX_LENGTH = 2048

/** Field yang diizinkan pada body `POST /api/invitations/public/rsvp`. */
export const RSVP_SUBMIT_ALLOWED_KEYS = [
  'slug',
  'guest_name',
  'attendance',
  'message',
  'consent',
  'website',
  'turnstile_token',
] as const

const ALLOWED_KEY_SET = new Set<string>(RSVP_SUBMIT_ALLOWED_KEYS)

export function isRsvpAttendance(value: unknown): value is RsvpAttendance {
  return typeof value === 'string' && (RSVP_ATTENDANCE_VALUES as readonly string[]).includes(value)
}

export function isHoneypotFilled(body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const value = (body as any).website
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim() !== ''
  return true
}

export interface ValidatedRsvpSubmission {
  slug: string
  guestName: string
  attendance: RsvpAttendance
  message: string
  consentAt: string
  turnstileToken: string | null
}

export type RsvpValidationResult =
  | { ok: true; data: ValidatedRsvpSubmission }
  | { ok: false; status: number; error: string }

/**
 * Validasi + sanitasi body RSVP publik.
 * `consent_at` diisi server (bukan dari klien).
 */
export function validateRsvpSubmission(
  raw: unknown,
  now: Date = new Date()
): RsvpValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, status: 400, error: 'Data yang dikirim tidak valid.' }
  }
  const body = raw as Record<string, unknown>

  for (const key of Object.keys(body)) {
    if (!ALLOWED_KEY_SET.has(key)) {
      return { ok: false, status: 400, error: 'Data yang dikirim tidak valid.' }
    }
  }

  const rawSlug = body.slug
  if (typeof rawSlug !== 'string') {
    return { ok: false, status: 404, error: 'Undangan tidak ditemukan.' }
  }
  const slug = rawSlug.trim()
  if (!slug || !isValidSlug(slug)) {
    return { ok: false, status: 404, error: 'Undangan tidak ditemukan.' }
  }

  if (typeof body.guest_name !== 'string') {
    return { ok: false, status: 400, error: 'Nama tamu wajib diisi.' }
  }
  const guestName = sanitizeText(body.guest_name)
  const nameCheck = validateGuestName(guestName)
  if (nameCheck !== true) {
    return { ok: false, status: 400, error: nameCheck }
  }

  if (!isRsvpAttendance(body.attendance)) {
    return { ok: false, status: 400, error: 'Status kehadiran tidak valid.' }
  }

  let message = ''
  if (body.message !== undefined && body.message !== null) {
    if (typeof body.message !== 'string') {
      return { ok: false, status: 400, error: 'Ucapan harus berupa teks.' }
    }
    message = sanitizeText(body.message)
    const messageCheck = validateRsvpMessage(message)
    if (messageCheck !== true) {
      return { ok: false, status: 400, error: messageCheck }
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

  if (sanitizeText(guestName).length > INVITATION_LIMITS.guestName) {
    return { ok: false, status: 400, error: 'Nama tamu terlalu panjang.' }
  }

  return {
    ok: true,
    data: {
      slug,
      guestName,
      attendance: body.attendance,
      message,
      consentAt: now.toISOString(),
      turnstileToken,
    },
  }
}

export interface PublicRsvpDto {
  guest_name: string
  attendance: RsvpAttendance
  message: string
  created_at: string
}

export interface EditorRsvpDto {
  id: string | number
  guest_name: string
  attendance: RsvpAttendance
  message: string
  consent_at: string | null
  created_at: string | null
}

export interface RsvpCounts {
  hadir: number
  tidak_hadir: number
  total: number
}

function toIsoString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString()
  }
  if (typeof value === 'string') return value
  return ''
}

function toIsoStringOrNull(value: unknown): string | null {
  const iso = toIsoString(value)
  return iso || null
}

/**
 * DTO publik RSVP — tanpa id internal, consent_at, atau field sistem.
 */
export function toPublicRsvpDto(doc: any): PublicRsvpDto | null {
  if (!doc || typeof doc !== 'object') return null
  if (!isRsvpAttendance(doc.attendance)) return null
  return {
    guest_name: typeof doc.guestName === 'string' ? doc.guestName : '',
    attendance: doc.attendance,
    message: typeof doc.message === 'string' ? doc.message : '',
    created_at: toIsoString(doc.createdAt),
  }
}

export function mapPublicRsvps(docs: unknown): PublicRsvpDto[] {
  if (!Array.isArray(docs)) return []
  const out: PublicRsvpDto[] = []
  for (const doc of docs) {
    const dto = toPublicRsvpDto(doc)
    if (dto) out.push(dto)
    if (out.length >= RSVP_PUBLIC_LIST_LIMIT) break
  }
  return out
}

/** DTO rekap editor (FR-E8): lengkap dengan id untuk tombol hapus. */
export function toEditorRsvpDto(doc: any): EditorRsvpDto | null {
  if (!doc || typeof doc !== 'object') return null
  if (doc.id === undefined || doc.id === null) return null
  if (!isRsvpAttendance(doc.attendance)) return null
  return {
    id: doc.id,
    guest_name: typeof doc.guestName === 'string' ? doc.guestName : '',
    attendance: doc.attendance,
    message: typeof doc.message === 'string' ? doc.message : '',
    consent_at: toIsoStringOrNull(doc.consentAt),
    created_at: toIsoStringOrNull(doc.createdAt),
  }
}

export function mapEditorRsvps(docs: unknown): EditorRsvpDto[] {
  if (!Array.isArray(docs)) return []
  const out: EditorRsvpDto[] = []
  for (const doc of docs) {
    const dto = toEditorRsvpDto(doc)
    if (dto) out.push(dto)
    if (out.length >= RSVP_EDITOR_LIST_LIMIT) break
  }
  return out
}

export function computeRsvpCounts(docs: unknown): RsvpCounts {
  const counts: RsvpCounts = { hadir: 0, tidak_hadir: 0, total: 0 }
  if (!Array.isArray(docs)) return counts
  for (const doc of docs) {
    if (!doc || typeof doc !== 'object') continue
    if (!isRsvpAttendance((doc as any).attendance)) continue
    if ((doc as any).attendance === 'hadir') counts.hadir += 1
    else counts.tidak_hadir += 1
    counts.total += 1
  }
  return counts
}

export function rsvpBelongsToInvitation(rsvp: any, invitationId: string | number): boolean {
  if (!rsvp || typeof rsvp !== 'object') return false
  const rel = rsvp.invitation
  if (rel === null || rel === undefined) return false
  if (typeof rel === 'object') {
    return rel.id !== undefined && String(rel.id) === String(invitationId)
  }
  return String(rel) === String(invitationId)
}

// ---------------------------------------------------------------------------
// Rate limit cepat di CMS (double-check per slug; tanpa penyimpanan IP).
// Lapisan utama tetap WAF/rate limit Cloudflare + Worker.
// ---------------------------------------------------------------------------

interface SlugBucket {
  count: number
  resetAt: number
}

const slugRateBuckets = new Map<string, SlugBucket>()

export function checkSlugRsvpRateLimit(
  slug: string,
  now: number = Date.now(),
  limit: number = RSVP_SLUG_RATE_LIMIT_PER_MINUTE,
  windowMs: number = RSVP_RATE_WINDOW_MS
): { allowed: boolean; retryAfterSeconds: number } {
  if (!slug) return { allowed: true, retryAfterSeconds: 0 }

  // Bersihkan bucket kedaluwarsa secara berkala agar Map tidak tumbuh tanpa batas.
  if (slugRateBuckets.size > 500) {
    for (const [key, bucket] of slugRateBuckets) {
      if (bucket.resetAt <= now) slugRateBuckets.delete(key)
    }
  }

  const windowStart = Math.floor(now / windowMs) * windowMs
  const key = `${slug}:${windowStart}`
  const resetAt = windowStart + windowMs
  const existing = slugRateBuckets.get(key)
  if (!existing) {
    slugRateBuckets.set(key, { count: 1, resetAt })
    return { allowed: true, retryAfterSeconds: 0 }
  }
  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    }
  }
  existing.count += 1
  return { allowed: true, retryAfterSeconds: 0 }
}

export function resetSlugRsvpRateLimit(): void {
  slugRateBuckets.clear()
}

// ---------------------------------------------------------------------------
// Resolusi undangan publik untuk RSVP (tombstone → 410, draft/tidak ada → 404)
// ---------------------------------------------------------------------------

export type PublicInvitationLookup =
  | { status: 'ok'; doc: any }
  | { status: 'gone' }
  | { status: 'not_found' }

export async function resolvePublicInvitation(
  payload: any,
  slug: string,
  now: number = Date.now()
): Promise<PublicInvitationLookup> {
  const tombstone = await payload.find({
    collection: INVITATION_TOMBSTONES_COLLECTION,
    where: { customerSlug: { equals: slug } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (tombstone?.docs?.length) return { status: 'gone' }

  const result = await payload.find({
    collection: INVITATION_COLLECTION_SLUG,
    where: { customerSlug: { equals: slug } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const doc = result?.docs?.[0]
  if (!doc) return { status: 'not_found' }
  if (doc.status !== 'published') return { status: 'not_found' }
  if (!doc.purgeAt) return { status: 'not_found' }
  if (new Date(doc.purgeAt).getTime() <= now) return { status: 'gone' }
  return { status: 'ok', doc }
}
