import type { Endpoint } from 'payload'
import { INVITATION_RSVPS_COLLECTION } from '../lib/invitations/constants'
import { isValidSlug } from '../lib/invitations/slug'
import {
  RSVP_EDITOR_LIST_LIMIT,
  RSVP_PUBLIC_LIST_LIMIT,
  checkSlugRsvpRateLimit,
  computeRsvpCounts,
  isHoneypotFilled,
  mapEditorRsvps,
  mapPublicRsvps,
  resolvePublicInvitation,
  rsvpBelongsToInvitation,
  toEditorRsvpDto,
  toPublicRsvpDto,
  validateRsvpSubmission,
} from '../lib/invitations/rsvp'
import { verifyTurnstileToken } from '../lib/invitations/turnstile'
import {
  invitationJson,
  getRequestUrl,
  readJsonBody,
} from '../lib/invitations/http'
import { findInvitationByToken } from '../lib/invitations/editor'
import { writeInvitationAudit } from '../lib/invitations/audit'
import { purgeInvitationCache } from '../lib/invitations/cache'
import { verifyProxyKey } from './invitationsInternal'

const SAFE_ROUTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function readSafeRouteId(req: any): string | null {
  const raw = req?.routeParams?.id
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const value = String(raw).trim()
  return SAFE_ROUTE_ID_RE.test(value) ? value : null
}

/**
 * Endpoint RSVP Undangan Digital Kala (Fase 4).
 *
 * Publik (header `X-Kala-Proxy-Key` dari Worker, bukan browser):
 * - POST /api/invitations/public/rsvp        kirim RSVP + persetujuan privasi
 * - GET  /api/invitations/public/rsvps?slug= daftar RSVP aman untuk halaman publik
 *
 * Editor (header proxy key + `Authorization: Bearer <token>`):
 * - GET    /api/invitations/editor/rsvps      rekap RSVP milik undangan token
 * - DELETE /api/invitations/editor/rsvps/:id  hard delete entri milik undangan token
 *
 * Tidak ada IP mentah/email/telepon yang diterima atau disimpan di sini.
 */
export const invitationsRsvpEndpoints: Endpoint[] = [
  /**
   * POST /api/invitations/public/rsvp
   */
  {
    path: '/invitations/public/rsvp',
    method: 'post',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const body = await readJsonBody(req)
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return invitationJson({ error: 'Data yang dikirim tidak valid.' }, 400)
        }

        // Honeypot terisi → sukses palsu tanpa menyimpan apa pun.
        if (isHoneypotFilled(body)) {
          return invitationJson({ status: 'ok' }, 200)
        }

        const now = new Date()
        const validation = validateRsvpSubmission(body, now)
        if (!validation.ok) {
          if (validation.status === 404) {
            return invitationJson({ status: 'not_found' }, 404)
          }
          return invitationJson({ error: validation.error }, validation.status)
        }
        const data = validation.data

        const lookup = await resolvePublicInvitation(payload, data.slug, now.getTime())
        if (lookup.status === 'gone') {
          return invitationJson({ status: 'gone' }, 410)
        }
        if (lookup.status !== 'ok') {
          return invitationJson({ status: 'not_found' }, 404)
        }
        const invitation = lookup.doc

        // Turnstile hanya diwajibkan bila TURNSTILE_SECRET_KEY diset di env CMS.
        const turnstile = await verifyTurnstileToken(data.turnstileToken)
        if (!turnstile.ok) {
          return invitationJson(
            { error: 'Verifikasi keamanan gagal. Silakan coba lagi.' },
            400
          )
        }

        // Double-check cepat per undangan (lapisan utama ada di Cloudflare/Worker).
        const rate = checkSlugRsvpRateLimit(data.slug, now.getTime())
        if (!rate.allowed) {
          return invitationJson(
            { error: 'Terlalu banyak kiriman RSVP. Silakan coba lagi sebentar.' },
            429,
            { 'Retry-After': String(rate.retryAfterSeconds) }
          )
        }

        let created: any
        try {
          created = await payload.create({
            collection: INVITATION_RSVPS_COLLECTION,
            data: {
              invitation: invitation.id,
              guestName: data.guestName,
              attendance: data.attendance,
              message: data.message,
              consentAt: data.consentAt,
            },
            overrideAccess: true,
          })
        } catch (err: any) {
          console.error(
            '[invitations] Gagal menyimpan RSVP:',
            err?.message || 'unknown error'
          )
          return invitationJson(
            { error: 'Terjadi kesalahan pada layanan undangan.' },
            500
          )
        }

        if (invitation.customerSlug) {
          await purgeInvitationCache(invitation.customerSlug)
        }

        const dto = toPublicRsvpDto(created)
        if (dto && !dto.created_at) {
          dto.created_at = data.consentAt
        }
        return invitationJson(
          { status: 'ok', rsvp: dto || {
            guest_name: data.guestName,
            attendance: data.attendance,
            message: data.message,
            created_at: data.consentAt,
          } },
          201
        )
      } catch (err: any) {
        console.error(
          '[invitations] Gagal memproses RSVP publik:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan pada layanan undangan.' },
          500
        )
      }
    },
  },
  /**
   * GET /api/invitations/public/rsvps?slug=...
   * Daftar RSVP aman untuk dirender ulang halaman publik (tanpa id/consent_at/IP).
   */
  {
    path: '/invitations/public/rsvps',
    method: 'get',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const url = getRequestUrl(req)
        const slug = (url.searchParams.get('slug') || '').trim()
        if (!slug || !isValidSlug(slug)) {
          return invitationJson({ status: 'not_found' }, 404)
        }

        const lookup = await resolvePublicInvitation(payload, slug)
        if (lookup.status === 'gone') {
          return invitationJson({ status: 'gone' }, 410)
        }
        if (lookup.status !== 'ok') {
          return invitationJson({ status: 'not_found' }, 404)
        }

        const result = await payload.find({
          collection: INVITATION_RSVPS_COLLECTION,
          where: { invitation: { equals: lookup.doc.id } },
          sort: '-createdAt',
          limit: RSVP_PUBLIC_LIST_LIMIT,
          depth: 0,
          overrideAccess: true,
        })
        return invitationJson(
          { status: 'ok', rsvps: mapPublicRsvps(result?.docs || []) },
          200
        )
      } catch (err: any) {
        console.error(
          '[invitations] Gagal mengambil daftar RSVP publik:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan pada layanan undangan.' },
          500
        )
      }
    },
  },
  /**
   * GET /api/invitations/editor/rsvps
   * Header: X-Kala-Proxy-Key + Authorization: Bearer <token>
   */
  {
    path: '/invitations/editor/rsvps',
    method: 'get',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const lookup = await findInvitationByToken(payload, req)
        if (!lookup.ok) return lookup.response
        const invitation = lookup.doc

        const result = await payload.find({
          collection: INVITATION_RSVPS_COLLECTION,
          where: { invitation: { equals: invitation.id } },
          sort: '-createdAt',
          limit: RSVP_EDITOR_LIST_LIMIT,
          depth: 0,
          overrideAccess: true,
        })
        const docs = result?.docs || []
        return invitationJson(
          {
            status: 'ok',
            rsvps: mapEditorRsvps(docs),
            counts: computeRsvpCounts(docs),
          },
          200
        )
      } catch (err: any) {
        console.error(
          '[invitations] Gagal mengambil rekap RSVP editor:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan pada layanan undangan.' },
          500
        )
      }
    },
  },
  /**
   * DELETE /api/invitations/editor/rsvps/:id
   * Hard delete (tanpa soft delete); hanya RSVP milik undangan dari token.
   */
  {
    path: '/invitations/editor/rsvps/:id',
    method: 'delete',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const lookup = await findInvitationByToken(payload, req)
        if (!lookup.ok) return lookup.response
        const invitation = lookup.doc

        const rsvpId = readSafeRouteId(req)
        if (!rsvpId) {
          return invitationJson({ error: 'RSVP tidak ditemukan.' }, 404)
        }

        let rsvp: any = null
        try {
          rsvp = await payload.findByID({
            collection: INVITATION_RSVPS_COLLECTION,
            id: rsvpId,
            depth: 0,
            overrideAccess: true,
          })
        } catch {
          rsvp = null
        }

        // Anti-IDOR: entri milik undangan lain / tidak ada → 404 generik.
        if (!rsvp || !rsvpBelongsToInvitation(rsvp, invitation.id)) {
          return invitationJson({ error: 'RSVP tidak ditemukan.' }, 404)
        }

        try {
          await payload.delete({
            collection: INVITATION_RSVPS_COLLECTION,
            id: rsvp.id,
            overrideAccess: true,
          })
        } catch (err: any) {
          const status = typeof err?.status === 'number' ? err.status : 500
          if (status === 404) {
            return invitationJson({ error: 'RSVP tidak ditemukan.' }, 404)
          }
          console.error(
            '[invitations] Gagal menghapus RSVP:',
            err?.message || 'unknown error'
          )
          return invitationJson(
            { error: 'Terjadi kesalahan pada layanan undangan.' },
            500
          )
        }

        await writeInvitationAudit(payload, {
          invitationId: invitation.id,
          invitationSlug: invitation.customerSlug || null,
          actor: { type: 'customer', id: null },
          action: 'rsvp_deleted',
          meta: { rsvp_deleted: 1, source: 'editor_rsvp_delete' },
        })

        if (invitation.customerSlug) {
          await purgeInvitationCache(invitation.customerSlug)
        }

        return invitationJson({ status: 'ok', deleted: true }, 200)
      } catch (err: any) {
        console.error(
          '[invitations] Gagal menghapus RSVP dari editor:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan pada layanan undangan.' },
          500
        )
      }
    },
  },
]

export default invitationsRsvpEndpoints
