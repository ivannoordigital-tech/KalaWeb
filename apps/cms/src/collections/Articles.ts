import { APIError, type CollectionConfig } from 'payload'
import { BlocksFeature, EXPERIMENTAL_TableFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { faqBlock } from '../blocks/faqBlock'
import { validateArticleDoc } from '../utilities/pageBuilderValidators'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { buildSeoFields } from '../fields/seoFields'
import { seoScoreField, seoAuditFields } from '../fields/seoAuditFields'
import { articleSeoAdapter, calculateSeoScore } from '../lib/seo-engine'
import { canManageArticles, getUserRole } from '../access/roles'
import { formatSlug } from '../utilities/formatSlug'
import { siteField } from '../fields/siteField'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'
import { cancelPendingScheduledEvents } from '../utilities/scheduledPublish'
import { syncArticlePublishSchedule } from '../utilities/articleSchedule'
import { shouldCancelScheduleOnChange } from '../utilities/scheduleLifecycle'
import { heroImageAltError } from '../lib/heroImageAlt'

export const Articles: CollectionConfig = {
  slug: 'articles',
  labels: {
    singular: 'Artikel Edukasi',
    plural: 'Artikel Edukasi',
  },
  admin: {
    group: 'Konten & Blog',
    useAsTitle: 'title',
    baseFilter: activeSiteFilter(),
    components: {
      beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner'],
      edit: {
        beforeDocumentControls: ['/components/admin/ArticleViewButton#ArticleViewButton'],
        PublishButton: '/components/admin/ArticlePublishButton#ArticlePublishButton',
        Status: '/components/admin/ArticleStatus#ArticleStatus',
      },
      views: {
        list: {
          Component: '/components/admin/ArticleListView#ArticleListView',
        },
      },
    },
    defaultColumns: ['title', 'author', 'category', 'tags', 'pubDate', '_status'],
    hidden: ({ user }) => {
      const role = getUserRole(user)
      return role === 'midwife_coordinator'
    },
    preview: (doc) => {
      if (!doc?.id) return null
      const cmsUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'https://admin.kalababyspa.com'
      return `${cmsUrl}/api/preview-redirect?collection=articles&id=${doc.id}`
    },
  },
  access: {
    read: scopedReadAccess(({ req: { user } }) => {
      // Dokumen draft tidak boleh terekspos ke publik/API anonim.
      if (user) return true;
      return { _status: { equals: 'published' } };
    }),
    create: canManageArticles,
    update: scopedMutationAccess(canManageArticles),
    delete: scopedMutationAccess(canManageArticles),
  },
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
  indexes: [
    {
      fields: ['site', 'slug'],
      unique: true,
    },
  ],
  hooks: {
    beforeValidate: [
      async ({ data, req }) => {
        // Otomatis buat slug dari judul jika masih kosong
        if (data && !data.slug && data.title) {
          data.slug = formatSlug(data.title)
        }
        // Kategori kini teks bebas: rapikan otomatis menjadi slug
        // ("Balita Sehat" -> "balita-sehat") agar filter/breadcrumb konsisten.
        if (data && typeof data.category === 'string' && data.category.trim()) {
          data.category = formatSlug(data.category)
        }
        // Nama penulis default mengikuti akun yang login (bisa ditimpa manual).
        if (data && !String(data.author || '').trim() && (req.user as any)?.name) {
          data.author = String((req.user as any).name)
        }
        await ensureSiteFromRequest(data, req)
        return data
      },
    ],
    beforeChange: [
      async ({ data, req, operation, originalDoc }) => {
        // P0-2b: akun agen otomasi (bot) hanya boleh bekerja sebagai DRAF.
        // Menolak publish langsung dan edit artikel terbit tanpa mode draf.
        // Job schedulePublish juga dijalankan sebagai pengguna penjadwal,
        // sehingga penjadwalan oleh bot ikut gagal (fail-closed) di sini.
        if (getUserRole(req?.user) === 'automation') {
          const isDraftRequest = Boolean((req as any)?.query?.draft)
          const wantsPublished = (data as any)?._status === 'published'
          const editsPublishedLive = originalDoc?._status === 'published' && !isDraftRequest
          if (wantsPublished || editsPublishedLive) {
            throw new APIError(
              'Akun agen otomasi tidak boleh mempublikasikan atau mengubah artikel yang sudah terbit. Simpan sebagai draf (?draft=true); publish dilakukan manusia.',
              403,
            )
          }
        }
        // Otomatis perbarui tanggal pembaruan saat dokumen diubah
        if (operation === 'update') {
          data.updatedDate = new Date().toISOString()
        }

        // Penulis otomatis mengikuti profil bidan terpilih (relasi authorMidwife):
        // nama byline dan gelar diambil dari dokumen midwives agar tidak perlu
        // edit teks manual per artikel. Bila relasi kosong, teks author/title
        // yang sudah ada dipertahankan apa adanya (tidak ditimpa kosong).
        const authorRel = (data as any)?.authorMidwife
        const authorRelId =
          authorRel && typeof authorRel === 'object' ? authorRel.id : authorRel
        if (authorRelId != null && authorRelId !== '') {
          try {
            const midwife: any = await req.payload.findByID({
              collection: 'midwives',
              id: authorRelId,
              depth: 0,
              overrideAccess: true,
            })
            if (midwife?.name) {
              data.author = midwife.name
            }
            const midwifeTitle =
              typeof midwife?.title === 'string' ? midwife.title.trim() : ''
            if (midwifeTitle) {
              data.authorTitle = midwife.title
            } else if ((originalDoc as any)?.authorTitle) {
              data.authorTitle = (originalDoc as any).authorTitle
            } else if (!String((data as any).authorTitle || '').trim()) {
              data.authorTitle = 'Bidan'
            }
          } catch (err) {
            // Relasi tidak valid ditangani validasi field Payload; jangan crash.
            req.payload.logger.warn(
              { err },
              '[Articles] Gagal mengambil profil bidan penulis dari authorMidwife',
            )
          }
        }

        // DAT-008: Cegah overwrite antar editor (Optimistic Lock)
        if (originalDoc?.updatedAt && (data as any)?._expectedUpdatedAt) {
          const originalTime = new Date(originalDoc.updatedAt).getTime()
          const expectedTime = new Date((data as any)._expectedUpdatedAt).getTime()
          if (originalTime > expectedTime) {
            throw new APIError('Konflik Simpan Terdeteksi: Dokumen ini telah diperbarui oleh pengguna lain. Silakan muat ulang halaman.', 409)
          }
        }

        // ED-001: Validasi kelengkapan konten saat publish (ED-003 guard klaim medis deprecated 2026-12-30)
        const { isValid, errors, warnings } = validateArticleDoc(data)
        if (!isValid) {
          throw new APIError(`[Validasi Publikasi Artikel Gagal]:\n• ${errors.join('\n• ')}`, 400)
        }
        if (warnings.length > 0) {
          req.payload.logger.warn({ warnings }, '[Article Validation Warnings]')
        }

        // Slug artikel selalu datar: /blog/{slug}. Tidak ada URL bertingkat untuk artikel.

        try {
          const normalized = articleSeoAdapter(data)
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
          req.payload.logger.error({ err }, 'Error auditing SEO for article')
        }
        return data
      },
    ],
    // P0-2b: bot otomasi tidak boleh menghapus artikel apa pun.
    beforeDelete: [
      async ({ req }) => {
        if (getUserRole(req?.user) === 'automation') {
          throw new APIError('Akun agen otomasi tidak boleh menghapus artikel.', 403)
        }
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        const isNowPublished = doc._status === 'published' || doc.status === 'published'
        const wasPublished = previousDoc?._status === 'published' || previousDoc?.status === 'published'
        const enteredTrash = Boolean((doc as any)?.deletedAt) && !Boolean((previousDoc as any)?.deletedAt)
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site)

        // Simpan draf (?draft=true) pada artikel yang sudah terbit tidak boleh
        // dianggap unpublish — versi terbit di website tetap aktif.
        const isDraftSave = Boolean((req as any)?.query?.draft) && !isNowPublished

        // Guard: saat dokumen published masuk Sampah, picu deploy DELETE (sama seperti
        // afterDelete) dan lewati logika publish/unpublish biasa agar tidak dobel deploy.
        if (!isDraftSave) {
          if (enteredTrash && (isNowPublished || wasPublished)) {
            triggerCloudflareDeploy({ resource: 'Articles', action: 'delete', slug: doc.slug, ...deployTarget })
          } else if (isNowPublished && !wasPublished) {
            triggerCloudflareDeploy({ resource: 'Articles', action: 'publish', slug: doc.slug, ...deployTarget })
          } else if (!isNowPublished && wasPublished) {
            triggerCloudflareDeploy({ resource: 'Articles', action: 'unpublish', slug: doc.slug, ...deployTarget })
          } else if (isNowPublished && wasPublished) {
            triggerCloudflareDeploy({ resource: 'Articles', action: 'publish', slug: doc.slug, ...deployTarget })
          }
        }

        const scheduleDecision = shouldCancelScheduleOnChange({ doc: doc as any, previousDoc: previousDoc as any, req: req as any })
        if (scheduleDecision.cancel) {
          try {
            await cancelPendingScheduledEvents(req.payload, {
              collection: 'articles',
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

        // Satu sumber kebenaran: Tanggal Terbit (pubDate) menentukan jadwal
        // terbit artikel draft. Tidak perlu aksi "Jadwalkan Publikasi" terpisah.
        try {
          const syncResult = await syncArticlePublishSchedule({
            payload: req.payload,
            req,
            doc: doc as any,
          })
          if (syncResult.action !== 'none' && syncResult.action !== 'keep') {
            req.payload.logger.info(
              { docId: doc.id, action: syncResult.action, waitUntil: syncResult.waitUntil },
              '[Schedule] Sinkronisasi jadwal artikel dari Tanggal Terbit',
            )
          }
        } catch (err) {
          req.payload.logger.error({ err, docId: doc.id }, '[Schedule] Gagal menyinkronkan jadwal artikel')
          throw new APIError(
            'Artikel tersimpan, tetapi jadwal terbit gagal disinkronkan dengan Tanggal Terbit. Periksa kembali Tanggal Terbit lalu simpan ulang.',
            500,
          )
        }

        // DAT-007: Otomatis buat pengalihan URL 301 saat slug artikel berubah.
        const prevPath = previousDoc?.slug
        const nextPath = doc.slug
        if (prevPath && nextPath && prevPath !== nextPath) {
          try {
            await req.payload.create({
              collection: 'redirects',
              data: {
                from: `/blog/${prevPath}`,
                to: `/blog/${nextPath}`,
                type: '301',
                active: true,
                ...((doc as any).site ? { site: (doc as any).site } : {}),
                notes: 'Auto-redirect perubahan slug artikel',
              },
              req,
            })
            req.payload.logger.info(`[Auto-Redirect] Dibuat redirect /blog/${prevPath} -> /blog/${nextPath}`)
          } catch (e: any) {
            req.payload.logger.warn(`[Auto-Redirect] Gagal membuat redirect: ${e.message}`)
          }
        }
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        const wasPublished = doc._status === 'published' || doc.status === 'published'
        if (wasPublished) {
          const deployTarget = await resolveSiteDeploy(req, (doc as any).site)
          triggerCloudflareDeploy({ resource: 'Articles', action: 'delete', slug: doc.slug, ...deployTarget })
        }

        try {
          await cancelPendingScheduledEvents(req.payload, {
            collection: 'articles',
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
          label: 'Konten Artikel',
          fields: [
            {
              name: 'title',
              type: 'text',
              required: true,
              label: 'Judul Artikel',
              admin: {
                description: 'Judul artikel yang edukatif dan menenangkan Bunda.',
                placeholder: 'Cara Mengatasi Bayi Kolik Malam Hari: Panduan Bidan Tenangkan Tangisan Si Kecil',
              },
            },
            {
              name: 'content',
              type: 'richText',
              label: 'Isi Konten Artikel Lengkap',
              // Blok FAQ didaftarkan khusus untuk editor artikel sehingga otomatis
              // muncul di slash menu "/" Payload Lexical.
              // PENTING: editor tingkat field menggantikan konfigurasi global,
              // jadi EXPERIMENTAL_TableFeature wajib disertakan ulang di sini
              // (sama seperti payload.config.ts) — tanpa itu artikel bertabel
              // crash di admin: "Minified Lexical error #17" (@lexical/table).
              editor: lexicalEditor({
                features: ({ defaultFeatures }) => [
                  ...defaultFeatures,
                  EXPERIMENTAL_TableFeature(),
                  BlocksFeature({ blocks: [faqBlock] }),
                ],
                admin: {
                  placeholder:
                    'Mulai menulis konten di sini... (Tekan "/" untuk opsi format teks, subjudul, daftar poin, tabel, FAQ, atau kutipan)',
                },
              }),
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Editor teks lengkap artikel. Tekan "/" untuk menyisipkan subjudul (H2/H3), daftar poin, kutipan, tabel, atau Blok FAQ.',
              },
            },
            {
              name: 'description',
              type: 'textarea',
              required: true,
              label: 'Ringkasan Deskripsi Artikel',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Ringkasan isi artikel (1–2 paragraf) untuk pembuka dan cuplikan kartu blog.',
                placeholder: 'Tulis ringkasan singkat artikel di sini...',
              },
            },
            {
              name: 'quickSummary',
              type: 'textarea',
              label: 'Ringkasan Cepat',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                components: {
                  Field: '/components/admin/QuickSummaryField#QuickSummaryField',
                },
                description:
                  'Satu poin per baris (maksimal 4). Tampil sebagai kartu "Ringkasan Cepat" di awal artikel. Kosongkan bila tidak dipakai.',
              },
            },
            {
              name: 'tags',
              type: 'textarea',
              label: 'Tags',
              admin: {
                disableListFilter: true,
                rows: 2,
                description:
                  'Label topik artikel. Cukup satu field teks, pisahkan tiap tag dengan koma. Dipakai untuk daftar artikel dan pencocokan artikel terkait.',
                placeholder: 'pijat bayi, kolik, tidur bayi',
              },
            },
            {
              name: 'heroImage',
              type: 'upload',
              relationTo: 'media',
              label: 'Foto Sampul Utama (Hero Image)',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Unggah foto resmi bidan / perawatan bayi (format WebP/JPG/PNG).',
              },
            },
            {
              name: 'heroImageAlt',
              type: 'text',
              label: 'Alt Text Foto Sampul (Wajib untuk Aksesibilitas & SEO)',
              validate: (_val: unknown, { data, siblingData }: { data?: Record<string, unknown>; siblingData?: Record<string, unknown> }) =>
                heroImageAltError({ ...(data || {}), ...(siblingData || {}) }) ?? true,
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.',
                placeholder: 'Deskripsikan isi gambar...',
              },
            },
            {
              name: 'heroImageUrlFallback',
              type: 'text',
              label: 'URL Gambar Sampul Fallback (Opsional)',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'URL gambar cadangan jika tidak mengunggah file media (misal: /images/blog/bayi-kolik.svg).',
              },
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
              name: 'keywords',
              type: 'textarea',
              label: 'Target Kata Kunci Tambahan',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                rows: 2,
                description: 'Satu field teks, pisahkan tiap kata kunci dengan koma.',
                placeholder: 'pijat bayi homecare, pijat kolik ILU, bidan homecare surabaya',
              },
            },
          ],
        },
        {
          label: 'Penulis',
          fields: [
            {
              name: 'author',
              type: 'text',
              required: true,
              defaultValue: ({ user }) => (user as any)?.name || '',
              label: 'Nama Penulis (Bidan Ber-STR)',
              admin: {
                description:
                  'Otomatis diisi dari relasi "Bidan Penulis (Relasi Profil)" bila dipilih; bila tidak, mengikuti akun yang sedang login. Ubah hanya jika artikel ditulis oleh orang lain.',
              },
            },
            {
              name: 'authorMidwife',
              type: 'relationship',
              relationTo: 'midwives',
              label: 'Bidan Penulis (Relasi Profil)',
              admin: {
                description:
                  'Nama penulis, gelar, byline, dan schema mengikuti profil /bidan/{slug}/. Kosongkan bila penulis belum punya profil.',
              },
            },
            {
              name: 'authorTitle',
              type: 'text',
              defaultValue: 'Bidan Praktisi Homecare Kala',
              required: true,
              label: 'Gelar / Jabatan Penulis',
              admin: {
                hidden: true,
              },
            },
          ],
        },
      ],
    },
    // Sidebar fields (Selalu terlihat di sisi kanan saat mengedit tab apapun)
    siteField,
    {
      name: 'category',
      type: 'text',
      required: true,
      defaultValue: 'bayi',
      label: 'Kategori Artikel',
      admin: {
        position: 'sidebar',
        components: {
          Field: '/components/admin/CategoryField#CategoryField',
          afterInput: [
            '/components/admin/PublishChecklistPanel#PublishChecklistPanel',
            '/components/admin/WhyLivePanel#WhyLivePanel',
            '/components/admin/OneClickRollbackButton#OneClickRollbackButton',
          ],
        },
        description:
          'Pilih kategori yang ada atau ketik kategori baru (tambah kategori): huruf kecil dengan tanda hubung, mis. "balita-sehat".',
      },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: false,
      label: 'Slug URL (/blog/[slug])',
      admin: {
        position: 'sidebar',
        description: 'Alamat URL artikel (otomatis terisi dari judul jika kosong).',
        placeholder: 'cara-mengatasi-bayi-kolik',
      },
    },
    {
      name: 'pubDate',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      label: 'Tanggal Terbit',
      admin: {
        position: 'sidebar',
        description:
          'Tanggal dan jam artikel terbit di website. Jika diisi waktu di masa depan lalu disimpan, artikel otomatis dijadwalkan terbit pada tanggal tersebut (tanpa perlu menu jadwal terpisah).',
        components: {
          afterInput: ['/components/admin/ArticleScheduleHint#ArticleScheduleHint'],
        },
      },
    },
    {
      name: 'updatedDate',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      label: 'Tanggal Pembaruan Terakhir',
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Otomatis diperbarui setiap kali artikel disimpan.',
      },
    },
    {
      name: 'isSticky',
      type: 'checkbox',
      defaultValue: false,
      label: 'Sematkan di Atas (Sticky)',
      admin: {
        position: 'sidebar',
        description: 'Artikel tersemat tampil paling atas di daftar blog, mendahului urutan tanggal.',
      },
    },
    // [AG] Target panduan untuk halaman Loyalty Program (/loyalty/:phone)
    {
      type: 'collapsible',
      label: 'Khusus Loyalty',
      admin: {
        position: 'sidebar',
        initCollapsed: true,
      },
      fields: [
        {
          name: 'showInLoyaltyGuidance',
          type: 'checkbox',
          defaultValue: false,
          label: '[AG] Tampilkan di Panduan Kartu Loyalty',
          admin: {
            description: 'Opt-in: hanya artikel edukasi yang dicentang yang tampil di halaman loyalty customer.',
          },
        },
        {
          name: 'minAgeMonths',
          type: 'number',
          min: 0,
          max: 180,
          label: '[AG] Usia Minimal Bayi/Anak (Bulan)',
          admin: {
            condition: (data) => Boolean(data?.showInLoyaltyGuidance),
          },
        },
        {
          name: 'maxAgeMonths',
          type: 'number',
          min: 0,
          max: 180,
          label: '[AG] Usia Maksimal Bayi/Anak (Bulan)',
          admin: {
            condition: (data) => Boolean(data?.showInLoyaltyGuidance),
          },
          validate: (val: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
            if (val != null && siblingData?.minAgeMonths != null && Number(val) < Number(siblingData.minAgeMonths)) {
              return 'Usia maksimal harus >= usia minimal.'
            }
            return true
          },
        },
        {
          name: 'targetMomStage',
          type: 'select',
          options: [
            { label: 'Semua Tahap Ibu', value: 'any' },
            { label: 'Ibu Hamil', value: 'pregnant' },
            { label: 'Ibu Nifas / Postpartum', value: 'postpartum' },
            { label: 'Ibu Menyusui / Laktasi', value: 'lactating' },
          ],
          label: '[AG] Target Tahap Ibu (Opsional)',
          admin: {
            condition: (data) => Boolean(data?.showInLoyaltyGuidance),
          },
        },
      ],
    },
    seoScoreField,
    seoAuditFields,
  ],
}
