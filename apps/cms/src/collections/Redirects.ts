import type { CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { canManageSiteSettings, getUserRole } from '../access/roles'
import { activeSiteFilter } from '../utilities/activeSite'

async function resolveRedirectDeployTarget(req: any, siteRef: any) {
  const siteId = siteRef && typeof siteRef === 'object' ? siteRef.id : siteRef
  if (!siteId) return { site: 'main' as const }
  try {
    const site = await req.payload.findByID({
      collection: 'sites',
      id: siteId,
      depth: 0,
      overrideAccess: true,
    })
    if (!site) return { site: 'main' as const, siteId }
    const domains = Array.isArray((site as any).domains) ? (site as any).domains : []
    const primary = domains.find((d: any) => d.isPrimary) || domains[0]
    return {
      site: (site as any).slug || 'main',
      siteId,
      hookUrl: (site as any).deploy?.hookUrl || undefined,
      baseUrl: primary?.host ? `https://${primary.host}` : undefined,
      projectName: (site as any).deploy?.projectName || undefined,
    }
  } catch {
    return { site: 'main' as const, siteId }
  }
}

export const Redirects: CollectionConfig = {
  slug: 'redirects',
  labels: {
    singular: 'Peralihan URL (Redirect)',
    plural: 'Pengalihan URL',
  },
  admin: {
    group: 'Pengaturan & Bantuan',
    useAsTitle: 'from',
    baseFilter: activeSiteFilter({ includeGlobal: true }),
    defaultColumns: ['site', 'from', 'to', 'type', 'active'],
    hidden: ({ user }) => {
      const role = getUserRole(user);
      return role === 'author' || role === 'midwife_coordinator';
    },
  },
  access: {
    read: () => true,
    create: canManageSiteSettings,
    update: canManageSiteSettings,
    delete: canManageSiteSettings,
  },
  hooks: {
    afterChange: [
      async ({ doc, req }) => {
        const target = await resolveRedirectDeployTarget(req, (doc as any).site);
        triggerCloudflareDeploy({ resource: 'Redirects', action: 'update_settings', ...target });
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        const target = await resolveRedirectDeployTarget(req, (doc as any).site);
        triggerCloudflareDeploy({ resource: 'Redirects', action: 'delete', ...target });
      },
    ],
  },
  fields: [
    {
      name: 'site',
      type: 'relationship',
      relationTo: 'sites',
      required: false,
      label: 'Situs',
      admin: {
        position: 'sidebar',
        description:
          'Kosongkan untuk redirect global. Isi untuk redirect yang hanya berlaku di satu situs.',
      },
    },
    {
      name: 'from',
      type: 'text',
      required: true,
      label: 'URL Asal (Path Lama)',
      admin: {
        description: 'URL lama yang ingin dialihkan. Contoh: /promo-selapan atau /layanan-lama',
        placeholder: '/promo-lama',
      },
      validate: (val: any, { siblingData }: any) => {
        if (!val) return 'URL asal wajib diisi.';
        if (!val.startsWith('/')) return 'URL asal wajib diawali dengan garis miring (/)';
        if (siblingData?.to && val === siblingData.to) {
          return 'Terjadi redirect loop! URL asal dan URL tujuan tidak boleh sama.';
        }
        return true;
      },
    },
    {
      name: 'to',
      type: 'text',
      required: true,
      label: 'URL Tujuan (Path Baru)',
      admin: {
        description: 'URL halaman baru tujuan pengalihan. Contoh: /layanan/bundle-selapan',
        placeholder: '/layanan/bundle-selapan',
      },
      validate: (val: any, { siblingData }: any) => {
        if (!val) return 'URL tujuan wajib diisi.';
        if (!val.startsWith('/') && !val.startsWith('http')) {
          return 'URL tujuan wajib diawali garis miring (/) atau URL lengkap (https://...)';
        }
        if (siblingData?.from && val === siblingData.from) {
          return 'Terjadi redirect loop! URL asal dan URL tujuan tidak boleh sama.';
        }
        return true;
      },
    },
    {
      name: 'type',
      type: 'select',
      defaultValue: '301',
      required: true,
      options: [
        { label: '301 (Permanen — Sangat disarankan untuk SEO)', value: '301' },
        { label: '302 (Sementara — Hanya untuk masa uji coba promo)', value: '302' },
      ],
      label: 'Tipe Pengalihan HTTP Status Code',
      admin: {
        description: 'Pilih 301 agar Google mentransfer otoritas ranking lama ke URL baru.',
      },
    },
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      label: 'Status Aktif (Terapkan di Cloudflare)',
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'notes',
      type: 'text',
      label: 'Catatan Alasan Pengalihan (Opsional)',
      admin: {
        placeholder: 'Contoh: Migrasi brosur lama Instagram tahun 2025',
      },
    },
  ],
}
