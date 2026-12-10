import type { Field } from 'payload'

/**
 * MULTI-SITE-005: field relasi situs untuk koleksi konten.
 * Diletakkan di sidebar agar konsisten dengan halaman.
 */
export const siteField: Field = {
  name: 'site',
  type: 'relationship',
  relationTo: 'sites',
  required: true,
  label: 'Situs',
  admin: {
    position: 'sidebar',
    description: 'Situs pemilik dokumen. Otomatis mengikuti situs aktif saat dibuat.',
  },
}
