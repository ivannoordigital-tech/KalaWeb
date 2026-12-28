import { INVITATION_LIMITS } from './constants'

/**
 * Aturan slug pelanggan undangan (PRD §8.2).
 * - Huruf kecil, angka, tanda hubung; 3–40 karakter.
 * - Unik terhadap undangan aktif + tombstone (dicek di hook/endpoint).
 * - Tidak boleh memakai kata/route yang sudah dipakai KalaWeb atau route undangan.
 */

const RESERVED_SLUG_LIST = [
  // Route khusus undangan & sistem
  'edit',
  'klik',
  'undangan',
  'index',
  'home',
  'admin',
  'api',
  'assets',
  '_astro',
  '_blocks',
  'login',
  'logout',
  // Route KalaWeb yang sudah ada
  'katalog',
  'layanan',
  'pricelist',
  'loyalty',
  'promo',
  'reservasi',
  'booking',
  'artikel',
  'blog',
  'tentang',
  'tentang-kami',
  'kontak',
  'privacy',
  'kebijakan-privasi',
  'terms',
  'syarat-ketentuan',
  'sitemap',
  'robots',
  'favicon',
  'static',
  'media',
  'cdn',
  'app',
  'www',
  'area',
  'bidan',
  'preview',
  'editor-view',
  'sales',
  'lp',
  'segera-hadir',
  'tim-bidan',
  'rss',
  '404',
] as const

export const RESERVED_SLUGS: ReadonlySet<string> = new Set(RESERVED_SLUG_LIST)

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Normalisasi teks bebas menjadi slug: lowercase, buang diakritik,
 * karakter non-alfanumerik menjadi satu tanda hubung, trim tanda hubung.
 */
export function normalizeSlug(input: unknown): string {
  return String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug)
}

/**
 * Validasi slug final (tanpa normalisasi otomatis): harus sudah huruf kecil,
 * angka, dan tanda hubung; panjang 3–40; bukan reserved.
 */
export function isValidSlug(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (value.length < INVITATION_LIMITS.slugMin || value.length > INVITATION_LIMITS.slugMax) {
    return false
  }
  if (!SLUG_PATTERN.test(value)) return false
  if (RESERVED_SLUGS.has(value)) return false
  return true
}

/**
 * Validator field Payload/endpoint: mengembalikan true atau pesan error Bahasa Indonesia.
 */
export function validateSlug(value: unknown): true | string {
  if (typeof value !== 'string' || value.trim() === '') {
    return 'Slug pelanggan wajib diisi.'
  }
  if (value !== value.trim()) {
    return 'Slug pelanggan tidak boleh memiliki spasi di awal/akhir.'
  }
  if (value.length < INVITATION_LIMITS.slugMin || value.length > INVITATION_LIMITS.slugMax) {
    return `Slug pelanggan harus ${INVITATION_LIMITS.slugMin}–${INVITATION_LIMITS.slugMax} karakter.`
  }
  if (!/^[a-z0-9-]+$/.test(value)) {
    return 'Slug pelanggan hanya boleh berisi huruf kecil, angka, dan tanda hubung.'
  }
  if (value.startsWith('-') || value.endsWith('-') || value.includes('--')) {
    return 'Slug pelanggan tidak boleh diawali/diakhiri tanda hubung atau berisi tanda hubung berurutan.'
  }
  if (RESERVED_SLUGS.has(value)) {
    return `Slug "${value}" tidak boleh dipakai karena merupakan kata/route yang dilindungi.`
  }
  return true
}

/**
 * Membuat slug dari nama (mis. untuk saran slug di UI). Hasil tetap harus
 * divalidasi dengan `isValidSlug` sebelum dipakai.
 */
export function generateSlug(name: unknown, maxLength: number = INVITATION_LIMITS.slugMax): string {
  const normalized = normalizeSlug(name)
  if (normalized.length <= maxLength) return normalized
  return normalized.slice(0, maxLength).replace(/-+$/g, '')
}
