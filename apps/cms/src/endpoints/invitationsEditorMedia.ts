import type { Endpoint } from 'payload'
import {
  INVITATION_COLLECTION_SLUG,
  MAX_INVITATION_PHOTOS,
} from '../lib/invitations/constants'
import { invitationJson, readJsonBody } from '../lib/invitations/http'
import { verifyProxyKey } from './invitationsInternal'
import { buildEditorSession, findInvitationByToken } from '../lib/invitations/editor'
import { sanitizeText } from '../lib/invitations/validators'
import { serializePhoto } from '../lib/invitations/session'
import { writeInvitationAudit } from '../lib/invitations/audit'
import { purgeInvitationCache } from '../lib/invitations/cache'
import {
  MediaInputError,
  decodeBase64ImagePayload,
  deleteInvitationMedia,
  extractPhotoIds,
  mediaBelongsToInvitation,
  mediaHasNoInvitation,
  processInvitationImage,
  randomMediaFilename,
  withMediaAdvisoryLock,
} from '../lib/invitations/media'

const SAFE_ROUTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function readSafeRouteId(req: any): string | null {
  const raw = req?.routeParams?.id
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const value = String(raw).trim()
  return SAFE_ROUTE_ID_RE.test(value) ? value : null
}

/**
 * Boleh dikelola editor undangan ini bila:
 * - `media.invitation` = undangan ini, ATAU
 * - `media.invitation` masih kosong (media pustaka/admin legacy) tetapi id-nya
 *   tercantum di `invitation.photos`.
 * Media yang terhubung ke undangan lain tetap ditolak (anti-IDOR).
 */
function canManageInvitationMedia(media: any, invitation: any): boolean {
  if (!media) return false
  if (!mediaHasNoInvitation(media)) {
    return mediaBelongsToInvitation(media, invitation.id)
  }
  return extractPhotoIds(invitation.photos).some(
    (id) => String(id) === String(media.id)
  )
}

/**
 * Endpoint media editor undangan (Fase 3):
 * - POST   /api/invitations/editor/media        upload 1 foto (JSON base64)
 * - DELETE /api/invitations/editor/media/:id    hapus foto + semua varian + cache
 * - PATCH  /api/invitations/editor/photos       atur urutan foto (maks 6)
 *
 * Semua endpoint: header `X-Kala-Proxy-Key` + `Authorization: Bearer <token>`.
 * Identitas undangan selalu berasal dari hash token; tidak pernah dari id klien.
 * Local API Payload dipanggil dengan `overrideAccess: true` SETELAH otorisasi token.
 * Batas foto (MAX_INVITATION_PHOTOS = 6) dicek sebelum & sesudah lock (advisory lock per undangan).
 */
export const invitationsEditorMediaEndpoints: Endpoint[] = [
  {
    path: '/invitations/editor/media',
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

        // Cek cepat batas foto sebelum decode/pemrosesan gambar.
        if (extractPhotoIds(invitation.photos).length >= MAX_INVITATION_PHOTOS) {
          return invitationJson(
            { error: `Maksimal ${MAX_INVITATION_PHOTOS} foto per undangan.` },
            409
          )
        }

        const body = await readJsonBody(req)
        const decoded = decodeBase64ImagePayload(body)
        const processed = await processInvitationImage(decoded.buffer)

        return await withMediaAdvisoryLock(payload, invitation.id, async () => {
          // Cek ulang di dalam critical section (mencegah upload paralel melebihi batas).
          let fresh = invitation
          try {
            const latest = await payload.findByID({
              collection: INVITATION_COLLECTION_SLUG,
              id: invitation.id,
              depth: 1,
              overrideAccess: true,
            })
            if (latest) fresh = latest
          } catch {
            // pakai doc dari lookup token bila findByID gagal sementara
          }

          const existingIds = extractPhotoIds(fresh.photos)
          if (existingIds.length >= MAX_INVITATION_PHOTOS) {
            return invitationJson(
              { error: `Maksimal ${MAX_INVITATION_PHOTOS} foto per undangan.` },
              409
            )
          }

          const rawAlt = sanitizeText((body as any)?.alt)
          const alt = (
            rawAlt.length >= 3 ? rawAlt : `Foto undangan ${existingIds.length + 1}`
          ).slice(0, 120)
          const filename = randomMediaFilename('.webp')

          let created: any
          try {
            created = await payload.create({
              collection: 'media',
              data: {
                alt,
                invitation: invitation.id,
                folder: 'general',
              },
              file: {
                data: processed.buffer,
                mimetype: 'image/webp',
                name: filename,
                size: processed.byteLength,
              },
              overrideAccess: true,
            })
          } catch (err: any) {
            console.error(
              '[invitations] Gagal menyimpan media undangan:',
              err?.message || 'unknown error'
            )
            return invitationJson(
              { error: 'Gagal menyimpan foto. Silakan coba lagi.' },
              500
            )
          }

          if (!created?.id) {
            return invitationJson(
              { error: 'Gagal menyimpan foto. Silakan coba lagi.' },
              500
            )
          }

          let rolledBack = false
          const rollback = async () => {
            if (rolledBack) return
            rolledBack = true
            try {
              await deleteInvitationMedia({ payload, media: created })
            } catch {
              try {
                await payload.delete({
                  collection: 'media',
                  id: created.id,
                  overrideAccess: true,
                })
              } catch {
                // best-effort; orphan media dibersihkan job purge berikutnya
              }
            }
          }

          const hasVariants =
            Boolean(created?.sizes?.thumbnail?.filename) &&
            Boolean(created?.sizes?.hero?.filename)
          if (!hasVariants) {
            await rollback()
            console.error(
              '[invitations] Varian media undangan tidak lengkap (thumbnail/hero).'
            )
            return invitationJson(
              { error: 'Gagal memproses foto. Silakan coba lagi.' },
              500
            )
          }

          let updatedDoc: any
          try {
            updatedDoc = await payload.update({
              collection: INVITATION_COLLECTION_SLUG,
              id: invitation.id,
              data: { photos: [...existingIds, created.id] },
              depth: 1,
              overrideAccess: true,
              req,
              context: {
                ...((req as any)?.context || {}),
                invitationActor: { type: 'customer', id: null },
                invitationAuditSource: 'editor_media_upload',
              },
            })
          } catch (err: any) {
            await rollback()
            const status =
              typeof err?.status === 'number' && err.status >= 400 && err.status < 500
                ? err.status
                : 500
            if (status < 500) {
              return invitationJson(
                { error: err?.message || 'Foto tidak dapat ditambahkan ke undangan.' },
                status
              )
            }
            console.error(
              '[invitations] Gagal menautkan foto ke undangan:',
              err?.message || 'unknown error'
            )
            return invitationJson(
              { error: 'Gagal menyimpan foto. Silakan coba lagi.' },
              500
            )
          }

          const newCount =
            extractPhotoIds(updatedDoc?.photos).length || existingIds.length + 1
          await writeInvitationAudit(payload, {
            invitationId: invitation.id,
            invitationSlug: invitation.customerSlug || null,
            actor: { type: 'customer', id: null },
            action: 'media_added',
            meta: { photos_count: newCount, source: 'editor_media_upload' },
          })

          if (updatedDoc?.status === 'published' && updatedDoc?.customerSlug) {
            await purgeInvitationCache(updatedDoc.customerSlug)
          }

          return invitationJson(
            {
              status: 'ok',
              media: serializePhoto(created, true),
              invitation: await buildEditorSession(payload, updatedDoc),
            },
            201
          )
        })
      } catch (err: any) {
        if (err instanceof MediaInputError) {
          return invitationJson({ error: err.message }, err.status)
        }
        const status = typeof err?.status === 'number' ? err.status : 500
        if (status >= 400 && status < 500) {
          return invitationJson(
            { error: err?.message || 'Foto tidak dapat diproses.' },
            status
          )
        }
        console.error(
          '[invitations] Gagal mengunggah foto undangan:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan pada layanan undangan.' },
          500
        )
      }
    },
  },
  {
    path: '/invitations/editor/media/:id',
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

        const mediaId = readSafeRouteId(req)
        if (!mediaId) {
          return invitationJson({ error: 'Foto tidak ditemukan.' }, 404)
        }

        let media: any = null
        try {
          media = await payload.findByID({
            collection: 'media',
            id: mediaId,
            depth: 0,
            overrideAccess: true,
          })
        } catch {
          media = null
        }

        // IDOR: media milik undangan lain / bukan milik undangan token ini -> 404 generik.
        if (!media || !canManageInvitationMedia(media, invitation)) {
          return invitationJson({ error: 'Foto tidak ditemukan.' }, 404)
        }

        return await withMediaAdvisoryLock(payload, invitation.id, async () => {
          let fresh = invitation
          try {
            const latest = await payload.findByID({
              collection: INVITATION_COLLECTION_SLUG,
              id: invitation.id,
              depth: 1,
              overrideAccess: true,
            })
            if (latest) fresh = latest
          } catch {
            // pakai doc lookup
          }

          const existingIds = extractPhotoIds(fresh.photos)
          const remaining = existingIds.filter(
            (id) => String(id) !== String(media.id)
          )

          let updatedDoc: any = fresh
          if (remaining.length !== existingIds.length) {
            try {
              updatedDoc = await payload.update({
                collection: INVITATION_COLLECTION_SLUG,
                id: invitation.id,
                data: { photos: remaining },
                depth: 1,
                overrideAccess: true,
                req,
                context: {
                  ...((req as any)?.context || {}),
                  invitationActor: { type: 'customer', id: null },
                  invitationAuditSource: 'editor_media_delete',
                },
              })
            } catch (err: any) {
              const status =
                typeof err?.status === 'number' && err.status >= 400 && err.status < 500
                  ? err.status
                  : 500
              if (status < 500) {
                return invitationJson(
                  { error: err?.message || 'Foto tidak dapat dihapus.' },
                  status
                )
              }
              console.error(
                '[invitations] Gagal melepas foto dari undangan:',
                err?.message || 'unknown error'
              )
              return invitationJson(
                { error: 'Gagal menghapus foto. Silakan coba lagi.' },
                500
              )
            }
          }

          let deleteResult: Awaited<ReturnType<typeof deleteInvitationMedia>>
          try {
            deleteResult = await deleteInvitationMedia({ payload, media })
          } catch (err: any) {
            console.error(
              '[invitations] Gagal menghapus media undangan:',
              err?.message || 'unknown error'
            )
            return invitationJson(
              { error: 'Gagal menghapus foto. Silakan coba lagi.' },
              500
            )
          }

          if (deleteResult.filesFailed > 0) {
            console.error(
              '[invitations] Sebagian file media sisa gagal dihapus; akan dibersihkan job berikutnya.'
            )
          }
          if (!deleteResult.cachePurge.ok && !deleteResult.cachePurge.skipped) {
            console.error(
              '[invitations] Purge cache media gagal; TTL/CDN fallback berlaku.'
            )
          }

          await writeInvitationAudit(payload, {
            invitationId: invitation.id,
            invitationSlug: invitation.customerSlug || null,
            actor: { type: 'customer', id: null },
            action: 'media_deleted',
            meta: {
              media_deleted: 1,
              photos_count: remaining.length,
              source: 'editor_media_delete',
            },
          })

          if (updatedDoc?.status === 'published' && updatedDoc?.customerSlug) {
            await purgeInvitationCache(updatedDoc.customerSlug)
          }

          return invitationJson(
            { status: 'ok', invitation: await buildEditorSession(payload, updatedDoc) },
            200
          )
        })
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : 500
        if (status >= 400 && status < 500) {
          return invitationJson(
            { error: err?.message || 'Foto tidak dapat dihapus.' },
            status
          )
        }
        console.error(
          '[invitations] Gagal menghapus foto undangan:',
          err?.message || 'unknown error'
        )
        return invitationJson(
          { error: 'Terjadi kesalahan pada layanan undangan.' },
          500
        )
      }
    },
  },
  {
    path: '/invitations/editor/photos',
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
        const rawIds = (body as any)?.photo_ids
        if (!Array.isArray(rawIds)) {
          return invitationJson({ error: 'Daftar foto tidak valid.' }, 400)
        }
        if (rawIds.length > MAX_INVITATION_PHOTOS) {
          return invitationJson(
            { error: `Maksimal ${MAX_INVITATION_PHOTOS} foto per undangan.` },
            400
          )
        }

        const ids: Array<string | number> = []
        const seen = new Set<string>()
        for (const raw of rawIds) {
          if (typeof raw !== 'string' && typeof raw !== 'number') {
            return invitationJson({ error: 'Daftar foto tidak valid.' }, 400)
          }
          const value = typeof raw === 'string' ? raw.trim() : raw
          if (typeof value === 'string' && !SAFE_ROUTE_ID_RE.test(value)) {
            return invitationJson({ error: 'Daftar foto tidak valid.' }, 400)
          }
          const key = String(value)
          if (seen.has(key)) {
            return invitationJson(
              { error: 'Daftar foto tidak boleh berisi duplikat.' },
              400
            )
          }
          seen.add(key)
          ids.push(value)
        }

        // Semua foto harus milik undangan dari token (cegah IDOR).
        for (const id of ids) {
          let media: any = null
          try {
            media = await payload.findByID({
              collection: 'media',
              id,
              depth: 0,
              overrideAccess: true,
            })
          } catch {
            media = null
          }
          if (!media || !canManageInvitationMedia(media, invitation)) {
            return invitationJson({ error: 'Foto tidak ditemukan.' }, 404)
          }
        }

        return await withMediaAdvisoryLock(payload, invitation.id, async () => {
          let fresh = invitation
          try {
            const latest = await payload.findByID({
              collection: INVITATION_COLLECTION_SLUG,
              id: invitation.id,
              depth: 1,
              overrideAccess: true,
            })
            if (latest) fresh = latest
          } catch {
            // pakai doc lookup
          }

          const existingIds = extractPhotoIds(fresh.photos)
          const existingSet = existingIds.map((id) => String(id)).sort()
          const nextSet = ids.map((id) => String(id)).sort()
          const sameSet =
            existingSet.length === nextSet.length &&
            existingSet.every((value, index) => value === nextSet[index])
          if (!sameSet) {
            return invitationJson(
              {
                error:
                  'Daftar foto harus memuat semua foto undangan saat ini (gunakan hapus untuk mengurangi foto).',
              },
              400
            )
          }

          let updatedDoc: any
          try {
            updatedDoc = await payload.update({
              collection: INVITATION_COLLECTION_SLUG,
              id: invitation.id,
              data: { photos: ids },
              depth: 1,
              overrideAccess: true,
              req,
              context: {
                ...((req as any)?.context || {}),
                invitationActor: { type: 'customer', id: null },
                invitationAuditSource: 'editor_photos_patch',
              },
            })
          } catch (err: any) {
            const status =
              typeof err?.status === 'number' && err.status >= 400 && err.status < 500
                ? err.status
                : 500
            if (status < 500) {
              return invitationJson(
                { error: err?.message || 'Urutan foto tidak dapat disimpan.' },
                status
              )
            }
            console.error(
              '[invitations] Gagal menyimpan urutan foto:',
              err?.message || 'unknown error'
            )
            return invitationJson(
              { error: 'Gagal menyimpan urutan foto. Silakan coba lagi.' },
              500
            )
          }

          await writeInvitationAudit(payload, {
            invitationId: invitation.id,
            invitationSlug: invitation.customerSlug || null,
            actor: { type: 'customer', id: null },
            action: 'photos_reordered',
            meta: { photos_count: ids.length, source: 'editor_photos_patch' },
          })

          if (updatedDoc?.status === 'published' && updatedDoc?.customerSlug) {
            await purgeInvitationCache(updatedDoc.customerSlug)
          }

          return invitationJson(
            { status: 'ok', invitation: await buildEditorSession(payload, updatedDoc) },
            200
          )
        })
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : 500
        if (status >= 400 && status < 500) {
          return invitationJson(
            { error: err?.message || 'Urutan foto tidak dapat disimpan.' },
            status
          )
        }
        console.error(
          '[invitations] Gagal mengatur urutan foto undangan:',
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

export default invitationsEditorMediaEndpoints
