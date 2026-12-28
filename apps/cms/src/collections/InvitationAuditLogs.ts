import type { CollectionConfig } from 'payload'
import { canManageInvitations, isInvitationManager } from '../access/roles'
import {
  AUDIT_ACTOR_TYPES,
  INVITATION_AUDIT_LOGS_COLLECTION,
} from '../lib/invitations/constants'

/**
 * Koleksi `invitation-audit-logs` — audit operasional undangan (Fase 1).
 *
 * - `invitation_id` berupa string tanpa FK agar log tetap ada setelah undangan di-purge.
 * - `meta` hanya berisi data terbatas (tanggal lama/baru, jumlah hapus); tanpa token/PII tamu.
 * - Access read = superadmin/operator; create/update/delete = false (hanya sistem
 *   lewat Local API overrideAccess: true).
 */
export const InvitationAuditLogs: CollectionConfig = {
  slug: INVITATION_AUDIT_LOGS_COLLECTION,
  labels: {
    singular: 'Audit Undangan',
    plural: 'Log Audit Undangan',
  },
  defaultSort: '-createdAt',
  admin: {
    group: 'Undangan',
    useAsTitle: 'action',
    defaultColumns: [
      'createdAt',
      'action',
      'invitationSlug',
      'actorType',
      'actorId',
    ],
    hidden: ({ user }) => !isInvitationManager(user),
    description:
      'Catatan operasional undangan (create, regenerate token, ubah tanggal, publish, hapus/purge). Tanpa token asli dan tanpa data pribadi tamu.',
  },
  access: {
    read: canManageInvitations,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [
    {
      name: 'invitationId',
      type: 'text',
      required: true,
      index: true,
      label: 'ID Undangan',
      admin: {
        readOnly: true,
        description: 'Disimpan sebagai teks tanpa FK agar audit tetap ada setelah undangan dihapus.',
      },
    },
    {
      name: 'invitationSlug',
      type: 'text',
      label: 'Slug Undangan',
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'actorType',
      type: 'select',
      required: true,
      defaultValue: 'system',
      label: 'Jenis Aktor',
      options: AUDIT_ACTOR_TYPES.map((value) => ({
        label:
          value === 'admin'
            ? 'Admin'
            : value === 'customer'
              ? 'Pelanggan (editor)'
              : 'Sistem',
        value,
      })),
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'actorId',
      type: 'text',
      label: 'ID Aktor (opsional)',
      admin: {
        readOnly: true,
        description: 'ID user admin bila aktor adalah admin; kosong untuk pelanggan/sistem.',
      },
    },
    {
      name: 'action',
      type: 'text',
      required: true,
      label: 'Aksi',
      admin: {
        readOnly: true,
        description: 'Contoh: create, regenerate_token, date_changed, publish, delete, purge.',
      },
    },
    {
      name: 'meta',
      type: 'json',
      label: 'Metadata Terbatas',
      admin: {
        readOnly: true,
        description: 'Hanya tanggal lama/baru, status, jumlah hapus. Tanpa token/isi ucapan tamu.',
      },
    },
  ],
}

export default InvitationAuditLogs
