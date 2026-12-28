import type { Endpoint } from 'payload'
import { purgeExpired } from '../lib/invitations/purge'
import { resolveInvitationMediaStorage } from '../lib/invitations/media'
import { notifyInvitationPurge } from '../lib/invitations/monitor'
import { safeStringEqual } from '../lib/invitations/token'
import {
  extractBearerToken,
  getRequestUrl,
  invitationJson,
} from '../lib/invitations/http'

/**
 * Endpoint internal cron/purge Undangan Digital Kala (Fase 5).
 *
 * Dilindungi `Authorization: Bearer <INVITATION_CRON_SECRET>` (constant-time).
 * - Env kosong -> 503 (jangan buka akses).
 * - Secret salah/kosong -> 401 generik.
 * - Hanya server-side (cron VPS/systemd); tidak dipanggil dari browser/Worker publik.
 *
 * POST /api/invitations/internal/purge        jalankan purgeExpired
 *       ?dry_run=1                             hanya hitung, tanpa hapus
 * GET  /api/invitations/internal/health       healthcheck sederhana (secret sama)
 */
export function verifyCronSecret(
  req: any
): { ok: true } | { ok: false; response: Response } {
  const expected = (process.env.INVITATION_CRON_SECRET || '').trim()
  if (!expected) {
    return {
      ok: false,
      response: invitationJson({ error: 'Layanan purge undangan belum dikonfigurasi.' }, 503),
    }
  }
  const provided = extractBearerToken(req)
  if (!provided || !safeStringEqual(provided.trim(), expected)) {
    return {
      ok: false,
      response: invitationJson({ error: 'Akses ditolak.' }, 401),
    }
  }
  return { ok: true }
}

function methodNotAllowed(): Response {
  return invitationJson(
    { error: 'Metode tidak diizinkan.' },
    405,
    { Allow: 'POST' }
  )
}

export const invitationsCronEndpoints: Endpoint[] = [
  {
    path: '/invitations/internal/purge',
    method: 'post',
    handler: async (req) => {
      const auth = verifyCronSecret(req)
      if (!auth.ok) return auth.response

      const payload = (req as any).payload
      if (!payload) {
        return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)
      }

      const url = getRequestUrl(req)
      const dryRun = url.searchParams.get('dry_run') === '1'

      try {
        const summary = await purgeExpired({
          payload,
          now: new Date(),
          dryRun,
        })
        if (!dryRun && !summary.busy) {
          await notifyInvitationPurge(summary)
        }
        const hasFailures = !dryRun && summary.failures.length > 0
        return invitationJson(
          {
            status: summary.busy ? 'busy' : hasFailures ? 'error' : 'ok',
            ...summary,
          },
          hasFailures ? 500 : 200
        )
      } catch (err: any) {
        console.error(
          '[invitations-purge] Gagal menjalankan purge:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan saat menjalankan purge undangan.' },
          500
        )
      }
    },
  },
  // Method selain POST pada path purge -> 405 (bukan 404).
  ...(['get', 'put', 'patch', 'delete'] as const).map(
    (method): Endpoint => ({
      path: '/invitations/internal/purge',
      method,
      handler: async () => methodNotAllowed(),
    })
  ),
  {
    path: '/invitations/internal/health',
    method: 'get',
    handler: async (req) => {
      const auth = verifyCronSecret(req)
      if (!auth.ok) return auth.response
      return invitationJson(
        {
          status: 'ok',
          service: 'invitations-purge',
          time: new Date().toISOString(),
          /** 'local' (disk VPS) sesuai keputusan produk; 'r2' berarti objek R2 aktif. */
          mediaStorage: resolveInvitationMediaStorage(),
        },
        200
      )
    },
  },
]

export default invitationsCronEndpoints
