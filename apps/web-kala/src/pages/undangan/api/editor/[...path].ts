/**
 * Proxy same-origin API editor Undangan Digital Kala (Fase 3).
 * `ALL` menangani semua method; whitelist method/path ada di `editor-proxy.ts`.
 * Token pelanggan hanya lewat header `Authorization`; secret proxy dari env Worker.
 */
export const prerender = false;

import type { APIRoute } from 'astro';
import { handleEditorProxy } from '../../../../lib/invitations/editor-proxy';

export const ALL: APIRoute = async ({ request, url, params, locals }) => {
  const runtimeEnv = ((locals as any)?.runtime?.env) || undefined;
  return handleEditorProxy({
    request,
    url,
    pathParam: (params as any)?.path,
    runtimeEnv,
  });
};
