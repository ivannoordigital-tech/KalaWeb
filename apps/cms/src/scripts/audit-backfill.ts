import { getPayload } from 'payload'
import configPromise from '../payload.config'
import {
  articleSeoAdapter,
  pageSeoAdapter,
  landingPageSeoAdapter,
  calculateSeoScore,
} from '../lib/seo-engine'

type AuditResult = ReturnType<typeof calculateSeoScore>

/**
 * Menyimpan hasil audit ke versi published DAN draft.
 * Payload Admin List membaca versi draft (`draft: true`), sehingga tanpa
 * menyimpan ke draft, kolom "Skor SEO" akan tetap menampilkan nilai lama/0.
 */
async function persistAudit(
  payload: Awaited<ReturnType<typeof getPayload>>,
  collection: 'articles' | 'pages' | 'landing-pages',
  id: string | number,
  audit: AuditResult,
) {
  const data = {
    seoScore: audit.score,
    seoAudit: {
      score: audit.score,
      grade: audit.grade,
      engineVersion: audit.engineVersion || '2.1.0',
      metrics: audit.metrics,
      issues: audit.issues,
      lastAuditedAt: new Date().toISOString(),
    },
  }

  let publishedSaved = false
  let draftSaved = false

  try {
    await payload.update({
      collection: collection as any,
      id,
      data,
      overrideAccess: true,
    })
    publishedSaved = true
  } catch (err: any) {
    console.warn(
      `    Catatan: versi published [ID: ${id}] tidak dapat diperbarui (${err?.message || err}). Mencoba versi draft...`,
    )
  }

  try {
    await payload.update({
      collection: collection as any,
      id,
      data,
      draft: true,
      overrideAccess: true,
    })
    draftSaved = true
  } catch (err: any) {
    if (!publishedSaved) throw err
    console.warn(
      `    Catatan: versi draft [ID: ${id}] tidak dapat diperbarui (${err?.message || err}).`,
    )
  }

  return { publishedSaved, draftSaved }
}

const SITE_SCOPED_CONTENT_COLLECTIONS = [
  'articles',
  'pages',
  'landing-pages',
  'services',
  'testimonials',
  'faq',
  'service-areas',
  'midwives',
  'site-home-settings',
] as const

async function backfillMissingSites(
  payload: Awaited<ReturnType<typeof getPayload>>,
  dryRun: boolean,
) {
  console.log('\n🌐 Checking documents with site = null...')
  const mainSiteRes = await payload.find({
    collection: 'sites',
    where: { slug: { equals: 'main' } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const mainSiteId = mainSiteRes.docs?.[0]?.id
  if (!mainSiteId) {
    console.warn('⚠️  Site "main" tidak ditemukan; lewati backfill site.')
    return { totalNull: 0, updated: 0 }
  }

  let totalNull = 0
  let updated = 0

  for (const collection of SITE_SCOPED_CONTENT_COLLECTIONS) {
    if (!(payload.collections as any)?.[collection]) continue
    const res = await payload.find({
      collection: collection as any,
      where: { site: { exists: false } },
      depth: 0,
      limit: 500,
      overrideAccess: true,
    })

    if (res.docs.length === 0) continue
    totalNull += res.docs.length
    console.log(`  - ${collection}: ${res.docs.length} dokumen tanpa site`)

    if (dryRun) continue

    for (const doc of res.docs) {
      try {
        await payload.update({
          collection: collection as any,
          id: doc.id,
          data: { site: mainSiteId } as any,
          overrideAccess: true,
        })
        updated += 1
      } catch (err: any) {
        console.warn(`    Gagal backfill ${collection} [ID: ${doc.id}]: ${err?.message || err}`)
      }
    }
  }

  if (totalNull === 0) {
    console.log('  ✓ 0 dokumen konten dengan site = null')
  } else if (dryRun) {
    console.log(`  🧪 DRY-RUN: ${totalNull} dokumen perlu backfill ke site "main" (ID: ${mainSiteId})`)
  } else {
    console.log(`  ✅ Backfill site selesai: ${updated}/${totalNull} dokumen diperbarui ke site "main"`)
  }

  return { totalNull, updated }
}

async function run() {
  const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true'
  console.log('🚀 Starting Site & SEO Audit Backfill for Kala CMS...')
  if (dryRun) console.log('🧪 Mode DRY-RUN aktif.')
  const payload = await getPayload({ config: configPromise })

  await backfillMissingSites(payload, dryRun)
  if (dryRun) {
    console.log('\n🧪 Dry-run selesai (audit SEO dilewati pada dry-run).')
    process.exit(0)
  }

  // 1. Articles
  const articlesRes = await payload.find({
    collection: 'articles',
    depth: 0,
    limit: 100,
    overrideAccess: true,
  })

  console.log(`\n📚 Auditing ${articlesRes.docs.length} Articles:`)
  for (const doc of articlesRes.docs) {
    try {
      const input = articleSeoAdapter(doc)
      const audit = calculateSeoScore(input)
      await persistAudit(payload, 'articles', doc.id, audit)
      console.log(`  - [ID: ${doc.id}] ${doc.title.slice(0, 45)}... => Skor: ${audit.score} (${audit.grade})`)
    } catch (err: any) {
      console.warn(`  - [ID: ${doc.id}] Dilewati: ${err?.message || err}`)
    }
  }

  // 2. Pages
  const pagesRes = await payload.find({
    collection: 'pages',
    depth: 0,
    limit: 100,
    overrideAccess: true,
  })

  console.log(`\n📄 Auditing ${pagesRes.docs.length} Pages:`)
  for (const doc of pagesRes.docs) {
    try {
      const input = pageSeoAdapter(doc)
      const audit = calculateSeoScore(input)
      await persistAudit(payload, 'pages', doc.id, audit)
      console.log(`  - [ID: ${doc.id}] ${doc.title.slice(0, 45)}... => Skor: ${audit.score} (${audit.grade})`)
    } catch (err: any) {
      console.warn(`  - [ID: ${doc.id}] Dilewati: ${err?.message || err}`)
    }
  }

  // 3. Landing Pages (jika koleksi legacy masih aktif)
  if ((payload.collections as any)?.['landing-pages']) {
    const lpRes = await payload.find({
      collection: 'landing-pages' as any,
      depth: 0,
      limit: 100,
      overrideAccess: true,
    })

    console.log(`\n📢 Auditing ${lpRes.docs.length} Landing Pages:`)
    for (const doc of lpRes.docs) {
      try {
        const input = landingPageSeoAdapter(doc)
        const audit = calculateSeoScore(input)
        await persistAudit(payload, 'landing-pages' as any, doc.id, audit)
        console.log(`  - [ID: ${doc.id}] ${(doc as any).title.slice(0, 45)}... => Skor: ${audit.score} (${audit.grade})`)
      } catch (err: any) {
        console.warn(`  - [ID: ${doc.id}] Dilewati: ${err?.message || err}`)
      }
    }
  }

  console.log('\n✅ SEO Audit Backfill Complete!')
  process.exit(0)
}

run().catch((err) => {
  console.error('❌ Error during backfill:', err)
  process.exit(1)
})
