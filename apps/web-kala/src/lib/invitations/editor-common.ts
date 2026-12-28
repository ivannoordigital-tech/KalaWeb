/**
 * Util bersama editor pelanggan Undangan Digital Kala (Fase 3).
 * Murni (tanpa DOM/fetch) agar mudah diuji dengan tsx dan dipakai klien.
 *
 * Kontrak keamanan:
 * - Token edit hanya di fragmen URL; tidak pernah disimpan permanen / ditaruh di DOM.
 * - Semua teks pengguna dirender lewat textContent / ekspresi Astro (tanpa injeksi HTML mentah).
 */
import { sanitizeMapsUrl, slugifyGuest } from './format'
import { buildPublicUrl } from './url'
import {
  DEFAULT_TEMPLATE_ID,
  TEMPLATE_DEFINITIONS,
  isTemplateId,
  normalizeTemplateId,
} from './templates'

export const EDITOR_TOKEN_LENGTH = 43
export const EDITOR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export const EDITOR_LIMITS = {
  templateIdDefault: DEFAULT_TEMPLATE_ID,
  eventTitle: 120,
  celebratedName: 80,
  locationName: 120,
  openingText: 1000,
  greetingText: 1000,
  closingText: 1000,
  tagline: 100,
  quoteText: 300,
  quoteSource: 80,
  dressCode: 120,
  mapsUrl: 1000,
  guestName: 60,
  maxPhotos: 6,
} as const

export const EDITOR_TEMPLATE_OPTIONS = TEMPLATE_DEFINITIONS.map((template) => ({
  id: template.id,
  label: template.name,
  description: template.description,
})) as ReadonlyArray<{ id: string; label: string; description: string }>

export const EDITOR_IMAGE_LIMITS = {
  maxRawBytes: 15 * 1024 * 1024,
  maxOutputBytes: 5 * 1024 * 1024,
  maxBase64Length: 7_500_000,
  maxDimension: 1600,
  quality: 0.85,
  allowedTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
} as const

// ---------------------------------------------------------------------------
// Token fragmen
// ---------------------------------------------------------------------------

export function isPlausibleEditorToken(token: unknown): token is string {
  return typeof token === 'string' && EDITOR_TOKEN_PATTERN.test(token)
}

/**
 * Ambil token dari `location.hash` (mis. `#<43 karakter base64url>`).
 * Format salah/kosong/ada segmen tambahan -> string kosong (jangan panggil API).
 */
export function extractTokenFromHash(hash: unknown): string {
  if (typeof hash !== 'string') return ''
  let raw = hash
  if (raw.startsWith('#')) raw = raw.slice(1)
  if (!raw) return ''
  if (/[\s/?#&=%]/.test(raw)) return ''
  return isPlausibleEditorToken(raw) ? raw : ''
}

// ---------------------------------------------------------------------------
// Validasi tanggal/jam
// ---------------------------------------------------------------------------

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/
const EVENT_TIME_RE = /^([01]?\d|2[0-3])[.:]([0-5]\d)$/

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

export function isValidEventTime(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const raw = value.trim()
  if (!raw) return true
  return EVENT_TIME_RE.test(raw)
}

function limitError(value: string, max: number, label: string): string {
  if (value.length <= max) return ''
  return `${label} maksimal ${max} karakter (saat ini ${value.length}).`
}

// ---------------------------------------------------------------------------
// Session DTO
// ---------------------------------------------------------------------------

export interface EditorPhoto {
  id: string | number
  alt: string
  url: string | null
  thumbnail_url: string | null
  hero_url: string | null
  width: number | null
  height: number | null
}

export interface EditorSession {
  customer_name: string
  customer_slug: string
  status: 'draft' | 'published'
  template_id: string
  event_title: string
  celebrated_name: string
  event_date: string | null
  event_time: string | null
  location_name: string
  maps_url: string | null
  opening_text: string
  greeting_text: string
  closing_text: string
  tagline: string
  quote_text: string
  quote_source: string
  dress_code: string
  photos: EditorPhoto[]
  published_at: string | null
  purge_at: string | null
  draft_expires_at: string | null
  rsvp_count: number
  today: string
}

export interface EditorFormValues {
  template_id: string
  event_title: string
  celebrated_name: string
  event_date: string
  event_time: string
  location_name: string
  maps_url: string
  opening_text: string
  greeting_text: string
  closing_text: string
  tagline: string
  quote_text: string
  quote_source: string
  dress_code: string
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function normalizeEditorPhoto(raw: any): EditorPhoto | null {
  if (!raw || typeof raw !== 'object') return null
  const id = raw.id
  if (typeof id !== 'string' && typeof id !== 'number') return null
  return {
    id,
    alt: str(raw.alt),
    url: strOrNull(raw.url),
    thumbnail_url: strOrNull(raw.thumbnail_url),
    hero_url: strOrNull(raw.hero_url),
    width: numOrNull(raw.width),
    height: numOrNull(raw.height),
  }
}

export function normalizeEditorSession(raw: any): EditorSession {
  const photos = Array.isArray(raw?.photos)
    ? raw.photos
        .map(normalizeEditorPhoto)
        .filter((p: EditorPhoto | null): p is EditorPhoto => Boolean(p))
        .slice(0, EDITOR_LIMITS.maxPhotos)
    : []
  return {
    customer_name: str(raw?.customer_name),
    customer_slug: str(raw?.customer_slug),
    status: raw?.status === 'published' ? 'published' : 'draft',
    template_id: normalizeTemplateId(raw?.template_id),
    event_title: str(raw?.event_title),
    celebrated_name: str(raw?.celebrated_name),
    event_date: strOrNull(raw?.event_date),
    event_time: strOrNull(raw?.event_time),
    location_name: str(raw?.location_name),
    maps_url: strOrNull(raw?.maps_url),
    opening_text: str(raw?.opening_text),
    greeting_text: str(raw?.greeting_text),
    closing_text: str(raw?.closing_text),
    tagline: str(raw?.tagline),
    quote_text: str(raw?.quote_text),
    quote_source: str(raw?.quote_source),
    dress_code: str(raw?.dress_code),
    photos,
    published_at: strOrNull(raw?.published_at),
    purge_at: strOrNull(raw?.purge_at),
    draft_expires_at: strOrNull(raw?.draft_expires_at),
    rsvp_count: Number.isFinite(Number(raw?.rsvp_count)) ? Number(raw.rsvp_count) : 0,
    today: str(raw?.today),
  }
}

export function formValuesFromSession(session: EditorSession): EditorFormValues {
  return {
    template_id: normalizeTemplateId(session.template_id),
    event_title: session.event_title,
    celebrated_name: session.celebrated_name,
    event_date: session.event_date || '',
    event_time: session.event_time || '',
    location_name: session.location_name,
    maps_url: session.maps_url || '',
    opening_text: session.opening_text,
    greeting_text: session.greeting_text,
    closing_text: session.closing_text,
    tagline: session.tagline || '',
    quote_text: session.quote_text || '',
    quote_source: session.quote_source || '',
    dress_code: session.dress_code || '',
  }
}

// ---------------------------------------------------------------------------
// Validasi form (mirror aturan server CMS)
// ---------------------------------------------------------------------------

export interface ValidateFormOptions {
  mode: 'save' | 'publish';
  session: Pick<EditorSession, 'status' | 'event_date' | 'today'>
}

export interface ValidateFormResult {
  valid: boolean
  fieldErrors: Record<string, string>
  errors: string[]
}

export function validateEditorForm(
  values: EditorFormValues,
  options: ValidateFormOptions
): ValidateFormResult {
  const { mode, session } = options
  const fieldErrors: Record<string, string> = {}
  const set = (key: string, message: string) => {
    if (message && !fieldErrors[key]) fieldErrors[key] = message
  }

  set('event_title', limitError(values.event_title, EDITOR_LIMITS.eventTitle, 'Judul acara'))
  set(
    'celebrated_name',
    limitError(values.celebrated_name, EDITOR_LIMITS.celebratedName, 'Nama yang dirayakan')
  )
  set(
    'location_name',
    limitError(values.location_name, EDITOR_LIMITS.locationName, 'Nama lokasi')
  )
  set('opening_text', limitError(values.opening_text, EDITOR_LIMITS.openingText, 'Teks pembuka'))
  set('greeting_text', limitError(values.greeting_text, EDITOR_LIMITS.greetingText, 'Teks ucapan'))
  set('closing_text', limitError(values.closing_text, EDITOR_LIMITS.closingText, 'Teks penutup'))
  set('tagline', limitError(values.tagline, EDITOR_LIMITS.tagline, 'Tagline'))
  set('quote_text', limitError(values.quote_text, EDITOR_LIMITS.quoteText, 'Kutipan'))
  set('quote_source', limitError(values.quote_source, EDITOR_LIMITS.quoteSource, 'Sumber kutipan'))
  set('dress_code', limitError(values.dress_code, EDITOR_LIMITS.dressCode, 'Dress code'))
  set('maps_url', limitError(values.maps_url, EDITOR_LIMITS.mapsUrl, 'Link Google Maps'))

  if (values.template_id && !isTemplateId(values.template_id.trim())) {
    set('template_id', 'Template undangan tidak dikenal.')
  }

  if (values.maps_url && !fieldErrors.maps_url) {
    // sanitizeMapsUrl dari format.ts memvalidasi allowlist https + host Google Maps.
    const cleaned = sanitizeMapsUrlForEditor(values.maps_url)
    if (!cleaned) {
      set(
        'maps_url',
        'Link Google Maps harus diawali https:// dan menggunakan domain Google Maps yang diizinkan (maps.app.goo.gl, goo.gl, maps.google.*, atau google.*/maps).'
      )
    }
  }

  if (values.event_time && !isValidEventTime(values.event_time)) {
    set(
      'event_time',
      'Format jam acara harus HH.mm (contoh 09.30) antara 00.00–23.59.'
    )
  }

  const date = values.event_date
  const today = session.today
  if (date && !isValidDateOnly(date)) {
    set('event_date', 'Format tanggal acara harus YYYY-MM-DD.')
  } else if (mode === 'publish') {
    if (!date) {
      set('event_date', 'Tanggal acara wajib diisi sebelum publish.')
    } else if (today && date < today) {
      set(
        'event_date',
        'Tanggal acara tidak boleh tanggal yang sudah lewat (hari ini WIB).'
      )
    }
  } else if (session.status === 'published') {
    if (!date) {
      set('event_date', 'Tanggal acara wajib diisi untuk undangan yang sudah dipublikasikan.')
    } else if (date !== (session.event_date || '')) {
      const current = session.event_date || ''
      if (current && today && current < today) {
        set('event_date', 'Tanggal acara sudah lewat. Hubungi admin Kala untuk mengubah tanggal.')
      } else if (today && date < today) {
        set('event_date', 'Tanggal acara tidak boleh tanggal yang sudah lewat.')
      }
    }
  } else if (date && today && date < today) {
    // Draft: tanggal boleh kosong, tetapi bila diisi tidak boleh tanggal lampau.
    set('event_date', 'Tanggal acara tidak boleh tanggal yang sudah lewat (hari ini WIB).')
  }

  if (mode === 'publish') {
    if (!values.event_title.trim()) set('event_title', 'Judul acara wajib diisi sebelum publish.')
    if (!values.celebrated_name.trim()) {
      set('celebrated_name', 'Nama yang dirayakan wajib diisi sebelum publish.')
    }
    if (!values.location_name.trim()) {
      set('location_name', 'Nama lokasi wajib diisi sebelum publish.')
    }
    if (!values.maps_url.trim()) {
      set('maps_url', 'Link Google Maps yang valid (https://) wajib diisi sebelum publish.')
    }
  }

  const errors = Object.values(fieldErrors)
  return { valid: errors.length === 0, fieldErrors, errors }
}

/** Alias lokal agar validasi sama dengan halaman publik (allowlist host Google Maps). */
export function sanitizeMapsUrlForEditor(value: unknown): string {
  return sanitizeMapsUrl(value)
}

export function buildEditorPatchBody(values: EditorFormValues): Record<string, string> {
  return {
    template_id: normalizeTemplateId(values.template_id.trim()),
    event_title: values.event_title.trim(),
    celebrated_name: values.celebrated_name.trim(),
    event_date: values.event_date.trim(),
    event_time: values.event_time.trim(),
    location_name: values.location_name.trim(),
    maps_url: values.maps_url.trim(),
    opening_text: values.opening_text.trim(),
    greeting_text: values.greeting_text.trim(),
    closing_text: values.closing_text.trim(),
    tagline: values.tagline.trim(),
    quote_text: values.quote_text.trim(),
    quote_source: values.quote_source.trim(),
    dress_code: values.dress_code.trim(),
  }
}

// ---------------------------------------------------------------------------
// Link tamu & URL media
// ---------------------------------------------------------------------------

export function buildGuestLink(origin: string, customerSlug: string, guestName: string): string {
  const slug = slugifyGuest(guestName)
  if (!slug) return ''
  return buildPublicUrl(origin, customerSlug, slug)
}

export function buildBaseInvitationLink(origin: string, customerSlug: string): string {
  return buildPublicUrl(origin, customerSlug)
}

export function resolveEditorPhotoUrl(raw: unknown, mediaBase: string): string {
  if (typeof raw !== 'string') return ''
  const value = raw.trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value)
      if (parsed.protocol === 'https:') return parsed.href
      const host = parsed.hostname.toLowerCase()
      if (parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
        return parsed.href
      }
    } catch {
      return ''
    }
    return ''
  }
  if (value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return ''
  if (!value.startsWith('/')) return ''
  try {
    const base = new URL(mediaBase)
    if (base.protocol !== 'https:' && base.protocol !== 'http:') return ''
    return `${base.origin}${value}`
  } catch {
    return ''
  }
}

// ---------------------------------------------------------------------------
// Format & pesan error generik
// ---------------------------------------------------------------------------

export function formatDateTimeWib(iso: unknown): string {
  if (typeof iso !== 'string' || !iso.trim()) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  try {
    const text = new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(date)
    return `${text} WIB`
  } catch {
    return ''
  }
}

export function mapEditorHttpError(status: number, serverError?: unknown): string {
  if (status === 401) return 'Link edit tidak berlaku.'
  if (status === 403) return 'Akses ditolak.'
  if (status === 404) return 'Data tidak ditemukan.'
  if (status === 409) {
    return typeof serverError === 'string' && serverError.trim()
      ? serverError.trim().slice(0, 240)
      : 'Data sedang bentrok. Silakan coba lagi.'
  }
  if (status === 413) return 'Ukuran file terlalu besar. Maksimal 5 MB per foto.'
  if (status === 429) return 'Terlalu banyak permintaan. Silakan tunggu sebentar.'
  if (status === 0 || status >= 500) {
    return 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.'
  }
  if (typeof serverError === 'string' && serverError.trim()) {
    return serverError.trim().slice(0, 240)
  }
  return 'Permintaan tidak dapat diproses.'
}

export function isGenericEditorToken(message: unknown): boolean {
  return typeof message === 'string' && message.includes('Link edit tidak berlaku')
}
