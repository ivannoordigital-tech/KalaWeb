import type { CollectionConfig } from 'payload'
import { canManageInvitations, isInvitationManager } from '../access/roles'
import {
  INVITATION_TOMBSTONES_COLLECTION,
  TOMBSTONE_REASONS,
} from '../lib/invitations/constants'
import { validateSlug } from '../lib/invitations/slug'

/**
 * Koleksi `invitation-tombstones` — kunci slug & penanda 410 (Fase 1).
 *
 * - Hanya berisi customer_slug, purged_at, reason (tanpa PII/konten).
 * - Ditulis sistem saat undangan yang pernah publish dihapus/purge
 *   (Local API overrideAccess: true).
 * - Tidak ada endpoint publik yang mengekspos isi tombstone; endpoint internal
 *   hanya memakai keberadaannya untuk mengembalikan status `gone`.
 * - Access create/update/delete = false (sistem saja), read = superadmin/operator.
 */
export const InvitationTombstones: CollectionConfig = {
  slug: INVITATION_TOMBSTONES_COLLECTION,
  labels: {
    singular: 'Tombstone Undangan',
    plural: 'Tombstone Undangan (Slug Terkunci)',
  },
  defaultSort: '-purgedAt',
  admin: {
    group: 'Undangan',
    useAsTitle: 'customerSlug',
    defaultColumns: ['customerSlug', 'purgedAt', 'reason', 'createdAt'],
    hidden: ({ user }) => !isInvitationManager(user),
    description:
      'Slug undangan yang pernah publish dan sudah dihapus. Mengunci slug permanen dan membuat URL lama mengembalikan 410. Tidak berisi data pribadi.',
  },
  access: {
    read: canManageInvitations,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [
    {
      name: 'customerSlug',
      type: 'text',
      required: true,
      unique: true,
      label: 'Slug Pelanggan',
      validate: validateSlug,
      admin: {
        description: 'Slug yang dikunci permanen. Tidak boleh dipakai untuk undangan baru.',
      },
    },
    {
      name: 'purgedAt',
      type: 'date',
      required: true,
      label: 'Waktu Purge',
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'reason',
      type: 'select',
      required: true,
      label: 'Alasan',
      options: TOMBSTONE_REASONS.map((value) => ({
        label: value === 'expired' ? 'Kedaluwarsa otomatis' : 'Dihapus admin',
        value,
      })),
      admin: {
        readOnly: true,
      },
    },
  ],
}

export default InvitationTombstones
