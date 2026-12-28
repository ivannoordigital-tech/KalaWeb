/**
 * Builder header keamanan & CSP untuk route `/undangan/*` (SSR Worker/Astro).
 *
 * `public/_headers` Cloudflare tidak berlaku untuk respons SSR (lihat laporan
 * Fase 0), sehingga header dipasang di middleware/response route.
 *
 * CSP sengaja ketat: tanpa `'unsafe-inline'`, tanpa domain tracker/Google
 * Fonts/iframe (kecuali Turnstile bila `PUBLIC_TURNSTILE_SITE_KEY` aktif).
 */
import { readInvitationEnv } from './env';
import { isInvitationGuestPath, isInvitationPreviewPath } from './routing';
import { resolveMediaOrigin } from './url';

export const INVITATION_PUBLIC_CACHE_CONTROL =
  'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
export const INVITATION_NO_STORE_CACHE_CONTROL = 'no-store';
export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

export const INVITATION_HSTS = 'max-age=31536000; includeSubDomains; preload';

/** Header dasar yang wajib ada di semua respons `/undangan/*`. */
export function baseSecurityHeaders(): Record<string, string> {
  return {
    'Strict-Transport-Security': INVITATION_HSTS,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
    'X-Frame-Options': 'DENY',
  };
}

export interface BuildCspOptions {
  runtimeEnv?: any;
  /** Izinkan domain Turnstile (hanya bila site key aktif & halaman membutuhkannya). */
  allowTurnstile?: boolean;
  /** `frame-ancestors`: default `'none'`; `'self'` khusus iframe pratinjau editor. */
  frameAncestors?: "'none'" | "'self'";
}

export function buildInvitationCsp(options: BuildCspOptions = {}): string {
  const mediaOrigin = resolveMediaOrigin(options.runtimeEnv);
  const turnstileEnabled =
    options.allowTurnstile !== false &&
    Boolean(readInvitationEnv(options.runtimeEnv, 'PUBLIC_TURNSTILE_SITE_KEY'));
  const frameAncestors = options.frameAncestors === "'self'" ? "'self'" : "'none'";

  const scriptSrc = ["'self'"];
  const connectSrc = ["'self'"];
  const directives: string[] = ["default-src 'self'"];

  if (turnstileEnabled) {
    scriptSrc.push(TURNSTILE_ORIGIN);
    connectSrc.push(TURNSTILE_ORIGIN);
  }

  directives.push(
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self'",
    `img-src 'self' data: ${mediaOrigin}`,
    "font-src 'self'",
    `connect-src ${connectSrc.join(' ')}`,
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
    "base-uri 'self'",
    "object-src 'none'"
  );

  if (turnstileEnabled) {
    directives.push(`frame-src ${TURNSTILE_ORIGIN}`);
  }

  return directives.join('; ');
}

/** Halaman publik dasar (status 200): cache TTL pendek untuk purge/invalidasi. */
export function publicHeaders(runtimeEnv?: any): Record<string, string> {
  return {
    ...baseSecurityHeaders(),
    'Content-Security-Policy': buildInvitationCsp({ runtimeEnv, allowTurnstile: true }),
    'Cache-Control': INVITATION_PUBLIC_CACHE_CONTROL,
  };
}

/**
 * Halaman publik dengan segmen nama tamu (`/undangan/<slug>/<tamu>`): selalu SSR
 * segar (`no-store`) karena URL per tamu adalah cache key terpisah dan tidak
 * di-purge satu per satu. CSP/header keamanan sama dengan halaman publik.
 */
export function guestHeaders(runtimeEnv?: any): Record<string, string> {
  return {
    ...baseSecurityHeaders(),
    'Content-Security-Policy': buildInvitationCsp({ runtimeEnv, allowTurnstile: true }),
    'Cache-Control': INVITATION_NO_STORE_CACHE_CONTROL,
  };
}

/** Editor & API (Fase 3+): jangan pernah di-cache, CSP tanpa Turnstile. */
export function editorHeaders(runtimeEnv?: any): Record<string, string> {
  return {
    ...baseSecurityHeaders(),
    'Content-Security-Policy': buildInvitationCsp({ runtimeEnv, allowTurnstile: false }),
    'Cache-Control': INVITATION_NO_STORE_CACHE_CONTROL,
  };
}

/**
 * Iframe pratinjau live editor (`/undangan/edit/pratinjau`): header sama dengan
 * editor (no-store, no-referrer, noindex, CSP ketat tanpa Turnstile), tetapi
 * boleh di-iframe oleh origin sendiri (`frame-ancestors 'self'` +
 * `X-Frame-Options: SAMEORIGIN`) agar halaman editor bisa menampilkannya.
 */
export function previewHeaders(runtimeEnv?: any): Record<string, string> {
  return {
    ...baseSecurityHeaders(),
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': buildInvitationCsp({
      runtimeEnv,
      allowTurnstile: false,
      frameAncestors: "'self'",
    }),
    'Cache-Control': INVITATION_NO_STORE_CACHE_CONTROL,
  };
}

/** Tombol/halaman 410 (tombstone/kedaluwarsa): tanpa data, tidak di-cache. */
export function goneHeaders(runtimeEnv?: any): Record<string, string> {
  return {
    ...baseSecurityHeaders(),
    'Content-Security-Policy': buildInvitationCsp({ runtimeEnv, allowTurnstile: false }),
    'Cache-Control': INVITATION_NO_STORE_CACHE_CONTROL,
  };
}

/** 404 (slug tidak dikenal/invalid/draft) & 500/503: sama dengan gone. */
export function notFoundHeaders(runtimeEnv?: any): Record<string, string> {
  return goneHeaders(runtimeEnv);
}

export function errorHeaders(runtimeEnv?: any): Record<string, string> {
  return goneHeaders(runtimeEnv);
}

export interface ResolvePolicyInput {
  pathname: string;
  status: number;
  runtimeEnv?: any;
  /** Default true; middleware meneruskan false hanya jika route-nya editor/API. */
  isEditorOrApi?: boolean;
}

/** Pilih set header berdasarkan jenis route & status HTTP final. */
export function resolveInvitationHeaders(input: ResolvePolicyInput): Record<string, string> {
  if (isInvitationPreviewPath(input.pathname)) {
    // Pratinjau live tetap no-store & noindex, tetapi boleh di-iframe same-origin.
    return previewHeaders(input.runtimeEnv);
  }
  if (input.isEditorOrApi) return editorHeaders(input.runtimeEnv);
  if (input.status === 200) {
    if (isInvitationGuestPath(input.pathname)) return guestHeaders(input.runtimeEnv);
    return publicHeaders(input.runtimeEnv);
  }
  return goneHeaders(input.runtimeEnv);
}

/** Terapkan header ke objek Headers respons (menimpa nilai lama). */
export function applyInvitationHeaders(
  target: Headers,
  values: Record<string, string>
): Headers {
  for (const [name, value] of Object.entries(values)) {
    target.set(name, value);
  }
  return target;
}
