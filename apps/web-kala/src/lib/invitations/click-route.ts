/**
 * Handler route klik footer `/undangan/klik/<slug>` (Fase 5).
 *
 * - Hanya menghitung klik bila undangan `published` & belum melewati `purge_at`
 *   (verifikasi lewat CMS `fetchPublicInvitation`; draft/tidak ada -> 404,
 *   tombstone/expired -> 410, CMS tidak tersedia -> 503).
 * - Redirect 302 ke CTA TETAP dari env `PUBLIC_UNDANGAN_CTA_URL` (divalidasi
 *   https oleh `resolveCtaUrl`; fallback `https://kalababyspa.com/`). Tidak
 *   pernah memakai query/input pengguna -> tidak ada open redirect.
 * - Klik dicatat ke buffer batch (`recordClick`), bukan UPDATE DB per klik.
 * - Semua respons `no-store`, `no-referrer`, `noindex, nofollow`.
 */
import { isValidCustomerSlug, normalizeCustomerSlug } from './format';
import { fetchPublicInvitation } from './cms';
import { resolveCtaUrl } from './url';
import { recordClick, type WaitUntil } from './counter';

export const CLICK_SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};

function textResponse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      ...CLICK_SECURITY_HEADERS,
    },
  });
}

export interface HandleInvitationClickInput {
  slugParam: unknown;
  runtimeEnv?: any;
  fetchImpl?: typeof fetch;
  waitUntil?: WaitUntil;
  now?: number;
}

export async function handleInvitationClick(
  input: HandleInvitationClickInput
): Promise<Response> {
  const slug = normalizeCustomerSlug(
    typeof input.slugParam === 'string' ? input.slugParam : ''
  );
  if (!slug || !isValidCustomerSlug(slug)) {
    return textResponse(404, 'Undangan tidak ditemukan.');
  }

  let result;
  try {
    result = await fetchPublicInvitation(slug, input.runtimeEnv, input.fetchImpl);
  } catch {
    console.error('[undangan-klik] Gagal memverifikasi undangan.');
    return textResponse(503, 'Layanan undangan sedang tidak dapat dihubungi.');
  }

  if (result.status === 'not_found') {
    return textResponse(404, 'Undangan tidak ditemukan.');
  }
  if (result.status === 'gone') {
    return textResponse(410, 'Undangan sudah berakhir.');
  }
  if (result.status !== 'ok') {
    console.error('[undangan-klik] Layanan undangan tidak tersedia:', result.reason);
    return textResponse(503, 'Layanan undangan sedang tidak dapat dihubungi.');
  }

  const ctaUrl = resolveCtaUrl(input.runtimeEnv);
  recordClick(slug, input.runtimeEnv, input.waitUntil, input.now);

  return new Response(null, {
    status: 302,
    headers: {
      Location: ctaUrl,
      ...CLICK_SECURITY_HEADERS,
    },
  });
}
