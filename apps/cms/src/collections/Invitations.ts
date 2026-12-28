import { APIError, type CollectionConfig } from 'payload'
import { canManageInvitations, isInvitationManager } from '../access/roles'
import {
  DEFAULT_TEMPLATE_ID,
  INVITATION_COLLECTION_SLUG,
  INVITATION_STATUSES,
  INVITATION_TOMBSTONES_COLLECTION,
  MAX_INVITATION_PHOTOS,
  TEMPLATE_IDS,
  TEMPLATE_OPTIONS,
  type InvitationStatus,
  type TombstoneReason,
} from '../lib/invitations/constants'
import {
  computeDraftExpiresAt,
  isValidDateOnly,
} from '../lib/invitations/wib'
import { validateSlug } from '../lib/invitations/slug'
import {
  isEditTokenHashFormat,
} from '../lib/invitations/token'
import {
  sanitizeText,
  validateCelebratedName,
  validateClosingText,
  validateCustomerName,
  validateEventDateField,
  validateEventTime,
  validateEventTitle,
  validateGreetingText,
  validateLocationName,
  validateMapsUrl,
  validateOpeningText,
  validateTagline,
  validateQuoteText,
  validateQuoteSource,
  validateDressCode,
  normalizeEventTime,
  isValidEventTime,
} from '../lib/invitations/validators'
import {
  assertSlugMutable,
  assertStatusChangeAllowed,
  deriveInvitationSchedule,
  resolveTemplateId,
} from '../lib/invitations/rules'
import {
  resolveInvitationActor,
  writeInvitationAudit,
} from '../lib/invitations/audit'
import {
  deleteInvitationMedia,
  extractMediaInvitationId,
  extractPhotoIds,
  findInvitationMediaDocs,
} from '../lib/invitations/media'
import { invitationsAdminEndpoints } from '../endpoints/invitationsAdmin'
import { invitationsInternalEndpoints } from '../endpoints/invitationsInternal'
import { invitationsEditorMediaEndpoints } from '../endpoints/invitationsEditorMedia'
import { invitationsRsvpEndpoints } from '../endpoints/invitationsRsvp'
import { invitationsCronEndpoints } from '../endpoints/invitationsCron'
import { invitationsCounterEndpoints } from '../endpoints/invitationsCounter'

/**
 * Endpoint undangan dipasang di level koleksi `invitations` (URL tetap
 * `/api/invitations/...`). Payload mencocokkan segmen pertama URL dengan slug
 * koleksi lebih dulu; endpoint root yang diawali `/invitations/...` akan
 * tertutup oleh koleksi `invitations` (404). Path asli di definisi endpoint
 * diawali `/invitations`, jadi prefix itu dilepas di sini agar cocok dengan
 * routing endpoint koleksi (`/api/<slug>/<path>`).
 */
const invitationEndpoints = [
  ...invitationsAdminEndpoints,
  ...invitationsInternalEndpoints,
  ...invitationsEditorMediaEndpoints,
  ...invitationsRsvpEndpoints,
  ...invitationsCounterEndpoints,
  ...invitationsCronEndpoints,
].map((endpoint) => ({
  ...endpoint,
  path: endpoint.path.replace(/^\/invitations/, '') || '/',
}))

const SYSTEM_FIELD_ACCESS = {
  create: () => false,
  update: () => false,
}

/**
 * Koleksi `invitations` — Undangan Digital Kala (Fase 1).
 *
 * Catatan desain:
 * - Nama field di Payload camelCase; kolom Postgres otomatis snake_case
 *   (`customer_slug`, `edit_token_hash`, `event_date`, `purge_at`, dst).
 * - `event_date` disimpan sebagai teks `YYYY-MM-DD` (tanpa jam/timezone) agar
 *   logika WIB deterministik.
 * - `edit_token_hash` hidden & field-level access read/update/create = false;
 *   Local API sistem memakai overrideAccess: true.
 * - Create standar Payload tanpa token ditolak hook (harus lewat panel/endpoint
 *   "Buat undangan") sehingga tidak ada undangan tanpa hash.
 */
export const Invitations: CollectionConfig = {
  slug: INVITATION_COLLECTION_SLUG,
  labels: {
    singular: 'Undangan',
    plural: 'Undangan Digital',
  },
  endpoints: invitationEndpoints,
  defaultSort: '-updatedAt',
  admin: {
    group: 'Undangan',
    useAsTitle: 'customerName',
    defaultColumns: [
      'customerName',
      'customerSlug',
      'status',
      'eventTitle',
      'eventDate',
      'purgeAt',
      'draftExpiresAt',
      'updatedAt',
    ],
    hidden: ({ user }) => !isInvitationManager(user),
    components: {
      beforeList: ['/components/admin/InvitationsAdminPanel#InvitationsAdminPanel'],
    },
    description:
      'Undangan Digital Kala. Buat undangan melalui panel "Buat undangan" di atas daftar agar link edit dibuat otomatis dan hanya tampil sekali.',
  },
  access: {
    read: canManageInvitations,
    create: canManageInvitations,
    update: canManageInvitations,
    delete: canManageInvitations,
  },
  hooks: {
    beforeValidate: [
      async ({ data, originalDoc, req, operation }) => {
        if (!data) return data

        const payload = req?.payload as any

        // 1. Sanitasi & trim field teks (tanpa HTML).
        const textFields: Array<keyof typeof data> = [
          'customerName',
          'eventTitle',
          'celebratedName',
          'locationName',
          'openingText',
          'greetingText',
          'closingText',
          'tagline',
          'quoteText',
          'quoteSource',
          'dressCode',
        ]
        for (const key of textFields) {
          if ((data as any)[key] !== undefined) {
            ;(data as any)[key] = sanitizeText((data as any)[key])
          }
        }

        if ((data as any).mapsUrl !== undefined) {
          ;(data as any).mapsUrl = sanitizeText((data as any).mapsUrl)
        }
        if ((data as any).eventDate !== undefined && typeof (data as any).eventDate === 'string') {
          ;(data as any).eventDate = (data as any).eventDate.trim()
        }
        if ((data as any).eventTime !== undefined) {
          const rawTime = (data as any).eventTime
          if (rawTime === null || rawTime === undefined || String(rawTime).trim() === '') {
            ;(data as any).eventTime = null
          } else if (isValidEventTime(rawTime)) {
            ;(data as any).eventTime = normalizeEventTime(rawTime)
          }
        }
        if ((data as any).customerSlug !== undefined && typeof (data as any).customerSlug === 'string') {
          ;(data as any).customerSlug = (data as any).customerSlug.trim()
        }

        // 2. Validasi slug (format, reserved, unik aktif + tombstone).
        const slugInput =
          (data as any).customerSlug !== undefined
            ? (data as any).customerSlug
            : (originalDoc as any)?.customerSlug

        if (operation === 'create' || (data as any).customerSlug !== undefined) {
          const slugValidation = validateSlug(slugInput)
          if (slugValidation !== true) {
            throw new APIError(slugValidation, 400)
          }
          const slug = String(slugInput)
          const slugChanged =
            operation === 'create' || !originalDoc || slug !== (originalDoc as any).customerSlug

          if (slugChanged && payload && typeof payload.find === 'function') {
            const excludeId = (originalDoc as any)?.id
            const where: any = excludeId
              ? {
                  and: [
                    { customerSlug: { equals: slug } },
                    { id: { not_equals: excludeId } },
                  ],
                }
              : { customerSlug: { equals: slug } }

            const existing = await payload.find({
              collection: INVITATION_COLLECTION_SLUG,
              where,
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            if (existing?.docs?.length) {
              throw new APIError(
                `Slug "${slug}" sudah dipakai oleh undangan lain. Satu slug hanya untuk satu undangan.`,
                400
              )
            }

            const tombstone = await payload.find({
              collection: INVITATION_TOMBSTONES_COLLECTION,
              where: { customerSlug: { equals: slug } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            if (tombstone?.docs?.length) {
              throw new APIError(
                `Slug "${slug}" sudah dikunci karena pernah dipakai undangan yang sudah berakhir.`,
                400
              )
            }
          }
        }

        // 3. Template default.
        if (!(data as any).templateId) {
          ;(data as any).templateId =
            (originalDoc as any)?.templateId || DEFAULT_TEMPLATE_ID
        }
        if (
          (data as any).templateId !== undefined &&
          !TEMPLATE_IDS.includes((data as any).templateId)
        ) {
          throw new APIError('Template undangan tidak dikenal.', 400)
        }

        // 4. Batas jumlah foto (0–6).
        if ((data as any).photos !== undefined && (data as any).photos !== null) {
          if (!Array.isArray((data as any).photos)) {
            throw new APIError('Field foto harus berupa daftar.', 400)
          }
          if ((data as any).photos.length > MAX_INVITATION_PHOTOS) {
            throw new APIError(
              `Maksimal ${MAX_INVITATION_PHOTOS} foto per undangan.`,
              400
            )
          }
        }

        // 5. draft_expires_at saat draft (juga dipastikan ulang di beforeChange).
        const statusForDraft =
          (data as any).status !== undefined
            ? (data as any).status
            : (originalDoc as any)?.status || 'draft'
        if (statusForDraft === 'draft') {
          ;(data as any).draftExpiresAt = computeDraftExpiresAt().toISOString()
        }

        return data
      },
    ],
    beforeChange: [
      async ({ data, originalDoc, req, operation }) => {
        if (!data) return data
        const payload = req?.payload as any
        const context = req?.context || {}
        const contextSettings =
          (context as any).invitationsAllowStatusChange === true ||
          (context as any).invitationsSystemAction === true

        // 1. Slug immutable setelah publish.
        const nextSlug =
          (data as any).customerSlug !== undefined
            ? (data as any).customerSlug
            : (originalDoc as any)?.customerSlug
        if (originalDoc) {
          assertSlugMutable(originalDoc as any, nextSlug)
        }

        // 2. Status hanya berubah lewat alur publish/purge (system context).
        const originalStatus = (originalDoc as any)?.status as InvitationStatus | undefined
        let requestedStatus: string
        if (operation === 'create') {
          requestedStatus =
            (data as any).status !== undefined
              ? (data as any).status
              : 'draft'
          if (requestedStatus !== 'draft' && !contextSettings) {
            throw new APIError(
              'Undangan baru harus berstatus draft. Publikasikan melalui alur publish.',
              400
            )
          }
          if (!contextSettings) requestedStatus = 'draft'
        } else {
          requestedStatus =
            (data as any).status !== undefined
              ? (data as any).status
              : originalStatus || 'draft'
          assertStatusChangeAllowed(originalStatus, requestedStatus, contextSettings)
        }
        if (!INVITATION_STATUSES.includes(requestedStatus as InvitationStatus)) {
          throw new APIError('Status undangan tidak dikenal.', 400)
        }
        const finalStatus = requestedStatus as InvitationStatus

        // 3. Token hash: wajib ada saat create (dibuat endpoint/panel "Buat undangan").
        const tokenHash =
          (data as any).editTokenHash !== undefined
            ? (data as any).editTokenHash
            : (originalDoc as any)?.editTokenHash
        if (operation === 'create') {
          if (!isEditTokenHashFormat(tokenHash)) {
            throw new APIError(
              'Undangan harus dibuat melalui tombol "Buat undangan" agar link edit dibuat otomatis. Create standar tanpa token tidak diizinkan.',
              400
            )
          }
        } else if (
          (data as any).editTokenHash !== undefined &&
          !isEditTokenHashFormat((data as any).editTokenHash)
        ) {
          throw new APIError('Hash token edit tidak valid.', 400)
        }

        // 4. Template default.
        if (!(data as any).templateId) {
          ;(data as any).templateId = resolveTemplateId((originalDoc as any)?.templateId)
        }

        // 4b. Kepemilikan foto: tolak media milik undangan lain / tidak ada.
        //     Media tanpa pemilik (dari pustaka) diambil kepemilikannya di afterChange.
        if (
          Array.isArray((data as any).photos) &&
          (data as any).photos.length > 0 &&
          payload &&
          typeof payload.find === 'function'
        ) {
          const photoIds = extractPhotoIds((data as any).photos)
          if (photoIds.length > 0) {
            const currentId: string | number | null =
              operation === 'create'
                ? null
                : (originalDoc as any)?.id ?? (data as any).id ?? null
            const mediaRes = await payload.find({
              collection: 'media',
              where: { id: { in: photoIds } },
              limit: photoIds.length,
              depth: 0,
              overrideAccess: true,
            })
            const byId = new Map<string, any>()
            for (const media of mediaRes?.docs || []) {
              if (media && media.id !== undefined && media.id !== null) {
                byId.set(String(media.id), media)
              }
            }
            for (const photoId of photoIds) {
              const media = byId.get(String(photoId))
              if (!media) {
                throw new APIError('Foto yang dipilih tidak ditemukan.', 400)
              }
              const owner = extractMediaInvitationId(media)
              if (owner !== null && (currentId === null || String(owner) !== String(currentId))) {
                throw new APIError(
                  'Foto yang dipilih sudah dipakai oleh undangan lain. Pilih foto lain.',
                  400
                )
              }
            }
          }
        }

        // 5. Turunkan purge_at / draft_expires_at / published_at.
        const finalEventDate =
          (data as any).eventDate !== undefined
            ? (data as any).eventDate
            : (originalDoc as any)?.eventDate
        if (finalStatus === 'published' && !isValidDateOnly(finalEventDate)) {
          throw new APIError(
            'Tanggal acara wajib diisi dengan format YYYY-MM-DD untuk undangan yang dipublikasikan.',
            400
          )
        }
        const schedule = deriveInvitationSchedule({
          status: finalStatus,
          eventDate: finalEventDate,
          original: originalDoc as any,
        })
        ;(data as any).status = schedule.status
        ;(data as any).purgeAt = schedule.purgeAt
        ;(data as any).draftExpiresAt = schedule.draftExpiresAt
        ;(data as any).publishedAt = schedule.publishedAt

        // 6. createdBy saat create (jika pemanggil tidak menyertakan).
        if (operation === 'create' && !(data as any).createdBy && req?.user?.id) {
          ;(data as any).createdBy = req.user.id
        }

        return data
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        const payload = (req as any)?.payload
        const docAny = doc as any
        const prevAny = previousDoc as any

        // Ambil kepemilikan media pustaka (media.invitation kosong) yang ditautkan
        // lewat invitation.photos ke undangan ini (termasuk saat create).
        if (payload && typeof payload.find === 'function' && typeof payload.update === 'function') {
          const nextPhotoIds = extractPhotoIds(docAny.photos)
          const prevPhotoIds = extractPhotoIds(prevAny?.photos)
          const photosChanged =
            operation === 'create' ||
            nextPhotoIds.length !== prevPhotoIds.length ||
            nextPhotoIds.some((id, index) => String(id) !== String(prevPhotoIds[index]))
          if (photosChanged && nextPhotoIds.length > 0) {
            try {
              const mediaRes = await payload.find({
                collection: 'media',
                where: { id: { in: nextPhotoIds } },
                limit: nextPhotoIds.length,
                depth: 0,
                overrideAccess: true,
              })
              for (const media of mediaRes?.docs || []) {
                const owner = extractMediaInvitationId(media)
                if (owner === null && media?.id !== undefined && media?.id !== null) {
                  await payload.update({
                    collection: 'media',
                    id: media.id,
                    data: { invitation: docAny.id },
                    overrideAccess: true,
                  })
                }
              }
            } catch (err: any) {
              console.warn(
                '[invitations] Gagal mengambil kepemilikan media pustaka:',
                err?.message || 'unknown error'
              )
            }
          }
        }

        if ((req as any)?.context?.skipInvitationAudit) return doc
        const actor = resolveInvitationActor(req)

        if (operation === 'create') {
          await writeInvitationAudit(payload, {
            invitationId: docAny.id,
            invitationSlug: docAny.customerSlug,
            actor,
            action: 'create',
            meta: {
              status: docAny.status,
              source: (req as any)?.context?.invitationAuditSource || undefined,
            },
          })
          return doc
        }

        if (!prevAny) return doc

        if (docAny.editTokenHash && prevAny.editTokenHash && docAny.editTokenHash !== prevAny.editTokenHash) {
          await writeInvitationAudit(payload, {
            invitationId: docAny.id,
            invitationSlug: docAny.customerSlug,
            actor,
            action: 'regenerate_token',
            meta: {
              source: (req as any)?.context?.invitationAuditSource || undefined,
            },
          })
        }

        if (docAny.eventDate !== prevAny.eventDate) {
          await writeInvitationAudit(payload, {
            invitationId: docAny.id,
            invitationSlug: docAny.customerSlug,
            actor,
            action: 'date_changed',
            meta: {
              old_event_date: prevAny.eventDate ?? null,
              new_event_date: docAny.eventDate ?? null,
              was_published: prevAny.status === 'published',
              purge_at: docAny.purgeAt ?? null,
            },
          })
        }

        if (prevAny.status !== 'published' && docAny.status === 'published') {
          await writeInvitationAudit(payload, {
            invitationId: docAny.id,
            invitationSlug: docAny.customerSlug,
            actor,
            action: 'publish',
            meta: {
              status: 'published',
              purge_at: docAny.purgeAt ?? null,
              published_at: docAny.publishedAt ?? null,
              source: (req as any)?.context?.invitationAuditSource || undefined,
            },
          })
        }

        return doc
      },
    ],
    beforeDelete: [
      async ({ id, req, context }) => {
        // Fallback bila undangan dihapus lewat jalur standar (bukan purge service):
        // hapus media terkait + tulis tombstone untuk undangan yang pernah publish.
        if ((context as any)?.invitationsPurgeHandled) return
        const payload = (req as any)?.payload
        if (!payload) return

        const doc = await payload.findByID({
          collection: INVITATION_COLLECTION_SLUG,
          id,
          depth: 0,
          overrideAccess: true,
        })
        if (!doc) return

        let mediaDeleted = 0
        const mediaDocs = await findInvitationMediaDocs(payload, id, doc.photos)
        for (const media of mediaDocs) {
          await deleteInvitationMedia({ payload, media })
          mediaDeleted += 1
        }

        let tombstoneCreated = false
        const wasPublished = Boolean(doc.publishedAt) || doc.status === 'published'
        if (wasPublished && doc.customerSlug) {
          const existing = await payload.find({
            collection: INVITATION_TOMBSTONES_COLLECTION,
            where: { customerSlug: { equals: doc.customerSlug } },
            limit: 1,
            depth: 0,
            overrideAccess: true,
          })
          if (!existing?.docs?.length) {
            const reason: TombstoneReason =
              (context as any)?.purgeReason === 'expired' ? 'expired' : 'deleted_admin'
            await payload.create({
              collection: INVITATION_TOMBSTONES_COLLECTION,
              data: {
                customerSlug: doc.customerSlug,
                purgedAt: new Date().toISOString(),
                reason,
              },
              overrideAccess: true,
            })
            tombstoneCreated = true
          }
        }

        if (req && (req as any).context) {
          ;(req as any).context.invitationTombstoneCreated = tombstoneCreated
          ;(req as any).context.invitationMediaDeleted = mediaDeleted
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        if ((req as any)?.context?.skipInvitationAudit) return doc
        const payload = (req as any)?.payload
        const actor = resolveInvitationActor(req)
        const docAny = doc as any
        const ctx = (req as any)?.context || {}
        const reason: TombstoneReason =
          ctx.purgeReason === 'expired' ? 'expired' : 'deleted_admin'
        await writeInvitationAudit(payload, {
          invitationId: docAny.id,
          invitationSlug: docAny.customerSlug,
          actor,
          action: ctx.invitationDeleteAction || (reason === 'expired' ? 'purge' : 'delete'),
          meta: {
            reason,
            was_published: Boolean(docAny.publishedAt) || docAny.status === 'published',
            tombstone_created: Boolean(ctx.invitationTombstoneCreated),
            media_deleted: Number(ctx.invitationMediaDeleted || 0),
            source: ctx.invitationAuditSource || undefined,
          },
        })
        return doc
      },
    ],
  },
  fields: [
    {
      name: 'customerName',
      type: 'text',
      required: true,
      label: 'Nama Pelanggan',
      validate: validateCustomerName,
      admin: {
        description: 'Nama pelanggan pemilik undangan (mis. Bunda Ani). Tampil di admin, tidak otomatis tampil di halaman publik.',
        placeholder: 'Bunda Ani',
      },
    },
    {
      name: 'customerSlug',
      type: 'text',
      required: true,
      unique: true,
      label: 'Slug Pelanggan (URL)',
      validate: validateSlug,
      admin: {
        description:
          'Segmen URL publik: /undangan/<slug>. Huruf kecil, angka, tanda hubung; 3–40 karakter; tidak boleh kata/route terlarang. Tidak dapat diubah setelah undangan dipublikasikan.',
        placeholder: 'bunda-ani',
      },
    },
    {
      name: 'editTokenHash',
      type: 'text',
      hidden: true,
      label: 'Hash Token Edit',
      access: {
        read: () => false,
        create: () => false,
        update: () => false,
      },
      admin: {
        hidden: true,
        disableListColumn: true,
        disableListFilter: true,
        readOnly: true,
        description: 'Hash HMAC-SHA256 token edit. Tidak pernah ditampilkan lewat API.',
      },
    },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'draft',
      label: 'Status Undangan',
      options: [
        { label: 'Draft', value: 'draft' },
        { label: 'Published (Tayang)', value: 'published' },
      ],
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        description:
          'Status hanya diubah melalui alur publish/purge. Draft tidak tampil di halaman publik.',
      },
    },
    {
      name: 'templateId',
      type: 'select',
      required: true,
      defaultValue: DEFAULT_TEMPLATE_ID,
      label: 'Template Undangan',
      options: TEMPLATE_OPTIONS.map((option) => ({
        label: `${option.label} (${option.value})`,
        value: option.value,
      })),
      validate: (value: unknown) => {
        if (typeof value === 'string' && TEMPLATE_IDS.includes(value as any)) return true
        return 'Template undangan tidak dikenal.'
      },
      admin: {
        description:
          'Pelanggan juga dapat mengganti template sendiri lewat editor. Pilihan: Kala Lembut, Kala Malam, Kala Klasik, Kala Editorial, Kala Botanikal, Kala Atelier, Kala Romantis, Kala Sinematik.',
      },
    },
    {
      name: 'eventTitle',
      type: 'text',
      label: 'Judul Acara',
      validate: validateEventTitle,
      admin: {
        description: 'Wajib diisi sebelum publish. Maksimal 120 karakter.',
        placeholder: 'Selamat Ulang Tahun Aisyah ke-1',
      },
    },
    {
      name: 'celebratedName',
      type: 'text',
      label: 'Nama yang Dirayakan',
      validate: validateCelebratedName,
      admin: {
        description: 'Wajib diisi sebelum publish. Maksimal 80 karakter.',
        placeholder: 'Aisyah Putri',
      },
    },
    {
      name: 'eventDate',
      type: 'text',
      label: 'Tanggal Acara (YYYY-MM-DD)',
      validate: validateEventDateField,
      admin: {
        description:
          'Wajib diisi sebelum publish, format YYYY-MM-DD (contoh 2027-01-15), memakai WIB. Boleh dikosongkan saat draft. Peringatan admin: tanggal lampau diizinkan untuk admin tetapi tercatat di audit log; pelanggan tidak dapat mengubah ke tanggal lampau.',
        placeholder: '2027-01-15',
      },
    },
    {
      name: 'eventTime',
      type: 'text',
      label: 'Jam Acara (HH.mm, opsional)',
      validate: validateEventTime,
      admin: {
        description: 'Opsional. Format 24 jam HH.mm, contoh 09.30 atau 16.00.',
        placeholder: '09.30',
      },
    },
    {
      name: 'locationName',
      type: 'text',
      label: 'Nama Lokasi',
      validate: validateLocationName,
      admin: {
        description: 'Wajib diisi sebelum publish. Maksimal 120 karakter.',
        placeholder: 'Rumah Keluarga, Jl. Contoh No. 1, Surabaya',
      },
    },
    {
      name: 'mapsUrl',
      type: 'text',
      label: 'Link Google Maps',
      validate: validateMapsUrl,
      admin: {
        description:
          'Wajib diisi sebelum publish. Harus https:// dari domain Google Maps yang diizinkan: maps.app.goo.gl, goo.gl, maps.google.*, atau google.*/maps.',
        placeholder: 'https://maps.app.goo.gl/contoh',
      },
    },
    {
      name: 'tagline',
      type: 'text',
      label: 'Tagline (opsional)',
      validate: validateTagline,
      admin: {
        description: 'Opsional. Eyebrow/tagline pendek di sampul. Maksimal 100 karakter.',
        placeholder: 'Dengan penuh syukur kami mengundang Anda',
      },
    },
    {
      name: 'openingText',
      type: 'textarea',
      label: 'Teks Pembuka',
      validate: validateOpeningText,
      admin: {
        description: 'Maksimal 1000 karakter. Teks polos (tanpa HTML).',
      },
    },
    {
      name: 'quoteText',
      type: 'textarea',
      label: 'Kutipan / Ayat (opsional)',
      validate: validateQuoteText,
      admin: {
        description: 'Opsional. Kutipan atau ayat yang tampil sebagai pembuka/quote. Maksimal 300 karakter.',
      },
    },
    {
      name: 'quoteSource',
      type: 'text',
      label: 'Sumber Kutipan (opsional)',
      validate: validateQuoteSource,
      admin: {
        description: 'Opsional. Maksimal 80 karakter.',
        placeholder: 'QS. Ar-Rahman: 1',
      },
    },
    {
      name: 'dressCode',
      type: 'text',
      label: 'Dress Code (opsional)',
      validate: validateDressCode,
      admin: {
        description: 'Opsional. Contoh: "Warna netral / serba putih". Maksimal 120 karakter.',
        placeholder: 'Warna netral / serba putih',
      },
    },
    {
      name: 'greetingText',
      type: 'textarea',
      label: 'Teks Ucapan / Doa',
      validate: validateGreetingText,
      admin: {
        description: 'Maksimal 1000 karakter. Teks polos (tanpa HTML).',
      },
    },
    {
      name: 'closingText',
      type: 'textarea',
      label: 'Teks Penutup',
      validate: validateClosingText,
      admin: {
        description: 'Maksimal 1000 karakter. Teks polos (tanpa HTML).',
      },
    },
    {
      name: 'photos',
      type: 'relationship',
      relationTo: 'media',
      hasMany: true,
      label: 'Foto Undangan (Maks. 6)',
      validate: (value: unknown) => {
        if (value === null || value === undefined) return true
        if (!Array.isArray(value)) return 'Foto harus berupa daftar media.'
        if (value.length > MAX_INVITATION_PHOTOS) {
          return `Maksimal ${MAX_INVITATION_PHOTOS} foto per undangan.`
        }
        return true
      },
      admin: {
        description: `Maksimal ${MAX_INVITATION_PHOTOS} foto (dari Pustaka Media). Upload khusus editor undangan tersedia di fase berikutnya.`,
      },
    },
    {
      name: 'publishedAt',
      type: 'date',
      label: 'Tanggal Publish',
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Diisi otomatis sekali saat undangan pertama kali dipublikasikan.',
      },
    },
    {
      name: 'purgeAt',
      type: 'date',
      label: 'Tanggal Kedaluwarsa (Purge)',
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description:
          'Otomatis: tanggal acara + 60 hari pukul 23:59:59 WIB. Setelah lewat, undangan dihapus permanen (cron Fase 5).',
      },
    },
    {
      name: 'draftExpiresAt',
      type: 'date',
      label: 'Tanggal Auto-Hapus Draft',
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description:
          'Otomatis: 30 hari sejak perubahan terakhir selama masih draft. Dikosongkan saat published.',
      },
    },
    {
      name: 'viewCount',
      type: 'number',
      defaultValue: 0,
      label: 'Jumlah Buka Halaman (agregat)',
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Counter agregat (diisi batch di Fase 5; belum dipakai di Fase 1).',
      },
    },
    {
      name: 'ctaClickCount',
      type: 'number',
      defaultValue: 0,
      label: 'Jumlah Klik Footer (agregat)',
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Counter agregat (diisi batch di Fase 5; belum dipakai di Fase 1).',
      },
    },
    {
      name: 'createdBy',
      type: 'relationship',
      relationTo: 'users',
      label: 'Dibuat Oleh (Admin)',
      access: SYSTEM_FIELD_ACCESS,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Admin KalaWeb (superadmin/operator) yang membuat undangan.',
      },
    },
  ],
}

export default Invitations
