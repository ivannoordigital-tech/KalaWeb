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
          const { normalizePagePath } = await import('./src/lib/url.ts');
          const redirects = await fetchPayloadRedirects(siteId || undefined);
          if (redirects && redirects.length > 0) {
            const outPath = path.join(fileURLToPath(dir), '_redirects');
            let content = '';
            const seenFrom = new Set();
            if (fs.existsSync(outPath)) {
              content = fs.readFileSync(outPath, 'utf-8');
              for (const line of content.split(/\r?\n/)) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;
                const from = trimmed.split(/\s+/)[0];
                if (from) seenFrom.add(from);
              }
            }

            // Path root-relative "page-like": tanpa wildcard/splat, bukan
            // protocol-relative. File dan /api dibiarkan oleh helper.
            const isPageLike = (value) =>
              typeof value === 'string' &&
              value.startsWith('/') &&
              !value.startsWith('//') &&
              !value.includes('*') &&
              !value.includes(':');

            // Target dinormalisasi sama untuk root-relative maupun absolut
            // same-origin (origin === siteBaseUrl): pathname diberi trailing
            // slash kanonis agar redirect CMS langsung ke URL final (satu
            // lompatan, bukan CMS -> tanpa slash -> 308 slash). Target
            // eksternal (origin berbeda) dibiarkan apa adanya.
            const normalizeTarget = (value) => {
              if (isPageLike(value)) return normalizePagePath(value);
              if (/^https?:\/\//i.test(value)) {
                try {
                  const url = new URL(value);
                  if (url.origin === new URL(siteBaseUrl).origin) {
                    url.pathname = normalizePagePath(url.pathname);
                    return url.href;
                  }
                } catch {
                  // URL tidak valid: biarkan apa adanya seperti sebelumnya.
                }
              }
              return value;
            };

            const appended = [];
            for (const r of redirects) {
              if (!r.from || !r.to) continue;
              const type = r.type || '301';
              const to = normalizeTarget(r.to);

              const froms = [r.from];
              if (isPageLike(r.from) && r.from !== '/') {
                const slashed = normalizePagePath(r.from);
                if (slashed !== r.from) {
                  // from tanpa slash: tambahkan varian ber-slash -> CMS langsung.
                  froms.push(slashed);
                } else if (r.from.endsWith('/')) {
                  // from ber-slash: tambahkan varian tanpa slash -> target
                  // CMS langsung, agar tidak menciptakan 2-hop lewat aturan
                  // trailing-slash 308 (/x -> /x/ -> target CMS). Syarat
                  // normalizePagePath(bare) === from memastikan hanya
                  // path page-like yang divariasikan (bukan /api, file, dsb).
                  const bare = r.from.slice(0, -1);
                  if (bare && bare !== '/' && normalizePagePath(bare) === r.from) {
                    froms.push(bare);
                  }
                }
              }

              for (const from of froms) {
                if (seenFrom.has(from)) continue;
                if (from === to) continue;
                seenFrom.add(from);
                appended.push(`${from} ${to} ${type}`);
              }
            }

            if (appended.length > 0) {
              if (content && !content.endsWith('\n')) content += '\n';
              content += '\n# Dynamic redirects managed via Payload CMS\n';
              content += appended.join('\n') + '\n';
            }
            fs.writeFileSync(outPath, content, 'utf-8');
            console.log(`[Redirects] Injected ${appended.length} dynamic CMS redirects into _redirects.`);
          }
        } catch (err) {
          console.warn('[Redirects] Notice: Failed to sync dynamic redirects during build:', err.message);
        }
      },
    },
  };
}

/**
 * Fase 1: satu lompatan ke URL kanonis trailing slash.
 *
 * Memindai dist setelah integrasi lain selesai: setiap direktori yang
 * memiliki `index.html` (selain root dan `/api/*`) mendapat aturan exact
 * `/<rel> /<rel>/ 308`. Aturan dan komentar lama di `_redirects` yang sudah
 * ada dipertahankan; `from` yang sudah ada tidak diduplikasi.
 */
function trailingSlashRedirectsIntegration() {
  return {
    name: 'trailing-slash-redirects',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        try {
          const root = fileURLToPath(dir);
          const outPath = path.join(root, '_redirects');
          let content = '';
          const seenFrom = new Set();
          if (fs.existsSync(outPath)) {
            content = fs.readFileSync(outPath, 'utf-8');
            for (const line of content.split(/\r?\n/)) {
              const trimmed = line.trim();
              if (!trimmed || trimmed.startsWith('#')) continue;
              const from = trimmed.split(/\s+/)[0];
              if (from) seenFrom.add(from);
            }
          }

          const pages = [];
          const walk = (currentDir, relBase) => {
            let entries;
            try {
              entries = fs.readdirSync(currentDir, { withFileTypes: true });
            } catch {
              return;
            }
            for (const entry of entries) {
              if (!entry.isDirectory()) continue;
              if (entry.name.startsWith('_')) continue;
              const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
              if (fs.existsSync(path.join(currentDir, entry.name, 'index.html'))) {
                pages.push(rel);
              }
              walk(path.join(currentDir, entry.name), rel);
            }
          };
          walk(root, '');
          pages.sort();

          const appended = [];
          for (const rel of pages) {
            if (!rel || rel === 'api' || rel.startsWith('api/')) continue;
            const from = `/${rel}`;
            const to = `/${rel}/`;
            if (seenFrom.has(from)) continue;
            seenFrom.add(from);
            appended.push(`${from} ${to} 308`);
          }

          if (appended.length > 0) {
            if (content && !content.endsWith('\n')) content += '\n';
            content += '\n# Fase 1: trailing slash 308 (satu lompatan ke URL kanonis)\n';
            content += appended.join('\n') + '\n';
            fs.writeFileSync(outPath, content, 'utf-8');
          }
          console.log(`[TrailingSlash] Added ${appended.length} trailing-slash 308 redirects.`);
        } catch (err) {
          console.warn('[TrailingSlash] Notice: Failed to add trailing-slash redirects during build:', err.message);
        }
      },
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site: siteBaseUrl,
  output: 'static',
  trailingSlash: 'always',
  build: {
    format: 'directory',
  },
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
      async serialize(item) {
        const dateMap = await getDynamicDateMap();
        const pathname = new URL(item.url).pathname;
        const key = pathname === '/' ? '/' : pathname.endsWith('/') ? pathname : `${pathname}/`;
        const date = dateMap.get(key);
        const clean = { url: item.url };
        if (date instanceof Date && !Number.isNaN(date.getTime())) clean.lastmod = date;
        return clean;
      },
    })] : []),
    pruneNonMainRoutesIntegration(),
    payloadRedirectsIntegration(),
    trailingSlashRedirectsIntegration(),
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
