import type { CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { canManageFAQ, getUserRole } from '../access/roles'
import { siteField } from '../fields/siteField'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'

export const FAQ: CollectionConfig = {
  slug: 'faq',
  labels: {
    singular: 'Tanya Jawab',
    plural: 'Tanya Jawab (FAQ)',
  },
  defaultSort: 'order',
  admin: {
    group: 'Layanan & Klinik',
    useAsTitle: 'question',
    baseFilter: activeSiteFilter(),
    components: {
      beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner'],
    },
    defaultColumns: ['question', 'site', 'category', 'order', 'active'],
    hidden: ({ user }) => {
      const role = getUserRole(user);
      return role === 'author' || role === 'midwife_coordinator';
    },
  },
  access: {
    read: scopedReadAccess(({ req: { user } }) => {
      if (user) return true;
      return { active: { equals: true } };
    }),
    create: canManageFAQ,
    update: scopedMutationAccess(canManageFAQ),
    delete: scopedMutationAccess(canManageFAQ),
  },
  hooks: {
    beforeValidate: [
      async ({ data, req }) => {
        await ensureSiteFromRequest(data, req);
        return data;
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        if (doc.active || previousDoc?.active) {
          const deployTarget = await resolveSiteDeploy(req, (doc as any).site);
          triggerCloudflareDeploy({
            resource: 'FAQ',
            action: doc.active ? 'publish' : 'unpublish',
            ...deployTarget,
          });
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site);
        triggerCloudflareDeploy({ resource: 'FAQ', action: 'delete', ...deployTarget });
      },
    ],
  },
  fields: [
    siteField,
    {
      name: 'question',
      type: 'text',
      required: true,
      label: 'Pertanyaan Bunda (FAQ)',
      admin: {
        description: 'Pertanyaan yang kerap ditanyakan orang tua seputar perawatan bayi dan ibu.',
        placeholder: 'Contoh: Berapa usia minimal bayi boleh dipijat?',
      },
    },
    {
      name: 'answer',
      type: 'textarea',
      required: true,
      label: 'Jawaban Penjelasan Medis / Operasional',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description: 'Jawaban berbasis ilmu kebidanan yang menenangkan dan mudah dipahami.',
      },
    },
    {
      name: 'category',
      type: 'select',
      required: true,
      defaultValue: 'layanan',
      options: [
        { label: 'Prosedur Layanan & Tindakan', value: 'layanan' },
        { label: 'Keamanan Medis & Higienitas Steril', value: 'keamanan-medis' },
        { label: 'Reservasi Homecare & Jadwal', value: 'reservasi-homecare' },
        { label: 'Biaya, Transport & Wilayah', value: 'biaya-wilayah' },
      ],
      label: 'Kategori Topik Pertanyaan',
    },
    {
      name: 'relatedServices',
      type: 'relationship',
      relationTo: 'services',
      hasMany: true,
      label: 'Terkait Layanan Tertentu (Opsional)',
      admin: {
        disableListColumn: true,
        description: 'Jika dipilih, FAQ ini akan otomatis tampil di halaman detail layanan tersebut.',
      },
    },
    {
      name: 'relatedAreas',
      type: 'relationship',
      relationTo: 'service-areas',
      hasMany: true,
      label: 'Terkait Wilayah Tertentu (Opsional)',
      admin: {
        disableListColumn: true,
        description: 'Jika dipilih, FAQ ini akan otomatis tampil di halaman wilayah tersebut.',
      },
    },
    // Sidebar
    {
      name: 'order',
      type: 'number',
      defaultValue: 1,
      label: 'Urutan Tampil (Angka kecil di atas)',
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      label: 'Status Aktif (Tampil di Website)',
      admin: {
        position: 'sidebar',
      },
    },
  ],
}
