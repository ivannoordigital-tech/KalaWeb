/**
 * Audit dokumen yang berstatus published tetapi melanggar aturan publikasi.
 *
 * Kasus yang ditangkap:
 * - content kosong (artikel "cangkang" seperti hasil seed lama)
 * - reviewer generik tanpa relasi bidan
 * - reviewedAt kosong
 * - meta title > 70 atau meta description > 160 karakter
 *
 * Jalankan dari apps/cms:
 *   npx tsx --env-file=.env src/scripts/audit-publish.ts
 *   npx tsx --env-file=.env src/scripts/audit-publish.ts --unpublish
 *
 * --unpublish menurunkan dokumen yang tidak valid menjadi draft.
 */
import { getPayload } from 'payload'
import config from '../payload.config'

const UNPUBLISH = process.argv.includes('--unpublish')

function collectText(node: any): string {
  if (!node || typeof node !== 'object') return ''
  if (typeof node.text === 'string') return node.text
  if (Array.isArray(node.children)) return node.children.map(collectText).join(' ')
  return ''
}

function hasContent(doc: any): boolean {
  return collectText(doc?.content?.root).trim().length > 0
}

function isGenericReviewer(value: string): boolean {
  const v = String(value || '').toLowerCase().trim()
  return v.includes('tim medis & kebidanan kala') || v === 'tim medis kala' || v === 'tim medis'
}

async function run() {
  const payload = await getPayload({ config })
  const res = await payload.find({
    collection: 'articles',
    where: { _status: { equals: 'published' } },
    limit: 500,
    depth: 0,
    overrideAccess: true,
  })

  const invalid: Array<{ id: any; slug: string; reasons: string[] }> = []

  for (const doc of res.docs as any[]) {
    const reasons: string[] = []
    if (!hasContent(doc)) reasons.push('content kosong')

    const reviewer = String(doc.medicalReviewer || '').trim()
    if (!reviewer && !doc.reviewedByMidwife) reasons.push('reviewer kosong')
    else if (!doc.reviewedByMidwife && isGenericReviewer(reviewer)) reasons.push('reviewer generik tanpa relasi bidan')
    if (!doc.reviewedAt) reasons.push('reviewedAt kosong')

    const metaTitle = String(doc.seo?.metaTitle || '')
    const metaDesc = String(doc.seo?.metaDescription || '')
    if (metaTitle.length > 70) reasons.push(`metaTitle ${metaTitle.length} karakter`)
    if (metaDesc.length > 160) reasons.push(`metaDescription ${metaDesc.length} karakter`)

    if (reasons.length > 0) invalid.push({ id: doc.id, slug: doc.slug, reasons })
  }

  console.log(`Diperiksa: ${res.docs.length} artikel published`)
  console.log(`Tidak valid: ${invalid.length}`)
  for (const row of invalid) {
    console.log(`- ${row.slug} (id=${row.id}): ${row.reasons.join('; ')}`)
  }

  if (invalid.length === 0) return

  if (!UNPUBLISH) {
    console.log('\nJalankan ulang dengan --unpublish untuk menurunkan dokumen tidak valid menjadi draft.')
    process.exit(1)
  }

  for (const row of invalid) {
    await payload.update({
      collection: 'articles',
      id: row.id,
      data: { _status: 'draft' },
      overrideAccess: true,
    })
    console.log(`- diturunkan ke draft: ${row.slug}`)
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Audit gagal:', err)
    process.exit(1)
  })
