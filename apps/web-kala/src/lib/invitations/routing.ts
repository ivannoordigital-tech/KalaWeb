/**
 * Routing & parsing segmen URL `/undangan/<slug>[/<nama-tamu>]` (sisi web).
 * Aturan:
 * - 0 segmen → 404; 1 segmen = sapaan umum; 2 segmen = nama tamu; >2 → 404.
 * - Segmen kosong, `%2F`, `..`, `.`, karakter kontrol → 404.
 * - Slug pelanggan: lowercase, trim, `^[a-z0-9]+(?:-[a-z0-9]+)*$`, 3–40, bukan reserved.
 */
import { readInvitationEnv } from './env';
import {
  isValidCustomerSlug,
  normalizeCustomerSlug,
  slugifyGuest,
  titleCaseGuest,
} from './format';

export type InvitationPathReason =
  | 'not_invitation'
  | 'missing_slug'
  | 'too_many_segments'
  | 'invalid_segment'
  | 'invalid_slug';

export type InvitationPathParse =
  | {
      ok: true;
      customerSlug: string;
      guestSlug: string;
      guestDisplay: string;
    }
  | { ok: false; reason: InvitationPathReason };

export const INVITATION_BASE_PATH = '/undangan';

/** Multi-site: hanya site `main` yang memiliki route `/undangan/*`. */
export function resolveSiteSlug(runtimeEnv?: any): string {
  return readInvitationEnv(runtimeEnv, 'SITE_SLUG', 'main') || 'main';
}

export function isMainSite(runtimeEnv?: any): boolean {
  return resolveSiteSlug(runtimeEnv) === 'main';
}

export function isInvitationPath(pathname: unknown): boolean {
  const path = String(pathname ?? '');
  return path === INVITATION_BASE_PATH || path.startsWith(`${INVITATION_BASE_PATH}/`);
}

/**
 * Route editor/API undangan (Fase 3+) memakai header no-store & CSP ketat.
 * `/undangan/edit` (fase 3) dan `/undangan/api/*`. Slug pelanggan `edit-xyz` tetap publik.
 */
export function isInvitationEditorOrApiPath(pathname: unknown): boolean {
  const path = String(pathname ?? '');
  return (
    path === '/undangan/edit' ||
    path.startsWith('/undangan/edit/') ||
    path === '/undangan/api' ||
    path.startsWith('/undangan/api/')
  );
}

/** Route iframe pratinjau live editor: `/undangan/edit/pratinjau` (+ trailing slash). */
export const INVITATION_PREVIEW_PATH = '/undangan/edit/pratinjau';

export function isInvitationPreviewPath(pathname: unknown): boolean {
  const path = String(pathname ?? '').split('?')[0].split('#')[0].replace(/\/+$/g, '');
  return path === INVITATION_PREVIEW_PATH;
}

/**
 * Route klik footer `/undangan/klik/<slug>` (Fase 5): redirect same-origin,
 * tidak di-cache (respons 302 -> header no-store oleh `resolveInvitationHeaders`).
 */
export function isInvitationClickPath(pathname: unknown): boolean {
  const path = String(pathname ?? '');
  return path === '/undangan/klik' || path.startsWith('/undangan/klik/');
}

/**
 * Halaman publik dengan segmen nama tamu: `/undangan/<slug>/<nama-tamu>`
 * (path dengan >1 segmen setelah `/undangan/`, bukan editor/API/klik).
 *
 * URL tamu adalah cache key terpisah per nama tamu sehingga tidak efisien
 * di-purge satu per satu; halaman tamu selalu SSR segar (`Cache-Control: no-store`)
 * agar perubahan/hapus RSVP, edit konten, dan status 410 langsung terlihat.
 * Halaman dasar 1 segmen `/undangan/<slug>` tetap boleh di-cache pendek + purge URL.
 */
export function isInvitationGuestPath(pathname: unknown): boolean {
  const path = String(pathname ?? '').split('?')[0].split('#')[0];
  if (!isInvitationPath(path)) return false;
  if (isInvitationEditorOrApiPath(path) || isInvitationClickPath(path)) return false;
  const segments = path
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter((segment) => segment !== '');
  // ['undangan', '<slug>', '<nama-tamu>'] => guest; ['undangan', '<slug>'] => base.
  return segments.length >= 3;
}

function parseSegmentList(rawSegments: string[]): InvitationPathParse {
  if (rawSegments.length === 0) return { ok: false, reason: 'missing_slug' };
  if (rawSegments.some((seg) => typeof seg !== 'string' || seg === '')) {
    return { ok: false, reason: 'invalid_segment' };
  }
  if (rawSegments.length > 2) return { ok: false, reason: 'too_many_segments' };

  const decoded: string[] = [];
  for (const raw of rawSegments) {
    if (typeof raw !== 'string' || raw === '') return { ok: false, reason: 'invalid_segment' };
    if (/%2f|%5c/i.test(raw)) return { ok: false, reason: 'invalid_segment' };
    let value: string;
    try {
      value = decodeURIComponent(raw);
    } catch {
      return { ok: false, reason: 'invalid_segment' };
    }
    if (
      value === '.' ||
      value === '..' ||
      value.includes('/') ||
      value.includes('\\') ||
      value.includes('\0') ||
      value.trim() === ''
    ) {
      return { ok: false, reason: 'invalid_segment' };
    }
    decoded.push(value);
  }

  const customerSlug = normalizeCustomerSlug(decoded[0]);
  if (!isValidCustomerSlug(customerSlug)) return { ok: false, reason: 'invalid_slug' };

  let guestSlug = '';
  let guestDisplay = '';
  if (decoded.length === 2) {
    guestSlug = slugifyGuest(decoded[1]);
    guestDisplay = titleCaseGuest(guestSlug);
  }

  return { ok: true, customerSlug, guestSlug, guestDisplay };
}

/**
 * Parse dari `Astro.url.pathname` (lebih aman: `%2F` tetap ter-encode pada
 * pathname sehingga dapat ditolak sebelum decode). Trailing slash diabaikan.
 */
export function parseInvitationPath(pathname: unknown): InvitationPathParse {
  const raw = String(pathname ?? '').split('?')[0].split('#')[0];
  let path = raw.startsWith('/') ? raw : `/${raw}`;
  path = path.replace(/\/+$/g, '');
  if (path === INVITATION_BASE_PATH) return { ok: false, reason: 'missing_slug' };
  if (!path.startsWith(`${INVITATION_BASE_PATH}/`)) return { ok: false, reason: 'not_invitation' };
  const rest = path.slice(INVITATION_BASE_PATH.length + 1);
  if (!rest) return { ok: false, reason: 'missing_slug' };
  return parseSegmentList(rest.split('/'));
}

/**
 * Parse dari `Astro.params.slug` (string atau array, tergantung versi Astro).
 * Dipakai sebagai fallback/testing; route utama memakai `parseInvitationPath`.
 */
export function parseInvitationSegments(raw: unknown): InvitationPathParse {
  if (Array.isArray(raw)) {
    return parseSegmentList(raw.map((item) => String(item ?? '')));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.replace(/^\/+|\/+$/g, '');
    if (!trimmed) return { ok: false, reason: 'missing_slug' };
    return parseSegmentList(trimmed.split('/'));
  }
  return { ok: false, reason: 'missing_slug' };
}
