import type { Endpoint } from 'payload'
import {
  INVITATION_COLLECTION_SLUG,
  INVITATION_RSVPS_COLLECTION,
  INVITATION_TOMBSTONES_COLLECTION,
  TEMPLATE_IDS,
} from '../lib/invitations/constants'
import { RSVP_PUBLIC_LIST_LIMIT } from '../lib/invitations/rsvp'
import { safeStringEqual } from '../lib/invitations/token'
import { isValidDateOnly } from '../lib/invitations/wib'
import {
  isValidEventTime,
  normalizeEventTime,
  sanitizeText,
  validateCelebratedName,
  validateClosingText,
  validateEventDateField,
  validateEventTitle,
  validateGreetingText,
  validateLocationName,
  validateMapsUrl,
  validateOpeningText,
  validateTagline,
  validateQuoteText,
  validateQuoteSource,
  validateDressCode,
} from '../lib/invitations/validators'
import { isValidSlug } from '../lib/invitations/slug'
import {
  checkCustomerEventDateChange,
  validatePublishReadiness,
} from '../lib/invitations/rules'
import { toPublicInvitationDto } from '../lib/invitations/session'
import {
  getRequestHeader,
  getRequestUrl,
  invitationJson,
  readJsonBody,
} from '../lib/invitations/http'
import { buildEditorSession, findInvitationByToken } from '../lib/invitations/editor'
import { purgeInvitationCache } from '../lib/invitations/cache'

/**
 * Endpoint internal CMS untuk undangan (dipakai Worker/backend, bukan browser).
 * Dilindungi header `X-Kala-Proxy-Key` yang dibandingkan constant-time dengan
 * env `INVITATION_INTERNAL_SECRET`. Jika env belum diset -> tolak 503 (jangan buka akses).
 */
export function verifyProxyKey(req: any): { ok: true } | { ok: false; response: Response } {
  const expected = (process.env.INVITATION_INTERNAL_SECRET || '').trim()
  if (!expected) {
    return {
      ok: false,
      response: invitationJson({ error: 'Layanan undangan belum dikonfigurasi.' }, 503),
    }
  }
  const provided = getRequestHeader(req, 'x-kala-proxy-key')
  if (!provided || !safeStringEqual(provided.trim(), expected)) {
    return {
      ok: false,
      response: invitationJson({ error: 'Akses ditolak.' }, 401),
    }
  }
  return { ok: true }
}

const EDITOR_FIELD_MAP: Record<string, string> = {
  template_id: 'templateId',
  event_title: 'eventTitle',
  celebrated_name: 'celebratedName',
  event_date: 'eventDate',
  event_time: 'eventTime',
  location_name: 'locationName',
  maps_url: 'mapsUrl',
  opening_text: 'openingText',
  greeting_text: 'greetingText',
  closing_text: 'closingText',
  tagline: 'tagline',
  quote_text: 'quoteText',
  quote_source: 'quoteSource',
  dress_code: 'dressCode',
}

const ALLOWED_EDITOR_KEYS = new Set(Object.keys(EDITOR_FIELD_MAP))

export const invitationsInternalEndpoints: Endpoint[] = [
  /**
   * GET /api/invitations/public/by-slug?slug=...
   * Hanya published & belum lewat purge_at. DTO publik minimal (tanpa hash/data internal).
   * Status: 200 ok, 404 not_found, 410 gone.
   */
  {
    path: '/invitations/public/by-slug',
    method: 'get',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      const url = getRequestUrl(req)
      const slug = (url.searchParams.get('slug') || '').trim()

      if (!slug || !isValidSlug(slug)) {
        return invitationJson({ status: 'not_found' }, 404)
      }

      try {
        const tombstone = await payload.find({
          collection: INVITATION_TOMBSTONES_COLLECTION,
          where: { customerSlug: { equals: slug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        if (tombstone?.docs?.length) {
          return invitationJson({ status: 'gone' }, 410)
        }

        const result = await payload.find({
          collection: INVITATION_COLLECTION_SLUG,
          where: { customerSlug: { equals: slug } },
          limit: 1,
          depth: 1,
          overrideAccess: true,
        })
        const doc = result?.docs?.[0]
        if (!doc) {
          return invitationJson({ status: 'not_found' }, 404)
        }
        if (doc.status !== 'published') {
          return invitationJson({ status: 'not_found' }, 404)
        }
        if (!doc.purgeAt) {
          return invitationJson({ status: 'not_found' }, 404)
        }
        if (new Date(doc.purgeAt).getTime() <= Date.now()) {
          return invitationJson({ status: 'gone' }, 410)
        }

        let rsvpDocs: any[] = []
        try {
          const rsvpRes = await payload.find({
            collection: INVITATION_RSVPS_COLLECTION,
            where: { invitation: { equals: doc.id } },
            sort: '-createdAt',
            limit: RSVP_PUBLIC_LIST_LIMIT,
            depth: 0,
            overrideAccess: true,
          })
          rsvpDocs = rsvpRes?.docs || []
        } catch {
          rsvpDocs = []
        }

        return invitationJson(
          { status: 'ok', invitation: toPublicInvitationDto(doc, rsvpDocs) },
          200
        )
      } catch (err: any) {
        console.error('[invitations] Gagal mengambil undangan publik:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 500)
      }
    },
  },
  /**
   * GET /api/invitations/editor/session
   * Header: X-Kala-Proxy-Key + Authorization: Bearer <token>
   */
  {
    path: '/invitations/editor/session',
    method: 'get',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const lookup = await findInvitationByToken(payload, req)
        if (!lookup.ok) return lookup.response
        return invitationJson(
          { status: 'ok', invitation: await buildEditorSession(payload, lookup.doc) },
          200
        )
      } catch (err: any) {
        console.error('[invitations] Gagal membaca sesi editor:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 500)
      }
    },
  },
  /**
   * PATCH /api/invitations/editor/session
   * Update field yang diizinkan saja (bukan slug/status/hash/field sistem).
   */
  {
    path: '/invitations/editor/session',
    method: 'patch',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const lookup = await findInvitationByToken(payload, req)
        if (!lookup.ok) return lookup.response
        const invitation = lookup.doc

        const body = await readJsonBody(req)
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return invitationJson({ error: 'Body permintaan tidak valid.' }, 400)
        }

        // Tolak field yang tidak diizinkan (termasuk field sistem) secara eksplisit.
        for (const key of Object.keys(body)) {
          if (!ALLOWED_EDITOR_KEYS.has(key)) {
            return invitationJson(
              { error: `Field "${key}" tidak diizinkan untuk diubah melalui editor.` },
              400
            )
          }
        }

        const errors: string[] = []
        const updateData: Record<string, unknown> = {}

        const validateAndSetText = (
          key: string,
          validator: (v: unknown) => true | string,
          payloadKey: string
        ) => {
          if (!Object.prototype.hasOwnProperty.call(body, key)) return
          const sanitized = sanitizeText(body[key])
          const check = validator(sanitized)
          if (check !== true) {
            errors.push(check)
            return
          }
          updateData[payloadKey] = sanitized
        }

        if (Object.prototype.hasOwnProperty.call(body, 'template_id')) {
          const value = body.template_id
          if (typeof value !== 'string' || !TEMPLATE_IDS.includes(value.trim() as any)) {
            errors.push('Template undangan tidak dikenal.')
          } else {
            updateData.templateId = value.trim()
          }
        }

        validateAndSetText('event_title', validateEventTitle, 'eventTitle')
        validateAndSetText('celebrated_name', validateCelebratedName, 'celebratedName')
        validateAndSetText('location_name', validateLocationName, 'locationName')
        validateAndSetText('opening_text', validateOpeningText, 'openingText')
        validateAndSetText('greeting_text', validateGreetingText, 'greetingText')
        validateAndSetText('closing_text', validateClosingText, 'closingText')
        validateAndSetText('tagline', validateTagline, 'tagline')
        validateAndSetText('quote_text', validateQuoteText, 'quoteText')
        validateAndSetText('quote_source', validateQuoteSource, 'quoteSource')
        validateAndSetText('dress_code', validateDressCode, 'dressCode')

        if (Object.prototype.hasOwnProperty.call(body, 'maps_url')) {
          const raw = body.maps_url
          const value = raw === null || raw === undefined ? '' : sanitizeText(raw)
          if (value === '') {
            updateData.mapsUrl = null
          } else {
            const check = validateMapsUrl(value)
            if (check !== true) errors.push(check)
            else updateData.mapsUrl = value
          }
        }

        if (Object.prototype.hasOwnProperty.call(body, 'event_time')) {
          const raw = body.event_time
          const value = raw === null || raw === undefined ? '' : String(raw).trim()
          if (value === '') {
            updateData.eventTime = null
          } else if (!isValidEventTime(value)) {
            errors.push('Format jam acara harus HH.mm (contoh 09.30) antara 00.00–23.59.')
          } else {
            updateData.eventTime = normalizeEventTime(value)
          }
        }

        if (Object.prototype.hasOwnProperty.call(body, 'event_date')) {
          const raw = body.event_date
          const value = raw === null || raw === undefined ? '' : typeof raw === 'string' ? raw.trim() : raw
          if (value === '') {
            const dateCheck = checkCustomerEventDateChange({
              status: invitation.status,
              currentEventDate: invitation.eventDate,
              newEventDate: '',
            })
            if (!dateCheck.allowed) errors.push(dateCheck.error || 'Tanggal acara tidak valid.')
            else updateData.eventDate = null
          } else {
            const formatCheck = validateEventDateField(value)
            if (formatCheck !== true) {
              errors.push(formatCheck)
            } else if (!isValidDateOnly(value)) {
              errors.push('Format tanggal acara harus YYYY-MM-DD.')
            } else {
              const dateCheck = checkCustomerEventDateChange({
                status: invitation.status,
                currentEventDate: invitation.eventDate,
                newEventDate: value,
              })
              if (!dateCheck.allowed) {
                errors.push(dateCheck.error || 'Tanggal acara tidak dapat diubah.')
              } else {
                updateData.eventDate = value
              }
            }
          }
        }

        if (errors.length > 0) {
          return invitationJson({ error: errors[0], errors }, 400)
        }

        let updatedDoc = invitation
        if (Object.keys(updateData).length > 0) {
          updatedDoc = await payload.update({
            collection: INVITATION_COLLECTION_SLUG,
            id: invitation.id,
            data: updateData,
            depth: 1,
            overrideAccess: true,
            req,
            context: {
              ...((req as any)?.context || {}),
              invitationActor: { type: 'customer', id: null },
              invitationAuditSource: 'editor_patch',
            },
          })
          // Perubahan undangan published langsung berlaku (≤1 menit bila purge aktif).
          if (updatedDoc?.status === 'published' && updatedDoc?.customerSlug) {
            await purgeInvitationCache(updatedDoc.customerSlug)
          }
        }

        return invitationJson(
          { status: 'ok', invitation: await buildEditorSession(payload, updatedDoc) },
          200
        )
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : 500
        if (status >= 400 && status < 500) {
          return invitationJson({ error: err?.message || 'Data undangan tidak valid.' }, status)
        }
        console.error('[invitations] Gagal menyimpan perubahan editor:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 500)
      }
    },
  },
  /**
   * POST /api/invitations/editor/publish
   * Validasi field wajib & event_date >= todayWib(); set published, purge_at, published_at sekali.
   */
  {
    path: '/invitations/editor/publish',
    method: 'post',
    handler: async (req) => {
      const auth = verifyProxyKey(req)
      if (!auth.ok) return auth.response
      const payload = (req as any).payload
      if (!payload) return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)

      try {
        const lookup = await findInvitationByToken(payload, req)
        if (!lookup.ok) return lookup.response
        const invitation = lookup.doc

        const readiness = validatePublishReadiness(invitation, new Date())
        if (!readiness.valid) {
          return invitationJson(
            { error: readiness.errors[0], errors: readiness.errors },
            400
          )
        }

        if (invitation.status === 'published') {
          return invitationJson(
            { status: 'ok', invitation: await buildEditorSession(payload, invitation) },
            200
          )
        }

        const updatedDoc = await payload.update({
          collection: INVITATION_COLLECTION_SLUG,
          id: invitation.id,
          data: { status: 'published' },
          depth: 1,
          overrideAccess: true,
          req,
          context: {
            ...((req as any)?.context || {}),
            invitationActor: { type: 'customer', id: null },
            invitationsAllowStatusChange: true,
            invitationAuditSource: 'editor_publish',
          },
        })

        // Invalidasi cache halaman publik agar perubahan langsung terlihat.
        if (updatedDoc?.customerSlug || invitation.customerSlug) {
          await purgeInvitationCache(updatedDoc?.customerSlug || invitation.customerSlug)
        }

        return invitationJson(
          { status: 'ok', invitation: await buildEditorSession(payload, updatedDoc) },
          200
        )
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : 500
        if (status >= 400 && status < 500) {
          return invitationJson({ error: err?.message || 'Undangan belum dapat dipublikasikan.' }, status)
        }
        console.error('[invitations] Gagal publish undangan:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan pada layanan undangan.' }, 500)
      }
    },
  },
]

export default invitationsInternalEndpoints
