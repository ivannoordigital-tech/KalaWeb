import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDynamicDateMap } from './src/lib/sitemap-date-resolver.mjs';

// MULTI-SITE-002: domain dan robots dibaca dari CMS saat build.
// `PUBLIC_SITE_URL` hanya fallback.
const SITE_SLUG = process.env.SITE_SLUG || 'main';
const PAYLOAD_URL = process.env.PAYLOAD_URL || 'https://admin.kalababyspa.com';
const isProdBuild = process.env.NODE_ENV === 'production';

let siteBaseUrl = (process.env.PUBLIC_SITE_URL || '').replace(/\/+$/, '');
let siteId = null;
let siteNoindex = SITE_SLUG !== 'main';
let siteSitemapEnabled = SITE_SLUG === 'main';

try {
  const res = await fetch(
    `${PAYLOAD_URL}/api/sites?where[slug][equals]=${encodeURIComponent(SITE_SLUG)}&depth=0&limit=1`,
    { signal: AbortSignal.timeout(6000) }
  );
  if (res.ok) {
    const data = await res.json();
    const doc = data?.docs?.[0];
    if (doc) {
      if (SITE_SLUG !== 'main' && doc.status !== 'active') {
        throw new Error(
          `[MultiSite] Site "${SITE_SLUG}" berstatus "${doc.status}". Aktifkan dulu di CMS.`
        );
      }
      siteId = doc.id ?? null;
      const domains = Array.isArray(doc.domains) ? doc.domains : [];
      const primary = domains.find((d) => d.isPrimary) || domains[0];
      if (primary?.host) siteBaseUrl = `https://${primary.host}`;
      siteNoindex = doc.seo?.robots === 'noindex';
      siteSitemapEnabled = doc.seo?.sitemapEnabled !== false && !siteNoindex;
    } else if (isProdBuild && SITE_SLUG !== 'main') {
      throw new Error(
        `[MultiSite] Site "${SITE_SLUG}" tidak ditemukan di CMS. Tambahkan dulu di koleksi Sites.`
      );
    }
  }
} catch (err) {
  console.warn(`[MultiSite] Gagal memuat konfigurasi site "${SITE_SLUG}": ${err.message}`);
  if (isProdBuild && SITE_SLUG !== 'main') {
    throw new Error(
      `[MultiSite] Site "${SITE_SLUG}" tidak dapat dimuat dari CMS. Build dihentikan agar konfigurasi domain tidak salah.`
    );
  }
}

if (!siteBaseUrl) {
  siteBaseUrl = SITE_SLUG === 'main' ? 'https://kalababyspa.com' : 'http://localhost:4321';
}

/**
 * MULTI-SITE-002b: untuk site non-main, buang route yang bukan milik site iklan.
 * Build tetap menghasilkan semua route (Astro static tidak mendukung exclude
 * per route), lalu hasilnya dipangkas sebelum diunggah ke Cloudflare Pages.
 */
function pruneNonMainRoutesIntegration() {
  return {
    name: 'multi-site-prune-non-main',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        if (SITE_SLUG === 'main') return;
        const root = fileURLToPath(dir);
        const removePaths = [
          'area',
          'bidan',
          'blog',
          'layanan',
          'preview',
          'undangan',
          'tentang-kami',
          'tim-bidan',
          'segera-hadir',
          'syarat-ketentuan',
          'rss.xml',
          'sitemap-0.xml',
          'sitemap-index.xml',
          'llms.txt',
          '404.html',
        ];
        for (const rel of removePaths) {
          try {
            fs.rmSync(path.join(root, rel), { recursive: true, force: true });
          } catch (err) {
            console.warn(`[MultiSite] Gagal menghapus ${rel}: ${err.message}`);
          }
        }

        // Jika site non-main punya halaman beranda (`slug = home`) di CMS, pertahankan `index.html`.
        // Jika belum ada, arahkan `/` ke landing page pertama milik site ini.
        let hasCustomHomepage = false;
        let target = '';
        try {
          if (siteId) {
            const homeRes = await fetch(
              `${PAYLOAD_URL}/api/pages?where[site][equals]=${encodeURIComponent(
                String(siteId)
              )}&where[slug][equals]=home&where[_status][equals]=published&limit=1`,
              { signal: AbortSignal.timeout(6000) }
            );
            if (homeRes.ok) {
              const homeData = await homeRes.json();
              hasCustomHomepage = Boolean(homeData?.docs?.[0]);
            }

            if (!hasCustomHomepage) {
              const res = await fetch(
                `${PAYLOAD_URL}/api/pages?where[site][equals]=${encodeURIComponent(
                  String(siteId)
                )}&where[pageType][equals]=landing&where[_status][equals]=published&limit=1&sort=createdAt`,
                { signal: AbortSignal.timeout(6000) }
              );
              if (res.ok) {
                const data = await res.json();
                const doc = data?.docs?.[0];
                if (doc?.slug) target = `/sales/${doc.slug}/`;
              }
            }
          }
        } catch {}

        if (!hasCustomHomepage) {
          const html = target
            ? `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta http-equiv="refresh" content="0;url=${target}"><link rel="canonical" href="${siteBaseUrl}${target}"><title>Kala</title></head><body><p>Mengalihkan ke <a href="${target}">halaman penawaran</a>...</p></body></html>`
            : `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>Kala</title></head><body><p>Halaman belum tersedia.</p></body></html>`;

          try {
            fs.writeFileSync(path.join(root, 'index.html'), html, 'utf-8');
          } catch (err) {
            console.warn(`[MultiSite] Gagal menulis index.html: ${err.message}`);
          }
        }

        console.log(`[MultiSite] Route non-main dipangkas untuk site "${SITE_SLUG}".`);
      },
    },
  };
}

function payloadRedirectsIntegration() {
  return {
    name: 'payload-redirects',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        try {
          const { fetchPayloadRedirects } = await import('./src/lib/payload.ts');
          const redirects = await fetchPayloadRedirects(siteId || undefined);
          if (redirects && redirects.length > 0) {
            const outPath = path.join(fileURLToPath(dir), '_redirects');
            let content = '';
            if (fs.existsSync(outPath)) {
              content = fs.readFileSync(outPath, 'utf-8');
            }
            content += '\n# Dynamic redirects managed via Payload CMS\n';
            for (const r of redirects) {
              if (r.from && r.to) {
                content += `${r.from} ${r.to} ${r.type || '301'}\n`;
              }
            }
            fs.writeFileSync(outPath, content, 'utf-8');
            console.log(`[Redirects] Injected ${redirects.length} dynamic CMS redirects into _redirects.`);
          }
        } catch (err) {
          console.warn('[Redirects] Notice: Failed to sync dynamic redirects during build:', err.message);
        }
      },
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site: siteBaseUrl,
  output: 'static',
  adapter: cloudflare({
    imageService: 'compile',
  }),
  server: {
    host: true, // Listen on all network interfaces (IPv4 0.0.0.0 & IPv6 ::)
    port: 4321,
  },
  integrations: [
    tailwind({
      applyBaseStyles: false,
    }),
    ...(siteSitemapEnabled ? [sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname.replace(/\/$/, '');
        return (
          !page.includes('/segera-hadir') &&
          !page.includes('/404') &&
          !page.includes('/sales/') &&
          !page.includes('/lp/') &&
          !page.includes('/preview/') &&
          !page.includes('/undangan') &&
          !page.includes('/_blocks') &&
          // Halaman builder dengan slug "home" tampil di "/", bukan "/home".
          pathname !== '/home'
        );
      },
      changefreq: 'weekly',
      priority: 0.8,
      async serialize(item) {
        const dateMap = await getDynamicDateMap();
        const urlObj = new URL(item.url);
        const pathname = urlObj.pathname;

        // Cari tanggal dinamis dari map (berdasarkan URL path)
        const dynamicDate =
          dateMap.get(pathname) ||
          dateMap.get(pathname.replace(/\/$/, '')) ||
          dateMap.get(pathname.endsWith('/') ? pathname : `${pathname}/`);

        if (pathname === '/' || pathname === '') {
          item.priority = 1.0;
          item.changefreq = 'daily';
          item.lastmod = dynamicDate || new Date();
        } else if (pathname.startsWith('/blog/')) {
          item.priority = 0.9;
          item.changefreq = 'monthly';
          item.lastmod = dynamicDate || new Date();
        } else if (pathname.startsWith('/layanan/')) {
          item.priority = 0.85;
          item.changefreq = 'monthly';
          item.lastmod = dynamicDate || new Date();
        } else if (pathname.startsWith('/area/')) {
          item.priority = 0.8;
          item.changefreq = 'monthly';
          item.lastmod = dynamicDate || new Date();
        } else if (pathname.startsWith('/bidan/')) {
          item.priority = 0.75;
          item.changefreq = 'monthly';
          item.lastmod = dynamicDate || new Date();
        } else if (pathname.includes('/kebijakan-privasi') || pathname.includes('/syarat-ketentuan')) {
          item.priority = 0.3;
          item.changefreq = 'yearly';
          item.lastmod = dynamicDate || new Date();
        } else {
          item.priority = 0.7;
          item.changefreq = 'weekly';
          item.lastmod = dynamicDate || new Date();
        }
        return item;
      },
    })] : []),
    pruneNonMainRoutesIntegration(),
    payloadRedirectsIntegration(),
  ],
  image: {
    domains: [
      'admin.kalababyspa.com',
      'cdn.kalababyspa.com',
      'media.kalababyspa.com',
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'admin.kalababyspa.com',
      },
      {
        protocol: 'https',
        hostname: 'cdn.kalababyspa.com',
      },
      {
        protocol: 'https',
        hostname: 'media.kalababyspa.com',
      },
    ],
  },
});
