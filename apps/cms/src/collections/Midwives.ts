import type { CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { buildSeoFields } from '../fields/seoFields'
import { canManageMidwives, getUserRole } from '../access/roles'
import { siteField } from '../fields/siteField'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'

export const Midwives: CollectionConfig = {
  slug: 'midwives',
  labels: {
    singular: 'Bidan & Tenaga Medis',
    plural: 'Bidan & Tenaga Medis',
  },
  admin: {
    group: 'Layanan & Klinik',
    useAsTitle: 'name',
    baseFilter: activeSiteFilter(),
    components: {
      beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner'],
    },
    defaultColumns: ['name', 'site', 'title', 'strNumber', 'experienceYears', 'active'],
    hidden: ({ user }) => {
      const role = getUserRole(user);
      return role === 'author';
    },
  },
  access: {
    read: scopedReadAccess(({ req: { user } }) => {
      if (user) return true;
      return { active: { equals: true } };
    }),
    create: canManageMidwives,
    update: scopedMutationAccess(canManageMidwives),
    delete: scopedMutationAccess(canManageMidwives),
  },
  indexes: [
    { fields: ['site', 'slug'], unique: true },
    { fields: ['site', 'strNumber'], unique: true },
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
            resource: 'Midwives',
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
        triggerCloudflareDeploy({ resource: 'Midwives', action: 'delete', ...deployTarget });
      },
    ],
  },
  fields: [
    siteField,
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Nama Lengkap Bidan',
      admin: {
        description: 'Contoh: Bidan Annisa Rahmawati',
        placeholder: 'Bidan Annisa Rahmawati',
      },
    },
    {
      name: 'title',
      type: 'text',
      required: false,
      label: 'Gelar Akademik & Profesi',
      admin: {
        description:
          'Boleh kosong. Bila kosong, halaman profil /bidan/{slug}/ dan /tim-bidan/ menyembunyikan badge gelar. Contoh: S.Tr.Keb, Bdn',
        placeholder: 'S.Tr.Keb, Bdn',
      },
    },
    {
      name: 'strNumber',
      type: 'text',
      required: false,
      unique: false,
      label: 'Nomor Surat Tanda Registrasi (STR) Kemenkes RI (Unik)',
      admin: {
        description:
          'Boleh kosong; bila kosong badge STR disembunyikan di website. Bukti legalitas nakes resmi Kemenkes untuk membangun otoritas medis (E-E-A-T) di Google dan foreign key bot klinik.',
        placeholder: 'Contoh: 160252120-3456789',
      },
    },
    {
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
      label: 'Foto Profil Profesional Bidan',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description: 'Unggah foto profil seragam bidan (resolusi tajam, rasio 1:1 atau 3:4).',
      },
    },
    {
      name: 'experienceYears',
      type: 'number',
      label: 'Pengalaman Praktik Klinis & Homecare (Tahun)',
      admin: {
        description: 'Lama pengalaman menangani ibu dan anak. Contoh: 5',
        placeholder: '5',
      },
    },
    {
      name: 'specialties',
      type: 'array',
      label: 'Keahlian Klinis & Sertifikasi',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description: 'Daftar kompetensi khusus yang dimiliki bidan.',
      },
      fields: [
        {
          name: 'specialty',
          type: 'text',
          required: true,
          label: 'Keahlian / Sertifikasi',
          admin: {
            placeholder: 'Contoh: Pijat Oksitosin & Konselor Menyusui',
          },
        },
      ],
    },
    {
      name: 'bio',
      type: 'textarea',
      required: false,
      label: 'Profil Singkat & Komitmen Pendampingan',
      admin: {
        disableListColumn: true,
        disableListFilter: true,
        description:
          'Boleh kosong; bila kosong halaman profil menampilkan biodata yang tersedia saja. Komitmen pelayanan hangat tanpa mom-shaming kepada Bunda dan si kecil.',
      },
    },
    // Sidebar Fields
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: false,
      label: 'Slug URL (/bidan/[slug]/)',
      admin: {
        position: 'sidebar',
        description: 'Huruf kecil dan strip. Contoh: bidan-annisa',
      },
    },
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      label: 'Status Aktif (Tampil di Website)',
      admin: {
        position: 'sidebar',
        description: 'Hapus centang jika bidan sedang cuti atau tidak bertugas aktif.',
      },
    },
    // Reusable SEO Fields
    buildSeoFields({ titleSourceField: 'name', descriptionSourceField: 'bio' }),
  ],
}
