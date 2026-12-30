/**
 * T4.1: Migrasi sisa `LandingPages` legacy → `Pages` (pageType = landing).
 *
 * Perintah:
 *   npm run migrate:landing:dry      # simulasi, tidak menulis apa pun
 *   npm run migrate:landing          # eksekusi (idempotent, site + slug)
 *   npm run migrate:landing:verify   # verifikasi pasca-migrasi (CI / gate)
 *
 * Catatan:
 * - Koleksi `landing-pages` hanya terdaftar jika `LANDING_PAGES_LEGACY=true`.
 *   Script ini menyalakan flag tersebut untuk prosesnya sendiri agar migrasi
 *   tetap bisa membaca arsip meskipun produksi sudah mematikan legacy.
 * - Matching memakai pasangan (site, slug), bukan slug global, karena Pages
 *   mengizinkan slug yang sama di situs berbeda.
 * - Tidak ada operasi destruktif terhadap tabel `landing_pages`; tabel tetap
 *   disimpan sebagai arsip selama masa rollback (lihat runbook).
 */
import type { Payload } from 'payload'

export interface LegacyLandingPage {
  id?: string | number
  title: string
  slug: string
  site?: string | number | { id: string | number }
  refCode?: string
  variant?: 'A' | 'B' | 'C'
  active?: boolean
  activePixels?: Array<'meta' | 'google' | 'tiktok' | 'ga4' | 'clarity'>
  pageLayout?: 'canvas' | 'canvas_minimal' | 'default' | 'full_width'
  layout?: any[]
  headline?: string
  subheadline?: string
  price?: string
  duration?: string
  painPoints?: Array<string | { point: string }>
  solutions?: Array<{ title: string; desc: string }>
  steps?: Array<{ num: string; title: string; desc: string }>
  testimonial?: { quote: string; author: string; area?: string }
  faqs?: Array<{ q: string; a: string }>
  seo?: any
  _status?: 'draft' | 'published'
}

export function resolveRelationId(value: unknown): string | number | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'object') return (value as { id?: string | number }).id
  return value as string | number
}

/** Kunci identitas halaman: slug hanya unik di dalam satu situs. */
export function landingKey(siteId: string | number | undefined, slug: string): string {
  return `${siteId === undefined || siteId === null ? 'unknown' : siteId}:${slug}`
}

/**
 * Konversi field mode klasik legacy ke array blok modern Page Builder.
 */
export function convertLegacyLandingToBlocks(lp: LegacyLandingPage): any[] {
  // Jika sudah memiliki layout blok lengkap, gunakan layout tersebut.
  if (Array.isArray(lp.layout) && lp.layout.length > 0) {
    return lp.layout
  }

  const blocks: any[] = []

  // 1. Hero Block
  if (lp.headline || lp.price || lp.title) {
    blocks.push({
      blockType: 'hero',
      badge: '🌿 Bidan Ber-STR Resmi Hadir ke Rumah',
      headline: lp.headline || lp.title,
      subheadline:
        lp.subheadline ||
        'Perawatan homecare oleh bidan resmi Kemenkes RI langsung di rumah Bunda. Higienis medis, ramah, dan bebas mom-shaming.',
      price: lp.price || 'Rp60.000',
      duration: lp.duration || '40 Menit',
      ctaText: 'Konsultasi via WhatsApp',
      ctaMessage: `Promo [${lp.refCode || 'LP-ADS'}]\nHalo Bu Bidan, saya mau pesan sesi ${lp.headline || lp.title}`,
      bgStyle: 'gradient',
    })
  }

  // 2. Pain Points Block
  if (lp.painPoints && lp.painPoints.length > 0) {
    const rawPoints = lp.painPoints.map((p) => (typeof p === 'string' ? p : p.point))
    const icons = ['😭', '🎈', '😴', '⚠️', '🥺', '🚗']
    blocks.push({
      blockType: 'painPoints',
      title: 'Apakah Bunda Mengalami Hal Ini?',
      subtitle:
        'Rasa cemas dan lelah Bunda sangat wajar. Ratusan Bunda di Surabaya & Sidoarjo merasakan hal serupa:',
      points: rawPoints.map((text, idx) => ({
        icon: icons[idx % icons.length],
        title: text.length > 35 ? text.slice(0, 32) + '...' : text,
        description: text,
      })),
    })
  }

  // 3. Solutions Block
  if (lp.solutions && lp.solutions.length > 0) {
    blocks.push({
      blockType: 'solutions',
      title: 'Solusi Medis & Penuh Kehangatan dari Kala',
      subtitle:
        'Pendekatan klinis terbukti ilmiah untuk membantu kenyamanan dan kesehatan si kecil:',
      items: lp.solutions.map((sol) => ({
        icon: '🌿',
        title: sol.title,
        description: sol.desc,
      })),
      highlightQuote: lp.testimonial
        ? {
            quote: lp.testimonial.quote,
            author: lp.testimonial.author,
            role: lp.testimonial.area || 'Surabaya & Sidoarjo',
          }
        : undefined,
    })
  }

  // 4. Steps Block
  if (lp.steps && lp.steps.length > 0) {
    blocks.push({
      blockType: 'steps',
      title: 'Cara Kerja Praktis 3 Langkah',
      subtitle: 'Tanpa perlu repot keluar rumah menembus kemacetan:',
      steps: lp.steps.map((st) => ({
        num: String(st.num),
        title: st.title,
        description: st.desc,
      })),
    })
  }

  // 5. Testimonials Block
  if (lp.testimonial) {
    blocks.push({
      blockType: 'testimonials',
      title: 'Pengalaman Nyata Bunda di Surabaya & Sidoarjo',
      subtitle:
        'Ulasan terverifikasi dari keluarga yang telah merasakan perawatan homecare Kala:',
      items: [
        {
          quote: lp.testimonial.quote,
          author: lp.testimonial.author,
          role: 'Bunda Pasien Kala',
          area: lp.testimonial.area || 'Surabaya / Sidoarjo',
        },
      ],
    })
  }

  // 6. Guarantee Block
  blocks.push({
    blockType: 'guarantee',
    badge: '🛡️ Komitmen Kepuasan 100%',
    title: 'Garansi Kenyamanan Buah Hati Bunda',
    description:
      'Jika si kecil rewel atau Bunda merasa pelayanan bidan kami tidak sesuai standar kebidanan ramah yang kami janjikan, kami sediakan sesi evaluasi ulang gratis tanpa ribet.',
    note: '*Kenyamanan dan ketenangan Bunda serta si kecil adalah kehormatan bagi kami.',
  })

  // 7. FAQ Block
  if (lp.faqs && lp.faqs.length > 0) {
    blocks.push({
      blockType: 'faq',
      title: 'Pertanyaan yang Sering Diajukan Bunda',
      subtitle: 'Informasi lengkap seputar kunjungan homecare Bidan Kala.',
      faqs: lp.faqs.map((f) => ({
        q: f.q,
        a: f.a,
      })),
    })
  }

  // 8. CTA Block
  blocks.push({
    blockType: 'cta',
    badge: '⚡ Slot Terbatas Setiap Hari',
    headline: lp.headline || 'Berikan Sentuhan Terbaik untuk Tumbuh Kembang Buah Hati',
    description:
      lp.subheadline ||
      'Konsultasikan kebutuhan perawatan si kecil bersama Bidan Kala sekarang juga via WhatsApp.',
    buttonText: 'Hubungi Bidan Kala Sekarang',
    buttonMessage: `Promo [${lp.refCode || 'LP-ADS'}]\nHalo Bu Bidan, saya mau reservasi kunjungan homecare`,
    footnote: '⚡ Respon cepat setiap hari 08.00 - 17.00 WIB · 100% Bidan Ber-STR',
  })

  return blocks
}

/**
 * (Historis) Sanitasi teks klaim medis absolut pada data migrasi. Guard klaim medis otomatis deprecated 2026-12-30.
 * Konten landing legacy masih memuat frasa seperti "100% aman" yang dilarang.
 */
export function sanitizeForbiddenClaims<T>(value: T): T {
  if (typeof value === 'string') {
    return value
      .replace(/100%\s*aman/gi, 'aman')
      .replace(/100%\s*sembuh/gi, 'membantu meredakan')
      .replace(/tanpa risiko apapun/gi, 'dengan risiko yang diminimalkan') as unknown as T
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForbiddenClaims(item)) as unknown as T
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      result[key] = sanitizeForbiddenClaims(item)
    }
    return result as T
  }
  return value
}

/**
 * Mapping data landing page ke schema Pages.
 */
export function mapLandingToPageData(
  lp: LegacyLandingPage,
  fallbackSiteId?: string | number,
  options: { publish?: boolean } = {},
) {
  const normalizedLayout =
    lp.pageLayout === 'canvas_minimal' || lp.pageLayout === 'canvas'
      ? 'canvas'
      : lp.pageLayout === 'full_width'
        ? 'full_width'
        : 'default'

  const siteId = resolveRelationId(lp.site) || fallbackSiteId
  const refCode =
    lp.refCode || `KALA-LP-${lp.slug.toUpperCase().replace(/[^A-Z0-9]/g, '-')}-${lp.variant || 'A'}`
  // Default: pertahankan status legacy. Untuk cutover produksi, `--publish`
  // menerbitkan halaman yang sudah live lewat fallback walau legacy berstatus draft.
  const isDraft = !options.publish && (lp.active === false || lp._status === 'draft')

  return {
    title: lp.title,
    slug: lp.slug,
    site: siteId as any,
    pageType: 'landing' as const,
    pageLayout: normalizedLayout as 'canvas' | 'default' | 'full_width',
    refCode,
    variant: lp.variant || 'A',
    activePixels: lp.activePixels || ['meta', 'google'],
    showWhatsAppCta: true,
    whatsappCustomMessage: `Halo Bidan Kala, saya mau tanya paket [${refCode}]`,
    layout: sanitizeForbiddenClaims(convertLegacyLandingToBlocks(lp)),
    _status: (isDraft ? 'draft' : 'published') as 'published' | 'draft',
    seo: lp.seo,
  }
}

// ==============================================================================
// RUNNER
// ==============================================================================
async function findAll(payload: Payload, collection: string, where?: any): Promise<any[]> {
  const docs: any[] = []
  let page = 1
  for (;;) {
    const result: any = await payload.find({
      collection: collection as any,
      where,
      limit: 100,
      page,
      depth: 0,
      overrideAccess: true,
    })
    docs.push(...(result.docs || []))
    if (!result.hasNextPage) break
    page += 1
  }
  return docs
}

function normalizeSiteId(value: unknown): string | number | undefined {
  return resolveRelationId(value)
}

const sampleLandingPages: LegacyLandingPage[] = [
  {
    slug: 'bayi-kolik',
    title: 'Solusi Tangis Kolik & Perut Kembung Bayi di Surabaya & Sidoarjo',
    headline: 'Atasi Tangis Bayi Akibat Kolik & Kembung Tanpa Panik',
    subheadline:
      'Bidan ber-STR resmi hadir langsung ke rumah Bunda. Terapi pijat ILU anatomi medis + evaluasi perlekatan menyusui untuk meredakan tangisan si kecil.',
    refCode: 'LP-KOLIK-ADS',
    price: 'Rp60.000',
    duration: '40 Menit',
    active: true,
    painPoints: [
      'Bayi menangis histeris di sore atau malam hari dengan kaki menekuk ke dada',
      'Perut si kecil terasa kencang, begah, atau berbunyi keras saat disentuh',
    ],
    solutions: [
      {
        title: 'Teknik Pijat ILU Klinis & Gerakan Kayuh Sepeda',
        desc: 'Stimulasi gerak peristaltik usus yang terbukti ilmiah.',
      },
    ],
    steps: [{ num: '1', title: 'Chat WhatsApp', desc: 'Sampaikan keluhan si kecil.' }],
    testimonial: {
      quote: 'Baby Zayn sempat nangis 3 jam tiap malam. Sekarang tidur nyenyak.',
      author: 'Bunda Nadhira',
      area: 'Waru, Sidoarjo',
    },
    faqs: [
      {
        q: 'Kapan waktu terbaik untuk pijat kolik?',
        a: 'Saat bayi tenang, sekitar 45 menit setelah menyusui.',
      },
    ],
  },
  {
    slug: 'pijat-newborn',
    title: 'Pijat Ceria Newborn Homecare Surabaya & Sidoarjo | Bidan Bersertifikat',
    headline: 'Sentuhan Lembut Pertama untuk Kenyamanan Tumbuh Kembang Si Kecil',
    subheadline: 'Perawatan homecare khusus bayi baru lahir (0-6 bulan) langsung di kamar Bunda.',
    refCode: 'LP-NEWBORN-ADS',
    price: 'Rp60.000',
    duration: '40 Menit',
    active: true,
    painPoints: ['Kekhawatiran memegang tubuh newborn yang masih mungil'],
    solutions: [{ title: 'Stimulasi Taktil Medis', desc: 'Membantu kualitas tidur si kecil.' }],
    steps: [{ num: '1', title: 'Pilih Jadwal', desc: 'Hubungi WhatsApp Bidan Kala.' }],
    testimonial: {
      quote: 'Bidan Kala sangat telaten.',
      author: 'Bunda Clarissa',
      area: 'Wiyung, Surabaya Barat',
    },
    faqs: [{ q: 'Usia berapa bayi boleh dipijat?', a: 'Sejak usia newborn sudah aman.' }],
  },
  {
    slug: 'reservasi-online',
    title: 'Reservasi Online Homecare Bidan Kala | Surabaya & Sidoarjo',
    refCode: 'LP-RESERVASI-ONLINE',
    active: true,
    layout: [
      { blockType: 'hero', headline: 'Si Kecil Lebih Tenang' },
      { blockType: 'painPoints', title: 'Khawatir?' },
      { blockType: 'solutions', title: 'Solusi Kala' },
      { blockType: 'pricing', title: 'Paket Perawatan' },
      { blockType: 'steps', title: 'Cara Reservasi' },
      { blockType: 'testimonials', title: 'Kata Bunda' },
      { blockType: 'guarantee', title: 'Garansi 100%' },
      { blockType: 'faq', title: 'FAQ' },
      { blockType: 'cta', headline: 'Chat WhatsApp' },
    ],
  },
]

async function main() {
  const flags = new Set(process.argv.slice(2))
  const isDryRun = flags.has('--dry-run') || process.env.DRY_RUN === 'true'
  const isVerify = flags.has('--verify')
  const useSample = flags.has('--sample')
  const cleanupTest = flags.has('--cleanup-test')
  const publishMigrated = flags.has('--publish')

  if (isVerify && publishMigrated) {
    console.error('❌ Mode --verify bersifat read-only dan tidak boleh digabung dengan --publish.')
    process.exit(1)
  }

  if (isVerify && useSample) {
    console.error('❌ Mode --verify tidak boleh digabung dengan --sample; verifikasi harus data nyata.')
    process.exit(1)
  }

  // Migrasi harus bisa membaca arsip meski produksi sudah LANDING_PAGES_LEGACY=false.
  process.env.LANDING_PAGES_LEGACY = 'true'

  console.log('================================================================================')
  console.log('📦 MIGRASI LANDING PAGES → PAGES (T4.1)')
  console.log(
    `Mode: ${isVerify ? '🔎 VERIFY (read-only)' : isDryRun ? '🔍 DRY RUN (simulasi)' : '🚀 LIVE (menulis ke DB)'}`
  )
  console.log('================================================================================\n')

  let payload: Payload | null = null

  if (!useSample) {
    try {
      const { getPayload } = await import('payload')
      const configPromise = await import('../payload.config')
      payload = await getPayload({ config: configPromise.default })
    } catch (err: any) {
      if (isVerify) {
        console.error('❌ Verifikasi membutuhkan database aktif; tidak boleh memakai data sampel.')
        console.error(`   ${err?.message || err}`)
        process.exit(1)
      }
      if (!isDryRun) {
        console.error('❌ Tidak dapat terhubung ke database. Migrasi live dibatalkan.')
        console.error(`   ${err?.message || err}`)
        console.error('   Jalankan ulang saat database aktif, atau gunakan --dry-run/--sample.')
        process.exit(1)
      }
      console.warn(`⚠️ Database tidak tersedia (${err?.message || err}).`)
      console.warn('   Mode read-only akan memakai data sampel. Hasilnya BUKAN verifikasi data nyata.\n')
    }
  }

  let sourceDocs: LegacyLandingPage[] = []
  let siteBySlug = new Map<string, string | number>()
  let defaultSiteId: string | number | undefined

  if (payload) {
    const sites = await findAll(payload, 'sites')
    siteBySlug = new Map(sites.map((s: any) => [String(s.slug), s.id]))
    defaultSiteId = siteBySlug.get('main') || sites[0]?.id

    try {
      sourceDocs = (await findAll(payload, 'landing-pages')) as LegacyLandingPage[]
    } catch (e: any) {
      console.error('❌ Gagal membaca koleksi landing-pages:', e?.message || e)
      console.error('   Pastikan migrasi dijalankan dengan LANDING_PAGES_LEGACY=true (script ini menyalakannya otomatis).')
      process.exit(1)
    }

    if (sourceDocs.length === 0) {
      console.log('ℹ️ Tidak ada dokumen legacy di koleksi landing-pages.')
      if (isVerify) {
        const pages = await findAll(payload, 'pages')
        const landingPages = pages.filter((p: any) => p.pageType === 'landing')
        const keys = new Map<string, number>()
        for (const p of landingPages) {
          const key = landingKey(normalizeSiteId(p.site), p.slug)
          keys.set(key, (keys.get(key) || 0) + 1)
        }
        const duplicates = [...keys.entries()].filter(([, count]) => count > 1)
        if (duplicates.length > 0) {
          console.error(`❌ Ditemukan ${duplicates.length} duplikat (site, slug) di Pages:`)
          for (const [key, count] of duplicates) console.error(`   - ${key} (${count} dokumen)`)
          process.exit(1)
        }
        console.log(`✅ Verifikasi selesai: ${landingPages.length} halaman landing, 0 duplikat.`)
      }
      process.exit(0)
    }

    console.log(`📋 Ditemukan ${sourceDocs.length} landing page legacy di database.`)
    console.log(`🏠 Situs default untuk dokumen tanpa site: ${defaultSiteId ?? '(tidak ada)'}\n`)
  } else {
    sourceDocs = sampleLandingPages
    defaultSiteId = 'sample-main'
    console.log('🧪 Memakai data sampel (mode simulasi). Hasil ini bukan verifikasi data nyata.\n')
  }

  // Deteksi duplikat pada sumber legacy.
  const seen = new Map<string, LegacyLandingPage>()
  const sourceDuplicates: string[] = []
  for (const doc of sourceDocs) {
    const siteId = normalizeSiteId(doc.site) || defaultSiteId
    const key = landingKey(siteId, doc.slug)
    if (seen.has(key)) {
      sourceDuplicates.push(key)
      continue
    }
    seen.set(key, doc)
  }
  if (sourceDuplicates.length > 0) {
    console.error(`❌ Duplikat (site, slug) di sumber landing-pages: ${sourceDuplicates.join(', ')}`)
    if (!isDryRun) process.exit(1)
  }

  const uniqueDocs = [...seen.values()]

  let created = 0
  let updated = 0
  let skipped = 0
  const conflicts: string[] = []
  const plannedKeys = new Set<string>()

  for (const doc of uniqueDocs) {
    const siteId = normalizeSiteId(doc.site) || defaultSiteId
    if (!siteId) {
      conflicts.push(`${doc.slug}: tidak ada site dan tidak ada situs default 'main'`)
      continue
    }

    const key = landingKey(siteId, doc.slug)
    plannedKeys.add(key)
    const pageData = mapLandingToPageData({ ...doc, site: siteId }, siteId, {
      publish: publishMigrated,
    })

    console.log('--------------------------------------------------------------------------------')
    console.log(`📄 /sales/${doc.slug}`)
    console.log(`   Judul       : ${pageData.title}`)
    console.log(`   Situs ID    : ${siteId}`)
    console.log(`   Ref Code    : ${pageData.refCode}`)
    console.log(`   Status      : ${pageData._status}`)
    console.log(`   Jumlah Blok : ${pageData.layout.length} (${pageData.layout.map((b: any) => b.blockType).join(', ')})`)

    if (!payload || isVerify) {
      if (!payload && isDryRun) created += 1
      console.log(`   [${isVerify ? 'VERIFY' : 'DRY-RUN'}] ${isDryRun ? 'Siap dimigrasikan.' : ''}`)
      continue
    }

    const existing = await payload.find({
      collection: 'pages',
      where: {
        and: [{ site: { equals: siteId } }, { slug: { equals: doc.slug } }],
      },
      limit: 2,
      depth: 0,
      overrideAccess: true,
    })
    const existingDocs = existing.docs || []

    if (existingDocs.length > 1) {
      conflicts.push(`${key}: ditemukan ${existingDocs.length} halaman Pages dengan key yang sama`)
      skipped += 1
      console.log('   ⛔ Dilewati: duplikat halaman di Pages.')
      continue
    }

    if (existingDocs.length === 1) {
      const existingDoc: any = existingDocs[0]
      if (existingDoc.pageType !== 'landing') {
        conflicts.push(`${key}: sudah dipakai halaman bertipe '${existingDoc.pageType}' (bukan landing)`)
        skipped += 1
        console.log('   ⛔ Dilewati: slug sudah dipakai halaman non-landing. Selesaikan manual.')
        continue
      }

      if (isDryRun) {
        console.log(`   🔍 [DRY-RUN] Akan memperbarui halaman Pages ID ${existingDoc.id}.`)
        updated += 1
        continue
      }

      await payload.update({
        collection: 'pages',
        id: existingDoc.id,
        data: pageData,
      })
      updated += 1
      console.log(`   ⚡ Diperbarui (Pages ID ${existingDoc.id}).`)
    } else {
      if (isDryRun) {
        console.log('   🔍 [DRY-RUN] Akan membuat halaman baru di Pages.')
        created += 1
        continue
      }

      await payload.create({
        collection: 'pages',
        data: pageData,
      })
      created += 1
      console.log('   ✨ Dibuat baru di Pages.')
    }
  }

  // Verifikasi pasca-migrasi: semua key legacy harus ada tepat satu di Pages.
  const verificationErrors: string[] = [...conflicts]
  if (payload && !isDryRun) {
    const pages = await findAll(payload, 'pages')
    const pageCounts = new Map<string, number>()
    for (const p of pages) {
      const key = landingKey(normalizeSiteId(p.site), p.slug)
      pageCounts.set(key, (pageCounts.get(key) || 0) + 1)
    }

    for (const key of plannedKeys) {
      const count = pageCounts.get(key) || 0
      if (count === 0) verificationErrors.push(`${key}: belum ada di Pages`)
      if (count > 1) verificationErrors.push(`${key}: duplikat ${count} dokumen di Pages`)
    }
  }

  if (payload && !isDryRun) {
    const landingPages = (await findAll(payload, 'pages')).filter(
      (p: any) => p.pageType === 'landing'
    )
    const duplicateKeys = [...new Set(
      landingPages
        .map((p: any) => landingKey(normalizeSiteId(p.site), p.slug))
        .filter((key: string, idx: number, all: string[]) => all.indexOf(key) !== idx)
    )]
    for (const key of duplicateKeys) {
      verificationErrors.push(`${key}: duplikat halaman landing di Pages`)
    }
  }

  if (cleanupTest && payload && !isDryRun && !isVerify) {
    try {
      const testDocs = await payload.find({
        collection: 'pages',
        where: { slug: { equals: 'babyMassage' } },
        overrideAccess: true,
      })
      for (const doc of testDocs.docs as any[]) {
        await payload.delete({ collection: 'pages', id: doc.id, overrideAccess: true })
        console.log(`🗑️ Halaman uji lama "${doc.slug}" (ID: ${doc.id}) dihapus.`)
      }
    } catch (e: any) {
      console.warn(`[Cleanup] Tidak dapat memeriksa halaman uji babyMassage: ${e?.message || e}`)
    }
  }

  console.log('\n================================================================================')
  if (isDryRun || isVerify) {
    console.log(
      `Ringkasan simulasi: ${created} akan dibuat, ${updated} akan diperbarui, ${skipped} dilewati.`
    )
  } else {
    console.log(
      `Ringkasan migrasi: ${created} dibuat, ${updated} diperbarui, ${skipped} dilewati.`
    )
  }
  console.log(`Key legacy diproses: ${plannedKeys.size}`)

  if (verificationErrors.length > 0) {
    console.error(`\n❌ ${verificationErrors.length} masalah ditemukan:`)
    for (const err of verificationErrors) console.error(`   - ${err}`)
    if (!isDryRun) {
      console.error('\nVerifikasi GAGAL. Perbaiki data lalu jalankan ulang migrasi.')
      process.exit(1)
    }
    console.error('\nSimulasi selesai dengan peringatan. Tinjau daftar di atas.')
  } else if (payload) {
    console.log('\n✅ Verifikasi: semua slug legacy memiliki tepat satu halaman di Pages.')
  }
  console.log('================================================================================\n')

  process.exit(0)
}

// Jalankan hanya saat dieksekusi langsung (bukan saat diimpor untuk unit test).
const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  /migrate-landing-pages\.(ts|js|mjs)$/.test(process.argv[1] || '')

if (isDirectRun) {
  main().catch((err) => {
    console.error('Fatal migration error:', err)
    process.exit(1)
  })
}
