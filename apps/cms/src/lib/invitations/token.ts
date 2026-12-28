import crypto from 'crypto'
import {
  EDIT_TOKEN_BYTES,
  EDIT_TOKEN_LENGTH,
  TOKEN_PEPPER_MIN_LENGTH,
} from './constants'

/**
 * Token edit undangan (PRD §10.4):
 * - Token asli: 32 byte acak, base64url (43 karakter).
 * - Disimpan sebagai HMAC-SHA256(token, INVITATION_TOKEN_PEPPER) hex.
 * - Token asli hanya ada di memori respons admin dan browser pelanggan.
 * - Perbandingan hash constant-time.
 */

const HASH_HEX_RE = /^[a-f0-9]{64}$/

// Fallback khusus non-produksi untuk dev/test. Bukan secret produksi.
const DEV_FALLBACK_PEPPER = 'kala-dev-invitation-token-pepper-non-production-fallback-2026'

let fallbackWarningEmitted = false

export function resolveTokenPepper(): string {
  const pepper = (process.env.INVITATION_TOKEN_PEPPER || '').trim()
  if (pepper) {
    if (process.env.NODE_ENV === 'production' && pepper.length < TOKEN_PEPPER_MIN_LENGTH) {
      throw new Error(
        `INVITATION_TOKEN_PEPPER wajib minimal ${TOKEN_PEPPER_MIN_LENGTH} karakter di produksi.`
      )
    }
    return pepper
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('INVITATION_TOKEN_PEPPER wajib diset di produksi.')
  }

  if (!fallbackWarningEmitted) {
    fallbackWarningEmitted = true
    console.warn(
      '⚠️ PERINGATAN: INVITATION_TOKEN_PEPPER belum diset; memakai fallback khusus non-produksi. Jangan pakai nilai fallback di produksi.'
    )
  }
  return DEV_FALLBACK_PEPPER
}

export function isEditTokenHashFormat(value: unknown): value is string {
  return typeof value === 'string' && HASH_HEX_RE.test(value)
}

/**
 * Membuat token edit acak base64url 32 byte (43 karakter).
 */
export function generateEditToken(): string {
  return crypto.randomBytes(EDIT_TOKEN_BYTES).toString('base64url')
}

/**
 * Hash token edit dengan HMAC-SHA256 + pepper, dikembalikan sebagai hex 64 karakter.
 */
export function hashEditToken(token: string, pepper: string = resolveTokenPepper()): string {
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('Token edit tidak valid.')
  }
  return crypto.createHmac('sha256', pepper).update(token, 'utf8').digest('hex')
}

/**
 * Verifikasi token asli terhadap hash tersimpan secara constant-time.
 */
export function verifyEditTokenHash(
  token: string,
  storedHash: string,
  pepper: string = resolveTokenPepper()
): boolean {
  if (typeof token !== 'string' || token.length === 0) return false
  if (!isEditTokenHashFormat(storedHash)) return false
  try {
    const candidate = hashEditToken(token, pepper)
    const a = Buffer.from(candidate, 'hex')
    const b = Buffer.from(storedHash, 'hex')
    if (a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export function isPlausibleEditToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length === EDIT_TOKEN_LENGTH &&
    /^[A-Za-z0-9_-]+$/.test(token)
  )
}

/**
 * Perbandingan constant-time dua string rahasia (mis. header proxy key / cron secret).
 * Menggunakan digest SHA-256 agar panjang buffer selalu sama.
 */
export function safeStringEqual(provided: unknown, expected: unknown): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false
  if (!provided || !expected) return false
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest()
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest()
  return crypto.timingSafeEqual(a, b)
}
