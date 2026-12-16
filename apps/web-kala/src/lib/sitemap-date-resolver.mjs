import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.resolve(__dirname, '..');
const blogDir = path.resolve(srcDir, 'content/blog');

const FETCH_TIMEOUT_MS = 6000;

let datesCachePromise = null;

/**
 * Fase 3: `lastmod` sitemap hanya berasal dari dokumen CMS/konten nyata.
 *
 * Sumber tanggal, per jenis halaman:
 * - Artikel (`/blog/<slug>/`): `updatedDate || updatedAt || pubDate` dokumen
 *   artikel CMS yang published. Slug yang tidak ada di CMS memakai tanggal
 *   frontmatter markdown (`updatedDate || pubDate`).
 * - Halaman CMS (`/<slug>/`): `updatedDate || updatedAt` dokumen pages yang
 *   published; slug `home` menjadi kandidat tanggal beranda.
 * - Layanan (`/layanan/<slug>/`), area (`/area/<slug>/`), bidan
 *   (`/bidan/<slug>/`): `updatedDate || updatedAt` dokumen aktif terkait.
 * - Listing (`/blog/`, `/layanan/`, `/area/`, `/tim-bidan/`): tanggal maksimum
 *   dokumen terkait; tidak ada dokumen sumber berarti tidak ada entri.
 * - Beranda (`/`): tanggal maksimum yang valid dari dokumen pages
 *   published berslug `home` DAN site-home-settings untuk site aktif
 *   (keduanya kandidat setara, bukan fallback berurutan). Global legacy
 *   site-settings hanya dipakai sebagai kandidat tambahan khusus site
 *   `main` bila site-home-settings tidak ada.
 *
 * Tidak ada tanggal yang diambil dari filesystem, waktu build, atau waktu
 * pembuatan objek tanggal tanpa argumen; halaman tanpa sumber tanggal valid
 * tidak dimasukkan ke dalam map (serialize akan menghilangkan lastmod-nya).
 */

function parseValidDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function pickDate(doc, fields) {
  for (const field of fields) {
    const date = parseValidDate(doc?.[field]);
    if (date) return date;
  }
  return null;
}

function setPath(dateMap, pathname, date) {
  dateMap.set(pathname, date);
  if (pathname !== '/' && pathname.endsWith('/')) {
    dateMap.set(pathname.slice(0, -1), date);
  } else if (pathname !== '/') {
    dateMap.set(`${pathname}/`, date);
  }
}

function trackListingMax(listingMax, listingPath, date) {
  const current = listingMax.get(listingPath);
  if (!current || date.getTime() > current.getTime()) {
    listingMax.set(listingPath, date);
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(url);
  return res.json();
}

async function fetchDocs(payloadUrl, collection, query) {
  try {
    const body = await fetchJson(`${payloadUrl}/api/${collection}?${query}`);
    return Array.isArray(body?.docs) ? body.docs : [];
  } catch (err) {
    console.warn(`[Sitemap] Notice: gagal memuat koleksi ${collection}: ${err.message}`);
    return [];
  }
}

// Path yang tidak boleh pernah masuk peta tanggal sitemap.
const EXCLUDED_SLUGS = new Set(['segera-hadir', '404']);

async function buildDateMap() {
  const dateMap = new Map();
  const listingMax = new Map();
  const cmsBlogSlugs = new Set();
  let homeDate = null;

  const payloadUrl = (process.env.PAYLOAD_URL || 'https://admin.kalababyspa.com').replace(/\/+$/, '');
  const siteSlug = (process.env.SITE_SLUG || 'main').trim() || 'main';
  let siteId = null;

  try {
    const siteBody = await fetchJson(
      `${payloadUrl}/api/sites?where[slug][equals]=${encodeURIComponent(siteSlug)}&depth=0&limit=1`
    );
    siteId = siteBody?.docs?.[0]?.id ?? null;
  } catch (err) {
    console.warn(`[Sitemap] Notice: gagal memuat site "${siteSlug}": ${err.message}`);
  }

  const siteFilter = siteId ? `&where[site][equals]=${encodeURIComponent(String(siteId))}` : '';

  // Artikel CMS: detail /blog/<slug>/ + kandidat max untuk listing /blog/.
  const articles = await fetchDocs(
    payloadUrl,
    'articles',
    `where[_status][equals]=published&limit=100&depth=0${siteFilter}`
  );
  for (const doc of articles) {
    if (!doc?.slug) continue;
    cmsBlogSlugs.add(doc.slug);
    const date = pickDate(doc, ['updatedDate', 'updatedAt', 'pubDate']);
    if (!date) continue;
    setPath(dateMap, `/blog/${doc.slug}/`, date);
    trackListingMax(listingMax, '/blog/', date);
  }

  // Halaman CMS: /<slug>/, khusus slug home -> kandidat tanggal beranda.
  const pages = await fetchDocs(
    payloadUrl,
    'pages',
    `where[_status][equals]=published&limit=100&depth=0${siteFilter}`
  );
  for (const doc of pages) {
    if (!doc?.slug) continue;
    const date = pickDate(doc, ['updatedDate', 'updatedAt']);
    if (!date) continue;
    if (doc.slug === 'home') {
      trackListingMax(listingMax, '/', date);
      homeDate = date;
      continue;
    }
    if (EXCLUDED_SLUGS.has(doc.slug)) continue;
    setPath(dateMap, `/${doc.slug}/`, date);
  }

  // Beranda: maksimum tanggal valid dari pages `home` (di atas, tercatat
  // di listingMax['/']) DAN site-home-settings. site-home-settings bukan
  // fallback: tanggalnya selalu dibandingkan dan yang terbarulah menang.
  // Global legacy hanya kandidat tambahan khusus main bila tidak ada
  // site-home-settings untuk site aktif.
  {
    let settingsDoc = null;
    if (siteId) {
      const homeDocs = await fetchDocs(
        payloadUrl,
        'site-home-settings',
        `where[site][equals]=${encodeURIComponent(String(siteId))}&depth=0&limit=1`
      );
      settingsDoc = homeDocs[0] || null;
    }
    if (!settingsDoc && siteSlug === 'main') {
      try {
        settingsDoc = await fetchJson(`${payloadUrl}/api/globals/site-settings`);
      } catch (err) {
        console.warn(`[Sitemap] Notice: gagal memuat global site-settings: ${err.message}`);
      }
    }
    const settingsDate = pickDate(settingsDoc, ['updatedAt', 'updatedDate']);
    if (settingsDate) trackListingMax(listingMax, '/', settingsDate);
    homeDate = listingMax.get('/') || homeDate;
  }
  if (homeDate) {
    dateMap.set('/', homeDate);
    dateMap.set('', homeDate);
  }

  // Layanan aktif -> /layanan/<slug>/ + max /layanan/.
  // Filter aktif ditegakkan di query dan disaring ulang di kode:
  // dokumen dengan field active bernilai false tidak pernah dipakai.
  const services = await fetchDocs(
    payloadUrl,
    'services',
    `where[active][equals]=true&limit=100&depth=0${siteFilter}`
  );
  for (const doc of services) {
    if (!doc?.slug || doc.active === false) continue;
    const date = pickDate(doc, ['updatedDate', 'updatedAt']);
    if (!date) continue;
    setPath(dateMap, `/layanan/${doc.slug}/`, date);
    trackListingMax(listingMax, '/layanan/', date);
  }

  // Area layanan aktif -> /area/<slug>/ + max /area/.
  const serviceAreas = await fetchDocs(
    payloadUrl,
    'service-areas',
    `where[active][equals]=true&limit=100&depth=0${siteFilter}`
  );
  for (const doc of serviceAreas) {
    if (!doc?.slug || doc.active === false) continue;
    const date = pickDate(doc, ['updatedDate', 'updatedAt']);
    if (!date) continue;
    setPath(dateMap, `/area/${doc.slug}/`, date);
    trackListingMax(listingMax, '/area/', date);
  }

  // Bidan aktif -> /bidan/<slug>/ + max /tim-bidan/.
  const midwives = await fetchDocs(
    payloadUrl,
    'midwives',
    `where[active][equals]=true&limit=100&depth=0${siteFilter}`
  );
  for (const doc of midwives) {
    if (!doc?.slug || doc.active === false) continue;
    const date = pickDate(doc, ['updatedDate', 'updatedAt']);
    if (!date) continue;
    setPath(dateMap, `/bidan/${doc.slug}/`, date);
    trackListingMax(listingMax, '/tim-bidan/', date);
  }

  // Fallback markdown: hanya slug blog yang TIDAK ada di CMS, dan hanya
  // tanggal frontmatter (updatedDate, lalu pubDate) yang valid.
  try {
    if (fs.existsSync(blogDir)) {
      const files = fs.readdirSync(blogDir).filter((f) => f.endsWith('.md') && !f.startsWith('_'));
      for (const file of files) {
        const slug = file.replace(/\.md$/i, '');
        if (cmsBlogSlugs.has(slug)) continue;
        const content = fs.readFileSync(path.join(blogDir, file), 'utf-8');
        const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (!frontmatter) continue;
        const fmText = frontmatter[1];
        // Konsisten dengan blog yang memfilter `!data.draft`: artikel
        // markdown draft tidak boleh masuk sitemap (dan tidak ikut max listing).
        if (/^draft:\s*true\b/im.test(fmText)) continue;
        const updatedMatch = fmText.match(/^updatedDate:\s*([^\r\n]+)/m);
        const pubMatch = fmText.match(/^pubDate:\s*([^\r\n]+)/m);
        const date =
          parseValidDate(updatedMatch?.[1]?.trim().replace(/['"]/g, '')) ||
          parseValidDate(pubMatch?.[1]?.trim().replace(/['"]/g, ''));
        if (!date) continue;
        setPath(dateMap, `/blog/${slug}/`, date);
        trackListingMax(listingMax, '/blog/', date);
      }
    }
  } catch (err) {
    console.warn('[Sitemap] Notice: could not scan markdown blog:', err.message);
  }

  // Listing = max tanggal dokumen terkait. Tanpa dokumen sumber, listing
  // tidak dimasukkan sama sekali (serialize akan menghilangkan lastmod-nya).
  // Entri '/' pada listingMax adalah kandidat beranda gabungan (pages home
  // + site-home-settings); beranda sendiri sudah ditetapkan dari maksimum
  // yang sama di atas, jadi entri '/' dilewati di sini.
  for (const [listingPath, date] of listingMax) {
    if (listingPath === '/') continue;
    setPath(dateMap, listingPath, date);
  }

  return dateMap;
}

export async function getDynamicDateMap() {
  if (!datesCachePromise) {
    datesCachePromise = buildDateMap();
  }
  return datesCachePromise;
}
