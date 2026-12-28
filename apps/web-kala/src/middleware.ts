/**
 * Middleware SSR KalaWeb untuk route `/undangan` & `/undangan/*`.
 *
 * Tugas:
 * 1. Guard multi-site: site selain `main` (runtime `SITE_SLUG`) → 404 untuk
 *    semua `/undangan*`; route lain tidak disentuh.
 * 2. Pasang header keamanan + CSP + Cache-Control pada respons SSR karena
 *    `public/_headers` Cloudflare tidak berlaku untuk respons SSR.
 * 3. Tangani error tak terduga → 500 generik tanpa stack trace.
 */
import { defineMiddleware } from 'astro:middleware';
import {
  applyInvitationHeaders,
  errorHeaders,
  notFoundHeaders,
  resolveInvitationHeaders,
} from './lib/invitations/headers';
import {
  isInvitationEditorOrApiPath,
  isInvitationPath,
  isMainSite,
} from './lib/invitations/routing';

function getRuntimeEnv(locals: unknown): any {
  const runtime = (locals as any)?.runtime;
  const env = runtime?.env;
  return env && typeof env === 'object' ? env : undefined;
}

function minimalHtmlResponse(
  status: number,
  title: string,
  message: string,
  headerValues: Record<string, string>
): Response {
  const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>${title}</title></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...headerValues,
    },
  });
}

export const onRequest = defineMiddleware(async (context, next) => {
  const pathname = context.url.pathname;
  if (!isInvitationPath(pathname)) {
    return next();
  }

  const runtimeEnv = getRuntimeEnv(context.locals);

  // Guard multi-site: deployment site iklan tidak boleh melayani undangan.
  if (!isMainSite(runtimeEnv)) {
    return minimalHtmlResponse(
      404,
      'Halaman tidak ditemukan',
      'Halaman yang Anda cari tidak tersedia.',
      notFoundHeaders(runtimeEnv)
    );
  }

  try {
    const response = await next();
    const headers = new Headers(response.headers);
    applyInvitationHeaders(
      headers,
      resolveInvitationHeaders({
        pathname,
        status: response.status,
        runtimeEnv,
        isEditorOrApi: isInvitationEditorOrApiPath(pathname),
      })
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (err: any) {
    console.error(
      '[undangan] Gagal memproses permintaan halaman undangan:',
      err?.message || 'unknown error'
    );
    return minimalHtmlResponse(
      500,
      'Terjadi kesalahan',
      'Maaf, halaman undangan tidak dapat ditampilkan saat ini. Silakan coba beberapa saat lagi.',
      errorHeaders(runtimeEnv)
    );
  }
});
