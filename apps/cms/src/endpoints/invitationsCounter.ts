import type { Endpoint } from 'payload'
import { INVITATION_COLLECTION_SLUG } from '../lib/invitations/constants'
import { isValidSlug } from '../lib/invitations/slug'
import { invitationJson, readJsonBody } from '../lib/invitations/http'
import { verifyProxyKey } from './invitationsInternal'

/**
 * Endpoint counter agregat Undangan Digital Kala (Fase 5).
 *
 * `POST /api/invitations/public/counter` (header `X-Kala-Proxy-Key` dari Worker):
 * body ketat `{ slug, views?, clicks? }` — integer 0..1000, minimal salah satu > 0.
 * Hanya menambah counter untuk undangan `published` yang belum melewati `purge_at`.
 * Tidak ada UPDATE per view: Worker mengirim batch, endpoint melakukan satu UPDATE
 * atomik (`view_count`/`cta_click_count`) per batch. Tidak menerima/menyimpan IP.
 *
 * Counter ikut terhapus bersama baris `invitations` saat purge.
 */

export const COUNTER_MAX_BATCH = 1000

const ALLOWED_KEYS = new Set(['slug', 'views', 'clicks'])

export interface CounterSubmission {
  slug: string
  views: number
  clicks: number
}

export type CounterValidationResult =
  | { ok: true; data: CounterSubmission }
  | { ok: false; error: string }

function parseCount(value: unknown, field: 'views' | 'clicks'): { ok: true; value: number } | { ok: false } {
  if (value === undefined) return { ok: true, value: 0 }
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false }
  if (!Number.isInteger(value)) return { ok: false }
  if (value < 0 || value > COUNTER_MAX_BATCH) return { ok: false }
  return { ok: true, value }
}

export function validateCounterSubmission(raw: unknown): CounterValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Data yang dikirim tidak valid.' }
  }
  const body = raw as Record<string, unknown>
  for (const key of Object.keys(body)) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, error: 'Data yang dikirim tidak valid.' }
    }
  }

  if (typeof body.slug !== 'string') {
    return { ok: false, error: 'Slug undangan tidak valid.' }
  }
  const slug = body.slug.trim()
  if (!slug || !isValidSlug(slug)) {
    return { ok: false, error: 'Slug undangan tidak valid.' }
  }

  const views = parseCount(body.views, 'views')
  if (!views.ok) return { ok: false, error: 'Nilai views harus bilangan bulat 0-1000.' }
  const clicks = parseCount(body.clicks, 'clicks')
  if (!clicks.ok) return { ok: false, error: 'Nilai clicks harus bilangan bulat 0-1000.' }

  if (views.value === 0 && clicks.value === 0) {
    return { ok: false, error: 'Minimal salah satu counter harus lebih dari 0.' }
  }

  return { ok: true, data: { slug, views: views.value, clicks: clicks.value } }
}

async function incrementCounter(
  payload: any,
  invitation: any,
  views: number,
  clicks: number
): Promise<boolean> {
  const pool = payload?.db?.pool
  if (pool && typeof pool.query === 'function') {
    try {
      const res = await pool.query(
        `UPDATE "invitations"
            SET "view_count" = COALESCE("view_count", 0) + $1,
                "cta_click_count" = COALESCE("cta_click_count", 0) + $2
          WHERE "id" = $3
            AND "status" = 'published'
            AND "purge_at" IS NOT NULL
            AND "purge_at" > NOW()`,
        [views, clicks, invitation.id]
      )
      const rowCount = typeof res?.rowCount === 'number' ? res.rowCount : null
      if (rowCount === 0) return false
      return true
    } catch (err: any) {
      console.error(
        '[invitations-counter] UPDATE atomik gagal, memakai fallback Payload:',
        err?.code || err?.message || 'unknown error'
      )
    }
  }

  // Fallback untuk mock/unit test (tanpa pool) atau bila SQL gagal.
  // Risiko lost update bila dua flush paralel; mitigasi: batch Worker + retry.
  const currentViews = Number(invitation.viewCount || 0)
  const currentClicks = Number(invitation.ctaClickCount || 0)
  await payload.update({
    collection: INVITATION_COLLECTION_SLUG,
    id: invitation.id,
    data: {
      viewCount: currentViews + views,
      ctaClickCount: currentClicks + clicks,
    },
    overrideAccess: true,
    context: {
      skipInvitationAudit: true,
      invitationsSystemAction: true,
    },
  })
  return true
}

export const invitationsCounterEndpoints: Endpoint[] = [
  {
    path: '/invitations/public/counter',
    method: 'post',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const body = await readJsonBody(req)
        const validation = validateCounterSubmission(body)
        if (!validation.ok) {
          return invitationJson({ error: validation.error }, 400)
        }
        const { slug, views, clicks } = validation.data
        const now = Date.now()

        const result = await payload.find({
          collection: INVITATION_COLLECTION_SLUG,
          where: { customerSlug: { equals: slug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        const doc = result?.docs?.[0]
        if (!doc) return invitationJson({ status: 'ignored' }, 200)
        if (doc.status !== 'published') return invitationJson({ status: 'ignored' }, 200)
        if (!doc.purgeAt || new Date(doc.purgeAt).getTime() <= now) {
          return invitationJson({ status: 'ignored' }, 200)
        }

        const applied = await incrementCounter(payload, doc, views, clicks)
        if (!applied) return invitationJson({ status: 'ignored' }, 200)

        return invitationJson({ status: 'ok', views, clicks }, 200)
      } catch (err: any) {
        console.error(
          '[invitations-counter] Gagal memproses counter:',
          err?.message || 'unknown error'
        )
        return invitationJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 500)
      }
    },
  },
]

export default invitationsCounterEndpoints
