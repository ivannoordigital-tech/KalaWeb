import {
  AUDIT_ACTOR_TYPES,
  INVITATION_AUDIT_LOGS_COLLECTION,
  type AuditActorType,
} from './constants'

export interface InvitationAuditActor {
  type: AuditActorType
  id?: string | null
}

const ALLOWED_META_KEYS = new Set([
  'old_event_date',
  'new_event_date',
  'was_published',
  'status',
  'purge_at',
  'published_at',
  'draft_expires_at',
  'reason',
  'tombstone_created',
  'media_deleted',
  'photos_count',
  'rsvp_deleted',
  'source',
])

/**
 * Menentukan aktor audit dari konteks request:
 * - req.context.invitationActor (diset endpoint editor/admin/service)
 * - req.user (admin Payload)
 * - fallback system
 */
export function resolveInvitationActor(req: any): InvitationAuditActor {
  const ctxActor = req?.context?.invitationActor
  if (ctxActor && AUDIT_ACTOR_TYPES.includes(ctxActor.type)) {
    return {
      type: ctxActor.type,
      id:
        ctxActor.id !== undefined && ctxActor.id !== null
          ? String(ctxActor.id)
          : null,
    }
  }
  if (req?.user?.id !== undefined && req?.user?.id !== null) {
    return { type: 'admin', id: String(req.user.id) }
  }
  return { type: 'system', id: null }
}

function sanitizeMeta(meta: Record<string, unknown> | undefined | null): Record<string, unknown> | null {
  if (!meta || typeof meta !== 'object') return null
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(meta)) {
    if (!ALLOWED_META_KEYS.has(key)) continue
    if (value === null || value === undefined) continue
    if (typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value
    } else if (typeof value === 'string') {
      // Batasi panjang dan buang karakter kontrol; jangan simpan token/PII tamu.
      clean[key] = value.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 200)
    }
  }
  return Object.keys(clean).length > 0 ? clean : null
}

/**
 * Menulis audit log undangan via Payload Local API (overrideAccess: true).
 * Tidak pernah menyimpan token asli maupun PII tamu.
 * Kegagalan audit tidak boleh menggagalkan operasi utama; error hanya dicatat singkat.
 */
export async function writeInvitationAudit(
  payload: any,
  entry: {
    invitationId: string | number
    invitationSlug?: string | null
    actor?: InvitationAuditActor
    action: string
    meta?: Record<string, unknown>
  }
): Promise<void> {
  if (!payload || typeof payload.create !== 'function') return
  const actor: InvitationAuditActor = entry.actor || { type: 'system', id: null }
  try {
    await payload.create({
      collection: INVITATION_AUDIT_LOGS_COLLECTION,
      data: {
        invitationId: String(entry.invitationId),
        invitationSlug: entry.invitationSlug || null,
        actorType: actor.type,
        actorId: actor.id ? String(actor.id) : null,
        action: entry.action,
        meta: sanitizeMeta(entry.meta),
      },
      overrideAccess: true,
    })
  } catch (err: any) {
    console.error(
      '[invitations] Gagal menulis audit log undangan:',
      err?.message || 'unknown error'
    )
  }
}
