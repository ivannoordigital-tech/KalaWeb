import { APIError, type CollectionConfig } from 'payload'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { buildSeoFields } from '../fields/seoFields'
import { seoScoreField, seoAuditFields } from '../fields/seoAuditFields'
import { pageSeoAdapter, calculateSeoScore } from '../lib/seo-engine'
import { canManagePagesAndLPs, getUserRole, isTechnicalRole } from '../access/roles'
import { allBlocks } from '../blocks'
import { validatePageBuilderDoc } from '../utilities/pageBuilderValidators'
import { validatePageLayoutHtml } from '../utilities/validateHtmlBlock'
import { formatSlug } from '../utilities/formatSlug'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'
import { createSlugChangeRedirect } from '../utilities/autoRedirect'
import { cancelPendingScheduledEvents } from '../utilities/scheduledPublish'
import { shouldCancelScheduleOnChange } from '../utilities/scheduleLifecycle'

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
  'tim-bidan',
  '404',
  'rss.xml',
  'sitemap.xml',
  'sitemap-index.xml',
]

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
    components: {
      beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner'],
      views: {
        list: {
          Component: '/components/admin/PagesListView#PagesListView',
        },
      },
    },
    defaultColumns: ['title', 'site', 'slug', 'pageType', 'pageLayout', 'seoScore', 'updatedAt', '_status'],
    hidden: ({ user }) => {
      const role = getUserRole(user)
      return role === 'author' || role === 'midwife_coordinator' || role === 'automation'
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
    read: scopedReadAccess(({ req: { user } }) => {
      // Hanya halaman published yang boleh diakses anonim.
      if (user) return true;
      return { _status: { equals: 'published' } };
    }),
    create: canManagePagesAndLPs,
    update: scopedMutationAccess(canManagePagesAndLPs),
    delete: scopedMutationAccess(canManagePagesAndLPs),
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

        // MULTI-SITE-004: halaman baru mengikuti situs aktif di admin, fallback `main`.
        await ensureSiteFromRequest(data, req)

        // T1.7: Jika dibuat dengan `template` dan `layout` masih kosong, salin dari PageTemplate.
        if (data?.template && (!Array.isArray(data.layout) || data.layout.length === 0)) {
          const templateId =
            typeof data.template === 'object' ? (data.template as any).id : data.template
          if (templateId) {
            try {
              const tpl = await req.payload.findByID({
                collection: 'page-templates',
                id: templateId,
                depth: 0,
                overrideAccess: true,
              })
              if (tpl && Array.isArray((tpl as any).layout) && (tpl as any).layout.length > 0) {
                data.layout = (tpl as any).layout.map((block: any) => {
                  const { id: _ignored, ...rest } = block || {}
                  return rest
                })
              }
              if ((tpl as any)?.defaultPageType && !data.pageType) {
                data.pageType = (tpl as any).defaultPageType
              }
              if ((tpl as any)?.defaultPageLayout && !data.pageLayout) {
                data.pageLayout = (tpl as any).defaultPageLayout
              }
            } catch {
              // Abaikan jika template tidak ditemukan; validasi lain akan menangani.
            }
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
        const enteredTrash = Boolean((doc as any)?.deletedAt) && !Boolean((previousDoc as any)?.deletedAt)
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site)

        // Simpan draf (?draft=true) pada halaman yang sudah terbit tidak boleh
        // dianggap unpublish — versi terbit di website tetap aktif.
        const isDraftSave = Boolean((req as any)?.query?.draft) && !isNowPublished

        // Guard: saat dokumen published masuk Sampah, picu deploy DELETE (sama seperti
        // afterDelete) dan lewati logika publish/unpublish biasa agar tidak dobel deploy.
        if (!isDraftSave) {
          if (enteredTrash && (isNowPublished || wasPublished)) {
            triggerCloudflareDeploy({ resource: 'Pages', action: 'delete', slug: doc.slug, ...deployTarget })
          } else if (isNowPublished && !wasPublished) {
            triggerCloudflareDeploy({ resource: 'Pages', action: 'publish', slug: doc.slug, ...deployTarget })
          } else if (!isNowPublished && wasPublished) {
            triggerCloudflareDeploy({ resource: 'Pages', action: 'unpublish', slug: doc.slug, ...deployTarget })
          } else if (isNowPublished && wasPublished) {
            triggerCloudflareDeploy({ resource: 'Pages', action: 'publish', slug: doc.slug, ...deployTarget })
          }
        }

        const scheduleDecision = shouldCancelScheduleOnChange({ doc: doc as any, previousDoc: previousDoc as any, req: req as any })
        if (scheduleDecision.cancel) {
          try {
            await cancelPendingScheduledEvents(req.payload, {
              collection: 'pages',
              docId: doc.id,
            })
          } catch (err) {
            req.payload.logger.error(
              { err, docId: doc.id, reason: scheduleDecision.reason },
              '[Schedule] Gagal membatalkan jadwal tertunda',
            )
            throw new APIError(
              'Perubahan disimpan namun jadwal tertunda gagal dibatalkan. Periksa kembali jadwal dokumen ini.',
              500,
            )
          }
        }

        // T2.5: Auto-redirect 301 saat slug halaman berubah
        if (
          previousDoc?.slug &&
          doc?.slug &&
          previousDoc.slug !== doc.slug &&
          (isNowPublished || wasPublished)
        ) {
          const oldPath =
            previousDoc.pageType === 'landing' ? `/sales/${previousDoc.slug}` : `/${previousDoc.slug}`
          const newPath = doc.pageType === 'landing' ? `/sales/${doc.slug}` : `/${doc.slug}`
          await createSlugChangeRedirect({
            payload: req.payload,
            site: (doc as any).site,
            oldPath,
            newPath,
            notes: `Auto-redirect halaman ID ${doc.id} saat slug berubah`,
          })
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        if (doc._status === 'published') {
          const deployTarget = await resolveSiteDeploy(req, (doc as any).site)
          triggerCloudflareDeploy({ resource: 'Pages', action: 'delete', slug: doc.slug, ...deployTarget })
        }

        try {
          await cancelPendingScheduledEvents(req.payload, {
            collection: 'pages',
            docId: doc.id,
          })
        } catch (err) {
          req.payload.logger.error({ err, docId: doc.id }, '[Schedule] Gagal membatalkan jadwal tertunda setelah delete')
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
                disableListColumn: true,
                disableListFilter: true,
                description: 'Penjelasan singkat isi halaman untuk pembuka dan cuplikan mesin pencari.',
              },
            },
            {
              name: 'heroImage',
              type: 'upload',
              relationTo: 'media',
              label: 'Foto / Banner Utama Halaman (Opsional)',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Unggah foto banner atas halaman (format WebP/JPG/PNG).',
              },
            },
            // T1.3: Arsip konten teks bebas legacy (read-only, khusus superadmin)
            {
              name: 'content',
              type: 'richText',
              label: 'Arsip Konten Lama (Read-Only)',
              admin: {
                readOnly: true,
                disableListColumn: true,
                disableListFilter: true,
                condition: (_data, _siblingData, { user }) => getUserRole(user) === 'superadmin',
                description:
                  'Arsip konten teks bebas sebelum migrasi ke RichTextBlock. Hanya tampil untuk superadmin.',
              },
            },
            // T1.1: Builder Visual selalu aktif (tanpa editorMode)
            {
              name: 'builder',
              type: 'ui',
              admin: {
                disableListColumn: true,
                components: {
                  Field: '/components/admin/builder/BuilderField#BuilderField',
                },
              },
            },
            // T1.8: Mode Lanjutan (form blok klasik) hanya untuk role teknis
            {
              name: 'layout',
              type: 'blocks',
              label: 'Mode Lanjutan: Form Blok Klasik (Khusus Role Teknis)',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                condition: (_data, _siblingData, { user }) => isTechnicalRole(user),
                description:
                  'Form blok klasik untuk inspeksi/edit teknis. Operator non-teknis menggunakan Builder Visual di atas.',
              },
              blocks: allBlocks,
            },
            // T1.4: Group Pengaturan Iklan (hanya muncul jika pageType === 'landing')
            {
              type: 'collapsible',
              label: 'Pengaturan Iklan',
              admin: {
                condition: (data) => data?.pageType === 'landing',
                initCollapsed: false,
              },
              fields: [
                {
                  name: 'refCode',
                  type: 'text',
                  label: 'Kode Pelacak WhatsApp (Ref Code)',
                  admin: {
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
                    description: 'Pilih sistem analitik iklan yang aktif untuk halaman ini.',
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
              ],
            },
            // T1.5 & T1.8: Preset Tata Letak di Mode Lanjutan (khusus role teknis; operator pakai Template)
            {
              type: 'collapsible',
              label: 'Pengaturan Tata Letak Lanjutan (Khusus Role Teknis)',
              admin: {
                condition: (_data, _siblingData, { user }) => isTechnicalRole(user),
                initCollapsed: true,
              },
              fields: [
                {
                  name: 'pageLayout',
                  type: 'radio',
                  label: 'Preset Tata Letak Halaman (Layout)',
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
                      'Diatur otomatis oleh Template Halaman; ubah manual hanya bila diperlukan.',
                  },
                },
              ],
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
            {
              ...seoScoreField,
              admin: {
                ...seoScoreField.admin,
                position: undefined,
              },
            },
            seoAuditFields,
          ],
        },
      ],
    },
    // T1.6: Sidebar ringkas (≤ 5 item: _status bawaan + site, slug, template, pageType)
    {
      name: 'site',
      type: 'relationship',
      relationTo: 'sites',
      required: true,
      label: 'Situs',
      admin: {
        position: 'sidebar',
        description:
          'Situs tempat halaman ini tayang. Slug hanya unik di dalam situs yang sama.',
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
          'Alamat URL halaman. Otomatis dibuat dari judul jika kosong. Gunakan "home" untuk beranda utama.',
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
      name: 'template',
      type: 'relationship',
      relationTo: 'page-templates',
      required: false,
      label: 'Template Halaman',
      admin: {
        position: 'sidebar',
        description: 'Pilih template untuk menyalin susunan blok dan preset tata letak.',
        components: {
          afterInput: ['/components/admin/TemplatePickerField#TemplatePickerField'],
        },
      },
    },
    {
      name: 'pageType',
      type: 'radio',
      label: 'Tujuan Halaman',
      defaultValue: 'standard',
      options: [
        {
          label: 'Halaman Informasi Umum ([domain]/[slug])',
          value: 'standard',
        },
        {
          label: 'Halaman Penawaran Khusus / Iklan ([domain]/sales/[slug])',
          value: 'landing',
        },
      ],
      admin: {
        position: 'sidebar',
        description: 'Pilih Informasi Umum untuk halaman biasa, atau Penawaran Khusus untuk iklan.',
        components: {
          afterInput: [
            '/components/admin/PublishChecklistPanel#PublishChecklistPanel',
            '/components/admin/WhyLivePanel#WhyLivePanel',
            '/components/admin/OneClickRollbackButton#OneClickRollbackButton',
          ],
        },
      },
    },
  ],
}
