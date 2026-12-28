import type { CollectionConfig } from 'payload'
import { canManageInvitations, isInvitationManager } from '../access/roles'
import {
  INVITATION_COLLECTION_SLUG,
  INVITATION_RSVPS_COLLECTION,
  RSVP_ATTENDANCE_VALUES,
} from '../lib/invitations/constants'
import {
  sanitizeText,
  validateGuestName,
  validateRsvpMessage,
} from '../lib/invitations/validators'

/**
 * Koleksi `invitation-rsvps` — RSVP tamu undangan (Fase 1: fondasi data).
 *
 * - Hard delete (tanpa `deleted_at` / soft delete); hapus cascade saat undangan dihapus
 *   lewat FK `ON DELETE cascade`.
 * - Create/update publik TIDAK lewat REST Payload: hanya endpoint internal
 *   (Local API `overrideAccess: true`) di Fase 4. Access create/update = false.
 * - Admin (superadmin/operator) hanya boleh membaca & menghapus.
 */
export const InvitationRsvps: CollectionConfig = {
  slug: INVITATION_RSVPS_COLLECTION,
  labels: {
    singular: 'RSVP Undangan',
    plural: 'RSVP Undangan',
  },
  defaultSort: '-createdAt',
  admin: {
    group: 'Undangan',
    useAsTitle: 'guestName',
    defaultColumns: ['guestName', 'attendance', 'invitation', 'createdAt'],
    hidden: ({ user }) => !isInvitationManager(user),
    description:
      'Data RSVP tamu. Hanya dapat dibuat melalui endpoint internal undangan (Fase 4). Penghapusan bersifat permanen (hard delete).',
  },
  access: {
    read: canManageInvitations,
    delete: canManageInvitations,
    create: () => false,
    update: () => false,
  },
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (!data) return data
        if ((data as any).guestName !== undefined) {
          ;(data as any).guestName = sanitizeText((data as any).guestName)
        }
        if ((data as any).message !== undefined) {
          ;(data as any).message = sanitizeText((data as any).message)
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'invitation',
      type: 'relationship',
      relationTo: INVITATION_COLLECTION_SLUG,
      required: true,
      index: true,
      label: 'Undangan',
    },
    {
      name: 'guestName',
      type: 'text',
      required: true,
      label: 'Nama Tamu',
      validate: validateGuestName,
      admin: {
        description: 'Nama pengisi RSVP (bukan nama dari segmen URL). Maksimal 80 karakter.',
      },
    },
    {
      name: 'attendance',
      type: 'select',
      required: true,
      label: 'Kehadiran',
      options: RSVP_ATTENDANCE_VALUES.map((value) => ({
        label: value === 'hadir' ? 'Hadir' : 'Tidak Hadir',
        value,
      })),
    },
    {
      name: 'message',
      type: 'textarea',
      label: 'Ucapan',
      validate: validateRsvpMessage,
      admin: {
        description: 'Opsional. Maksimal 500 karakter, teks polos (tanpa HTML).',
      },
    },
    {
      name: 'consentAt',
      type: 'date',
      required: true,
      label: 'Waktu Persetujuan Privasi',
      admin: {
        readOnly: true,
        description: 'Diisi server saat tamu mencentang persetujuan privasi.',
      },
    },
  ],
}

export default InvitationRsvps
