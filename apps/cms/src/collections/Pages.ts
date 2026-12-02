import { APIError, type CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { buildSeoFields } from '../fields/seoFields'
import { seoScoreField, seoAuditFields } from '../fields/seoAuditFields'
import { pageSeoAdapter, calculateSeoScore } from '../lib/seo-engine'
import { canManagePagesAndLPs, getUserRole } from '../access/roles'
import { allBlocks } from '../blocks'
import { validatePageBuilderDoc } from '../utilities/pageBuilderValidators'
import { validatePageLayoutHtml } from '../utilities/validateHtmlBlock'
import { formatSlug } from '../utilities/formatSlug'
import { activeSiteFilter, getActiveSiteId } from '../utilities/activeSite'

const RESERVED_SLUGS = [
  'admin',
  'api',
  'layanan',
  'area',
  'bidan',
  'blog',
  'lp',
  'sales',
  'segera-hadir',
  'tentang-kami',
  'kebijakan-privasi',
  'tim-bidan',
  '404',
  'rss.xml',
  'sitemap.xml',
  'sitemap-index.xml',
]

/**
 * MULTI-SITE-003: resolusi target deploy dari relasi `site`.
 * Field deploy.hookUrl hanya bisa dibaca role admin; local API dengan
 * overrideAccess dipakai karena ini proses internal server.
 */
async function resolveSiteDeploy(req: any, siteRef: any) {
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

export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: {
    singular: 'Halaman',
    plural: 'Semua Halaman',
  },
  admin: {
    group: 'Halaman Website',
    useAsTitle: 'title',
    baseFilter: activeSiteFilter(),
    defaultColumns: ['title', 'site', 'slug', 'pageType', 'pageLayout', 'seoScore', 'updatedAt', '_status'],
    hidden: ({ user }) => {
      const role = getUserRole(user)
      return role === 'author' || role === 'midwife_coordinator'
    },
    preview: (doc) => {
      if (!doc?.id) return null
      const cmsUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'https://admin.kalababyspa.com'
      return `${cmsUrl}/api/preview-redirect?collection=pages&id=${doc.id}`
    },
    // `livePreview` sengaja tidak dipakai: iframe Live Preview Payload tidak
    // menyertakan token preview, sehingga route /editor-view akan menolak (401).
    // Pratinjau draft tersedia lewat PreviewFrame di dalam builder.
  },
  access: {
    read: ({ req: { user } }) => {
      // Hanya halaman published yang boleh diakses anonim.
      if (user) return true;
      return { _status: { equals: 'published' } };
    },
    create: canManagePagesAndLPs,
    update: canManagePagesAndLPs,
    delete: canManagePagesAndLPs,
  },
  // MULTI-SITE-001: slug unik per situs, bukan global.
  indexes: [
    {
      fields: ['site', 'slug'],
      unique: true,
    },
  ],
  versions: {
    drafts: {
      autosave: {
        interval: 1500,
        showSaveDraftButton: true,
      },
      schedulePublish: true,
    },
    maxPerDoc: 25,
  },
  trash: true,
  hooks: {
    beforeOperation: [
      ({ args, operation }) => {
        if (operation === 'create' && (args as any)?.duplicateFromID) {
          if (args.data) {
            if (args.data.title) {
              args.data.title = `${args.data.title} (Salinan Duplikat)`
            }
            args.data.slug = ''
            args.data.refCode = ''
            args.data._status = 'draft'
          }
        }
        return args
      },
    ],
    beforeValidate: [
      async ({ data, req }) => {
        // Otomatis buat slug dari judul jika masih kosong
        if (data && !data.slug && data.title) {
          data.slug = formatSlug(data.title)
        }

        // MULTI-SITE-004: halaman baru mengikuti situs yang aktif di admin.
        if (data && !data.site) {
          const activeSiteId = getActiveSiteId(req)
          if (activeSiteId) {
            data.site = activeSiteId
          }
        }

        // Fallback: halaman baru tanpa site otomatis masuk site `main`.
        // Backfill migration juga mengisi dokumen lama; hook ini menjaga
        // kompatibilitas API/seed yang belum mengirim field site.
        if (data && !data.site) {
          try {
            const main = await req.payload.find({
              collection: 'sites',
              where: { slug: { equals: 'main' } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            if (main.docs?.[0]) {
              data.site = (main.docs[0] as any).id
            }
          } catch {
            // Biarkan validasi required menampilkan pesan yang jelas.
          }
        }

        return data
      },
    ],
    beforeChange: [
      async ({ data, req, originalDoc }) => {
        validatePageLayoutHtml(data)

        // DAT-008: Cegah overwrite antar editor (Optimistic Lock)
        if (originalDoc?.updatedAt && (data as any)?._expectedUpdatedAt) {
          const originalTime = new Date(originalDoc.updatedAt).getTime()
          const expectedTime = new Date((data as any)._expectedUpdatedAt).getTime()
          if (originalTime > expectedTime) {
            throw new APIError('Konflik Simpan Terdeteksi: Dokumen ini telah diperbarui oleh pengguna lain. Silakan muat ulang halaman.', 409)
          }
        }

        const isLanding = data.pageType === 'landing'
        // Auto-generate refCode if empty for landing pages
        if (isLanding && !data.refCode && data.slug) {
          const cleanSlug = String(data.slug).toUpperCase().replace(/[^A-Z0-9]/g, '-')
          const variant = data.variant || 'A'
          data.refCode = `KALA-LP-${cleanSlug}-${variant}`
        }

        const { isValid, errors, warnings } = validatePageBuilderDoc(data, isLanding)
        if (!isValid) {
          throw new APIError(`[Validasi Publikasi Gagal]:\n• ${errors.join('\n• ')}`, 400)
        }
        if (warnings.length > 0) {
          console.warn('[Pages Validation Warnings]:', warnings)
        }

        try {
          const normalized = pageSeoAdapter(data)
          const audit = calculateSeoScore(normalized)
          data.seoScore = audit.score
          data.seoAudit = {
            score: audit.score,
            grade: audit.grade,
            engineVersion: audit.engineVersion || '2.1.0',
            metrics: audit.metrics,
            issues: audit.issues,
            lastAuditedAt: new Date().toISOString(),
          }
        } catch (err) {
          req.payload.logger.error({ err }, 'Error auditing SEO for page')
        }

        return data
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        const isNowPublished = doc._status === 'published'
        const wasPublished = previousDoc?._status === 'published'
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site)

        if (isNowPublished && !wasPublished) {
          triggerCloudflareDeploy({ resource: 'Pages', action: 'publish', slug: doc.slug, ...deployTarget })
        } else if (!isNowPublished && wasPublished) {
          triggerCloudflareDeploy({ resource: 'Pages', action: 'unpublish', slug: doc.slug, ...deployTarget })
        } else if (isNowPublished && wasPublished) {
          triggerCloudflareDeploy({ resource: 'Pages', action: 'publish', slug: doc.slug, ...deployTarget })
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        if (doc._status === 'published') {
          const deployTarget = await resolveSiteDeploy(req, (doc as any).site)
          triggerCloudflareDeploy({ resource: 'Pages', action: 'delete', slug: doc.slug, ...deployTarget })
        }
      },
    ],
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Konten Halaman',
          fields: [
            {
              name: 'title',
              type: 'text',
              required: true,
              label: 'Judul Halaman',
              admin: {
                description: 'Judul utama halaman. Contoh: Promo Spesial Pijat Newborn atau Syarat & Ketentuan.',
                placeholder: 'Promo Spesial Pijat Newborn Homecare Surabaya',
              },
            },
            {
              name: 'description',
              type: 'textarea',
              label: 'Ringkasan Deskripsi Halaman (Opsional)',
              admin: {
                description: 'Penjelasan singkat isi halaman untuk pembuka dan cuplikan mesin pencari.',
              },
            },
            {
              name: 'heroImage',
              type: 'upload',
              relationTo: 'media',
              label: 'Foto / Banner Utama Halaman (Opsional)',
              admin: {
                description: 'Unggah foto banner atas halaman (format WebP/JPG/PNG).',
              },
            },
            // Pilihan Cara Mengisi Konten (Blok atau Teks Bebas)
            {
              name: 'content',
              type: 'richText',
              label: 'Isi Dokumen / Konten Teks Bebas',
              admin: {
                description:
                  'Gunakan untuk halaman informasi umum yang membutuhkan format teks bebas (paragraf, poin daftar, dan subjudul). Jika blok di bawah diisi, susunan blok akan diprioritaskan.',
              },
            },
            // 🧱 Flexible Block-Based Page Builder
            {
              name: 'editorMode',
              type: 'select',
              label: 'Mode Editor Halaman',
              defaultValue: 'builder',
              options: [
                { label: 'Builder Visual (disarankan)', value: 'builder' },
                { label: 'Formulir Blok Klasik', value: 'form' },
              ],
              admin: {
                description:
                  'Builder Visual menyusun halaman dengan pratinjau langsung. Pilih Formulir Blok Klasik jika ingin mengedit lewat form Payload biasa.',
              },
            },
            {
              name: 'builder',
              type: 'ui',
              admin: {
                components: {
                  Field: '/components/admin/builder/BuilderField#BuilderField',
                },
                condition: (data) => data?.editorMode !== 'form',
              },
            },
            {
              name: 'layout',
              type: 'blocks',
              label: 'Susunan Blok Halaman (Page Builder Visual)',
              admin: {
                condition: (data) => data?.editorMode === 'form',
                description:
                  'Mode formulir klasik. Untuk pengalaman drag-and-drop dengan pratinjau langsung, gunakan Builder Visual.',
              },
              blocks: allBlocks,
            },
          ],
        },
        {
          label: 'Optimasi SEO',
          fields: [
            buildSeoFields({
              titleSourceField: 'title',
              descriptionSourceField: 'description',
              position: 'main',
            }),
          ],
        },
        {
          label: 'Tata Letak & Pelacakan',
          fields: [
            {
              name: 'pageLayout',
              type: 'radio',
              label: 'Pilihan Tata Letak Halaman (Layout)',
              defaultValue: 'default',
              options: [
                {
                  label: 'Standar Website (Lengkap dengan navigasi atas dan footer bawaan)',
                  value: 'default',
                },
                {
                  label: 'Kanvas Bersih (100% Kosong tanpa navigasi & footer — cocok untuk penawaran iklan)',
                  value: 'canvas',
                },
                {
                  label: 'Lebar Penuh Layar (Memenuhi layar dengan navigasi atas dan footer)',
                  value: 'full_width',
                },
              ],
              admin: {
                description:
                  '• Standar: Layout bawaan web dengan navbar & footer.\n• Kanvas Bersih: 100% blank canvas tanpa header/footer untuk fokus konversi.\n• Lebar Penuh: Konten melebar penuh dengan header/footer tema.',
              },
            },
            {
              name: 'showWhatsAppCta',
              type: 'checkbox',
              defaultValue: true,
              label: 'Tampilkan Tombol Konsultasi WhatsApp di Bawah Halaman',
              admin: {
                description: 'Centang jika ingin menyertakan tombol WhatsApp resmi di bagian akhir halaman.',
              },
            },
            {
              name: 'whatsappCustomMessage',
              type: 'text',
              label: 'Pesan Otomatis WhatsApp (Opsional)',
              admin: {
                description:
                  'Teks pesan otomatis saat pasien menekan tombol WA. Contoh: Halo Bidan Kala, saya mau tanya promo newborn',
              },
            },
            // Pelacakan Khusus Iklan
            {
              name: 'refCode',
              type: 'text',
              label: 'Kode Pelacak WhatsApp (Ref Code)',
              admin: {
                condition: (data) => data?.pageType === 'landing',
                description: 'Kode unik otomatis pelacak pesan WA masuk. Contoh: KALA-LP-PROMO-A',
                placeholder: 'Otomatis dibuat jika kosong',
              },
            },
            {
              name: 'variant',
              type: 'select',
              label: 'Varian Halaman (A/B Test)',
              defaultValue: 'A',
              options: [
                { label: 'Varian A (Kontrol Utama)', value: 'A' },
                { label: 'Varian B (Uji)', value: 'B' },
                { label: 'Varian C (Eksperimen)', value: 'C' },
              ],
              admin: {
                condition: (data) => data?.pageType === 'landing',
                description: 'Identifikasi varian untuk evaluasi efektivitas iklan.',
              },
            },
            {
              name: 'activePixels',
              type: 'select',
              hasMany: true,
              label: 'Pelacak Iklan Aktif (Pixels)',
              defaultValue: ['meta', 'google'],
              options: [
                { label: 'Meta Ads (Facebook & Instagram)', value: 'meta' },
                { label: 'Google Ads & GTM (Tag Manager/AdWords)', value: 'google' },
                { label: 'TikTok Ads', value: 'tiktok' },
                { label: 'Google Analytics 4 (GA4)', value: 'ga4' },
                { label: 'Microsoft Clarity', value: 'clarity' },
              ],
              admin: {
                condition: (data) => data?.pageType === 'landing',
                description: 'Pilih sistem analitik iklan yang aktif untuk halaman ini.',
              },
            },
          ],
        },
      ],
    },
    // Sidebar fields (Selalu terlihat di sisi kanan)
    {
      name: 'site',
      type: 'relationship',
      relationTo: 'sites',
      // Tidak `required` di schema agar API/seed lama tetap kompatibel.
      // Hook beforeValidate mengisi `main` bila kosong, dan admin tetap
      // menampilkan field ini di sidebar.
      required: false,
      label: 'Situs',
      admin: {
        position: 'sidebar',
        description:
          'Situs tempat halaman ini tayang. Slug hanya unik di dalam situs yang sama. Kosong = otomatis main.',
      },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: false,
      label: 'Slug URL ([domain]/[slug])',
      admin: {
        position: 'sidebar',
        description:
          'Alamat URL halaman (huruf kecil dan tanda hubung). Otomatis dibuat dari judul jika kosong. Gunakan slug "home" untuk menjadikan halaman ini sebagai BERANDA UTAMA (tampil di kalababyspa.com/).',
        placeholder: 'promo-newborn',
      },
      validate: (val: any) => {
        if (!val) return 'Slug URL wajib diisi.'
        const cleanSlug = String(val).toLowerCase().trim()
        if (RESERVED_SLUGS.includes(cleanSlug)) {
          return `Slug "${cleanSlug}" sudah dipakai oleh sistem web. Silakan gunakan nama slug lain.`
        }
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug)) {
          return 'Slug hanya boleh menggunakan huruf kecil, angka, dan tanda hubung (-).'
        }
        return true
      },
    },
    {
      name: 'pageType',
      type: 'radio',
      label: 'Tujuan Halaman',
      defaultValue: 'standard',
      options: [
        {
          label: 'Halaman Informasi Umum (kalababyspa.com/[slug])',
          value: 'standard',
        },
        {
          label: 'Halaman Penawaran Khusus / Iklan (kalababyspa.com/sales/[slug])',
          value: 'landing',
        },
      ],
      admin: {
        position: 'sidebar',
        description:
          '• Halaman Biasa: Untuk konten web profil, info klinik, syarat layanan.\n• Halaman Iklan: Untuk kampanye iklan berbayar dengan pelacakan WhatsApp & Pixel.',
      },
    },
    seoScoreField,
    seoAuditFields,
  ],
}
