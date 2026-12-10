import type { CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { buildSeoFields } from '../fields/seoFields'
import { canManageAreas, getUserRole } from '../access/roles'
import { siteField } from '../fields/siteField'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'

export const ServiceAreas: CollectionConfig = {
  slug: 'service-areas',
  labels: {
    singular: 'Wilayah Layanan',
    plural: 'Area Jangkauan',
  },
  admin: {
    group: 'Layanan & Klinik',
    useAsTitle: 'name',
    baseFilter: activeSiteFilter(),
    components: {
      beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner'],
    },
    defaultColumns: ['name', 'site', 'city', 'estimatedArrivalMinutes', 'active'],
    hidden: ({ user }) => {
      const role = getUserRole(user);
      return role === 'author' || role === 'midwife_coordinator';
    },
    preview: (doc) => {
      if (!doc?.id) return null;
      const cmsUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'https://admin.kalababyspa.com';
      return `${cmsUrl}/api/preview-redirect?collection=service-areas&id=${doc.id}`;
    },
  },
  access: {
    read: scopedReadAccess(({ req: { user } }) => {
      if (user) return true;
      return { active: { equals: true } };
    }),
    create: canManageAreas,
    update: scopedMutationAccess(canManageAreas),
    delete: scopedMutationAccess(canManageAreas),
  },
  indexes: [
    { fields: ['site', 'slug'], unique: true },
  ],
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
            resource: 'ServiceAreas',
            action: doc.active ? 'publish' : 'unpublish',
            slug: doc.slug,
            ...deployTarget,
          });
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site);
        triggerCloudflareDeploy({ resource: 'ServiceAreas', action: 'delete', slug: doc.slug, ...deployTarget });
      },
    ],
  },
  fields: [
    siteField,
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Nama Wilayah Layanan',
      admin: {
        description: 'Contoh: Surabaya Barat, Waru Sidoarjo, Rungkut & Surabaya Timur',
        placeholder: 'Surabaya Barat',
      },
    },
    {
      name: 'city',
      type: 'select',
      required: true,
      defaultValue: 'Surabaya',
      options: [
        { label: 'Kota Surabaya', value: 'Surabaya' },
        { label: 'Kabupaten Sidoarjo', value: 'Sidoarjo' },
      ],
      label: 'Kota / Kabupaten Administrasi',
    },
    {
      name: 'uniqueDescription',
      type: 'textarea',
      required: true,
      label: 'Deskripsi Unik Wilayah (Local SEO Surabaya & Sidoarjo)',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description: 'Tuliskan ulasan spesifik mengenai karakter wilayah, perumahan, dan aksesibilitas bidan. Hindari teks generik agar tidak dianggap thin-content oleh Google.',
        placeholder: 'Layanan homecare bidan menjangkau kawasan perumahan Surabaya Barat (CitraLand, Graha Famili, Pakuwon Indah, Wiyung)...',
      },
    },
    {
      name: 'landmarks',
      type: 'array',
      label: 'Kecamatan / Landmark Utama yang Dijangkau',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description: 'Daftar perumahan besar, jalan protokol, atau kecamatan yang tercakup.',
      },
      fields: [
        {
          name: 'name',
          type: 'text',
          required: true,
          label: 'Kecamatan / Landmark',
          admin: {
            placeholder: 'Contoh: Wiyung, Lakarsantri, Sambikerep',
          },
        },
      ],
    },
    {
      name: 'estimatedArrivalMinutes',
      type: 'text',
      label: 'Estimasi Waktu Tiba Bidan',
      admin: {
        description: 'Perkiraan durasi perjalanan tim bidan tiba di kediaman pasien. Contoh: 20–35 Menit',
        placeholder: '20-35 Menit',
      },
    },
    // DAT-006: Relasi resmi ke koleksi Services untuk mencegah nama layanan salah ketik
    {
      name: 'services',
      type: 'relationship',
      relationTo: 'services',
      hasMany: true,
      label: 'Paket Layanan yang Tersedia di Wilayah Ini (Relasi Resmi)',
      admin: {
        disableListColumn: true,
        description: 'Pilih layanan aktif dari data resmi. Mencegah nama layanan fiktif atau salah ketik.',
      },
    },
    {
      name: 'availableServices',
      type: 'array',
      label: 'Layanan yang Tersedia di Wilayah Ini (Teks Cadangan)',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description: 'Paket perawatan yang dapat dipanggil ke wilayah ini (fallback jika relasi belum dipilih).',
      },
      fields: [
        {
          name: 'serviceName',
          type: 'text',
          required: true,
          label: 'Nama Layanan',
          admin: {
            placeholder: 'Contoh: Pijat Ceria Newborn, Pijat Oksitosin Bunda',
          },
        },
      ],
    },
    // Sidebar Fields
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: false,
      label: 'Slug URL (/area/[slug])',
      admin: {
        position: 'sidebar',
        description: 'Huruf kecil dan strip. Contoh: surabaya-barat',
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
    // Reusable SEO Fields
    buildSeoFields({ titleSourceField: 'name', descriptionSourceField: 'uniqueDescription' }),
  ],
}
