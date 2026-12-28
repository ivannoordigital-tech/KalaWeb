import {
  INVITATION_AUDIT_LOGS_COLLECTION,
  INVITATION_COLLECTION_SLUG,
  INVITATION_DRAFT_TTL_DAYS,
  INVITATION_RSVPS_COLLECTION,
  INVITATION_TOMBSTONES_COLLECTION,
  type TombstoneReason,
} from './constants'
import { writeInvitationAudit, type InvitationAuditActor } from './audit'
import { purgeInvitationCache } from './cache'
import { deleteInvitationMedia, findInvitationMediaDocs } from './media'

/**
 * Service purge/hapus undangan (Fase 1/3/5):
 * - Hapus media doc terkait + verifikasi residu file original/`thumbnail`/`hero`
 *   di disk lokal + purge cache media.
 * - Hard delete undangan (RSVP ikut terhapus via FK ON DELETE cascade).
 * - Tulis tombstone bila undangan pernah dipublish.
 * - Tulis audit log tanpa token/PII tamu.
 * - Purge cache halaman publik `/undangan/<slug>` (non-fatal; TTL fallback tetap ada).
 *
 * Fase 5 menambahkan `purgeExpired` (dipanggil cron internal):
 * - Draft tidak diubah > 30 hari / `draft_expires_at` lewat -> hard delete tanpa tombstone.
 * - Published dengan `purge_at <= now` -> purge + tombstone.
 * - Orphan media (relasi `invitation` menunjuk undangan yang sudah tidak ada) -> hapus.
 * - Audit log > 90 hari -> hapus.
 * - Advisory lock Postgres agar tidak dobel; dry-run hanya menghitung; gagal per item
 *   dicatat dan item lain tetap diproses (retry harian).
 */

export const INVITATION_AUDIT_RETENTION_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1000
const PURGE_PAGE_LIMIT = 100
const ORPHAN_MEDIA_LIMIT = 500
const AUDIT_DELETE_LIMIT = 500

export interface PurgeInvitationOptions {
  payload: any
  invitation: any
  reason: TombstoneReason
  actor?: InvitationAuditActor
  req?: any
  action?: 'delete' | 'purge'
  auditSource?: string
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  mediaDir?: string
}

export interface PurgeInvitationResult {
  invitationId: string | number
  customerSlug: string | null
  wasPublished: boolean
  tombstoneCreated: boolean
  mediaDeleted: number
  rsvpDeleted: number
  /** True bila undangan sudah tidak ada (idempoten; tombstone sudah ada / dibuat). */
  alreadyDeleted?: boolean
}

export async function purgeInvitation(options: PurgeInvitationOptions): Promise<PurgeInvitationResult> {
  const { payload, invitation, reason } = options
  if (!payload || !invitation || invitation.id === undefined || invitation.id === null) {
    throw new Error('Undangan tidak ditemukan untuk dihapus.')
  }

  const invitationId = invitation.id
  const customerSlug: string | null = invitation.customerSlug || null
  const wasPublished = Boolean(invitation.publishedAt) || invitation.status === 'published'
  const actor: InvitationAuditActor = options.actor || { type: 'system', id: null }

  // 1. Hapus media milik undangan (doc + residu file varian + purge cache media).
  //    Gabungan dari `media.invitation = id` dan relasi `invitation.photos`
  //    (media pustaka yang dipilih admin), diduplikasi; tiap media dihapus sekali.
  let mediaDeleted = 0
  const mediaDocs = await findInvitationMediaDocs(
    payload,
    invitationId,
    invitation.photos
  )
  for (const media of mediaDocs) {
    await deleteInvitationMedia({
      payload,
      media,
      env: options.env,
      fetchImpl: options.fetchImpl,
      mediaDir: options.mediaDir,
    })
    mediaDeleted += 1
  }

  // 2. Hitung RSVP sebelum dihapus (untuk meta audit; FK cascade yang menghapus baris).
  let rsvpDeleted = 0
  try {
    const countRes = await payload.count({
      collection: INVITATION_RSVPS_COLLECTION,
      where: { invitation: { equals: invitationId } },
      overrideAccess: true,
    })
    rsvpDeleted = Number(countRes?.totalDocs || 0)
  } catch {
    rsvpDeleted = 0
  }

  // 3. Hapus undangan (hook cleanup dilewati karena service ini sudah menangani).
  let alreadyDeleted = false
  try {
    await payload.delete({
      collection: INVITATION_COLLECTION_SLUG,
      id: invitationId,
      overrideAccess: true,
      context: {
        invitationsPurgeHandled: true,
        skipInvitationAudit: true,
        invitationActor: actor,
      },
    })
  } catch (err: any) {
    const status = Number(err?.status)
    const message = String(err?.message || '').toLowerCase()
    const notFound = status === 404 || message.includes('not found') || message.includes('tidak ditemukan')
    if (!notFound) throw err
    // Idempoten: sudah dihapus proses lain. Lanjut pastikan tombstone/cache/audit.
    alreadyDeleted = true
  }

  // 4. Tombstone hanya untuk undangan yang pernah publish (tidak duplikat).
  let tombstoneCreated = false
  let tombstoneExists = false
  if (wasPublished && customerSlug) {
    const existing = await payload.find({
      collection: INVITATION_TOMBSTONES_COLLECTION,
      where: { customerSlug: { equals: customerSlug } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    tombstoneExists = Boolean(existing?.docs?.length)
    if (!tombstoneExists) {
      try {
        await payload.create({
          collection: INVITATION_TOMBSTONES_COLLECTION,
          data: {
            customerSlug,
            purgedAt: new Date().toISOString(),
            reason,
          },
          overrideAccess: true,
        })
        tombstoneCreated = true
      } catch (err: any) {
        // Balapan dua proses: bila tombstone sudah dibuat proses lain, anggap sukses.
        const again = await payload.find({
          collection: INVITATION_TOMBSTONES_COLLECTION,
          where: { customerSlug: { equals: customerSlug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        if (again?.docs?.length) {
          tombstoneExists = true
        } else {
          throw err
        }
      }
    }
  }

  // 4b. Invalidasi cache halaman publik (non-fatal; TTL fallback bila API tidak tersedia).
  if (customerSlug) {
    await purgeInvitationCache(customerSlug, {
      env: options.env,
      fetchImpl: options.fetchImpl,
    })
  }

  // 5. Audit log (tanpa token/PII tamu). Jika sudah dihapus & tombstone sudah ada,
  //    jangan menulis audit duplikat (idempoten).
  if (!(alreadyDeleted && tombstoneExists)) {
    await writeInvitationAudit(payload, {
      invitationId,
      invitationSlug: customerSlug,
      actor,
      action: options.action || (reason === 'expired' ? 'purge' : 'delete'),
      meta: {
        reason,
        was_published: wasPublished,
        tombstone_created: tombstoneCreated,
        media_deleted: mediaDeleted,
        rsvp_deleted: rsvpDeleted,
        source: options.auditSource || 'admin_endpoint',
      },
    })
  }

  return {
    invitationId,
    customerSlug,
    wasPublished,
    tombstoneCreated,
    mediaDeleted,
    rsvpDeleted,
    ...(alreadyDeleted ? { alreadyDeleted: true } : {}),
  }
}

// ---------------------------------------------------------------------------
// Fase 5: purge otomatis (draft 30 hari, published purge_at, orphan media, audit 90 hari)
// ---------------------------------------------------------------------------

export interface PurgeLock {
  acquire(): Promise<boolean>
  release(): Promise<void>
}

export interface PurgeFailure {
  type: 'draft' | 'published' | 'orphan_media' | 'audit'
  id?: string | number | null
  message: string
}

export interface PurgeExpiredSummary {
  dryRun: boolean
  busy: boolean
  locked: boolean
  draftDue: number
  draftsPurged: number
  publishedDue: number
  publishedPurged: number
  orphanMediaDue: number
  orphanMediaDeleted: number
  auditDue: number
  auditDeleted: number
  failures: PurgeFailure[]
}

export interface PurgeExpiredOptions {
  payload: any
  now?: Date
  dryRun?: boolean
  /** Inject lock untuk unit test; `null` = tanpa lock. Omit = lock Postgres default. */
  lock?: PurgeLock | null
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
  mediaDir?: string
}

function hashAdvisoryKey(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash | 0
}

export const PURGE_ADVISORY_LOCK_KEY = hashAdvisoryKey('kala-invitations-purge')

/**
 * Lock advisory Postgres session-level (satu koneksi pool dipegang selama purge).
 * Mengembalikan `null` bila pool tidak tersedia (mis. mock/unit test); pemanggil
 * lanjut tanpa lock dengan peringatan.
 */
export function createPostgresPurgeLock(payload: any): PurgeLock | null {
  const pool = payload?.db?.pool
  if (!pool || typeof pool.connect !== 'function') return null

  let client: any = null
  let held = false

  return {
    async acquire(): Promise<boolean> {
      try {
        client = await pool.connect()
      } catch (err: any) {
        console.error(
          '[invitations-purge] Gagal mengambil koneksi untuk advisory lock:',
          err?.code || err?.message || 'unknown error'
        )
        client = null
        // Fail-open: purge idempoten; lebih penting retensi tetap berjalan.
        return true
      }
      try {
        const res = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [
          PURGE_ADVISORY_LOCK_KEY,
        ])
        const row = res?.rows?.[0]
        held = row?.locked === true || row?.locked === 't' || row?.locked === 1
        if (!held) {
          try {
            client.release()
          } catch {
            // abaikan
          }
          client = null
        }
        return held
      } catch (err: any) {
        console.error(
          '[invitations-purge] Gagal mengambil advisory lock:',
          err?.code || err?.message || 'unknown error'
        )
        try {
          client?.release?.()
        } catch {
          // abaikan
        }
        client = null
        held = false
        // Fail-open: lanjut tanpa lock (purge idempoten).
        return true
      }
    },
    async release(): Promise<void> {
      if (!client) return
      if (held) {
        try {
          await client.query('SELECT pg_advisory_unlock($1)', [PURGE_ADVISORY_LOCK_KEY])
        } catch {
          // lock session lepas saat koneksi dikembalikan/ditutup
        }
        held = false
      }
      try {
        client.release()
      } catch {
        // abaikan
      }
      client = null
    },
  }
}

export function buildDraftPurgeWhere(now: Date) {
  const cutoff = new Date(now.getTime() - INVITATION_DRAFT_TTL_DAYS * DAY_MS).toISOString()
  return {
    and: [
      { status: { equals: 'draft' } },
      {
        or: [
          { draftExpiresAt: { less_than_equal: now.toISOString() } },
          { updatedAt: { less_than: cutoff } },
        ],
      },
    ],
  }
}

export function buildPublishedPurgeWhere(now: Date) {
  return {
    and: [
      { status: { equals: 'published' } },
      { purgeAt: { less_than_equal: now.toISOString() } },
    ],
  }
}

export function buildAuditPurgeWhere(now: Date) {
  const cutoff = new Date(now.getTime() - INVITATION_AUDIT_RETENTION_DAYS * DAY_MS).toISOString()
  return { createdAt: { less_than: cutoff } }
}

function emptySummary(dryRun: boolean, busy: boolean, locked: boolean): PurgeExpiredSummary {
  return {
    dryRun,
    busy,
    locked,
    draftDue: 0,
    draftsPurged: 0,
    publishedDue: 0,
    publishedPurged: 0,
    orphanMediaDue: 0,
    orphanMediaDeleted: 0,
    auditDue: 0,
    auditDeleted: 0,
    failures: [],
  }
}

function errorMessage(err: any): string {
  const raw = typeof err?.message === 'string' ? err.message : 'unknown error'
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, 200)
}

async function fetchAllPages(
  payload: any,
  collection: string,
  where: any,
  limit: number,
  maxItems = 5000
): Promise<any[]> {
  const docs: any[] = []
  let page = 1
  for (;;) {
    const res = await payload.find({
      collection,
      where,
      limit,
      page,
      depth: 0,
      overrideAccess: true,
      sort: 'id',
    })
    const batch = res?.docs || []
    docs.push(...batch)
    const totalPages = Number(res?.totalPages || 0)
    if (batch.length < limit || docs.length >= maxItems) break
    if (totalPages > 0 && page >= totalPages) break
    page += 1
    if (page > 100) break
  }
  return docs.slice(0, maxItems)
}

function extractRelationId(value: unknown): string | number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'object') {
    const id = (value as any).id
    return id === undefined || id === null ? null : id
  }
  if (typeof value === 'string' || typeof value === 'number') return value
  return null
}

/** Orphan media: relasi `invitation` menunjuk undangan yang sudah tidak ada. */
async function findOrphanMedia(payload: any, limit = ORPHAN_MEDIA_LIMIT): Promise<any[]> {
  const pool = payload?.db?.pool
  if (pool && typeof pool.query === 'function') {
    try {
      const res = await pool.query(
        `SELECT m."id" FROM "media" m
         LEFT JOIN "invitations" i ON i."id" = m."invitation_id"
         WHERE m."invitation_id" IS NOT NULL AND i."id" IS NULL
         LIMIT $1`,
        [limit]
      )
      const ids = (res?.rows || [])
        .map((row: any) => row?.id)
        .filter((id: any) => id !== null && id !== undefined)
      if (ids.length === 0) return []
      const mediaRes = await payload.find({
        collection: 'media',
        where: { id: { in: ids } },
        limit,
        depth: 0,
        overrideAccess: true,
      })
      return mediaRes?.docs || []
    } catch (err: any) {
      console.error(
        '[invitations-purge] Query orphan media via SQL gagal, memakai fallback:',
        err?.code || err?.message || 'unknown error'
      )
    }
  }

  const mediaRes = await payload.find({
    collection: 'media',
    where: { invitation: { exists: true } },
    limit,
    depth: 0,
    overrideAccess: true,
  })
  const mediaDocs: any[] = mediaRes?.docs || []
  if (mediaDocs.length === 0) return []

  const invitationIds = Array.from(
    new Set(
      mediaDocs
        .map((m) => extractRelationId(m?.invitation))
        .filter((id): id is string | number => id !== null)
    )
  )
  const existingIds = new Set<string>()
  if (invitationIds.length > 0) {
    const invRes = await payload.find({
      collection: INVITATION_COLLECTION_SLUG,
      where: { id: { in: invitationIds } },
      limit: invitationIds.length,
      depth: 0,
      overrideAccess: true,
    })
    for (const doc of invRes?.docs || []) existingIds.add(String(doc.id))
  }
  return mediaDocs.filter((m) => {
    const id = extractRelationId(m?.invitation)
    return id !== null && !existingIds.has(String(id))
  })
}

function logPurgeSummary(summary: PurgeExpiredSummary): void {
  console.log(
    '[invitations-purge] ' +
      [
        `dry_run=${summary.dryRun}`,
        `busy=${summary.busy}`,
        `draft_due=${summary.draftDue}`,
        `draft_purged=${summary.draftsPurged}`,
        `published_due=${summary.publishedDue}`,
        `published_purged=${summary.publishedPurged}`,
        `orphan_media_due=${summary.orphanMediaDue}`,
        `orphan_media_deleted=${summary.orphanMediaDeleted}`,
        `audit_due=${summary.auditDue}`,
        `audit_deleted=${summary.auditDeleted}`,
        `failures=${summary.failures.length}`,
      ].join(' ')
  )
}

/**
 * Jalankan pembersihan terjadwal. Idempoten, ber-lock, berlog ringkas tanpa PII.
 * `dryRun: true` hanya menghitung jumlah tanpa operasi destruktif.
 */
export async function purgeExpired(options: PurgeExpiredOptions): Promise<PurgeExpiredSummary> {
  const { payload } = options
  if (!payload) throw new Error('Payload tidak tersedia untuk purge.')

  const now = options.now instanceof Date ? options.now : new Date()
  const dryRun = options.dryRun === true
  const summary = emptySummary(dryRun, false, false)

  const lock = options.lock === undefined ? createPostgresPurgeLock(payload) : options.lock
  let acquired = true
  if (lock) {
    try {
      acquired = await lock.acquire()
    } catch {
      acquired = true
    }
    if (!acquired) {
      summary.busy = true
      logPurgeSummary(summary)
      return summary
    }
    summary.locked = true
  }

  try {
    // --- Hitung due ---
    try {
      summary.draftDue = Number(
        (await payload.count({
          collection: INVITATION_COLLECTION_SLUG,
          where: buildDraftPurgeWhere(now),
          overrideAccess: true,
        }))?.totalDocs || 0
      )
    } catch (err: any) {
      summary.failures.push({ type: 'draft', message: errorMessage(err) })
    }
    try {
      summary.publishedDue = Number(
        (await payload.count({
          collection: INVITATION_COLLECTION_SLUG,
          where: buildPublishedPurgeWhere(now),
          overrideAccess: true,
        }))?.totalDocs || 0
      )
    } catch (err: any) {
      summary.failures.push({ type: 'published', message: errorMessage(err) })
    }
    try {
      summary.auditDue = Number(
        (await payload.count({
          collection: INVITATION_AUDIT_LOGS_COLLECTION,
          where: buildAuditPurgeWhere(now),
          overrideAccess: true,
        }))?.totalDocs || 0
      )
    } catch (err: any) {
      summary.failures.push({ type: 'audit', message: errorMessage(err) })
    }

    let orphanMedia: any[] = []
    try {
      orphanMedia = await findOrphanMedia(payload)
      summary.orphanMediaDue = orphanMedia.length
    } catch (err: any) {
      summary.failures.push({ type: 'orphan_media', message: errorMessage(err) })
    }

    if (dryRun) {
      logPurgeSummary(summary)
      return summary
    }

    // --- Draft due ---
    if (summary.draftDue > 0) {
      let drafts: any[] = []
      try {
        drafts = await fetchAllPages(
          payload,
          INVITATION_COLLECTION_SLUG,
          buildDraftPurgeWhere(now),
          PURGE_PAGE_LIMIT
        )
      } catch (err: any) {
        summary.failures.push({ type: 'draft', message: errorMessage(err) })
      }
      for (const doc of drafts) {
        try {
          await purgeInvitation({
            payload,
            invitation: doc,
            reason: 'expired',
            actor: { type: 'system', id: null },
            action: 'purge',
            auditSource: 'cron_purge',
            env: options.env,
            fetchImpl: options.fetchImpl,
            mediaDir: options.mediaDir,
          })
          summary.draftsPurged += 1
        } catch (err: any) {
          summary.failures.push({ type: 'draft', id: doc?.id ?? null, message: errorMessage(err) })
        }
      }
    }

    // --- Published due ---
    if (summary.publishedDue > 0) {
      let published: any[] = []
      try {
        published = await fetchAllPages(
          payload,
          INVITATION_COLLECTION_SLUG,
          buildPublishedPurgeWhere(now),
          PURGE_PAGE_LIMIT
        )
      } catch (err: any) {
        summary.failures.push({ type: 'published', message: errorMessage(err) })
      }
      for (const doc of published) {
        try {
          await purgeInvitation({
            payload,
            invitation: doc,
            reason: 'expired',
            actor: { type: 'system', id: null },
            action: 'purge',
            auditSource: 'cron_purge',
            env: options.env,
            fetchImpl: options.fetchImpl,
            mediaDir: options.mediaDir,
          })
          summary.publishedPurged += 1
        } catch (err: any) {
          summary.failures.push({ type: 'published', id: doc?.id ?? null, message: errorMessage(err) })
        }
      }
    }

    // --- Orphan media ---
    for (const media of orphanMedia) {
      try {
        await deleteInvitationMedia({
          payload,
          media,
          env: options.env,
          fetchImpl: options.fetchImpl,
          mediaDir: options.mediaDir,
        })
        summary.orphanMediaDeleted += 1
      } catch (err: any) {
        summary.failures.push({
          type: 'orphan_media',
          id: media?.id ?? null,
          message: errorMessage(err),
        })
      }
    }

    // --- Audit logs > 90 hari ---
    if (summary.auditDue > 0) {
      let auditDocs: any[] = []
      try {
        auditDocs = await fetchAllPages(
          payload,
          INVITATION_AUDIT_LOGS_COLLECTION,
          buildAuditPurgeWhere(now),
          AUDIT_DELETE_LIMIT
        )
      } catch (err: any) {
        summary.failures.push({ type: 'audit', message: errorMessage(err) })
      }
      for (const doc of auditDocs) {
        try {
          await payload.delete({
            collection: INVITATION_AUDIT_LOGS_COLLECTION,
            id: doc.id,
            overrideAccess: true,
          })
          summary.auditDeleted += 1
        } catch (err: any) {
          const status = Number(err?.status)
          if (status === 404) continue
          summary.failures.push({ type: 'audit', id: doc?.id ?? null, message: errorMessage(err) })
        }
      }
    }

    logPurgeSummary(summary)
    return summary
  } finally {
    if (lock && acquired) {
      try {
        await lock.release()
      } catch {
        // abaikan
      }
    }
  }
}
