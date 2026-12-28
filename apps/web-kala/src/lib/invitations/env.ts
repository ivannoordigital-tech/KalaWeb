/**
 * Pembaca environment runtime untuk fitur undangan di Worker/Astro SSR.
 *
 * Urutan sumber:
 * 1. `Astro.locals.runtime?.env` (binding Cloudflare Worker / `.dev.vars`)
 * 2. `import.meta.env` (Vite/Astro saat dev/build)
 * 3. `process.env` (Node lokal / dev)
 *
 * Tidak ada fallback ke data palsu; bila secret internal kosong route
 * menampilkan halaman error ramah (503) tanpa memanggil CMS.
 */

export type InvitationEnvKey =
  | 'SITE_SLUG'
  | 'INVITATION_INTERNAL_SECRET'
  | 'PAYLOAD_URL'
  | 'MEDIA_CDN_URL'
  | 'PUBLIC_MEDIA_URL'
  | 'PUBLIC_UNDANGAN_CTA_URL'
  | 'PUBLIC_TURNSTILE_SITE_KEY'
  | 'RSVP_RATE_SALT';

function normalizeValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function readInvitationEnv(
  runtimeEnv: any,
  key: InvitationEnvKey,
  fallback = ''
): string {
  if (runtimeEnv && typeof runtimeEnv === 'object') {
    const direct = normalizeValue(runtimeEnv[key]);
    if (direct) return direct;
  }

  const viteEnv: any = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
  if (viteEnv) {
    let viteValue: unknown;
    switch (key) {
      case 'SITE_SLUG':
        viteValue = viteEnv.SITE_SLUG;
        break;
      case 'INVITATION_INTERNAL_SECRET':
        viteValue = viteEnv.INVITATION_INTERNAL_SECRET;
        break;
      case 'PAYLOAD_URL':
        viteValue = viteEnv.PAYLOAD_URL;
        break;
      case 'MEDIA_CDN_URL':
        viteValue = viteEnv.MEDIA_CDN_URL;
        break;
      case 'PUBLIC_MEDIA_URL':
        viteValue = viteEnv.PUBLIC_MEDIA_URL;
        break;
      case 'PUBLIC_UNDANGAN_CTA_URL':
        viteValue = viteEnv.PUBLIC_UNDANGAN_CTA_URL;
        break;
      case 'PUBLIC_TURNSTILE_SITE_KEY':
        viteValue = viteEnv.PUBLIC_TURNSTILE_SITE_KEY;
        break;
      case 'RSVP_RATE_SALT':
        viteValue = viteEnv.RSVP_RATE_SALT;
        break;
    }
    const fromVite = normalizeValue(viteValue);
    if (fromVite) return fromVite;
  }

  if (typeof process !== 'undefined' && process.env) {
    let nodeValue: unknown;
    switch (key) {
      case 'SITE_SLUG':
        nodeValue = process.env.SITE_SLUG;
        break;
      case 'INVITATION_INTERNAL_SECRET':
        nodeValue = process.env.INVITATION_INTERNAL_SECRET;
        break;
      case 'PAYLOAD_URL':
        nodeValue = process.env.PAYLOAD_URL;
        break;
      case 'MEDIA_CDN_URL':
        nodeValue = process.env.MEDIA_CDN_URL;
        break;
      case 'PUBLIC_MEDIA_URL':
        nodeValue = process.env.PUBLIC_MEDIA_URL;
        break;
      case 'PUBLIC_UNDANGAN_CTA_URL':
        nodeValue = process.env.PUBLIC_UNDANGAN_CTA_URL;
        break;
      case 'PUBLIC_TURNSTILE_SITE_KEY':
        nodeValue = process.env.PUBLIC_TURNSTILE_SITE_KEY;
        break;
      case 'RSVP_RATE_SALT':
        nodeValue = process.env.RSVP_RATE_SALT;
        break;
    }
    const fromNode = normalizeValue(nodeValue);
    if (fromNode) return fromNode;
  }

  return fallback;
}
