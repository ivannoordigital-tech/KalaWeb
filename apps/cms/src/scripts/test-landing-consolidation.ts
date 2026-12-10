/**
 * T4.1–T4.6: Test regresi konsolidasi Landing Pages & Media.
 *
 * Fokus pada kontrak yang mudah rusak tanpa disadari:
 * - pemetaan legacy LandingPages → Pages (site + slug, status, blok)
 * - feature flag legacy hanya satu (`LANDING_PAGES_LEGACY`)
 * - koleksi landing-pages tidak lagi tampil di config default
 * - Media wajib alt, punya folder, crop, focal point, dan WebP
 * - audit media & visual regression tersedia sebagai perintah
 *
 * Jalankan:
 *   npm run test:landing-consolidation --workspace=cms-kala
 */
import { readFileSync } from 'node:fs'
import { Media } from '../collections/Media'
import {
  convertLegacyLandingToBlocks,
  landingKey,
  mapLandingToPageData,
  resolveRelationId,
  type LegacyLandingPage,
} from './migrate-landing-pages'

let passed = 0
let failed = 0

function assert(description: string, condition: boolean) {
  if (condition) {
    console.log(`✓ LULUS: ${description}`)
    passed += 1
  } else {
    console.error(`✗ GAGAL: ${description}`)
    failed += 1
  }
}

function read(relativePath: string) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

console.log('\n=== T4.1 Identitas & pemetaan Pages ===')
assert('landingKey membedakan situs', landingKey(1, 'promo') !== landingKey(2, 'promo'))
assert('landingKey menandai site kosong', landingKey(undefined, 'promo').startsWith('unknown:'))
assert('resolveRelationId menerima ID langsung', resolveRelationId(7) === 7)
assert('resolveRelationId menerima objek relasi', resolveRelationId({ id: 9 }) === 9)
assert('resolveRelationId(null) aman', resolveRelationId(null) === undefined)

const legacy: LegacyLandingPage = {
  title: 'Promo Kolik',
  slug: 'promo-kolik',
  site: 3,
  refCode: 'LP-KOLIK-A',
  variant: 'B',
  headline: 'Atasi Kolik',
  subheadline: 'Bidan datang ke rumah.',
  price: 'Rp60.000',
  duration: '40 Menit',
  painPoints: ['Bayi rewel'],
  solutions: [{ title: 'Pijat ILU', desc: 'Meredakan gas.' }],
  steps: [{ num: '1', title: 'Chat', desc: 'Hubungi bidan.' }],
  testimonial: { quote: 'Tidur nyenyak.', author: 'Bunda A', area: 'Surabaya' },
  faqs: [{ q: 'Aman?', a: 'Aman.' }],
  activePixels: ['meta'],
  pageLayout: 'canvas_minimal',
  active: true,
  _status: 'published',
}

const mapped = mapLandingToPageData(legacy)
assert('pageType menjadi landing', mapped.pageType === 'landing')
assert('site legacy dipertahankan', mapped.site === 3)
assert('pageLayout canvas_minimal → canvas', mapped.pageLayout === 'canvas')
assert('refCode legacy dipertahankan', mapped.refCode === 'LP-KOLIK-A')
assert('activePixels legacy dipertahankan', mapped.activePixels?.[0] === 'meta')
assert('status published dipertahankan', mapped._status === 'published')
assert('blok selalu memiliki CTA', mapped.layout.some((b: any) => b.blockType === 'cta'))

const draftMapped = mapLandingToPageData({ ...legacy, active: false, _status: 'draft' })
assert('landing non-aktif menjadi draft', draftMapped._status === 'draft')
assert('legacy _status=draft tidak dipaksa published', draftMapped._status === 'draft')

const publishedMapped = mapLandingToPageData(
  { ...legacy, active: true, _status: 'draft' },
  undefined,
  { publish: true },
)
assert('--publish menerbitkan halaman legacy yang sudah live', publishedMapped._status === 'published')

const fallbackMapped = mapLandingToPageData({ ...legacy, site: undefined }, 11)
assert('site fallback dipakai saat legacy tanpa site', fallbackMapped.site === 11)

const explicitLayout = [{ blockType: 'hero', headline: 'Sudah blok' }]
const layoutMapped = mapLandingToPageData({ ...legacy, layout: explicitLayout })
assert(
  'layout legacy yang sudah berbentuk blok dipakai apa adanya',
  layoutMapped.layout[0]?.blockType === 'hero' && layoutMapped.layout[0]?.headline === 'Sudah blok',
)

const claimMapped = mapLandingToPageData({
  ...legacy,
  layout: [
    {
      blockType: 'solutions',
      items: [{ title: 'Minyak', description: '100% aman untuk kulit bayi' }],
    },
  ],
})
assert(
  'klaim absolut 100% aman disanitasi agar lolos validasi publikasi',
  claimMapped.layout[0]?.items?.[0]?.description === 'aman untuk kulit bayi',
)

const blocks = convertLegacyLandingToBlocks(legacy)
assert('konversi klasik menghasilkan hero', blocks.some((b) => b.blockType === 'hero'))
assert('konversi klasik menghasilkan painPoints', blocks.some((b) => b.blockType === 'painPoints'))
assert('konversi klasik menghasilkan solutions', blocks.some((b) => b.blockType === 'solutions'))
assert('konversi klasik menghasilkan steps', blocks.some((b) => b.blockType === 'steps'))
assert('konversi klasik menghasilkan testimonials', blocks.some((b) => b.blockType === 'testimonials'))
assert('konversi klasik menghasilkan faq', blocks.some((b) => b.blockType === 'faq'))
assert('konversi klasik menghasilkan guarantee', blocks.some((b) => b.blockType === 'guarantee'))

console.log('\n=== T4.2–T4.3 Satu sumber landing & satu feature flag ===')
const salesSource = readFileSync(
  new URL('../../../web-kala/src/pages/sales/[slug].astro', import.meta.url),
  'utf8'
)
const configSource = readFileSync(new URL('../payload.config.ts', import.meta.url), 'utf8')

assert('sales/[slug].astro memakai LANDING_PAGES_LEGACY', salesSource.includes('LANDING_PAGES_LEGACY'))
assert(
  'sales/[slug].astro tidak lagi memakai flag kedua USE_PAGES_FOR_SALES',
  !salesSource.includes('USE_PAGES_FOR_SALES')
)
assert(
  'payload.config.ts mendaftarkan LandingPages secara kondisional',
  configSource.includes("process.env.LANDING_PAGES_LEGACY === 'true'")
)
assert(
  'payload.config.ts tidak lagi mendaftarkan LandingPages tanpa syarat',
  !/\n\s{4}LandingPages,/.test(configSource)
)

console.log('\n=== T4.4–T4.5 Media: alt wajib, folder, crop, WebP ===')
const mediaFields = (Media.fields || []) as any[]
const altField = mediaFields.find((field) => field?.name === 'alt')
const folderField = mediaFields.find((field) => field?.name === 'folder')

assert('Media.alt wajib', altField?.required === true)
assert('Media.alt memiliki validasi isi', typeof altField?.validate === 'function')
assert('Media memiliki field folder', Boolean(folderField))
assert('Media folder punya minimal 6 kategori', (folderField?.options || []).length >= 6)
assert('Media upload crop aktif', (Media.upload as any)?.crop === true)
assert('Media upload focal point aktif', (Media.upload as any)?.focalPoint === true)
assert(
  'Media upload mengonversi ke WebP',
  (Media.upload as any)?.formatOptions?.format === 'webp'
)
assert(
  'Media thumbnail juga WebP',
  Boolean(
    (Media.upload as any)?.imageSizes?.find((size: any) => size.name === 'thumbnail')
      ?.formatOptions?.format === 'webp'
  )
)

const auditMediaSource = read('audit-media-404.ts')
assert('audit media memeriksa alt kosong', auditMediaSource.includes('missingAlt'))
assert('audit media memeriksa URL 404', auditMediaSource.includes('checkUrl'))
assert('audit media mendukung pemindaian halaman', auditMediaSource.includes('--pages'))

console.log('\n=== T4.6 Visual regression & perintah operasional ===')
const visualSource = readFileSync(
  new URL('../../../web-kala/scripts/visual-regression-sales.mjs', import.meta.url),
  'utf8'
)
const cmsPackage = JSON.parse(read('../../../cms/package.json'))
const rootPackage = JSON.parse(read('../../../../package.json'))

assert('script visual regression tersedia', visualSource.includes('visual-regression'))
assert('script visual memakai Chrome sistem (tanpa unduh browser)', visualSource.includes("channel"))
assert('script visual memeriksa overflow', visualSource.includes('scrollWidth'))
assert('script visual menangkap pageerror', visualSource.includes('pageerror'))
assert('cms punya perintah migrate:landing:verify', Boolean(cmsPackage.scripts?.['migrate:landing:verify']))
assert('cms punya perintah test:landing-consolidation', Boolean(cmsPackage.scripts?.['test:landing-consolidation']))
assert('root punya perintah test:landing-consolidation', Boolean(rootPackage.scripts?.['test:landing-consolidation']))

console.log(`\nHasil: ${passed} lulus, ${failed} gagal\n`)
if (failed > 0) process.exit(1)
