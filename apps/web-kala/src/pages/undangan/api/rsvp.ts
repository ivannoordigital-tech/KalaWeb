/**
 * Route API same-origin RSVP publik Undangan Digital Kala (Fase 4):
 *   POST /undangan/api/rsvp        kirim RSVP (proxy ke CMS internal)
 *   GET  /undangan/api/rsvp?slug=  daftar RSVP aman
 *
 * Logika ada di `src/lib/invitations/rsvp-proxy.ts` (mudah diuji tanpa Worker).
 * Semua respons `no-store`/`no-referrer`/`noindex`; secret proxy dari env Worker.
 */
export const prerender = false;

import type { APIRoute } from 'astro';
import { handleRsvpProxy } from '../../../lib/invitations/rsvp-proxy';

export const ALL: APIRoute = async ({ request, url, locals }) => {
  const runtimeEnv = ((locals as any)?.runtime?.env) || undefined;
  return handleRsvpProxy({
    request,
    url,
    runtimeEnv,
  });
};
