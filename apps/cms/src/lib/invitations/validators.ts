import { INVITATION_LIMITS } from './constants'
import { isValidDateOnly } from './wib'

/**
 * Validator & sanitasi input Undangan Digital Kala.
 *
 * Prinsip:
 * - Simpan teks polos (tanpa HTML); escaping output dilakukan saat render (fase berikutnya).
 * - Batas panjang ditegakkan di server.
 * - URL Maps hanya https:// dengan host Google Maps yang diizinkan.
 */

/**
 * Allowlist host URL Google Maps yang diterima:
 * - `maps.app.goo.gl`, `goo.gl` (short link)
 * - `maps.google.<tld>` (mis. maps.google.com, maps.google.co.id)
 * - `www.google.<tld>/maps` atau `google.<tld>/maps` (path diawali `/maps`)
 * TLD dibatasi ke pola umum Google (com, co.<cc>, com.<cc>, <cc> 2 huruf)
 * agar host seperti `google.com.evil.com` atau `google.evil` ditolak.
 */
const GOOGLE_DOMAIN_PATTERN = 'google\\.(?:com|co\\.[a-z]{2}|com\\.[a-z]{2}|[a-z]{2})'
const ALLOWED_EXACT_MAPS_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl'])
const MAPS_GOOGLE_HOST_RE = new RegExp(`^maps\\.${GOOGLE_DOMAIN_PATTERN}$`)
const GOOGLE_HOST_RE = new RegExp(`^(?:www\\.)?${GOOGLE_DOMAIN_PATTERN}$`)

const HTML_BLOCK_RE = /<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi
const HTML_TAG_RE = /<[^>]*>/g
// Karakter kontrol yang tidak diinginkan (kecuali \t=09, \n=0A, \r=0D)
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/**
 * Sanitasi teks: buang blok script/style, tag HTML, karakter kontrol, lalu trim.
 * Tidak menghapus teks biasa (termasuk &, kutip, emoji).
 */
export function sanitizeText(value: unknown): string {
  if (value === null || value === undefined) return ''
  const raw = String(value)
  const withoutBlocks = raw.replace(HTML_BLOCK_RE, '')
  const withoutTags = withoutBlocks.replace(HTML_TAG_RE, '').replace(/[<>]/g, '')
  return withoutTags.replace(CONTROL_CHARS_RE, '').trim()
}

export function validateTextLength(value: unknown, maxLength: number, label: string): true | string {
  if (value === null || value === undefined || value === '') return true
  if (typeof value !== 'string') return `${label} harus berupa teks.`
  if (value.length > maxLength) {
    return `${label} maksimal ${maxLength} karakter (saat ini ${value.length}).`
  }
  return true
}

export function validateRequiredText(value: unknown, maxLength: number, label: string): true | string {
  if (typeof value !== 'string' || value.trim() === '') {
    return `${label} wajib diisi.`
  }
  return validateTextLength(value, maxLength, label)
}

/** Field validator untuk customer_name / nama pelanggan. */
export function validateCustomerName(value: unknown): true | string {
  return validateRequiredText(value, INVITATION_LIMITS.customerName, 'Nama pelanggan')
}

export function validateEventTitle(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.eventTitle, 'Judul acara')
}

export function validateCelebratedName(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.celebratedName, 'Nama yang dirayakan')
}

export function validateLocationName(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.locationName, 'Nama lokasi')
}

export function validateOpeningText(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.openingText, 'Teks pembuka')
}

export function validateGreetingText(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.greetingText, 'Teks ucapan')
}

export function validateClosingText(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.closingText, 'Teks penutup')
}

export function validateGuestName(value: unknown): true | string {
  return validateRequiredText(value, INVITATION_LIMITS.guestName, 'Nama tamu')
}

export function validateTagline(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.tagline, 'Tagline')
}

export function validateQuoteText(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.quoteText, 'Kutipan')
}

export function validateQuoteSource(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.quoteSource, 'Sumber kutipan')
}

export function validateDressCode(value: unknown): true | string {
  return validateTextLength(value, INVITATION_LIMITS.dressCode, 'Dress code')
}

// Deteksi tautan jelas di ucapan RSVP (protokol, `www.`, shortener umum, atau domain TLD umum).
const RSVP_LINK_RE =
  /(?:https?:\/\/|www\.|\b(?:wa\.me|t\.me|bit\.ly)\/|\b(?:[a-z0-9-]+\.)+(?:com|net|org|id|co|io|ly|me|link|site|online|info|biz|xyz|app|dev)\b)/i

/** True bila teks mengandung tautan/URL jelas (untuk menolak ucapan RSVP berisi link). */
export function containsRsvpLink(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return RSVP_LINK_RE.test(value)
}

export function validateRsvpMessage(value: unknown): true | string {
  const lengthCheck = validateTextLength(value, INVITATION_LIMITS.rsvpMessage, 'Ucapan')
  if (lengthCheck !== true) return lengthCheck
  if (containsRsvpLink(value)) {
    return 'Ucapan tidak boleh berisi tautan.'
  }
  return true
}

export function validateEventDateField(value: unknown): true | string {
  if (value === null || value === undefined || value === '') return true
  if (!isValidDateOnly(value)) {
    return 'Format tanggal acara harus YYYY-MM-DD (contoh: 2027-01-15).'
  }
  return true
}

function stripDotAndColon(value: string): string {
  return value.replace(':', '.')
}

const EVENT_TIME_RE = /^([01]?\d|2[0-3])[.:]([0-5]\d)$/

/**
 * Normalisasi jam acara ke format `HH.mm` (24 jam).
 * Mengembalikan null untuk nilai kosong ATAU format tidak valid;
 * gunakan `isValidEventTime` untuk membedakan keduanya.
 */
export function normalizeEventTime(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const raw = String(value).trim()
  if (!raw) return null
  const match = EVENT_TIME_RE.exec(raw)
  if (!match) return null
  return `${match[1].padStart(2, '0')}.${match[2]}`
}

export function isValidEventTime(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value !== 'string') return false
  const raw = value.trim()
  if (!raw) return true
  return EVENT_TIME_RE.test(raw)
}

export function validateEventTime(value: unknown): true | string {
  if (!isValidEventTime(value)) {
    return 'Format jam acara harus HH.mm (contoh 09.30) antara 00.00–23.59.'
  }
  return true
}

/**
 * Cek apakah URL Google Maps diizinkan (allowlist host di atas).
 * Hanya https://; menolak javascript:, data:, http:, kredensial di URL, dan host lain.
 */
export function isAllowedMapsUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > INVITATION_LIMITS.mapsUrl) return false
  if (!/^https:\/\//i.test(trimmed)) return false

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false
  if (parsed.port) return false

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (ALLOWED_EXACT_MAPS_HOSTS.has(host)) return true
  if (MAPS_GOOGLE_HOST_RE.test(host)) return true
  if (GOOGLE_HOST_RE.test(host)) {
    const pathname = parsed.pathname || '/'
    return pathname === '/maps' || pathname.startsWith('/maps/')
  }
  return false
}

export function validateMapsUrl(value: unknown): true | string {
  if (value === null || value === undefined || value === '') return true
  if (typeof value !== 'string') {
    return 'Link Google Maps harus berupa teks URL.'
  }
  if (!isAllowedMapsUrl(value)) {
    return 'Link Google Maps harus diawali https:// dan menggunakan domain Google Maps yang diizinkan (maps.app.goo.gl, goo.gl, maps.google.*, atau google.*/maps).'
  }
  return true
}

export { stripDotAndColon }
