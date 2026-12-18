import type { CollectionConfig } from 'payload'
import { roleHasCapability } from '../access/capabilities'

/**
 * MULTI-SITE-001: Satu dashboard untuk beberapa domain.
 *
 * Koleksi ini adalah sumber kebenaran untuk:
 * - domain (bisa diganti kapan saja)
 * - pengaturan tracking per site (pixel, GTM, CTA base URL)
 * - WhatsApp per site
 * - SEO per site
 * - deploy hook per site
 *
 * Catatan: `deploy.hookUrl` adalah secret. Hanya superadmin/operator yang
 * boleh membaca dan mengubahnya.
 */

const canManageSites = ({ req: { user } }: any) => roleHasCapability(user, 'manageSites')

export const Sites: CollectionConfig = {
  slug: 'sites',
  labels: {
    singular: 'Situs',
    plural: 'Pengaturan Situs',
  },
  admin: {
    group: 'Pengaturan & Bantuan',
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'status', 'updatedAt'],
    description:
      'Tempat utama mengelola domain, pixel, WhatsApp, SEO, dan deploy hook setiap situs. Perubahan domain berlaku setelah build ulang.',
    hidden: ({ user }) => !roleHasCapability(user, 'manageSites'),
  },
  access: {
    // Dibaca publik agar build Astro bisa mengambil konfigurasi site.
    // Field deploy.hookUrl tetap dilindungi field-level access.
    read: () => true,
    create: canManageSites,
    update: canManageSites,
    delete: canManageSites,
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: 'Nama Situs',
      admin: {
        description: 'Nama internal untuk membedakan situs. Contoh: Kala Utama, Kala Ads.',
      },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      label: 'Slug Situs',
      admin: {
        description:
          'Dipakai sebagai SITE_SLUG saat build. Contoh: main, ads. Huruf kecil, angka, tanda hubung.',
        placeholder: 'main',
      },
      validate: (val: any) => {
        if (!val) return 'Slug situs wajib diisi.'
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(val))) {
          return 'Slug hanya boleh huruf kecil, angka, dan tanda hubung (-).'
        }
        return true
      },
    },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'active',
      label: 'Status',
      options: [
        { label: 'Aktif', value: 'active' },
        { label: 'Draf', value: 'draft' },
        { label: 'Diarsipkan', value: 'archived' },
      ],
    },
    {
      name: 'domains',
      type: 'array',
      required: true,
      minRows: 1,
      label: 'Domain',
      labels: { singular: 'Domain', plural: 'Daftar Domain' },
      admin: {
        description:
          'Satu domain ditandai sebagai primer (dipakai canonical, sitemap, OG). Domain lain menjadi alias untuk redirect 301.',
      },
      fields: [
        {
          name: 'host',
          type: 'text',
          required: true,
          label: 'Host',
          admin: { placeholder: 'kalababyspa.com' },
          validate: (val: any) => {
            if (!val) return 'Host wajib diisi.'
            if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(val))) {
              return 'Format host tidak valid. Contoh: kalababyspa.com'
            }
            return true
          },
        },
        {
          name: 'isPrimary',
          type: 'checkbox',
          defaultValue: false,
          label: 'Domain Primer',
        },
      ],
      validate: (value: any) => {
        if (!Array.isArray(value) || value.length === 0) return 'Minimal satu domain wajib diisi.'
        const primaryCount = value.filter((row: any) => row?.isPrimary).length
        if (primaryCount !== 1) return 'Tepat satu domain harus ditandai sebagai primer.'
        return true
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Tracking & Meta',
          fields: [
            {
              name: 'tracking',
              type: 'group',
              label: 'Pengaturan Tracking',
              fields: [
                {
                  name: 'mode',
                  type: 'select',
                  defaultValue: 'builtin',
                  label: 'Mode Tracking',
                  options: [
                    { label: 'Built-in (pixel di Astro)', value: 'builtin' },
                    { label: 'External Tracker (app.kalababyspa.online)', value: 'external-tracker' },
                    { label: 'Tanpa Tracking', value: 'none' },
                  ],
                  admin: {
                    description:
                      'External Tracker memuat external-tracker.js dan mengarahkan CTA ke /cta. Direkomendasikan untuk landing page iklan.',
                  },
                },
                {
                  name: 'externalTrackerUrl',
                  type: 'text',
                  defaultValue: 'https://app.kalababyspa.online/assets/external-tracker.js',
                  label: 'URL external-tracker.js',
                  admin: {
                    condition: (data: any) => data?.tracking?.mode === 'external-tracker',
                  },
                },
                {
                  name: 'tenantHint',
                  type: 'text',
                  label: 'Tenant Hint (opsional)',
                  admin: {
                    description: 'Diteruskan sebagai ?tenant= ke external-tracker.js. Kosongkan jika tidak perlu.',
                    condition: (data: any) => data?.tracking?.mode === 'external-tracker',
                  },
                },
                {
                  name: 'ctaBaseUrl',
                  type: 'text',
                  defaultValue: 'https://app.kalababyspa.online/cta',
                  label: 'URL Dasar CTA (/cta)',
                },
                {
                  name: 'ctaDivisi',
                  type: 'text',
                  defaultValue: 'iklan-utama',
                  label: 'Divisi / Kampanye CTA',
                  admin: {
                    description: 'Dikirim sebagai ?divisi= ke endpoint /cta.',
                  },
                },
                {
                  name: 'metaPixelId',
                  type: 'text',
                  label: 'Meta Pixel ID (dataset site ini)',
                  admin: {
                    description:
                      'Gunakan dataset khusus untuk site ini. Jangan berbagi dataset yang sudah terkena restriksi Meta.',
                  },
                },
                {
                  name: 'metaPixelOwner',
                  type: 'select',
                  defaultValue: 'builtin',
                  label: 'Pemilik PageView Meta',
                  options: [
                    { label: 'Built-in Astro', value: 'builtin' },
                    { label: 'External Tracker', value: 'external-tracker' },
                  ],
                  admin: {
                    description:
                      'Pilih tepat satu. Jika external-tracker, pixel di Astro tidak boleh memuat PageView agar tidak dobel.',
                  },
                },
                {
                  name: 'gtmId',
                  type: 'text',
                  label: 'GTM Container ID',
                  admin: { placeholder: 'GTM-XXXXXXX' },
                },
                {
                  name: 'ga4Id',
                  type: 'text',
                  label: 'GA4 Measurement ID',
                  admin: { placeholder: 'G-XXXXXXXXXX' },
                },
                {
                  name: 'clarityId',
                  type: 'text',
                  label: 'Microsoft Clarity Project ID',
                },
                {
                  name: 'consentMode',
                  type: 'select',
                  defaultValue: 'after-consent',
                  label: 'Mode Consent',
                  options: [
                    { label: 'Setelah user setuju', value: 'after-consent' },
                    { label: 'Selalu muat', value: 'always' },
                  ],
                  admin: {
                    description:
                      'after-consent: script marketing baru dimuat setelah user menyetujui banner.',
                  },
                },
              ],
            },
          ],
        },
        {
          label: 'WhatsApp',
          fields: [
            {
              name: 'whatsapp',
              type: 'group',
              label: 'Kontak WhatsApp',
              fields: [
                {
                  name: 'number',
                  type: 'text',
                  label: 'Nomor WhatsApp',
                  admin: {
                    description: 'Format internasional tanpa tanda +. Contoh: 6285794210526',
                    placeholder: '6285794210526',
                  },
                  validate: (val: any) => {
                    if (!val) return true
                    if (!/^628\d{7,13}$/.test(String(val))) {
                      return 'Nomor harus diawali 628 dan hanya angka (contoh: 6285794210526).'
                    }
                    return true
                  },
                },
                {
                  name: 'formatted',
                  type: 'text',
                  label: 'Nomor Tampilan',
                  admin: { placeholder: '0857-9421-0526' },
                },
                {
                  name: 'greeting',
                  type: 'textarea',
                  label: 'Pesan Pembuka WhatsApp',
                },
              ],
            },
          ],
        },
        {
          label: 'SEO',
          fields: [
            {
              name: 'seo',
              type: 'group',
              label: 'SEO Situs',
              fields: [
                { name: 'titleSuffix', type: 'text', label: 'Suffix Judul' },
                { name: 'defaultDescription', type: 'textarea', label: 'Deskripsi Default' },
                {
                  name: 'robots',
                  type: 'select',
                  defaultValue: 'index',
                  label: 'Robots',
                  options: [
                    { label: 'Index, Follow', value: 'index' },
                    { label: 'Noindex, Nofollow', value: 'noindex' },
                  ],
                },
                {
                  name: 'sitemapEnabled',
                  type: 'checkbox',
                  defaultValue: true,
                  label: 'Aktifkan Sitemap',
                },
              ],
            },
          ],
        },
        {
          label: 'Deploy',
          fields: [
            {
              name: 'deploy',
              type: 'group',
              label: 'Deploy Cloudflare Pages',
              fields: [
                {
                  name: 'hookUrl',
                  type: 'text',
                  label: 'Deploy Hook URL',
                  access: {
                    read: canManageSites,
                    update: canManageSites,
                  },
                  admin: {
                    description:
                      'Secret. Hanya superadmin/operator yang dapat melihat dan mengubah. Contoh: https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/...',
                  },
                },
                {
                  name: 'projectName',
                  type: 'text',
                  label: 'Nama Project Cloudflare Pages',
                  admin: { placeholder: 'web-kala' },
                },
              ],
            },
          ],
        },
        {
          label: 'Brand',
          fields: [
            {
              name: 'brand',
              type: 'group',
              label: 'Identitas Visual',
              fields: [
                { name: 'logoUrl', type: 'text', label: 'URL Logo' },
                { name: 'primaryColor', type: 'text', label: 'Warna Primer' },
                { name: 'accentColor', type: 'text', label: 'Warna Aksen' },
              ],
            },
          ],
        },
      ],
    },
  ],
}

