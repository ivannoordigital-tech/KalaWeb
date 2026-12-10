/**
 * T4.6: Visual regression `/sales/*`.
 *
 * Menangkap screenshot desktop & mobile untuk setiap landing page yang sudah
 * dibangun, sekaligus memeriksa regresi layout yang paling sering terjadi:
 * - HTTP status >= 400
 * - horizontal overflow
 * - error JavaScript di halaman
 * - request aset yang gagal
 *
 * Memakai Chrome/Edge yang sudah terpasang (tanpa mengunduh browser):
 *   PW_CHANNEL=chrome node apps/web-kala/scripts/visual-regression-sales.mjs
 *
 * Jalankan setelah `npm run build --workspace=web-kala`:
 *   node apps/web-kala/scripts/visual-regression-sales.mjs
 *   node apps/web-kala/scripts/visual-regression-sales.mjs /sales/bayi-kolik
 *
 * Untuk regression test terintegrasi (Playwright test runner):
 *   npm run test:visual:sales
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const distSalesDir = path.resolve(dirname, '../dist/sales')
const baseUrl = (process.env.BASE_URL || 'http://localhost:4321').replace(/\/+$/, '')
const cliPaths = process.argv.slice(2)
const targetPaths = cliPaths.length > 0 ? cliPaths : discoverRoutes()

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 375, height: 812 },
]

function discoverRoutes() {
  if (!fs.existsSync(distSalesDir)) return ['/sales/promo-treatment']
  return fs
    .readdirSync(distSalesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(distSalesDir, entry.name, 'index.html')))
    .map((entry) => `/sales/${entry.name}`)
    .sort()
}

async function main() {
  let playwright
  try {
    // @playwright/test sudah ada di devDependencies root dan bisa memakai
    // Chrome/Edge sistem melalui `channel`.
    playwright = await import('@playwright/test')
  } catch {
    try {
      playwright = await import('playwright')
    } catch {
      console.error(
        'Playwright tidak terpasang. Jalankan `npm install` di root (devDependency @playwright/test).',
      )
      process.exit(1)
    }
  }

  const outDir = path.resolve(process.cwd(), 'backups/screenshots/sales')
  fs.mkdirSync(outDir, { recursive: true })

  const launchOptions = {
    headless: true,
    ...(process.env.PW_CHANNEL || process.env.PLAYWRIGHT_CHANNEL
      ? { channel: process.env.PW_CHANNEL || process.env.PLAYWRIGHT_CHANNEL }
      : { channel: 'chrome' }),
  }

  let browser
  try {
    browser = await playwright.chromium.launch(launchOptions)
  } catch (err) {
    console.error(`Gagal membuka Chrome/Edge (${launchOptions.channel}): ${err?.message || err}`)
    console.error('Set PW_CHANNEL=msedge jika hanya Edge yang terpasang.')
    process.exit(1)
  }

  let failed = 0

  try {
    for (const routePath of targetPaths) {
      const normalized = routePath.startsWith('/') ? routePath : `/${routePath}`
      const safeName = normalized.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '')

      for (const vp of viewports) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
        })
        const page = await context.newPage()
        const errors = []
        const failedRequests = []
        page.on('pageerror', (e) => errors.push(e.message))
        page.on('requestfailed', (request) => {
          const failure = request.failure()?.errorText || 'unknown'
          if (!/ERR_ABORTED/.test(failure)) failedRequests.push(`${request.url()} (${failure})`)
        })

        const url = `${baseUrl}${normalized}`
        let status = 0
        try {
          const response = await page.goto(url, { waitUntil: 'load', timeout: 20000 })
          status = response?.status() || 0
          await page.waitForTimeout(400)
        } catch (err) {
          errors.push(`navigation: ${err?.message || err}`)
        }

        let hasOverflow = false
        try {
          hasOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          )
        } catch (err) {
          errors.push(`evaluate: ${err?.message || err}`)
        }

        const file = path.join(outDir, `${safeName}-${vp.name}.png`)
        try {
          await page.screenshot({ path: file, fullPage: true })
        } catch {
          // Halaman gagal dimuat; screenshot tidak wajib.
        }

        const hasProblem = status >= 400 || hasOverflow || errors.length > 0 || failedRequests.length > 0
        if (hasProblem) {
          failed += 1
          console.error(
            `❌ ${url} (${vp.name}): status=${status}, overflow=${hasOverflow}, errors=${errors.length}, requestFailed=${failedRequests.length}`,
          )
          for (const message of [...errors, ...failedRequests].slice(0, 5)) {
            console.error(`   - ${message}`)
          }
        } else {
          console.log(`✅ ${url} (${vp.name}) -> ${file}`)
        }

        await context.close()
      }
    }
  } finally {
    await browser.close()
  }

  console.log(
    `\n${targetPaths.length} rute × ${viewports.length} viewport: ${failed} bermasalah, ${targetPaths.length * viewports.length - failed} lulus.`,
  )
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error('Visual regression gagal:', err)
  process.exit(1)
})
