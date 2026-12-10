/**
 * T1.2: Migrasi `Pages.content` (richText legacy) -> blok `RichTextBlock` di `Pages.layout`.
 *
 * Menjamin tidak ada halaman dengan dua isi (content + layout) dan membuat backup JSON
 * sebelum memutasi database.
 *
 * Jalankan:
 *   npm run migrate:page-content --workspace=cms-kala -- --dry-run
 *   npm run migrate:page-content --workspace=cms-kala
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPayload } from 'payload'
import configPromise from '../payload.config'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export function hasNonEmptyLexicalContent(content: any): boolean {
  const children = content?.root?.children
  if (!Array.isArray(children) || children.length === 0) return false

  const hasText = (node: any): boolean => {
    if (!node || typeof node !== 'object') return false
    if (typeof node.text === 'string' && node.text.trim().length > 0) return true
    if (Array.isArray(node.children)) {
      return node.children.some(hasText)
    }
    return node.type === 'horizontalrule' || node.type === 'upload'
  }

  return children.some(hasText)
}

async function run() {
  const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true'
  const clearLegacy = !process.argv.includes('--keep-legacy')

  console.log('🚀 Migrasi Pages.content → RichTextBlock...')
  if (dryRun) console.log('🧪 Mode DRY-RUN: tidak ada data yang ditulis ke database.')

  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'pages',
    depth: 0,
    limit: 500,
    overrideAccess: true,
  })

  const candidates = res.docs.filter((doc: any) => hasNonEmptyLexicalContent(doc.content))
  console.log(`📄 Total halaman: ${res.docs.length}, memiliki content legacy: ${candidates.length}`)

  if (candidates.length === 0) {
    console.log('✓ Tidak ada halaman yang perlu dimigrasi.')
    process.exit(0)
  }

  if (!dryRun) {
    const backupDir = path.resolve(dirname, '../../../../backups')
    fs.mkdirSync(backupDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupFile = path.join(backupDir, `migrate-page-content-${stamp}.json`)
    fs.writeFileSync(
      backupFile,
      JSON.stringify(
        candidates.map((d: any) => ({
          id: d.id,
          slug: d.slug,
          content: d.content,
          layout: d.layout,
        })),
        null,
        2,
      ),
      'utf8',
    )
    console.log(`💾 Backup disimpan ke: ${backupFile}`)
  }

  let migrated = 0
  let skipped = 0

  for (const doc of candidates as any[]) {
    const existingLayout = Array.isArray(doc.layout) ? doc.layout : []
    const alreadyHasRichText = existingLayout.some((b: any) => b?.blockType === 'richText')

    if (alreadyHasRichText) {
      console.log(`  ⏭️  [ID: ${doc.id}] ${doc.slug} sudah memiliki RichTextBlock; dilewati.`)
      skipped += 1
      continue
    }

    const richTextBlock = {
      blockType: 'richText',
      content: doc.content,
      containerWidth: 'normal',
    }
    const nextLayout = [...existingLayout, richTextBlock]

    if (dryRun) {
      console.log(
        `  🧪 [ID: ${doc.id}] ${doc.slug}: akan memindahkan content → RichTextBlock (total blok: ${nextLayout.length})`,
      )
      migrated += 1
      continue
    }

    await payload.update({
      collection: 'pages',
      id: doc.id,
      data: {
        layout: nextLayout,
        ...(clearLegacy ? { content: null } : {}),
      } as any,
      overrideAccess: true,
    })
    console.log(`  ✅ [ID: ${doc.id}] ${doc.slug}: dimigrasi ke RichTextBlock.`)
    migrated += 1
  }

  console.log(`\n🎉 Selesai. Dimigrasi: ${migrated}, dilewati: ${skipped}.`)
  process.exit(0)
}

run().catch((err) => {
  console.error('❌ Migrasi gagal:', err)
  process.exit(1)
})
