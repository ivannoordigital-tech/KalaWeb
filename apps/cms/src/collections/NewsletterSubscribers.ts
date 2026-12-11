import { APIError, type CollectionConfig, type Access } from 'payload'
import { getUserRole, isSuperAdmin } from '../access/roles'

const createPublic: Access = () => true

/**
 * Subscriber newsletter dari kartu "Terima catatan baru" di halaman artikel.
 * Pembuatan dokumen dibuka untuk publik (form frontend), tetapi baca/ubah/hapus
 * hanya untuk superadmin. Pengiriman email massal belum terhubung — koleksi ini
 * hanya menyimpan alamat + persetujuan + sumber.
 */
export const NewsletterSubscribers: CollectionConfig = {
  slug: 'newsletter-subscribers',
  labels: {
    singular: 'Subscriber Newsletter',
    plural: 'Subscriber Newsletter',
  },
  admin: {
    group: 'Pengaturan & Bantuan',
    useAsTitle: 'email',
    defaultColumns: ['email', 'consent', 'source', 'createdAt'],
    description:
      'Alamat email yang mendaftar lewat kartu newsletter di halaman artikel, beserta persetujuannya.',
    hidden: ({ user }) => getUserRole(user) !== 'superadmin',
  },
  access: {
    read: isSuperAdmin,
    create: createPublic,
    update: isSuperAdmin,
    delete: isSuperAdmin,
  },
  hooks: {
    beforeValidate: [
      async ({ data }) => {
        if (data && typeof data.email === 'string') {
          data.email = data.email.trim().toLowerCase()
        }
        return data
      },
    ],
    beforeChange: [
      async ({ data }) => {
        if (!data?.consent) {
          throw new APIError('Persetujuan menerima email wajib dicentang.', 400)
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'email',
      type: 'email',
      required: true,
      label: 'Alamat Email',
    },
    {
      name: 'consent',
      type: 'checkbox',
      required: true,
      label: 'Memberikan persetujuan menerima email',
      admin: {
        description: 'Wajib true. Formulir publik tidak dapat menyimpan tanpa persetujuan ini.',
      },
    },
    {
      name: 'source',
      type: 'text',
      defaultValue: 'blog',
      label: 'Sumber',
      admin: {
        description: 'Asal pendaftaran, misalnya "blog" atau slug artikel.',
      },
    },
  ],
}
