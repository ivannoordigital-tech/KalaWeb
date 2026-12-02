/**
 * Pengujian regresi untuk Site Context Scoping (Phase 2, 3, 5):
 * - LandingPages per site
 * - SiteHomeSettings per site + SiteSettings global tersembunyi
 * - Pengamanan direct URL & mutasi lintas site (khusus request admin ber-cookie)
 * - Koleksi fundamental tetap global
 */
import payloadConfig from '../payload.config'
import { LandingPages } from '../collections/LandingPages'
import { Articles } from '../collections/Articles'
import { Pages } from '../collections/Pages'
import { Media } from '../collections/Media'
import { Redirects } from '../collections/Redirects'
import { SiteHomeSettings } from '../collections/SiteHomeSettings'
import { Sites } from '../collections/Sites'
import { PageTemplates } from '../collections/PageTemplates'
import { BlockTemplates } from '../collections/BlockTemplates'
import { HelpCenter } from '../collections/HelpCenter'
import { SiteSettings } from '../globals/SiteSettings'
import { migrations } from '../migrations'
import { ACTIVE_SITE_COOKIE } from '../utilities/activeSite'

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

async function run() {
  const adminUser = { id: 1, email: 'admin@kala.test', role: 'superadmin' }
  const reqWithSite2 = {
    user: adminUser,
    headers: {
      cookie: `${ACTIVE_SITE_COOKIE}=2`,
    },
  } as any
  const reqWithoutCookie = {
    user: adminUser,
    headers: {},
  } as any
  const reqAnonWithCookie = {
    user: undefined,
    headers: {
      cookie: `${ACTIVE_SITE_COOKIE}=2`,
    },
  } as any

  console.log('\n=== Phase 2: LandingPages per site ===')
  const lpSlugField = LandingPages.fields?.find((f: any) => f?.name === 'slug') as any
  const lpSiteField = LandingPages.fields?.find((f: any) => f?.name === 'site') as any
  assert('LandingPages memiliki field site', Boolean(lpSiteField))
  assert('LandingPages slug tidak unique global', lpSlugField?.unique === false)
  assert(
    'LandingPages memiliki unique index (site, slug)',
    Boolean(
      LandingPages.indexes?.some(
        (idx) => idx.unique && idx.fields.includes('site') && idx.fields.includes('slug')
      )
    )
  )
  assert('LandingPages memiliki admin.baseFilter', typeof LandingPages.admin?.baseFilter === 'function')
  assert(
    'LandingPages baseFilter membaca cookie situs aktif',
    JSON.stringify(LandingPages.admin?.baseFilter?.({ req: reqWithSite2 } as any)) ===
      JSON.stringify({ site: { equals: '2' } })
  )

  console.log('\n=== Phase 3: SiteHomeSettings & Global Legacy ===')
  const resolved = await payloadConfig
  assert(
    'SiteHomeSettings terdaftar di payload.config collections',
    Boolean(resolved.collections?.some((c) => c.slug === 'site-home-settings'))
  )
  const shSiteField = SiteHomeSettings.fields?.find((f: any) => f?.name === 'site') as any
  assert('SiteHomeSettings memiliki field site unique', Boolean(shSiteField?.unique))
  assert(
    'SiteHomeSettings memiliki admin.baseFilter',
    typeof SiteHomeSettings.admin?.baseFilter === 'function'
  )
  const hiddenFn = SiteSettings.admin?.hidden
  assert(
    'Global lama SiteSettings disembunyikan di admin',
    typeof hiddenFn === 'function' && hiddenFn({ user: adminUser as any }) === true
  )

  console.log('\n=== Pengecualian Global (Fundamental) ===')
  assert('PageTemplates tetap global (tanpa baseFilter)', !PageTemplates.admin?.baseFilter)
  assert('BlockTemplates tetap global (tanpa baseFilter)', !BlockTemplates.admin?.baseFilter)
  assert('HelpCenter tetap global (tanpa baseFilter)', !HelpCenter.admin?.baseFilter)
  assert('Sites tetap global (tanpa baseFilter)', !Sites.admin?.baseFilter)

  console.log('\n=== Phase 5: Pengamanan Direct URL & Mutasi Lintas Site ===')
  const articlesReadAnon = await Articles.access?.read?.({ req: reqAnonWithCookie } as any)
  assert(
    'Publik (tanpa user) tidak terfilter cookie situs aktif',
    JSON.stringify(articlesReadAnon) === JSON.stringify({ _status: { equals: 'published' } })
  )

  const articlesReadAll = await Articles.access?.read?.({ req: reqWithoutCookie } as any)
  assert('Admin tanpa cookie ("Semua situs") mendapat akses penuh (true)', articlesReadAll === true)

  const articlesReadScoped = await Articles.access?.read?.({ req: reqWithSite2, id: 99 } as any)
  assert(
    'Admin ber-cookie hanya bisa membaca dokumen situs aktif pada direct URL',
    JSON.stringify(articlesReadScoped) === JSON.stringify({ site: { equals: '2' } })
  )

  const pagesUpdateScoped = await Pages.access?.update?.({ req: reqWithSite2, id: 10, data: {} } as any)
  assert(
    'Admin ber-cookie hanya bisa update dokumen situs aktif',
    JSON.stringify(pagesUpdateScoped) === JSON.stringify({ site: { equals: '2' } })
  )

  let crossSiteMoveBlocked = false
  try {
    await Articles.access?.update?.({
      req: reqWithSite2,
      id: 5,
      data: { site: 1 },
    } as any)
  } catch (err: any) {
    crossSiteMoveBlocked = err?.status === 403 && String(err?.message).includes('Akses ditolak')
  }
  assert('Memindahkan dokumen ke site lain saat filter aktif ditolak dengan 403', crossSiteMoveBlocked)

  const mediaReadScoped = await Media.access?.read?.({ req: reqWithSite2 } as any)
  assert(
    'Media mengizinkan dokumen situs aktif atau media global (site null)',
    JSON.stringify(mediaReadScoped) ===
      JSON.stringify({ or: [{ site: { equals: '2' } }, { site: { exists: false } }] })
  )

  const redirectsReadScoped = await Redirects.access?.read?.({ req: reqWithSite2 } as any)
  assert(
    'Redirects mengizinkan dokumen situs aktif atau redirect global (site null)',
    JSON.stringify(redirectsReadScoped) ===
      JSON.stringify({ or: [{ site: { equals: '2' } }, { site: { exists: false } }] })
  )

  console.log('\n=== Migrations ===')
  const migrationNames = migrations.map((m) => m.name)
  assert(
    'Migration Phase 2 terdaftar',
    migrationNames.includes('20261202_130000_scope_landing_pages_site')
  )
  assert(
    'Migration Phase 3 terdaftar',
    migrationNames.includes('20261202_140000_add_site_home_settings')
  )

  console.log(`\nHasil: ${passed} lulus, ${failed} gagal\n`)
  process.exit(failed > 0 ? 1 : 0)
}

run().catch((err) => {
  console.error('Fatal error:', err)
  process.exit(1)
})
