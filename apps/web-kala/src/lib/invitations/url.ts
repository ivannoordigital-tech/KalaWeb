/**
 * Util URL absolut untuk halaman undangan (origin request + env runtime).
 * Semua URL yang keluar ke meta/OG/link divalidasi hanya http(s)/https.
 */
import { readInvitationEnv } from './env';

export const DEFAULT_PAYLOAD_URL = 'https://admin.kalababyspa.com';
export const DEFAULT_MEDIA_ORIGIN = 'https://admin.kalababyspa.com';
export const DEFAULT_CTA_URL = 'https://kalababyspa.com/';
export const DEFAULT_OG_IMAGE_PATH = '/images/og-kala-homecare.png';

function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function isAllowedHttpUrl(url: URL, allowLocalHttp: boolean): boolean {
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:' && allowLocalHttp && isLocalHost(url.hostname)) return true;
  return false;
}

/** Origin/base URL media dari env runtime; fallback ke domain CMS default. */
export function resolveMediaBase(runtimeEnv?: any): string {
  const raw =
    readInvitationEnv(runtimeEnv, 'MEDIA_CDN_URL') ||
    readInvitationEnv(runtimeEnv, 'PUBLIC_MEDIA_URL') ||
    readInvitationEnv(runtimeEnv, 'PAYLOAD_URL') ||
    DEFAULT_MEDIA_ORIGIN;
  try {
    const parsed = new URL(raw);
    if (isAllowedHttpUrl(parsed, true)) {
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    }
  } catch {
    // fallback di bawah
  }
  return DEFAULT_MEDIA_ORIGIN;
}

export function resolveMediaOrigin(runtimeEnv?: any): string {
  try {
    return new URL(resolveMediaBase(runtimeEnv)).origin;
  } catch {
    return DEFAULT_MEDIA_ORIGIN;
  }
}

/**
 * Resolusi URL media DTO ke URL absolut.
 * - URL absolut http(s) dipakai apa adanya.
 * - Aset lokal frontend (`/images/...`, `/fonts/...`, `/favicon...`) tetap relatif.
 * - Path upload CMS relatif diberi prefix base media (CDN/Payload).
 * - Skema lain (javascript:, data:, protocol-relative) ditolak → "".
 */
export function resolveMediaUrl(raw: unknown, runtimeEnv?: any): string {
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  if (!value) return '';

  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      if (isAllowedHttpUrl(parsed, true)) return parsed.href;
    } catch {
      return '';
    }
    return '';
  }
  if (value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return '';

  if (
    value.startsWith('/images/') ||
    value.startsWith('/fonts/') ||
    value.startsWith('/favicon') ||
    value.startsWith('/apple-touch-icon')
  ) {
    return value;
  }

  const base = resolveMediaBase(runtimeEnv);
  const clean = value.replace(/^\/+/, '');
  if (!clean || clean.includes('..') || clean.includes('\\')) return '';
  return `${base}/${clean}`;
}

/** Paksa URL dari DTO/aset lokal menjadi absolut terhadap origin request. */
export function resolveAbsoluteUrl(raw: unknown, origin: string, runtimeEnv?: any): string {
  const base = normalizeOrigin(origin);
  if (!base) return '';
  const resolved = resolveMediaUrl(raw, runtimeEnv);
  if (!resolved) return '';
  if (/^https?:\/\//i.test(resolved)) {
    try {
      const parsed = new URL(resolved);
      return isAllowedHttpUrl(parsed, true) ? parsed.href : '';
    } catch {
      return '';
    }
  }
  if (resolved.startsWith('/') && !resolved.startsWith('//')) {
    try {
      const parsed = new URL(resolved, base);
      return isAllowedHttpUrl(parsed, true) ? parsed.href : '';
    } catch {
      return '';
    }
  }
  return '';
}

export function normalizeOrigin(origin: unknown): string {
  const raw = String(origin ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (!isAllowedHttpUrl(parsed, true)) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

/**
 * URL publik dasar (canonical/OG) — TIDAK pernah memuat nama tamu.
 * `guestSlug` opsional hanya untuk membangun tautan tamu di UI editor (Fase 3).
 */
export function buildPublicUrl(origin: string, slug: string, guestSlug?: string): string {
  const base = normalizeOrigin(origin);
  const cleanSlug = String(slug ?? '').trim().toLowerCase();
  if (!base || !cleanSlug) return '';
  let url = `${base}/undangan/${encodeURIComponent(cleanSlug)}`;
  const guest = String(guestSlug ?? '').trim();
  if (guest) url += `/${encodeURIComponent(guest)}`;
  return url;
}

/** Alias eksplisit: canonical & og:url selalu tanpa segmen tamu. */
export function buildInvitationCanonicalUrl(origin: string, slug: string): string {
  return buildPublicUrl(origin, slug);
}

/** Link CTA footer: `PUBLIC_UNDANGAN_CTA_URL` (https) atau fallback kalababyspa.com. */
export function resolveCtaUrl(runtimeEnv?: any): string {
  const raw = readInvitationEnv(runtimeEnv, 'PUBLIC_UNDANGAN_CTA_URL');
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        parsed.hostname
      ) {
        return parsed.href;
      }
    } catch {
      // fallback
    }
  }
  return DEFAULT_CTA_URL;
}
