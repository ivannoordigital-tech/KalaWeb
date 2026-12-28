/**
 * Util format & sanitasi tampilan Undangan Digital Kala (sisi web).
 * Semua fungsi murni (tanpa DOM/fetch) agar mudah diuji dan dipakai SSR.
 */

export const GUEST_NAME_MAX_LENGTH = 60;
export const CUSTOMER_SLUG_MIN = 3;
export const CUSTOMER_SLUG_MAX = 40;
export const MAPS_URL_MAX_LENGTH = 1000;
export const META_DESCRIPTION_MAX_LENGTH = 200;

export const CUSTOMER_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Slug pelanggan yang dilindungi — samakan dengan
 * `apps/cms/src/lib/invitations/slug.ts` (RESERVED_SLUGS).
 */
export const RESERVED_CUSTOMER_SLUGS: ReadonlySet<string> = new Set([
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
]);

/** Batasi panjang teks tamu (per code point) sebelum normalisasi. */
export function limitGuestInput(input: unknown): string {
  return Array.from(String(input ?? '')).slice(0, GUEST_NAME_MAX_LENGTH).join('');
}

/**
 * Normalisasi nama tamu dari segmen URL menjadi slug aman:
 * lowercase, buang diakritik, non-alfanumerik → '-', collapse '-', trim '-'.
 * Hasil kosong berarti tampilkan sapaan umum.
 */
export function slugifyGuest(input: unknown): string {
  return limitGuestInput(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Ubah slug tamu menjadi tampilan Title Case (mis. "budi-santoso" → "Budi Santoso"). */
export function titleCaseGuest(input: unknown): string {
  const slug = slugifyGuest(input);
  if (!slug) return '';
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function normalizeCustomerSlug(input: unknown): string {
  return String(input ?? '').trim().toLowerCase();
}

export function isValidCustomerSlug(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (value.length < CUSTOMER_SLUG_MIN || value.length > CUSTOMER_SLUG_MAX) return false;
  if (!CUSTOMER_SLUG_PATTERN.test(value)) return false;
  return !RESERVED_CUSTOMER_SLUGS.has(value);
}

/**
 * Format tanggal `YYYY-MM-DD` menjadi teks Indonesia (WIB / Asia/Jakarta).
 * Contoh: "2026-12-27" → "Minggu, 27 Desember 2026". Input invalid → "".
 */
export function formatTanggalIndonesia(dateStr: unknown): string {
  const raw = String(dateStr ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(date);
  } catch {
    return '';
  }
}

/** Format jam acara (DTO `HH.mm`) untuk tampilan; invalid → "". */
export function formatEventTime(time: unknown): string {
  const raw = String(time ?? '').trim();
  if (!/^([01]\d|2[0-3])[.:]([0-5]\d)$/.test(raw)) return '';
  return `${raw.replace(':', '.')} WIB`;
}

export function collapseWhitespace(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function truncateText(value: unknown, maxLength: number): string {
  const text = collapseWhitespace(value);
  if (maxLength <= 0 || text.length <= maxLength) return text;
  if (maxLength === 1) return '…';
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Allowlist host Google Maps — samakan dengan validasi CMS
 * (`apps/cms/src/lib/invitations/validators.ts`).
 */
const GOOGLE_DOMAIN_PATTERN = 'google\\.(?:com|co\\.[a-z]{2}|com\\.[a-z]{2}|[a-z]{2})';
const ALLOWED_EXACT_MAPS_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl']);
const MAPS_GOOGLE_HOST_RE = new RegExp(`^maps\\.${GOOGLE_DOMAIN_PATTERN}$`);
const GOOGLE_HOST_RE = new RegExp(`^(?:www\\.)?${GOOGLE_DOMAIN_PATTERN}$`);

/**
 * Validasi sisi tampilan untuk `maps_url` dari DTO: hanya `https://` dengan
 * host Google Maps yang diizinkan. Nilai tidak aman → "" (tombol tidak dirender).
 */
export function sanitizeMapsUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAPS_URL_MAX_LENGTH) return '';
  if (!/^https:\/\//i.test(trimmed)) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password || parsed.port) return '';
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (ALLOWED_EXACT_MAPS_HOSTS.has(host)) return trimmed;
  if (MAPS_GOOGLE_HOST_RE.test(host)) return trimmed;
  if (GOOGLE_HOST_RE.test(host)) {
    const pathname = parsed.pathname || '/';
    if (pathname === '/maps' || pathname.startsWith('/maps/')) return trimmed;
  }
  return '';
}
