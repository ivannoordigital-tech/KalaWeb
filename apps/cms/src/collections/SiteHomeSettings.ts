import type { CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { canManageSiteSettings, getUserRole } from '../access/roles'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'
import { buildSiteSettingsTabs, normalizeSiteSettingsData } from '../fields/siteSettingsFields'

/**
 * SITE-CONTEXT-003 (Phase 3): Konten Beranda per site.
 *
 * Menggantikan global `SiteSettings` agar hero, keluhan, manfaat, promo,
 * banner pengumuman, dan identitas beranda tersimpan per situs (1 dokumen per site).
 */
export const SiteHomeSettings: CollectionConfig = {
  slug: 'site-home-settings',
  labels: {
    singular: 'Konten Beranda',
    plural: 'Konten Beranda',
  },
  admin: {
    group: 'Halaman Website',
    useAsTitle: 'title',
    baseFilter: activeSiteFilter(),
    components: {
      beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner'],
    },
    defaultColumns: ['title', 'site', 'whatsappNumber', 'updatedAt'],
    description:
      'Isi beranda situs aktif (hero, promo, banner atas, teks beranda, dan kontak). Pengaturan domain, pixel utama, SEO, dan deploy setiap situs ada di menu Pengaturan Situs.',
    hidden: ({ user }) => {
      const role = getUserRole(user)
      return role === 'author' || role === 'midwife_coordinator' || role === 'seo'
    },
  },
  access: {
    read: scopedReadAccess(() => true),
    create: canManageSiteSettings,
    update: scopedMutationAccess(canManageSiteSettings),
    delete: scopedMutationAccess(canManageSiteSettings),
  },
  hooks: {
    beforeValidate: [
      async ({ data, req }) => {
        if (!data) return data
        await ensureSiteFromRequest(data, req)

        if ((!data.title || !data.whatsappNumber) && data.site) {
          try {
            const siteId = typeof data.site === 'object' ? data.site.id : data.site
            if (siteId) {
              const siteDoc = await req.payload.findByID({
                collection: 'sites',
                id: siteId,
                depth: 0,
                overrideAccess: true,
              })
              if (siteDoc) {
                if (!data.title) {
                  data.title = `Konten Beranda — ${(siteDoc as any).name || (siteDoc as any).slug}`
                }
                if (!data.whatsappNumber && (siteDoc as any).whatsapp?.number) {
                  data.whatsappNumber = (siteDoc as any).whatsapp.number
                }
              }
            }
          } catch {
            // Abaikan error lookup; fallback judul default di bawah.
          }
        }

        if (!data.title) {
          data.title = 'Konten Beranda'
        }

        return data
      },
    ],
    beforeChange: [
      async ({ data }) => normalizeSiteSettingsData(data),
    ],
    afterChange: [
      async ({ doc, req }) => {
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site)
        triggerCloudflareDeploy({
          resource: 'SiteHomeSettings',
          action: 'update_settings',
          ...deployTarget,
        })
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site)
        triggerCloudflareDeploy({
          resource: 'SiteHomeSettings',
          action: 'delete',
          ...deployTarget,
        })
      },
    ],
  },
  fields: [
    {
      name: 'site',
      type: 'relationship',
      relationTo: 'sites',
      required: false,
      unique: true,
      label: 'Situs',
      admin: {
        position: 'sidebar',
        description:
          'Situs pemilik konten beranda ini (maksimal 1 dokumen per situs). Kosong = otomatis mengikuti situs aktif.',
      },
    },
    {
      name: 'title',
      type: 'text',
      required: false,
      label: 'Label Internal',
      admin: {
        position: 'sidebar',
        description: 'Otomatis diisi nama situs bila dikosongkan.',
        placeholder: 'Konten Beranda — Kala Moms and Baby Spa',
      },
    },
    {
      type: 'tabs',
      tabs: buildSiteSettingsTabs({ whatsappRequired: false }),
    },
    {
      name: 'articlePromo',
      type: 'group',
      label: 'Banner Promo Artikel (Sidebar Kanan)',
      admin: {
        description:
          'Kartu promo di sidebar kanan halaman artikel. Bila dimatikan/tidak diisi, halaman artikel memakai banner layanan lama.',
      },
      fields: [
        {
          name: 'enabled',
          type: 'checkbox',
          defaultValue: false,
          label: 'Tampilkan Banner Ini di Artikel',
        },
        {
          name: 'badge',
          type: 'text',
          label: 'Badge',
          admin: {
            placeholder: 'LAYANAN TERKAIT',
          },
        },
        {
          name: 'title',
          type: 'text',
          label: 'Judul',
        },
        {
          name: 'text',
          type: 'textarea',
          label: 'Deskripsi',
        },
        {
          name: 'ctaLabel',
          type: 'text',
          label: 'Label Tombol',
          admin: {
            placeholder: 'Lihat layanan',
          },
        },
        {
          name: 'ctaUrl',
          type: 'text',
          label: 'URL Tombol',
          admin: {
            placeholder: '/layanan/baby-newborn',
          },
        },
      ],
    },
  ],
}
