/**
 * Sinkronisasi isi artikel Markdown -> CMS LIVE (via REST API).
 *
 * Latar belakang: tiga artikel live dibuat oleh `seed.ts` hanya dengan metadata
 * (content = null). Script ini mengambil badan artikel dari file Markdown,
 * mengonversinya ke Lexical, lalu memperbarui dokumen live lewat Admin API.
 *
 * Jalankan dari apps/cms:
 *   npx tsx --env-file=.env src/scripts/fix-live-articles.ts --dry-run
 *   npx tsx --env-file=.env src/scripts/fix-live-articles.ts
 *   npx tsx --env-file=.env src/scripts/fix-live-articles.ts --force
 *
 * Aman diulang: artikel yang sudah punya content dilewati kecuali --force.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { convertMarkdownToLexical } from '@payloadcms/richtext-lexical'
import { parse as parseYaml } from 'yaml'
import config from '../payload.config'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const blogDir = path.resolve(dirname, '../../../web-kala/src/content/blog')

const DRY_RUN = process.argv.includes('--dry-run')
const FORCE = process.argv.includes('--force')

const BASE = (process.env.CMS_PUBLIC_URL || process.env.NEXT_PUBLIC_SERVER_URL || '').replace(/\/$/, '')
const KEY = process.env.CMS_BOT_API_KEY || ''

interface Frontmatter {
  title: string
  description: string
  pubDate: string
  updatedDate?: string
  author: string
  authorTitle?: string
  category: string
  heroImage?: string
  heroImageAlt?: string
  keywords?: string[]
  medicalReviewer?: string
  seo?: {
    metaTitle?: string
    metaDescription?: string
    focusKeyword?: string
    noIndex?: boolean
    canonicalUrl?: string
  }
}

function normalizeMarkdown(body: string): string {
  return body
    .replace(/^>\s*\[!CAUTION\]\s*$/gim, '> **PERHATIAN MEDIS**')
    .replace(/^>\s*\[!WARNING\]\s*$/gim, '> **PERINGATAN**')
    .replace(/^>\s*\[!IMPORTANT\]\s*$/gim, '> **PENTING**')
    .replace(/^>\s*\[!NOTE\]\s*$/gim, '> **CATATAN**')
    .replace(/^>\s*\[!TIP\]\s*$/gim, '> **TIPS**')
}

function parseMarkdownFile(source: string): { data: Frontmatter; body: string } {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!match) throw new Error('Frontmatter tidak ditemukan.')
  const data = parseYaml(match[1]) as Frontmatter
  if (!data?.title || !data?.category) throw new Error('Frontmatter wajib title + category.')
  return { data, body: match[2] }
}

function toIsoDate(value?: string): string {
  if (!value) return new Date().toISOString()
  const d = new Date(value)
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

/** Potong di batas kata agar lolos validasi SEO (meta title <= 65, description <= 155). */
function clampText(text: string, max: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim()
}

async function api(pathname: string, init: RequestInit = {}) {
  if (!BASE) throw new Error('NEXT_PUBLIC_SERVER_URL / CMS_PUBLIC_URL kosong.')
  if (!KEY) throw new Error('CMS_BOT_API_KEY kosong.')
  const res = await fetch(`${BASE}/api${pathname}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `users API-Key ${KEY}`,
      ...(init.headers || {}),
    },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${pathname} -> ${res.status}: ${text.slice(0, 500)}`)
  return text ? JSON.parse(text) : null
}

function nodeCount(lexical: any): number {
  return Array.isArray(lexical?.root?.children) ? lexical.root.children.length : 0
}

async function run() {
  console.log(`Target: ${BASE}`)
  console.log(`Mode: ${DRY_RUN ? 'DRY-RUN' : FORCE ? 'FORCE' : 'FILL-EMPTY'}`)

  const resolvedConfig: any = await config
  const editorConfig = resolvedConfig.editor?.editorConfig
  if (!editorConfig) throw new Error('Editor config Lexical tidak ditemukan.')

  const [articlesRes, midwivesRes, sitesRes] = await Promise.all([
    api('/articles?limit=200&depth=0'),
    api('/midwives?limit=100&depth=0'),
    api('/sites?limit=10&depth=0'),
  ])

  const articles = articlesRes.docs || []
  const midwives = midwivesRes.docs || []
  const mainSite = (sitesRes.docs || []).find((s: any) => s.slug === 'main')
  if (!mainSite) throw new Error('Site "main" tidak ditemukan di CMS live.')

  const files = fs.readdirSync(blogDir).filter((f) => f.endsWith('.md') && !f.startsWith('_'))
  let updated = 0
  let skipped = 0
  let failed = 0

  for (const file of files) {
    const slug = file.replace(/\.md$/i, '')
    const doc = articles.find((a: any) => a.slug === slug)
    if (!doc) {
      console.log(`- ${slug}: tidak ada di CMS live, dilewati`)
      skipped += 1
      continue
    }
    if (doc.content && !FORCE) {
      console.log(`- ${slug}: sudah punya content, dilewati`)
      skipped += 1
      continue
    }

    try {
      const source = fs.readFileSync(path.join(blogDir, file), 'utf8')
      const { data, body } = parseMarkdownFile(source)
      const lexical = convertMarkdownToLexical({
        editorConfig,
        markdown: normalizeMarkdown(body),
      })

      const rawReviewer = String(data.medicalReviewer || '').trim()
      if (!rawReviewer) throw new Error('medicalReviewer kosong di frontmatter')

      const strMatch = rawReviewer.match(/STR[\w-]+/i)?.[0]
      const midwife = midwives.find((m: any) => {
        if (strMatch && m.strNumber && String(m.strNumber).toLowerCase() === strMatch.toLowerCase()) return true
        if (m.name && rawReviewer.includes(m.name)) return true
        const clean = String(m.name || '').replace(/^Bidan\s+/i, '').replace(/,.*$/, '').trim()
        return clean.length > 3 && rawReviewer.includes(clean)
      })

      if (!midwife) {
        // Profil bidan belum terdaftar di CMS live. Teks reviewer tetap disimpan
        // (validator menerima nama spesifik tanpa relasi), relasi dibiarkan kosong.
        console.warn(`  PERINGATAN: profil bidan "${rawReviewer}" belum ada di koleksi midwives; relasi dikosongkan.`)
      }

      const reviewDate = data.updatedDate || data.pubDate
      const payload = {
        site: mainSite.id,
        title: doc.title || data.title,
        slug,
        description: doc.description || data.description,
        category: doc.category || data.category,
        content: lexical,
        heroImageAlt: doc.heroImageAlt || data.heroImageAlt || `Ilustrasi artikel ${data.title}`,
        heroImageUrlFallback: doc.heroImageUrlFallback || data.heroImage || undefined,
        keywords: (data.keywords || []).map((keyword) => ({ keyword })),
        author: doc.author || data.author,
        authorTitle: doc.authorTitle || data.authorTitle || 'Bidan Praktisi Homecare Kala',
        medicalReviewer: rawReviewer,
        reviewedByMidwife: midwife?.id || undefined,
        reviewedAt: toIsoDate(reviewDate),
        pubDate: doc.pubDate || toIsoDate(data.pubDate),
        updatedDate: new Date().toISOString(),
        seo: {
          ...(doc.seo || {}),
          metaTitle: clampText(data.seo?.metaTitle || doc.seo?.metaTitle || data.title, 65),
          metaDescription: clampText(
            data.seo?.metaDescription || doc.seo?.metaDescription || data.description,
            155
          ),
          focusKeyword: data.seo?.focusKeyword || doc.seo?.focusKeyword || data.keywords?.[0] || '',
          canonicalUrl:
            data.seo?.canonicalUrl || doc.seo?.canonicalUrl || `https://kalababyspa.com/blog/${slug}`,
          noIndex: data.seo?.noIndex ?? doc.seo?.noIndex ?? false,
        },
        _status: 'published',
      }

      const size = JSON.stringify(payload).length
      console.log(
        `- ${slug}: ${nodeCount(lexical)} node, ${(size / 1024).toFixed(1)} KB, reviewer=${midwife?.name || rawReviewer}, reviewedAt=${payload.reviewedAt}`
      )

      if (DRY_RUN) continue

      await api(`/articles/${doc.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      updated += 1
      console.log(`  diperbarui (id=${doc.id})`)
    } catch (err: any) {
      failed += 1
      console.error(`  GAGAL ${slug}: ${err.message}`)
    }
  }

  console.log(`\nSelesai. updated=${updated} skipped=${skipped} failed=${failed}${DRY_RUN ? ' (dry-run, tidak ada perubahan)' : ''}`)
  if (failed > 0) process.exit(1)
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Gagal:', err)
    process.exit(1)
  })
