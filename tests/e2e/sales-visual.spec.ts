import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

/**
 * T4.6: Regression guard untuk semua rute `/sales/*` hasil build.
 *
 * Baseline visual berupa assertion layout deterministik (bukan PNG) agar tidak
 * rapuh terhadap perbedaan font/OS di CI:
 * - status < 400
 * - H1 terlihat
 * - tidak ada horizontal overflow
 * - tidak ada error JavaScript
 * - setiap <img> memiliki atribut alt
 *
 * Screenshot tetap dilampirkan ke test report untuk inspeksi manual.
 */
const distSalesDir = path.resolve(process.cwd(), 'apps/web-kala/dist/sales')

function discoverRoutes(): string[] {
  if (!fs.existsSync(distSalesDir)) return []
  return fs
    .readdirSync(distSalesDir, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && fs.existsSync(path.join(distSalesDir, entry.name, 'index.html')),
    )
    .map((entry) => `/sales/${entry.name}/`)
    .sort()
}

const routes = discoverRoutes().length > 0 ? discoverRoutes() : ['/sales/promo-treatment/']

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 375, height: 812 },
]

for (const route of routes) {
  for (const viewport of viewports) {
    test(`${route} ${viewport.name} tidak regresi`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })

      const pageErrors: string[] = []
      page.on('pageerror', (error) => pageErrors.push(error.message))

      const response = await page.goto(route, { waitUntil: 'load' })
      expect(response?.status() || 0, `status HTTP ${route}`).toBeLessThan(400)

      await expect(page.locator('h1').first()).toBeVisible()

      const metrics = await page.evaluate(() => {
        const isTrackingPixel = (img: HTMLImageElement) => {
          const src = img.getAttribute('src') || ''
          const isOnePixel =
            img.getAttribute('width') === '1' && img.getAttribute('height') === '1'
          return (
            isOnePixel ||
            /(facebook\.com\/tr|google-analytics\.com|googletagmanager\.com|analytics\.tiktok\.com|clarity\.ms|doubleclick\.net)/i.test(
              src,
            )
          )
        }
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          imagesWithoutAlt: Array.from(document.querySelectorAll('img')).filter(
            (img) => !img.hasAttribute('alt') && !isTrackingPixel(img as HTMLImageElement),
          ).length,
        }
      })

      expect(
        metrics.overflow,
        `horizontal overflow ${route}: ${metrics.scrollWidth}/${metrics.innerWidth}`,
      ).toBe(false)
      expect(metrics.imagesWithoutAlt, `<img> tanpa alt di ${route}`).toBe(0)
      expect(pageErrors, `error JavaScript di ${route}: ${pageErrors.join(' | ')}`).toEqual([])

      await testInfo.attach(`screenshot-${viewport.name}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      })
    })
  }
}
