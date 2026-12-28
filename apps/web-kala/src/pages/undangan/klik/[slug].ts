/**
 * Route klik footer Undangan Digital Kala (Fase 5), SSR:
 *   GET /undangan/klik/<slug> -> 302 ke CTA tetap + catat klik agregat.
 *
 * Logika ada di `src/lib/invitations/click-route.ts` (mudah diuji tanpa Worker).
 * Header keamanan juga dipastikan middleware (status 302 -> no-store).
 */
export const prerender = false;

import type { APIRoute } from 'astro';
import { handleInvitationClick } from '../../../lib/invitations/click-route';

export const GET: APIRoute = async ({ params, locals }) => {
  const runtimeEnv = ((locals as any)?.runtime?.env) || undefined;
  const runtimeCtx = (locals as any)?.runtime?.ctx;
  const waitUntil =
    runtimeCtx && typeof runtimeCtx.waitUntil === 'function'
      ? runtimeCtx.waitUntil.bind(runtimeCtx)
      : undefined;

  return handleInvitationClick({
    slugParam: (params as any)?.slug,
    runtimeEnv,
    waitUntil,
  });
};
