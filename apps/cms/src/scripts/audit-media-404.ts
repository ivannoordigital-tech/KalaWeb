/**
 * T4.5: Audit Media 404 & Alt Text.
 *
 * Memeriksa:
 * 1. Semua media gambar di pustaka memiliki alt text (bukan hanya 50 terbaru).
 * 2. URL media dapat diakses (HEAD, fallback GET saat 405).
 * 3. Opsional `--pages`: memindai hingga 50 halaman HTML hasil build dan
 *    memastikan setiap <img> punya alt serta sumbernya tidak 404.
 *
 * Perintah:
 *   npm run audit:media --workspace=cms-kala
 *   npm run audit:media:pages --workspace=cms-kala
 *   npm run audit:media --workspace=cms-kala -- --limit=200 --concurrency=8
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPayload } from 'payload'
import configPromise from '../payload.config'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const args = new Set(process.argv.slice(2))
const scanPages = args.has('--pages')
const numericArg = (name: string, fallback: number) => {
  const raw = process.argv.find((arg) => arg.startsWith(`--${name}=`))
  const value = raw ? Number(raw.split('=')[1]) : NaN
  return Number.isFinite(value) && value > 0 ? value : fallback
}
const limit = numericArg('limit', 50)
const concurrency = numericArg('concurrency', 8)
const baseUrl = (
  process.env.NEXT_PUBLIC_SERVER_URL ||
  process.env.PREVIEW_BASE_URL ||
  'http://localhost:3005'
).replace(/\/+$/, '')
const distDir = path.resolve(dirname, '../../../web-kala/dist')

interface CheckResult {
  url: string
  status: number | string
  ok: boolean
}

async function checkUrl(url: string): Promise<CheckResult> {
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
    if (res.status === 405 || res.status === 403) {
      const getRes = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(8000) })
      return { url, status: getRes.status, ok: getRes.ok }
    }
    return { url, status: res.status, ok: res.ok }
  } catch (err: any) {
    return { url, status: err?.message || 'FETCH_ERROR', ok: false }
  }
}

async function mapLimit<T, R>(
  items: T[],
  parallelism: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(parallelism, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return results
}

function absoluteMediaUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url
  return `${baseUrl}${url.startsWith('/') ? '' : '/'}${url}`
}

function collectHtmlFiles(dir: string, files: string[] = []): string[] {
  if (!fs.existsSync(dir)) return files
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      collectHtmlFiles(fullPath, files)
    } else if (entry.isFile() && entry.name === 'index.html') {
      files.push(fullPath)
    }
  }
  return files
}

const imgTagRegex = /<img\b([^>]*?)>/gi
const srcRegex = /\bsrc=["']([^"']+)["']/i
const altRegex = /\balt=["']([^"']*)["']/i
const widthRegex = /\bwidth=["']?(\d+)/i
const heightRegex = /\bheight=["']?(\d+)/i
const trackingHostRegex =
  /(facebook\.com\/tr|google-analytics\.com|googletagmanager\.com|analytics\.tiktok\.com|clarity\.ms|doubleclick\.net)/i

function isTrackingPixel(tag: string, src: string): boolean {
  const width = widthRegex.exec(tag)?.[1]
  const height = heightRegex.exec(tag)?.[1]
  return (width === '1' && height === '1') || trackingHostRegex.test(src)
}

async function auditBuiltPages() {
  console.log(`\n🕸️  Memindai hingga ${limit} halaman HTML di ${distDir}`)
  if (!fs.existsSync(distDir)) {
    console.error(`❌ Direktori build tidak ditemukan: ${distDir}`)
    console.error('   Jalankan `npm run build --workspace=web-kala` terlebih dahulu.')
    return { pages: 0, images: 0, broken: 1, missingAlt: 0 }
  }

  const htmlFiles = collectHtmlFiles(distDir)
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
    .slice(0, limit)

  let images = 0
  let broken = 0
  let missingAlt = 0
  const checks: Array<{ page: string; url: string }> = []

  for (const filePath of htmlFiles) {
    const relPath = path.relative(distDir, filePath).replace(/\\/g, '/')
    const html = fs.readFileSync(filePath, 'utf8')
    let match: RegExpExecArray | null
    while ((match = imgTagRegex.exec(html)) !== null) {
      const tag = match[1] || ''
      const src = srcRegex.exec(tag)?.[1]
      const alt = altRegex.exec(tag)?.[1]

      if (!src || src.startsWith('data:')) continue
      // Meta/GA/TikTok pixel 1×1 bukan gambar konten; tidak wajib alt.
      if (isTrackingPixel(tag, src)) continue

      images += 1
      if (alt === undefined || alt.trim().length === 0) {
        missingAlt += 1
        console.warn(`  ⚠️  ${relPath}: <img src="${src}"> tanpa alt text`)
      }

      if (src.startsWith('/') && !src.startsWith('//')) {
        const cleanPath = src.split('?')[0].split('#')[0]
        const localFile = path.join(distDir, decodeURIComponent(cleanPath))
        if (!fs.existsSync(localFile)) {
          broken += 1
          console.error(`  ❌ ${relPath}: aset lokal tidak ditemukan: ${src}`)
        }
      } else if (/^https?:\/\//i.test(src)) {
        checks.push({ page: relPath, url: src })
      }
    }
  }

  const remoteResults = await mapLimit(checks, concurrency, async (item) => {
    const result = await checkUrl(item.url)
    return { ...item, ...result }
  })
  for (const result of remoteResults) {
    if (!result.ok) {
      broken += 1
      console.error(`  ❌ ${result.page}: gambar gagal dimuat (${result.status}): ${result.url}`)
    }
  }

  console.log(
    `📄 Halaman diperiksa: ${htmlFiles.length}, <img>: ${images}, remote dicek: ${checks.length}`
  )
  return { pages: htmlFiles.length, images, broken, missingAlt }
}

async function run() {
  console.log('🔍 Memulai Audit Media 404 & Alt Text (T4.5)...')
  console.log(`   Base URL CMS: ${baseUrl}`)

  const includeLibrary = !scanPages || args.has('--with-media')
  let payload: Awaited<ReturnType<typeof getPayload>> | null = null
  if (includeLibrary) {
    try {
      payload = await getPayload({ config: configPromise })
    } catch (err: any) {
      if (!scanPages) throw err
      console.warn(`⚠️ Database CMS tidak tersedia (${err?.message || err}).`)
      console.warn('   Melanjutkan audit halaman hasil build saja (tanpa pustaka media).\n')
    }
  } else {
    console.log('ℹ️ Mode --pages: audit pustaka media dilewati (tambahkan --with-media bila perlu).\n')
  }

  const mediaDocs: any[] = []
  if (payload) {
    let page = 1
    for (;;) {
      const result: any = await payload.find({
        collection: 'media',
        limit: 100,
        page,
        depth: 0,
        sort: '-createdAt',
        overrideAccess: true,
      })
      mediaDocs.push(...(result.docs || []))
      if (!result.hasNextPage) break
      page += 1
    }
  }

  const imageDocs = mediaDocs.filter((m) => String(m.mimeType || '').startsWith('image/'))
  const missingAltDocs = imageDocs.filter((m) => !String(m.alt || '').trim())
  console.log(
    `🖼️  Media diperiksa: ${mediaDocs.length} (${imageDocs.length} gambar), tanpa alt text: ${missingAltDocs.length}`
  )
  for (const m of missingAltDocs) {
    console.warn(`  ⚠️  Media [ID: ${m.id}] ${m.filename} tidak memiliki alt text.`)
  }

  const urlsToCheck = [
    ...new Set(
      mediaDocs
        .map((m) => (m.url ? absoluteMediaUrl(String(m.url)) : null))
        .filter((url): url is string => Boolean(url))
    ),
  ]
  const urlResults = await mapLimit(urlsToCheck, concurrency, checkUrl)
  const brokenUrls = urlResults.filter((result) => !result.ok)
  for (const result of brokenUrls) {
    console.error(`  ❌ 404/Error (${result.status}): ${result.url}`)
  }

  const pagesResult = scanPages
    ? await auditBuiltPages()
    : { pages: 0, images: 0, broken: 0, missingAlt: 0 }

  const brokenCount = brokenUrls.length + pagesResult.broken
  const missingAltCount = missingAltDocs.length + pagesResult.missingAlt

  console.log('\n================================================================================')
  console.log('Ringkasan Audit Media')
  console.log(`  Media URL diperiksa : ${urlsToCheck.length} (gagal: ${brokenUrls.length})`)
  if (scanPages) {
    console.log(
      `  Halaman build       : ${pagesResult.pages} (gambar: ${pagesResult.images}, gagal: ${pagesResult.broken})`
    )
  }
  console.log(`  Total gambar tanpa alt: ${missingAltCount}`)
  console.log(`  Total masalah        : ${brokenCount + missingAltCount}`)
  console.log('================================================================================\n')

  if (payload) await payload.destroy()
  process.exitCode = brokenCount > 0 || missingAltCount > 0 ? 1 : 0
}

run().catch((err) => {
  console.error('❌ Audit media gagal:', err)
  process.exitCode = 1
})
