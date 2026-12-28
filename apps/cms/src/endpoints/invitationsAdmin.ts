import type { Endpoint } from 'payload'
import { isInvitationManager } from '../access/roles'
import {
  DEFAULT_TEMPLATE_ID,
  INVITATION_COLLECTION_SLUG,
  INVITATION_TOMBSTONES_COLLECTION,
  TEMPLATE_IDS,
} from '../lib/invitations/constants'
import {
  generateEditToken,
  hashEditToken,
} from '../lib/invitations/token'
import {
  isValidDateOnly,
} from '../lib/invitations/wib'
import {
  isValidEventTime,
  normalizeEventTime,
  sanitizeText,
  validateCelebratedName,
  validateEventDateField,
  validateEventTitle,
  validateGreetingText,
  validateLocationName,
  validateMapsUrl,
  validateOpeningText,
  validateClosingText,
  validateCustomerName,
} from '../lib/invitations/validators'
import { validateSlug } from '../lib/invitations/slug'
import { buildEditUrl } from '../lib/invitations/url'
import { writeInvitationAudit } from '../lib/invitations/audit'
import { purgeInvitation } from '../lib/invitations/purge'
import {
  invitationJson,
  readJsonBody,
} from '../lib/invitations/http'

async function resolveAuthenticatedUser(req: any) {
  let user = req?.user
  if (!user && req?.payload?.auth) {
    try {
      const authRes = await req.payload.auth({ headers: req.headers })
      user = authRes?.user || null
    } catch {
      // abaikan
    }
  }
  return user
}

type RoleCheck =
  | { ok: true; user: any }
  | { ok: false; response: Response }

async function requireInvitationAdmin(req: any): Promise<RoleCheck> {
  const user = await resolveAuthenticatedUser(req)
  if (!user) {
    return {
      ok: false,
      response: invitationJson({ error: 'Unauthorized: Silakan login ke admin terlebih dahulu.' }, 401),
    }
  }
  if (!isInvitationManager(user)) {
    return {
      ok: false,
      response: invitationJson(
        { error: 'Forbidden: Hanya superadmin atau operator yang dapat mengelola undangan.' },
        403
      ),
    }
  }
  return { ok: true, user }
}

function pickField(body: any, snake: string, camel: string): unknown {
  if (body && Object.prototype.hasOwnProperty.call(body, snake)) return body[snake]
  if (body && Object.prototype.hasOwnProperty.call(body, camel)) return body[camel]
  return undefined
}

/**
 * Endpoint admin Undangan (session Payload + role superadmin/operator).
 * Tidak pernah mengembalikan edit_token_hash; token asli hanya muncul sekali
 * di dalam `edit_url` (fragmen URL) pada respons create / regenerate.
 */
export const invitationsAdminEndpoints: Endpoint[] = [
  {
    path: '/invitations/admin/create',
    method: 'post',
    handler: async (req) => {
      const auth = await requireInvitationAdmin(req)
      if (!auth.ok) return auth.response
      const user = auth.user
      const payload = (req as any).payload
      if (!payload) {
        return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)
      }

      const body = await readJsonBody(req)
      const customerName = sanitizeText(pickField(body, 'customer_name', 'customerName'))
      const rawSlug = pickField(body, 'customer_slug', 'customerSlug')
      const customerSlug = typeof rawSlug === 'string' ? rawSlug.trim() : rawSlug

      const errors: string[] = []
      const nameCheck = validateCustomerName(customerName)
      if (nameCheck !== true) errors.push(nameCheck)
      const slugCheck = validateSlug(customerSlug)
      if (slugCheck !== true) errors.push(slugCheck)

      // Field opsional teks (snake_case kontrak -> camelCase Payload)
      const optionalTextSpecs: Array<{
        snake: string
        camel: string
        payloadKey: string
        sanitize: boolean
        validator?: (value: unknown) => true | string
      }> = [
        { snake: 'event_title', camel: 'eventTitle', payloadKey: 'eventTitle', sanitize: true, validator: validateEventTitle },
        { snake: 'celebrated_name', camel: 'celebratedName', payloadKey: 'celebratedName', sanitize: true, validator: validateCelebratedName },
        { snake: 'location_name', camel: 'locationName', payloadKey: 'locationName', sanitize: true, validator: validateLocationName },
        { snake: 'maps_url', camel: 'mapsUrl', payloadKey: 'mapsUrl', sanitize: true, validator: validateMapsUrl },
        { snake: 'opening_text', camel: 'openingText', payloadKey: 'openingText', sanitize: true, validator: validateOpeningText },
        { snake: 'greeting_text', camel: 'greetingText', payloadKey: 'greetingText', sanitize: true, validator: validateGreetingText },
        { snake: 'closing_text', camel: 'closingText', payloadKey: 'closingText', sanitize: true, validator: validateClosingText },
      ]

      const createData: Record<string, unknown> = {
        customerName,
        customerSlug,
        status: 'draft',
        templateId: DEFAULT_TEMPLATE_ID,
        createdBy: user.id,
      }

      for (const spec of optionalTextSpecs) {
        const raw = pickField(body, spec.snake, spec.camel)
        if (raw === undefined) continue
        let value: unknown = raw === null ? '' : raw
        if (spec.sanitize && typeof value === 'string') value = sanitizeText(value)
        if (typeof value === 'string' && value === '') {
          createData[spec.payloadKey] = spec.payloadKey === 'mapsUrl' ? null : ''
          continue
        }
        if (spec.validator) {
          const res = spec.validator(value)
          if (res !== true) {
            errors.push(res)
            continue
          }
        }
        createData[spec.payloadKey] = value
      }

      const rawEventDate = pickField(body, 'event_date', 'eventDate')
      if (rawEventDate !== undefined) {
        const value = rawEventDate === null ? '' : typeof rawEventDate === 'string' ? rawEventDate.trim() : rawEventDate
        if (value === '') {
          createData.eventDate = null
        } else {
          const res = validateEventDateField(value)
          if (res !== true) errors.push(res)
          else if (isValidDateOnly(value)) createData.eventDate = value
          else errors.push('Format tanggal acara harus YYYY-MM-DD.')
        }
      }

      const rawEventTime = pickField(body, 'event_time', 'eventTime')
      if (rawEventTime !== undefined) {
        const value = rawEventTime === null ? '' : String(rawEventTime).trim()
        if (value === '') {
          createData.eventTime = null
        } else if (!isValidEventTime(value)) {
          errors.push('Format jam acara harus HH.mm (contoh 09.30).')
        } else {
          createData.eventTime = normalizeEventTime(value)
        }
      }

      const rawTemplateId = pickField(body, 'template_id', 'templateId')
      if (rawTemplateId !== undefined && rawTemplateId !== null && String(rawTemplateId).trim() !== '') {
        const tpl = String(rawTemplateId).trim()
        if (!TEMPLATE_IDS.includes(tpl as any)) {
          errors.push('Template undangan tidak dikenal. Rilis pertama hanya mendukung kala-01.')
        } else {
          createData.templateId = tpl
        }
      }

      if (errors.length > 0) {
        return invitationJson({ error: errors[0], errors }, 400)
      }

      try {
        // Cek tombstone & duplikat aktif (defensif; hook juga memeriksa).
        const tombstone = await payload.find({
          collection: INVITATION_TOMBSTONES_COLLECTION,
          where: { customerSlug: { equals: customerSlug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        if (tombstone?.docs?.length) {
          return invitationJson(
            {
              error: `Slug "${customerSlug}" sudah dikunci karena pernah dipakai undangan yang sudah berakhir.`,
            },
            400
          )
        }

        const existing = await payload.find({
          collection: INVITATION_COLLECTION_SLUG,
          where: { customerSlug: { equals: customerSlug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        if (existing?.docs?.length) {
          return invitationJson(
            {
              error: `Slug "${customerSlug}" sudah dipakai oleh undangan lain. Satu slug hanya untuk satu undangan.`,
            },
            400
          )
        }

        const token = generateEditToken()
        const hash = hashEditToken(token)
        createData.editTokenHash = hash

        const doc = await payload.create({
          collection: INVITATION_COLLECTION_SLUG,
          data: createData,
          overrideAccess: true,
          req,
          context: {
            ...((req as any)?.context || {}),
            invitationActor: { type: 'admin', id: String(user.id) },
            skipInvitationAudit: true,
          },
        })

        await writeInvitationAudit(payload, {
          invitationId: doc.id,
          invitationSlug: doc.customerSlug || customerSlug,
          actor: { type: 'admin', id: String(user.id) },
          action: 'create',
          meta: { status: 'draft', source: 'admin_endpoint' },
        })

        const editUrl = buildEditUrl(token)
        return invitationJson({ id: doc.id, edit_url: editUrl }, 201)
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : 500
        if (status >= 400 && status < 500) {
          return invitationJson({ error: err?.message || 'Data undangan tidak valid.' }, status)
        }
        console.error('[invitations] Gagal membuat undangan:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan server saat membuat undangan.' }, 500)
      }
    },
  },
  {
    path: '/invitations/admin/regenerate-token',
    method: 'post',
    handler: async (req) => {
      const auth = await requireInvitationAdmin(req)
      if (!auth.ok) return auth.response
      const user = auth.user
      const payload = (req as any).payload
      if (!payload) {
        return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)
      }

      const body = await readJsonBody(req)
      const id = body?.id ?? body?.invitation_id
      if (id === undefined || id === null || String(id).trim() === '') {
        return invitationJson({ error: 'Parameter id undangan wajib disertakan.' }, 400)
      }

      try {
        const invitation = await payload.findByID({
          collection: INVITATION_COLLECTION_SLUG,
          id,
          depth: 0,
          overrideAccess: true,
        })
        if (!invitation) {
          return invitationJson({ error: 'Undangan tidak ditemukan.' }, 404)
        }

        const token = generateEditToken()
        const hash = hashEditToken(token)
        await payload.update({
          collection: INVITATION_COLLECTION_SLUG,
          id,
          data: { editTokenHash: hash },
          overrideAccess: true,
          req,
          context: {
            ...((req as any)?.context || {}),
            invitationActor: { type: 'admin', id: String(user.id) },
            skipInvitationAudit: true,
          },
        })

        await writeInvitationAudit(payload, {
          invitationId: invitation.id,
          invitationSlug: invitation.customerSlug || null,
          actor: { type: 'admin', id: String(user.id) },
          action: 'regenerate_token',
          meta: { source: 'admin_endpoint' },
        })

        return invitationJson(
          { id: invitation.id, edit_url: buildEditUrl(token) },
          200
        )
      } catch (err: any) {
        console.error('[invitations] Gagal regenerate token:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan server saat membuat ulang link edit.' }, 500)
      }
    },
  },
  {
    path: '/invitations/admin/delete',
    method: 'post',
    handler: async (req) => {
      const auth = await requireInvitationAdmin(req)
      if (!auth.ok) return auth.response
      const user = auth.user
      const payload = (req as any).payload
      if (!payload) {
        return invitationJson({ error: 'Layanan CMS tidak tersedia.' }, 500)
      }

      const body = await readJsonBody(req)
      const id = body?.id ?? body?.invitation_id
      if (id === undefined || id === null || String(id).trim() === '') {
        return invitationJson({ error: 'Parameter id undangan wajib disertakan.' }, 400)
      }

      try {
        const invitation = await payload.findByID({
          collection: INVITATION_COLLECTION_SLUG,
          id,
          depth: 0,
          overrideAccess: true,
        })
        if (!invitation) {
          return invitationJson({ error: 'Undangan tidak ditemukan.' }, 404)
        }

        const result = await purgeInvitation({
          payload,
          invitation,
          reason: 'deleted_admin',
          actor: { type: 'admin', id: String(user.id) },
          action: 'delete',
          auditSource: 'admin_endpoint',
        })

        return invitationJson(
          {
            ok: true,
            id,
            deleted: true,
            tombstone_created: result.tombstoneCreated,
          },
          200
        )
      } catch (err: any) {
        console.error('[invitations] Gagal menghapus undangan:', err?.message || 'unknown error')
        return invitationJson({ error: 'Terjadi kesalahan server saat menghapus undangan.' }, 500)
      }
    },
  },
]

export default invitationsAdminEndpoints
