import type { GlobalConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { canManageSiteSettings } from '../access/roles'
import { buildSiteSettingsTabs, normalizeSiteSettingsData } from '../fields/siteSettingsFields'

/**
 * Global legacy `SiteSettings`.
 * Disembunyikan dari sidebar admin setelah Phase 3 (`SiteHomeSettings` per site aktif),
 * namun tetap dipertahankan sementara untuk kompatibilitas endpoint `/api/globals/site-settings`
 * pada build web sebelumnya dan kemudahan rollback.
 */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: 'Konten Beranda (Legacy Global)',
  admin: {
    group: 'Halaman Website',
    description:
      'Arsip global lama untuk beranda site utama. Gunakan koleksi Konten Beranda per situs.',
    hidden: () => true,
  },
  access: {
    read: () => true,
    update: canManageSiteSettings,
  },
  hooks: {
    beforeChange: [
      async ({ data }) => normalizeSiteSettingsData(data),
    ],
    afterChange: [
      async () => {
        triggerCloudflareDeploy({ resource: 'SiteSettings', action: 'update_settings' })
      },
    ],
  },
  fields: [
    {
      type: 'tabs',
      tabs: buildSiteSettingsTabs({ whatsappRequired: true }),
    },
  ],
}
