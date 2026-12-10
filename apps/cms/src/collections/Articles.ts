import { APIError, type CollectionConfig } from 'payload'
import { validateArticleDoc } from '../utilities/pageBuilderValidators'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { buildSeoFields } from '../fields/seoFields'
import { seoScoreField, seoAuditFields } from '../fields/seoAuditFields'
import { articleSeoAdapter, calculateSeoScore } from '../lib/seo-engine'
import { canManageArticles, getUserRole, isTechnicalRole } from '../access/roles'
import { formatSlug } from '../utilities/formatSlug'
import { siteField } from '../fields/siteField'
import { activeSiteFilter, ensureSiteFromRequest, scopedMutationAccess, scopedReadAccess } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'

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
    },
    defaultColumns: ['title', 'site', 'category', 'seoScore', 'pubDate', '_status'],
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
        // Otomatis perbarui tanggal pembaruan saat dokumen diubah
        if (operation === 'update') {
          data.updatedDate = new Date().toISOString()
        }

        // DAT-008: Cegah overwrite antar editor (Optimistic Lock)
        if (originalDoc?.updatedAt && (data as any)?._expectedUpdatedAt) {
          const originalTime = new Date(originalDoc.updatedAt).getTime()
          const expectedTime = new Date((data as any)._expectedUpdatedAt).getTime()
          if (originalTime > expectedTime) {
            throw new APIError('Konflik Simpan Terdeteksi: Dokumen ini telah diperbarui oleh pengguna lain. Silakan muat ulang halaman.', 409)
          }
        }

        // ED-001 & ED-003: Validasi kelengkapan konten dan proteksi klaim medis saat publish
        const { isValid, errors, warnings } = validateArticleDoc(data)
        if (!isValid) {
          throw new APIError(`[Validasi Publikasi Artikel Gagal]:\n• ${errors.join('\n• ')}`, 400)
        }
        if (warnings.length > 0) {
          req.payload.logger.warn({ warnings }, '[Article Validation Warnings]')
        }

        // AG-002: Hitung nested fullSlug dari rantai Artikel Induk (parentPillar) + cegah circular loop
        const currentSlug = String(data.slug || originalDoc?.slug || '').trim()
        if (currentSlug) {
          const parentRef = data.internalLinking?.parentPillar !== undefined
            ? data.internalLinking.parentPillar
            : originalDoc?.internalLinking?.parentPillar
          const segments: string[] = [currentSlug]
          const visited = new Set<string>()
          if (originalDoc?.id) visited.add(String(originalDoc.id))

          let nextParentId = typeof parentRef === 'object' && parentRef !== null ? parentRef.id : parentRef
          let depthGuard = 0
          while (nextParentId && depthGuard < 10) {
            const parentKey = String(nextParentId)
            if (visited.has(parentKey)) {
              throw new APIError('Konflik Hierarki Artikel: Terdeteksi referensi melingkar (circular reference) pada Artikel Induk.', 400)
            }
            visited.add(parentKey)
            const parentDoc: any = await req.payload.findByID({
              collection: 'articles',
              id: nextParentId,
              depth: 0,
              req,
            }).catch(() => null)
            if (!parentDoc?.slug) break
            segments.unshift(String(parentDoc.slug).trim())
            const grandParent = parentDoc.internalLinking?.parentPillar
            nextParentId = typeof grandParent === 'object' && grandParent !== null ? grandParent.id : grandParent
            depthGuard++
          }
          data.fullSlug = segments.join('/')
        }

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
    afterChange: [
      async ({ doc, previousDoc, req }) => {
        const isNowPublished = doc._status === 'published' || doc.status === 'published'
        const wasPublished = previousDoc?._status === 'published' || previousDoc?.status === 'published'
        const deployTarget = await resolveSiteDeploy(req, (doc as any).site)

        if (isNowPublished && !wasPublished) {
          triggerCloudflareDeploy({ resource: 'Articles', action: 'publish', slug: doc.slug, ...deployTarget })
        } else if (!isNowPublished && wasPublished) {
          triggerCloudflareDeploy({ resource: 'Articles', action: 'unpublish', slug: doc.slug, ...deployTarget })
        } else if (isNowPublished && wasPublished) {
          triggerCloudflareDeploy({ resource: 'Articles', action: 'publish', slug: doc.slug, ...deployTarget })
        }

        // DAT-007 & AG-002: Otomatis buat pengalihan URL 301 saat slug atau parent berubah + cascade ke artikel anak
        const prevPath = previousDoc?.fullSlug || previousDoc?.slug
        const nextPath = doc.fullSlug || doc.slug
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
                notes: 'Auto-redirect perubahan slug/hierarki nested post (AG-002)',
              },
              req,
            })
            req.payload.logger.info(`[Auto-Redirect] Dibuat redirect /blog/${prevPath} -> /blog/${nextPath}`)
          } catch (e: any) {
            req.payload.logger.warn(`[Auto-Redirect] Gagal membuat redirect: ${e.message}`)
          }

          // Cascade pembaruan fullSlug ke seluruh artikel anak langsung
          try {
            const children = await req.payload.find({
              collection: 'articles',
              where: { 'internalLinking.parentPillar': { equals: doc.id } },
              depth: 0,
              limit: 100,
              req,
            })
            for (const child of children.docs) {
              await req.payload.update({
                collection: 'articles',
                id: child.id,
                data: { slug: child.slug },
                req,
              })
            }
          } catch (e: any) {
            req.payload.logger.warn(`[AG-002 Cascade] Gagal memperbarui fullSlug artikel anak: ${e.message}`)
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
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Editor teks lengkap artikel. Tekan "/" untuk menyisipkan subjudul (H2/H3), daftar poin, kutipan, atau gambar.',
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
              required: true,
              label: 'Alt Text Foto Sampul (Wajib untuk Aksesibilitas & SEO)',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Deskripsikan isi visual gambar secara jelas. Contoh: Bidan sedang mengedukasi teknik pijat ILU pada bayi.',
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
              type: 'array',
              label: 'Target Kata Kunci Tambahan',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Daftar variasi kata kunci sekunder untuk pengayaan semantik konten.',
              },
              fields: [
                {
                  name: 'keyword',
                  type: 'text',
                  required: true,
                  label: 'Kata Kunci',
                },
              ],
            },
          ],
        },
        {
          label: 'Tautan Internal',
          fields: [
            {
              name: 'internalLinking',
              type: 'group',
              label: 'Struktur Internal Linking & Topic Cluster',
              admin: {
                description: 'Hubungkan artikel ini dengan layanan komersial dan artikel lain untuk memperkuat SEO & konversi reservasi.',
              },
              fields: [
                {
                  name: 'isPillarArticle',
                  type: 'checkbox',
                  defaultValue: false,
                  label: 'Jadikan Sebagai "Artikel Pilar Induk" (Pillar Post)',
                  admin: {
                    condition: (_data, _sibling, { user }) => isTechnicalRole(user),
                    description: 'Centang jika artikel ini panduan utama (pillar) untuk satu topik besar.',
                  },
                },
                {
                  name: 'parentPillar',
                  type: 'relationship',
                  relationTo: 'articles',
                  hasMany: false,
                  label: 'Artikel Induk (Nested Parent)',
                  filterOptions: ({ id }) => (id ? { id: { not_equals: id } } : true),
                  admin: {
                    condition: (_data, _sibling, { user }) => isTechnicalRole(user),
                    description: 'Pilih artikel induk untuk URL bertingkat (/blog/[induk]/[artikel]).',
                  },
                },
                {
                  name: 'relatedServices',
                  type: 'relationship',
                  relationTo: 'services',
                  hasMany: true,
                  label: 'Layanan Terkait (Konversi CTA)',
                  admin: {
                    description: 'Sangat disarankan: hubungkan minimal 1 layanan relevan agar Bunda bisa langsung reservasi homecare.',
                  },
                },
                {
                  name: 'relatedArticles',
                  type: 'relationship',
                  relationTo: 'articles',
                  hasMany: true,
                  label: 'Artikel Terkait ("Baca Juga")',
                  admin: {
                    description: 'Pilih 2-4 artikel edukasi relevan untuk direkomendasikan kepada pembaca.',
                  },
                },
                {
                  name: 'relatedAreas',
                  type: 'relationship',
                  relationTo: 'service-areas',
                  hasMany: true,
                  label: 'Wilayah Layanan Terkait',
                  admin: {
                    description: 'Hubungkan dengan area jangkauan (misal: Surabaya Timur, Sidoarjo) jika artikel menyinggung lokasi.',
                  },
                },
              ],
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
                  'Otomatis mengikuti akun yang sedang login. Ubah hanya jika artikel ditulis oleh orang lain.',
              },
            },
            // Disimpan untuk kompatibilitas data & otomasi, tidak ditampilkan di form.
            {
              name: 'authorMidwife',
              type: 'relationship',
              relationTo: 'midwives',
              label: 'Pilih Bidan Penulis (Opsional)',
              admin: {
                hidden: true,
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
        {
          label: 'Review Medis',
          fields: [
            {
              name: 'reviewedByMidwife',
              type: 'relationship',
              relationTo: 'midwives',
              label: 'Bidan Peninjau Medis (Medical Reviewer)',
              admin: {
                description: 'Pilih profil bidan ber-STR resmi yang meninjau akurasi klinis isi artikel.',
              },
            },
            {
              name: 'medicalReviewer',
              type: 'text',
              required: true,
              label: 'Peninjau Medis (Nama Display)',
              admin: {
                description: 'Otoritas medis (nama bidan bergelar) yang memvalidasi kebenaran klinis isi artikel.',
                placeholder: 'Contoh: Bidan Ayu Lestari, A.Md.Keb (STR: STR-KEMENKES-3578-2022-08912)',
              },
            },
            {
              name: 'reviewedAt',
              type: 'date',
              label: 'Tanggal Peninjauan Medis (Sign-off)',
              admin: {
                description: 'Tanggal saat artikel selesai divalidasi oleh reviewer medis. Wajib sebelum terbit.',
              },
            },
            {
              name: 'reviewNotes',
              type: 'textarea',
              label: 'Catatan Peninjau Medis (Internal)',
              admin: {
                disableListColumn: true,
                disableListFilter: true,
                description: 'Catatan verifikasi klinis internal dari bidan peninjau (tidak tampil di publik).',
              },
            },
          ],
        },
      ],
    },
    // Sidebar fields (Selalu terlihat di sisi kanan saat mengedit tab apapun)
    siteField,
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
      name: 'fullSlug',
      type: 'text',
      unique: true,
      index: true,
      label: 'URL Nested Otomatis (/blog/[fullSlug])',
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: (_data, _sibling, { user }) => isTechnicalRole(user),
        description: 'Terbentuk otomatis dari Artikel Induk + Slug (/blog/[fullSlug]).',
      },
    },
    {
      name: 'category',
      type: 'select',
      required: true,
      defaultValue: 'bayi',
      options: [
        { label: 'Bayi & Newborn', value: 'bayi' },
        { label: 'Ibu Menyusui & Postpartum', value: 'ibu-menyusui' },
        { label: 'Layanan & Paket Homecare', value: 'layanan' },
        { label: 'Kehamilan & Persiapan Lahir', value: 'kehamilan' },
      ],
      label: 'Kategori Artikel',
      admin: {
        position: 'sidebar',
        components: {
          afterInput: [
            '/components/admin/PublishChecklistPanel#PublishChecklistPanel',
            '/components/admin/WhyLivePanel#WhyLivePanel',
            '/components/admin/OneClickRollbackButton#OneClickRollbackButton',
          ],
        },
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
        description: 'Tanggal artikel mulai tayang di blog.',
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
    // [AG] Target panduan untuk halaman Loyalty Program (/loyalty/:phone)
    {
      name: 'showInLoyaltyGuidance',
      type: 'checkbox',
      defaultValue: false,
      label: '[AG] Tampilkan di Panduan Kartu Loyalty',
      admin: {
        position: 'sidebar',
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
        position: 'sidebar',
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
        position: 'sidebar',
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
        position: 'sidebar',
        condition: (data) => Boolean(data?.showInLoyaltyGuidance),
      },
    },
    seoScoreField,
    seoAuditFields,
  ],
}
