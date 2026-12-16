#!/usr/bin/env node

/**
 * Gate output SEO Fase 1 (trailing slash) untuk apps/web-kala.
 *
 * Membaca apps/web-kala/dist dan memastikan:
 * - canonical = og:url = twitter:url pada setiap halaman HTML,
 *   pathname canonical berakhiran '/' (kecuali 404 & file), tanpa placeholder '{{'.
 * - Setiap <loc> sitemap berakhiran '/' dan sama persis dengan canonical halamannya.
 * - Semua <a href> internal root-relative (atau absolut same-origin) memakai trailing slash.
 * - _redirects berisi aturan slash 308 untuk setiap folder halaman, tanpa duplikat/loop,
 *   dan aturan lama (/lp/*, /preview/lp/*) tetap ada.
 *
 * Flag fase:
 *   node scripts/verify-seo-output.mjs --phase=schema   (Fase 1 + schema Fase 2)
 *   node scripts/verify-seo-output.mjs --phase=sitemap  (Fase 1 + schema + sitemap Fase 3)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const args = process.argv.slice(2);
const phaseArg = args.find((a) => a.startsWith('--phase='));
const phase = phaseArg ? phaseArg.split('=')[1] : '1';
const phaseLower = String(phase).toLowerCase();
const runSitemapPhase = phaseLower === 'sitemap';
// Fase sitemap bersifat kumulatif: menjalankan pemeriksaan Fase 1 + schema.
const runSchemaPhase = phaseLower === 'schema' || runSitemapPhase;
if (!runSchemaPhase && !['1', 'fase1', 'fase-1'].includes(phaseLower)) {
  console.log(`[verify-seo-output] TODO: --phase=${phase} belum diimplementasikan; menjalankan pemeriksaan default Fase 1.`);
}

const errors = [];
const warnings = [];
const fail = (where, message) => errors.push(`${where}: ${message}`);
const warn = (where, message) => warnings.push(`${where}: ${message}`);

if (!fs.existsSync(DIST_DIR)) {
  console.error(`[verify-seo-output] Folder dist tidak ditemukan di ${DIST_DIR}. Jalankan "npm run build --workspace=web-kala" terlebih dahulu.`);
  process.exit(1);
}

const FILE_EXTENSION_RE = /\.[a-z0-9]{1,8}$/i;

function getAllHtmlFiles(dir, fileList = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) getAllHtmlFiles(fullPath, fileList);
    else if (entry.isFile() && entry.name.endsWith('.html')) fileList.push(fullPath);
  }
  return fileList;
}

function extractAttr(html, patterns) {
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && match[1]) return match[1];
  }
  return null;
}

function pathnameOf(rawUrl) {
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return String(rawUrl).split(/[?#]/)[0];
  }
}

function originOf(rawUrl) {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 1) Canonical / og:url / twitter:url per halaman
// ---------------------------------------------------------------------------
const htmlFiles = getAllHtmlFiles(DIST_DIR)
  .map((file) => path.relative(DIST_DIR, file).replace(/\\/g, '/'))
  .filter((rel) => !rel.split('/')[0].startsWith('_'))
  .sort();

const canonicalByUrl = new Map();

for (const rel of htmlFiles) {
  const html = fs.readFileSync(path.join(DIST_DIR, rel), 'utf-8');
  const is404 = rel === '404.html';

  if (html.includes('{{')) {
    fail(rel, "ditemukan placeholder '{{' pada HTML");
  }

  const canonical = extractAttr(html, [
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
    /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i,
  ]);
  const ogUrl = extractAttr(html, [
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:url["']/i,
  ]);
  const twitterUrl = extractAttr(html, [
    /<meta[^>]+property=["']twitter:url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']twitter:url["']/i,
  ]);

  if (!canonical) fail(rel, 'tidak ada <link rel="canonical">');
  if (!ogUrl) fail(rel, 'tidak ada og:url');
  if (!twitterUrl) fail(rel, 'tidak ada twitter:url');

  if (canonical && ogUrl && ogUrl !== canonical) {
    fail(rel, `og:url (${ogUrl}) tidak sama dengan canonical (${canonical})`);
  }
  if (canonical && twitterUrl && twitterUrl !== canonical) {
    fail(rel, `twitter:url (${twitterUrl}) tidak sama dengan canonical (${canonical})`);
  }

  if (canonical && !is404) {
    const pathname = pathnameOf(canonical);
    const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
    if (!pathname.endsWith('/') && !FILE_EXTENSION_RE.test(lastSegment)) {
      fail(rel, `pathname canonical tidak berakhiran '/' (${canonical})`);
    }
  }

  if (canonical) canonicalByUrl.set(canonical, rel);
}

// ---------------------------------------------------------------------------
// 2) Sitemap <loc>: berakhiran slash & sama persis dengan canonical halaman
// ---------------------------------------------------------------------------
function collectSitemapLocs() {
  const locs = [];
  const indexPath = path.join(DIST_DIR, 'sitemap-index.xml');
  const mainPath = path.join(DIST_DIR, 'sitemap-0.xml');
  const files = [];

  if (fs.existsSync(indexPath)) {
    const indexXml = fs.readFileSync(indexPath, 'utf-8');
    for (const match of indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const name = path.basename(new URL(match[1]).pathname);
      const full = path.join(DIST_DIR, name);
      if (fs.existsSync(full)) files.push(full);
    }
  }
  if (files.length === 0 && fs.existsSync(mainPath)) files.push(mainPath);

  for (const file of files) {
    const xml = fs.readFileSync(file, 'utf-8');
    for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) locs.push(match[1]);
  }
  return locs;
}

const sitemapLocs = collectSitemapLocs();
if (sitemapLocs.length === 0) {
  warn('sitemap', 'tidak ada <loc> yang ditemukan (sitemap-index.xml/sitemap-0.xml)');
}
for (const loc of sitemapLocs) {
  if (!pathnameOf(loc).endsWith('/')) {
    fail('sitemap', `<loc> tidak berakhiran '/' (${loc})`);
  }
  if (!canonicalByUrl.has(loc)) {
    fail('sitemap', `<loc> tidak punya canonical halaman yang sama persis (${loc})`);
  }
}

// Origin situs untuk mendeteksi URL absolut same-origin pada <a href>.
const siteOrigin =
  originOf(sitemapLocs[0] || '') ||
  (canonicalByUrl.size > 0 ? originOf([...canonicalByUrl.keys()][0]) : null);

// ---------------------------------------------------------------------------
// 3) Semua <a href> internal memakai trailing slash
// ---------------------------------------------------------------------------
for (const rel of htmlFiles) {
  const html = fs.readFileSync(path.join(DIST_DIR, rel), 'utf-8');
  for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']*)["']/gi)) {
    const href = match[1].trim();
    if (!href || href.startsWith('#')) continue;
    if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    if (href.startsWith('//')) continue;

    let internalPath = null;
    if (href.startsWith('/')) {
      internalPath = href;
    } else if (/^https?:\/\//i.test(href) && siteOrigin && originOf(href) === siteOrigin) {
      internalPath = pathnameOf(href);
    } else {
      continue;
    }

    const cleanPath = internalPath.split(/[?#]/)[0];
    if (!cleanPath || cleanPath === '/') continue;
    if (cleanPath === '/api' || cleanPath.startsWith('/api/')) continue;
    const lastSegment = cleanPath.slice(cleanPath.lastIndexOf('/') + 1);
    if (FILE_EXTENSION_RE.test(lastSegment)) continue;

    if (!cleanPath.endsWith('/')) {
      fail(rel, `<a href> internal tanpa trailing slash: ${href}`);
    }
  }
}

// ---------------------------------------------------------------------------
// 4) _redirects: aturan slash 308, tanpa duplikat/loop, aturan lama tetap ada
// ---------------------------------------------------------------------------
const redirectsPath = path.join(DIST_DIR, '_redirects');
if (!fs.existsSync(redirectsPath)) {
  fail('_redirects', 'file _redirects tidak ditemukan di dist');
} else {
  const raw = fs.readFileSync(redirectsPath, 'utf-8');
  const rules = [];
  const seenFrom = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const [from, to, status] = trimmed.split(/\s+/);
    if (!from || !to) continue;
    if (seenFrom.has(from)) {
      fail('_redirects', `duplikat aturan from: ${from}`);
    }
    seenFrom.set(from, to);
    if (from === to) {
      fail('_redirects', `aturan loop (from == to): ${from}`);
    }
    rules.push({ from, to, status: status || '301' });
  }

  // Folder halaman di dist yang wajib punya aturan /x -> /x/ 308.
  const expectedFroms = new Map();
  const walkDirs = (currentDir, relBase) => {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (fs.existsSync(path.join(currentDir, entry.name, 'index.html'))) {
        expectedFroms.set(`/${rel}`, `/${rel}/`);
      }
      walkDirs(path.join(currentDir, entry.name), rel);
    }
  };
  walkDirs(DIST_DIR, '');

  for (const [from, to] of expectedFroms) {
    if (from === 'api' || from.startsWith('/api/') || from === '/api') continue;
    const rule = rules.find((r) => r.from === from);
    if (!rule) {
      fail('_redirects', `aturan slash 308 hilang untuk halaman ${from}`);
    } else if (rule.to !== to || rule.status !== '308') {
      fail('_redirects', `aturan slash untuk ${from} harus "${from} ${to} 308", ditemukan "${rule.from} ${rule.to} ${rule.status}"`);
    }
  }

  // Aturan lama dari public/_redirects wajib tetap ada.
  for (const legacyFrom of ['/lp/*', '/preview/lp/*']) {
    if (!rules.some((r) => r.from === legacyFrom)) {
      fail('_redirects', `aturan lama hilang: ${legacyFrom}`);
    }
  }

  // Redirect CMS bersifat dinamis (fetch saat build); absennya dicatat
  // sebagai warning agar gate tidak gagal hanya karena CMS tak terjangkau,
  // tetapi tetap terlihat di laporan.
  if (!raw.includes('# Dynamic redirects managed via Payload CMS')) {
    warn('_redirects', 'bagian redirect CMS tidak ditemukan (fetch CMS saat build mungkin kosong/gagal)');
  }
}

// ---------------------------------------------------------------------------
// 5) Fase 2 (--phase=schema): JSON-LD terpusat
// ---------------------------------------------------------------------------
if (runSchemaPhase) {
  const EXCLUDED_HOSTS = [
    'wa.me',
    'api.whatsapp.com',
    'whatsapp.com',
    'instagram.com',
    'facebook.com',
    'tiktok.com',
    'youtube.com',
    'linkedin.com',
    'twitter.com',
    'x.com',
  ];
  const ISO_WITH_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
  const EXPECTED_FAQ_COUNT = {
    'kapan-bayi-boleh-dipijat': 5,
    'manfaat-pijat-oksitosin-ibu-menyusui': 3,
    'bayi-kolik-malam-hari': 0,
    'panduan-memilih-pijat-bayi-homecare-surabaya': 0,
  };
  const yusiProfileExists = fs.existsSync(path.join(DIST_DIR, 'bidan', 'bidan-yusi-febyan-asyifa', 'index.html'));
  const YUSI_PROFILE_SLUG = 'bidan-yusi-febyan-asyifa';
  const YUSI_PROFILE_PATH_SUFFIX = `/bidan/${YUSI_PROFILE_SLUG}/#person`;
  const YUSI_PROFILE_NAME = 'Yusi Febyan Asyifa';
  const YUSI_TARGET_ARTICLE_SLUGS = [
    'kapan-bayi-boleh-dipijat',
    'bayi-kolik-malam-hari',
    'manfaat-pijat-oksitosin-ibu-menyusui',
    'panduan-memilih-pijat-bayi-homecare-surabaya',
  ];

  function decodeHtmlEntities(text) {
    return String(text || '')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&');
  }

  function normalizeText(value) {
    return decodeHtmlEntities(String(value || '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function h1TextOf(html) {
    const match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    return match ? normalizeText(match[1]) : '';
  }

  function canonicalOf(html) {
    return extractAttr(html, [
      /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
      /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i,
    ]);
  }

  function typesOf(node) {
    if (!node || typeof node !== 'object') return [];
    const t = node['@type'];
    return Array.isArray(t) ? t : t ? [t] : [];
  }

  function hasType(node, type) {
    return typesOf(node).includes(type);
  }

  function isExcludedHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
    return EXCLUDED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  }

  function collectDefinedIds(value, defined) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item) => collectDefinedIds(item, defined));
      return;
    }
    const keys = Object.keys(value);
    if (typeof value['@id'] === 'string' && keys.length > 1) defined.add(value['@id']);
    Object.values(value).forEach((item) => collectDefinedIds(item, defined));
  }

  function collectRefIds(value, refs) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item) => collectRefIds(item, refs));
      return;
    }
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '@id' && typeof value['@id'] === 'string') {
      refs.push(value['@id']);
      return;
    }
    Object.values(value).forEach((item) => collectRefIds(item, refs));
  }

  function externalAnchorHrefs(html) {
    const hrefs = [];
    for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']*)["']/gi)) {
      const href = decodeHtmlEntities(match[1].trim());
      if (!/^https?:\/\//i.test(href)) continue;
      let parsed;
      try {
        parsed = new URL(href);
      } catch {
        continue;
      }
      if (siteOrigin && parsed.origin === siteOrigin) continue;
      if (isExcludedHost(parsed.hostname)) continue;
      hrefs.push(href);
    }
    return hrefs;
  }

  function distFileForUrlPath(urlPath) {
    const clean = decodeURIComponent(String(urlPath || '').split(/[?#]/)[0]);
    return path.join(DIST_DIR, ...clean.split('/').filter(Boolean));
  }

  for (const rel of htmlFiles) {
    const html = fs.readFileSync(path.join(DIST_DIR, rel), 'utf-8');
    const scripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(
      (m) => m[1]
    );
    const isNoindex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html);
    const faqItemCount = (html.match(/<[^>]+data-faq-item[\s=>]/g) || []).length;

    if (scripts.length === 0) {
      if (!isNoindex) fail(rel, 'tidak ada JSON-LD (script application/ld+json)');
      continue;
    }
    if (scripts.length > 1) {
      fail(rel, `schema ganda: ditemukan ${scripts.length} script application/ld+json (harus tepat 1)`);
    }

    const parsedList = [];
    for (const [index, raw] of scripts.entries()) {
      if (raw.includes('<')) fail(rel, `script JSON-LD #${index + 1} mengandung '<' mentah (harus ter-escape)`);
      if (raw.includes('reviewedBy') || raw.includes('lastReviewed')) {
        fail(rel, `script JSON-LD #${index + 1} mengandung properti reviewer terlarang (reviewedBy/lastReviewed)`);
      }
      if (/logo-kala\.(png|webp)/.test(raw)) fail(rel, `script JSON-LD #${index + 1} masih memakai logo lama logo-kala`);
      try {
        parsedList.push(JSON.parse(raw));
      } catch (err) {
        fail(rel, `script JSON-LD #${index + 1} tidak valid JSON: ${err.message}`);
      }
    }

    const nodes = [];
    for (const parsed of parsedList) {
      if (Array.isArray(parsed?.['@graph'])) nodes.push(...parsed['@graph']);
      else if (parsed && typeof parsed === 'object') nodes.push(parsed);
    }
    if (nodes.length === 0) continue;

    // @id terdefinisi vs referensi {"@id": ...}
    const defined = new Set();
    nodes.forEach((node) => collectDefinedIds(node, defined));
    nodes.forEach((node) => {
      if (typeof node?.['@id'] === 'string') defined.add(node['@id']);
    });
    const refs = [];
    nodes.forEach((node) => collectRefIds(node, refs));
    const seenIds = new Set();
    for (const node of nodes) {
      const id = node?.['@id'];
      if (typeof id === 'string') {
        if (seenIds.has(id)) fail(rel, `node ganda dengan @id sama: ${id}`);
        seenIds.add(id);
      }
    }
    for (const ref of refs) {
      if (!defined.has(ref)) fail(rel, `referensi @id tidak terdefinisi di graph: ${ref}`);
    }

    // Tidak ada node singleton ganda.
    for (const singleton of ['Organization', 'WebSite', 'MedicalWebPage', 'BlogPosting', 'BreadcrumbList', 'FAQPage']) {
      const count = nodes.filter((node) => hasType(node, singleton)).length;
      if (count > 1) fail(rel, `node ${singleton} muncul ${count} kali (schema ganda)`);
    }

    // Logo Organization absolut dan file-nya ada di dist bila same-origin.
    const orgNode = nodes.find((node) => hasType(node, 'Organization'));
    if (orgNode) {
      const logoRaw = typeof orgNode.logo === 'string' ? orgNode.logo : orgNode.logo?.url;
      if (!logoRaw || !/^https:\/\//i.test(String(logoRaw))) {
        fail(rel, 'logo Organization harus URL absolut https');
      } else {
        const logoUrl = new URL(logoRaw);
        if (siteOrigin && logoUrl.origin === siteOrigin) {
          const logoFile = distFileForUrlPath(logoUrl.pathname);
          if (!fs.existsSync(logoFile)) fail(rel, `file logo schema tidak ditemukan di dist: ${logoUrl.pathname}`);
        }
      }
    }

    // BreadcrumbList umum: urutan posisi, item terakhir tanpa `item`.
    const breadcrumbNode = nodes.find((node) => hasType(node, 'BreadcrumbList'));
    if (breadcrumbNode && Array.isArray(breadcrumbNode.itemListElement)) {
      breadcrumbNode.itemListElement.forEach((item, idx) => {
        if (item?.position !== idx + 1) fail(rel, `BreadcrumbList position item ke-${idx + 1} harus ${idx + 1}`);
      });
      const lastItem = breadcrumbNode.itemListElement[breadcrumbNode.itemListElement.length - 1];
      if (lastItem && 'item' in lastItem) fail(rel, 'BreadcrumbList item terakhir tidak boleh membawa properti item');
      breadcrumbNode.itemListElement.slice(0, -1).forEach((item) => {
        if (!item?.item || !/^https:\/\//i.test(String(item.item))) {
          fail(rel, 'BreadcrumbList item (selain terakhir) harus URL absolut https');
        } else if (!pathnameOf(item.item).endsWith('/')) {
          fail(rel, `BreadcrumbList item tanpa trailing slash: ${item.item}`);
        }
      });
    }

    // FAQPage umum: harus cocok dengan elemen [data-faq-item] yang dirender.
    const faqNode = nodes.find((node) => hasType(node, 'FAQPage'));
    if (faqNode) {
      const faqCount = Array.isArray(faqNode.mainEntity) ? faqNode.mainEntity.length : 0;
      if (faqCount !== faqItemCount) {
        fail(rel, `FAQPage berisi ${faqCount} item tetapi halaman merender ${faqItemCount} elemen [data-faq-item]`);
      }
    } else if (faqItemCount > 0 && (rel === 'index.html' || rel.startsWith('blog/') || rel.startsWith('sales/'))) {
      fail(rel, `halaman merender ${faqItemCount} elemen [data-faq-item] tetapi tidak ada node FAQPage`);
    }

    const articleSlugMatch = rel.match(/^blog\/([^/]+)\/index\.html$/);
    const bidanDetailMatch = rel.match(/^bidan\/([^/]+)\/index\.html$/);
    const salesMatch = rel.match(/^sales\/([^/]+)\/index\.html$/);

    // ---- Halaman artikel -------------------------------------------------
    if (articleSlugMatch) {
      const slug = articleSlugMatch[1];
      if (scripts.length !== 1 || !Array.isArray(parsedList[0]?.['@graph'])) {
        fail(rel, 'artikel harus tepat 1 script JSON-LD berisi @graph');
      }
      for (const requiredType of ['Organization', 'MedicalWebPage', 'BlogPosting', 'BreadcrumbList']) {
        if (!nodes.some((node) => hasType(node, requiredType))) fail(rel, `artikel kekurangan node ${requiredType}`);
      }
      const posting = nodes.find((node) => hasType(node, 'BlogPosting'));
      const webpage = nodes.find((node) => hasType(node, 'MedicalWebPage'));
      if (posting && webpage && posting.mainEntityOfPage?.['@id'] !== webpage['@id']) {
        fail(rel, 'BlogPosting.mainEntityOfPage harus menunjuk MedicalWebPage di graph yang sama');
      }
      if (posting) {
        const h1 = h1TextOf(html);
        if (normalizeText(posting.headline) !== h1) {
          fail(rel, `BlogPosting.headline (${posting.headline}) != teks <h1> (${h1})`);
        }
        for (const dateField of ['datePublished', 'dateModified']) {
          const value = posting[dateField];
          if (!value || !ISO_WITH_TZ_RE.test(String(value)) || Number.isNaN(Date.parse(String(value)))) {
            fail(rel, `BlogPosting.${dateField} harus ISO 8601 dengan timezone, ditemukan: ${value}`);
          }
        }
        const imageValue = Array.isArray(posting.image) ? posting.image[0] : posting.image;
        if (!imageValue || !/^https:\/\//i.test(String(imageValue))) {
          fail(rel, 'BlogPosting.image harus URL absolut https');
        }
        if (posting.inLanguage !== 'id-ID') fail(rel, `BlogPosting.inLanguage harus 'id-ID', ditemukan: ${posting.inLanguage}`);
        if (!String(posting.articleSection || '').trim()) fail(rel, 'BlogPosting.articleSection tidak boleh kosong');
        if (!posting.isPartOf?.url || !pathnameOf(posting.isPartOf.url).endsWith('/')) {
          fail(rel, 'BlogPosting.isPartOf.url harus absolut dengan pathname ber-trailing-slash');
        }

        // Author: referensi profil wajib menunjuk Person + halaman bidan nyata.
        const author = posting.author;
        if (author && typeof author === 'object' && typeof author['@id'] === 'string') {
          const person = nodes.find((node) => node?.['@id'] === author['@id']);
          if (!person || !hasType(person, 'Person')) {
            fail(rel, `BlogPosting.author @id tidak menunjuk node Person: ${author['@id']}`);
          } else {
            const personPath = pathnameOf(person.url || author['@id']);
            const slugMatch = personPath.match(/^\/bidan\/([^/]+)\/$/);
            if (!slugMatch) {
              fail(rel, `URL profil penulis tidak valid: ${person.url}`);
            } else {
              const profileFile = path.join(DIST_DIR, 'bidan', slugMatch[1], 'index.html');
              if (!fs.existsSync(profileFile)) fail(rel, `halaman profil penulis tidak ada di dist: ${personPath}`);
            }
          }
        } else if (author && typeof author === 'object') {
          if (author.url && /\/bidan\//.test(String(author.url))) {
            fail(rel, 'author inline tidak boleh membawa URL profil karangan');
          }
          if (yusiProfileExists && /yusi/i.test(String(author.name || ''))) {
            fail(rel, 'profil Bidan Yusi sudah ada di dist; author artikel Yusi wajib menaut Person @id');
          }
        }

        // Artikel target Bidan Yusi: bila profil Yusi sudah ada di dist
        // dan halaman artikel ini ada di dist (rel === blog/<slug>/...),
        // BlogPosting.author wajib referensi @id Person profil Yusi
        // (.../bidan/bidan-yusi-febyan-asyifa/#person; origin diambil
        // dari canonical artikel/sitemap, tidak di-hardcode). Bila profil
        // belum ada di dist (mis. data CMS belum apply), pemeriksaan ini
        // hanya warning agar gate tidak gagal.
        if (YUSI_TARGET_ARTICLE_SLUGS.includes(slug)) {
          if (!yusiProfileExists) {
            warn(rel, `profil Bidan Yusi belum ada di dist; pemeriksaan author Person artikel target dilewati (slug=${slug})`);
          } else {
            const articleOrigin = originOf(canonicalOf(html) || '') || siteOrigin;
            const expectedAuthorId = articleOrigin ? `${articleOrigin}${YUSI_PROFILE_PATH_SUFFIX}` : null;
            const authorId =
              author && typeof author === 'object' && typeof author['@id'] === 'string' ? author['@id'] : null;
            const matchesYusiId = expectedAuthorId
              ? authorId === expectedAuthorId
              : !!authorId && authorId.endsWith(YUSI_PROFILE_PATH_SUFFIX);
            if (!matchesYusiId) {
              fail(
                rel,
                `artikel target Yusi wajib BlogPosting.author {"@id": "${expectedAuthorId || `...${YUSI_PROFILE_PATH_SUFFIX}`}"}, ditemukan: ${JSON.stringify(author ?? null)}`
              );
            } else {
              const yusiPerson = nodes.find((node) => node?.['@id'] === authorId);
              if (!yusiPerson || !hasType(yusiPerson, 'Person')) {
                fail(rel, `node Person dengan @id ${authorId} tidak ada di graph artikel target Yusi`);
              } else {
                if (pathnameOf(yusiPerson.url || '') !== `/bidan/${YUSI_PROFILE_SLUG}/`) {
                  fail(rel, `Person.url profil Yusi tidak valid: ${yusiPerson.url}`);
                }
                if (String(yusiPerson.name || '').trim() !== YUSI_PROFILE_NAME) {
                  fail(rel, `Person.name profil Yusi harus "${YUSI_PROFILE_NAME}" tanpa gelar, ditemukan: ${yusiPerson.name}`);
                }
              }
            }
            if (!authorId && author && typeof author === 'object' && /annisa/i.test(String(author.name || ''))) {
              fail(rel, 'artikel target Yusi tidak boleh memakai author inline bernama Annisa');
            }
          }
        }

        // Citation: harus sama dengan link eksternal <a> di konten halaman.
        const expectedCitations = [...new Set(externalAnchorHrefs(html))];
        const actualCitations = Array.isArray(posting.citation) ? posting.citation.map(String) : null;
        if (actualCitations) {
          const actualSet = new Set(actualCitations);
          if (actualSet.size !== actualCitations.length) fail(rel, 'citation BlogPosting mengandung duplikat');
          for (const citation of actualCitations) {
            let parsed;
            try {
              parsed = new URL(citation);
            } catch {
              fail(rel, `citation bukan URL valid: ${citation}`);
              continue;
            }
            if (siteOrigin && parsed.origin === siteOrigin) fail(rel, `citation same-origin tidak boleh ada: ${citation}`);
            if (isExcludedHost(parsed.hostname)) fail(rel, `citation host terlarang (WhatsApp/sosial): ${citation}`);
            if (!expectedCitations.includes(citation)) fail(rel, `citation tidak ditemukan sebagai href konten: ${citation}`);
          }
          for (const expected of expectedCitations) {
            if (!actualSet.has(expected)) fail(rel, `link eksternal konten tidak masuk citation: ${expected}`);
          }
        } else if (expectedCitations.length > 0) {
          fail(rel, `halaman punya link eksternal konten tetapi BlogPosting tanpa citation: ${expectedCitations.join(', ')}`);
        }

        if (slug in EXPECTED_FAQ_COUNT) {
          const expectedFaqs = EXPECTED_FAQ_COUNT[slug];
          const actualFaqs = faqNode ? faqNode.mainEntity?.length || 0 : 0;
          if (actualFaqs !== expectedFaqs) fail(rel, `FAQPage artikel ${slug} harus ${expectedFaqs} item, ditemukan ${actualFaqs}`);
          if (slug === 'kapan-bayi-boleh-dipijat' && actualCitations?.length !== 2) {
            fail(rel, 'artikel kapan-bayi-boleh-dipijat harus punya tepat 2 citation (IDAI/Kompas)');
          }
        }
      }
      if (breadcrumbNode && (breadcrumbNode.itemListElement?.length || 0) < 4) {
        fail(rel, 'BreadcrumbList artikel minimal 4 item');
      }
    }

    // ---- Halaman profil bidan -------------------------------------------
    if (bidanDetailMatch) {
      if (scripts.length !== 1 || !Array.isArray(parsedList[0]?.['@graph'])) {
        fail(rel, 'halaman bidan harus tepat 1 script JSON-LD berisi @graph');
      }
      const person = nodes.find((node) => hasType(node, 'Person'));
      if (!person) {
        fail(rel, 'halaman bidan kekurangan node Person');
      } else {
        const canonical = canonicalOf(html);
        if (canonical && person.url !== canonical) fail(rel, `Person.url (${person.url}) != canonical halaman (${canonical})`);
        const name = String(person.name || '');
        if (/^(bidan|bd\.?)\b/i.test(name)) fail(rel, `Person.name masih membawa prefix gelar: ${name}`);
        if (/(^|\s)[A-Za-z][A-Za-z]*(\.[A-Za-z]+)+/.test(name)) fail(rel, `Person.name masih membawa gelar akademik: ${name}`);
        if (name.includes(',')) fail(rel, `Person.name masih membawa koma gelar: ${name}`);
        const identifierValue = person.identifier?.value;
        if (identifierValue) {
          const visibleHtml = html.replace(/<script[^>]*type=["']application\/ld\+json["'][\s\S]*?<\/script>/gi, '');
          if (!visibleHtml.includes(String(identifierValue))) {
            fail(rel, 'STR di schema Person tidak ditampilkan di halaman profil');
          }
        }
      }
    }

    // ---- Landing /sales ---------------------------------------------------
    if (salesMatch) {
      const slug = salesMatch[1];
      if (scripts.length !== 1 || !Array.isArray(parsedList[0]?.['@graph'])) {
        fail(rel, 'landing /sales harus tepat 1 script JSON-LD berisi @graph');
      }
      if (!nodes.some((node) => hasType(node, 'Organization'))) fail(rel, 'landing /sales kekurangan node Organization');
      if (!nodes.some((node) => hasType(node, 'Service'))) fail(rel, 'landing /sales kekurangan node Service');
      if (slug === 'promo-treatment') {
        if (faqNode) fail(rel, 'promo-treatment tidak boleh punya FAQPage');
        if (Array.isArray(parsedList[0]?.['@graph']) && parsedList[0]['@graph'].length !== 2) {
          fail(rel, 'graph promo-treatment harus tepat 2 node (Organization + Service)');
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 6) Fase 3 (--phase=sitemap): sitemap deterministik & robots.txt
// ---------------------------------------------------------------------------
if (runSitemapPhase) {
  const SITEMAP_ISO_WITH_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
  const sitemapIndexPath = path.join(DIST_DIR, 'sitemap-index.xml');
  const sitemapMainPath = path.join(DIST_DIR, 'sitemap-0.xml');

  if (!fs.existsSync(sitemapIndexPath)) fail('sitemap', 'dist/sitemap-index.xml tidak ditemukan');
  if (!fs.existsSync(sitemapMainPath)) fail('sitemap', 'dist/sitemap-0.xml tidak ditemukan');

  // Semua file sitemap XML di root dist (index + chunk).
  const sitemapXmlFiles = fs
    .readdirSync(DIST_DIR)
    .filter((name) => /^sitemap.*\.xml$/i.test(name))
    .sort()
    .map((name) => path.join(DIST_DIR, name));

  // File yang dirujuk sitemap-index.xml wajib ada di dist.
  if (fs.existsSync(sitemapIndexPath)) {
    const indexXml = fs.readFileSync(sitemapIndexPath, 'utf-8');
    for (const match of indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const referencedName = path.basename(pathnameOf(match[1]));
      if (!fs.existsSync(path.join(DIST_DIR, referencedName))) {
        fail('sitemap', `sitemap-index.xml merujuk file yang tidak ada di dist: ${referencedName}`);
      }
    }
  }

  // Tidak ada <changefreq>/<priority>; parse <url> untuk lastmod.
  const sitemapEntries = new Map();
  for (const file of sitemapXmlFiles) {
    const relName = path.basename(file);
    const xml = fs.readFileSync(file, 'utf-8');
    if (/<changefreq[\s>]/i.test(xml)) fail(relName, 'tag <changefreq> tidak boleh ada di sitemap');
    if (/<priority[\s>]/i.test(xml)) fail(relName, 'tag <priority> tidak boleh ada di sitemap');

    for (const urlMatch of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const block = urlMatch[1];
      const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1];
      if (!loc) continue;
      const lastmodRaw = block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1] || null;
      const entryPath = pathnameOf(loc);
      if (lastmodRaw) {
        if (lastmodRaw.includes('Invalid') || !SITEMAP_ISO_WITH_TZ_RE.test(lastmodRaw) || Number.isNaN(Date.parse(lastmodRaw))) {
          fail(relName, `<lastmod> tidak valid ISO 8601 dengan timezone untuk ${loc}: ${lastmodRaw}`);
        }
      }
      sitemapEntries.set(entryPath, {
        loc,
        lastmodRaw,
        lastmodTs: lastmodRaw ? Date.parse(lastmodRaw) : null,
      });
    }
  }

  // Konsistensi listing: lastmod listing harus = max lastmod detail terkait.
  const LISTINGS = [
    { listing: '/blog/', detailPrefix: '/blog/' },
    { listing: '/layanan/', detailPrefix: '/layanan/' },
    { listing: '/area/', detailPrefix: '/area/' },
    { listing: '/tim-bidan/', detailPrefix: '/bidan/' },
  ];
  for (const { listing, detailPrefix } of LISTINGS) {
    const detailsWithDate = [...sitemapEntries.entries()].filter(
      ([entryPath, entry]) =>
        entryPath.startsWith(detailPrefix) && entryPath !== listing && entry.lastmodTs !== null && !Number.isNaN(entry.lastmodTs)
    );
    const listingEntry = sitemapEntries.get(listing);
    if (!listingEntry) {
      if (detailsWithDate.length > 0) {
        warn('sitemap', `listing ${listing} tidak ada di sitemap padahal ${detailsWithDate.length} detail ber-lastmod ada`);
      }
      continue;
    }
    if (!listingEntry.lastmodRaw) {
      if (detailsWithDate.length > 0) {
        fail('sitemap', `listing ${listing} tanpa <lastmod> padahal ada ${detailsWithDate.length} detail ber-lastmod`);
      }
      continue;
    }
    if (detailsWithDate.length > 0) {
      const maxDetailTs = Math.max(...detailsWithDate.map(([, entry]) => entry.lastmodTs));
      if (listingEntry.lastmodTs !== maxDetailTs) {
        fail(
          'sitemap',
          `<lastmod> listing ${listing} (${listingEntry.lastmodRaw}) bukan max <lastmod> detail (max ${detailsWithDate.reduce((a, b) => (b[1].lastmodTs > a[1].lastmodTs ? b : a))[0]} = ${new Date(maxDetailTs).toISOString()})`
        );
      }
    }
  }

  // Halaman /bidan/*/: file dist dan entri sitemap harus saling cocok.
  const bidanDir = path.join(DIST_DIR, 'bidan');
  const bidanSlugsInDist = fs.existsSync(bidanDir)
    ? fs
        .readdirSync(bidanDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(bidanDir, entry.name, 'index.html')))
        .map((entry) => entry.name)
        .sort()
    : [];
  for (const slug of bidanSlugsInDist) {
    const bidanPath = `/bidan/${slug}/`;
    if (!sitemapEntries.has(bidanPath)) {
      fail('sitemap', `halaman dist ${bidanPath} tidak ada di sitemap`);
    }
  }
  for (const entryPath of sitemapEntries.keys()) {
    const bidanMatch = entryPath.match(/^\/bidan\/([^/]+)\/$/);
    if (bidanMatch && !bidanSlugsInDist.includes(bidanMatch[1])) {
      fail('sitemap', `<loc> ${entryPath} tanpa file dist/bidan/${bidanMatch[1]}/index.html`);
    }
  }

  // robots.txt: Sitemap menunjuk index yang ada; halaman publik tidak terblokir.
  const robotsPath = path.join(DIST_DIR, 'robots.txt');
  if (!fs.existsSync(robotsPath)) {
    fail('robots.txt', 'file robots.txt tidak ditemukan di dist');
  } else {
    const robotsBody = fs.readFileSync(robotsPath, 'utf-8');
    const robotsLines = robotsBody.split(/\r?\n/).map((line) => line.trim());
    if (siteOrigin && !robotsLines.includes(`Sitemap: ${siteOrigin}/sitemap-index.xml`)) {
      fail('robots.txt', `baris "Sitemap: ${siteOrigin}/sitemap-index.xml" tidak ditemukan`);
    }
    if (!robotsLines.includes('Allow: /')) {
      fail('robots.txt', 'aturan "Allow: /" untuk bot utama tidak ditemukan');
    }
    if (robotsLines.includes('Disallow: /')) {
      fail('robots.txt', 'ditemukan "Disallow: /" yang memblokir semua halaman publik');
    }
    if (!robotsLines.includes('Disallow: /segera-hadir')) {
      fail('robots.txt', 'aturan "Disallow: /segera-hadir" tidak ditemukan');
    }
    if (!robotsLines.includes('Disallow: /404')) {
      fail('robots.txt', 'aturan "Disallow: /404" tidak ditemukan');
    }
    const disallowValues = robotsLines
      .filter((line) => /^Disallow:\s*\S+$/i.test(line))
      .map((line) => line.replace(/^Disallow:\s*/i, '').trim());
    for (const publicPath of ['/', '/blog/', '/bidan/', '/layanan/', '/area/', '/tim-bidan/']) {
      const blocked = disallowValues.some((value) => value === '/' || (value.length > 1 && publicPath.startsWith(value)));
      if (blocked) fail('robots.txt', `path publik ${publicPath} terblokir aturan Disallow`);
    }
  }

  // Source statis: jalur sitemap tidak boleh memakai waktu build/mtime.
  const sourceChecks = [
    { rel: '../astro.config.mjs', label: 'astro.config.mjs' },
    { rel: '../src/lib/sitemap-date-resolver.mjs', label: 'src/lib/sitemap-date-resolver.mjs' },
  ];
  for (const { rel, label } of sourceChecks) {
    const sourcePath = path.resolve(__dirname, rel);
    if (!fs.existsSync(sourcePath)) {
      fail(label, 'file sumber tidak ditemukan untuk pemeriksaan statis');
      continue;
    }
    const source = fs.readFileSync(sourcePath, 'utf-8');
    if (/new\s+Date\s*\(\s*\)/.test(source)) {
      fail(label, 'ditemukan konstruktor tanggal tanpa argumen (waktu build) di jalur sitemap');
    }
    if (source.includes('.mtime')) {
      fail(label, 'ditemukan pemakaian mtime filesystem di jalur sitemap');
    }
    if (label === 'src/lib/sitemap-date-resolver.mjs' && source.includes('statSync')) {
      fail(label, 'ditemukan statSync di resolver tanggal sitemap');
    }
  }
}

// ---------------------------------------------------------------------------
// Ringkasan
// ---------------------------------------------------------------------------
console.log(`[verify-seo-output] Fase: ${phase} | Halaman HTML diperiksa: ${htmlFiles.length} | <loc> sitemap: ${sitemapLocs.length}`);
for (const line of warnings) console.log(`WARNING  ${line}`);
for (const line of errors) console.log(`ERROR    ${line}`);

if (errors.length > 0) {
  console.error(`[verify-seo-output] GAGAL: ${errors.length} pelanggaran (${warnings.length} warning).`);
  process.exit(1);
}
console.log(
  runSitemapPhase
    ? `[verify-seo-output] LULUS: tidak ada pelanggaran Fase 1 + schema + sitemap (${warnings.length} warning).`
    : runSchemaPhase
      ? `[verify-seo-output] LULUS: tidak ada pelanggaran Fase 1 + schema (${warnings.length} warning).`
      : `[verify-seo-output] LULUS: tidak ada pelanggaran Fase 1 (${warnings.length} warning).`
);
process.exit(0);
