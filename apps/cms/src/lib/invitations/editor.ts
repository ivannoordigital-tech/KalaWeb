import { INVITATION_COLLECTION_SLUG, INVITATION_RSVPS_COLLECTION } from './constants'
import { extractBearerToken, invitationJson } from './http'
import { hashEditToken, isPlausibleEditToken } from './token'
import { toEditorSessionDto } from './session'
import { todayWib } from './wib'

/**
 * Helper bersama endpoint editor undangan (Fase 3).
 * Identitas undangan SELALU berasal dari hash token di header Authorization,
 * tidak pernah dari id/slug yang dikirim klien.
 */

export type TokenLookup =
  | { ok: true; doc: any }
  | { ok: false; response: Response }

export async function findInvitationByToken(payload: any, req: any): Promise<TokenLookup> {
  const token = extractBearerToken(req)
  if (!token || !isPlausibleEditToken(token)) {
    return { ok: false, response: invitationJson({ error: 'Link edit tidak berlaku.' }, 401) }
  }

  let tokenHash: string
  try {
    tokenHash = hashEditToken(token)
  } catch {
    return {
      ok: false,
      response: invitationJson({ error: 'Layanan undangan belum dikonfigurasi.' }, 503),
    }
  }

  const result = await payload.find({
    collection: INVITATION_COLLECTION_SLUG,
    where: { editTokenHash: { equals: tokenHash } },
    limit: 1,
    depth: 1,
    overrideAccess: true,
  })
  const doc = result?.docs?.[0]
  if (!doc) {
    return { ok: false, response: invitationJson({ error: 'Link edit tidak berlaku.' }, 401) }
  }
  return { ok: true, doc }
}

export async function getRsvpCount(payload: any, invitationId: string | number): Promise<number> {
  try {
    if (!payload || typeof payload.count !== 'function') return 0
    const res = await payload.count({
      collection: INVITATION_RSVPS_COLLECTION,
      where: { invitation: { equals: invitationId } },
      overrideAccess: true,
    })
    return Number(res?.totalDocs || 0)
  } catch {
    return 0
  }
}

export async function buildEditorSession(payload: any, doc: any) {
  const rsvpCount = await getRsvpCount(payload, doc.id)
  return toEditorSessionDto(doc, { today: todayWib(), rsvpCount })
}
