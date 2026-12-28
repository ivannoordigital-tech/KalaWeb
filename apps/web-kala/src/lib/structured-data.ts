/**
 * Builder terpusat JSON-LD (schema.org) untuk seluruh situs Fase 2.
 *
 * Satu-satunya tempat konstruksi structured data: semua halaman memakai
 * builder di sini dan dirender sebagai SATU <script type="application/ld+json">
 * berisi @graph lewat JsonLd.astro. Modul ini pure (tanpa DOM) sehingga bisa
 * dipakai di frontmatter halaman, layout, dan script pengujian.
 *
 * Prinsip:
 * - @id terpusat: organisasi/website di root domain, sisanya relatif canonical.
 * - URL selalu absolut dan pathname halaman ber-trailing-slash.
 * - Hanya data yang benar-benar tampil/dimiliki yang masuk schema; tidak ada
 *   field reviewer, tidak ada URL profil karangan, tidak ada logo lama.
 */
import { siteConfig } from '../config/site';
import { extractFaqItems, type FaqItem } from './lexical';
import { mediaUrl, type PayloadMidwife } from './payload';
import type { SiteConfig } from './site';
import { normalizePagePath } from './url';

export type StructuredDataSite = Pick<SiteConfig, 'name' | 'baseUrl' | 'brand' | 'whatsapp'> &
  Partial<Pick<SiteConfig, 'slug'>>;
export type StructuredDataSettings = Record<string, any> | null | undefined;
export type BreadcrumbInput = Array<{ name: string; url: string }>;

const EXCLUDED_CITATION_HOSTS = [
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

/** Base URL situs tanpa trailing slash, mis. `https://kalababyspa.com`. */
export function siteBase(site: StructuredDataSite): string {
  return String(site?.baseUrl || siteConfig.url).replace(/\/+$/, '');
}

/** @id organisasi terpusat. */
export function organizationId(site: StructuredDataSite): string {
  return `${siteBase(site)}/#organization`;
}

/** @id WebSite terpusat. */
export function websiteId(site: StructuredDataSite): string {
  return `${siteBase(site)}/#website`;
}

/** @id logo organisasi terpusat. */
export function logoId(site: StructuredDataSite): string {
  return `${siteBase(site)}/#logo`;
}

/** @id Person untuk profil bidan `/bidan/{slug}/`. */
export function personId(site: StructuredDataSite, slug: string): string {
  return `${siteBase(site)}/bidan/${String(slug).replace(/^\/+|\/+$/g, '')}/#person`;
}

/**
 * URL absolut yang dinormalisasi: path halaman diberi trailing slash,
 * path file (mis. gambar) dibiarkan. Untuk citation TIDAK dipakai karena
 * URL citation harus persis sama dengan href yang dirender.
 */
export function absUrl(input: unknown, site: StructuredDataSite): string {
  const base = `${siteBase(site)}/`;
  const raw = String(input ?? '').trim();
  if (!raw) return base;
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw, base);
    // Normalisasi trailing slash HANYA untuk URL same-origin (root-relative
    // yang ter absolutisasi terhadap base situs). URL eksternal (origin
    // berbeda, mis. sameAs Instagram atau gambar CDN) dibiarkan apa adanya
    // agar tidak ditambahi '/' karangan pada pathname-nya.
    let sameOrigin = false;
    try {
      sameOrigin = url.origin === new URL(base).origin;
    } catch {
      sameOrigin = false;
    }
    if (sameOrigin) url.pathname = normalizePagePath(url.pathname);
    return url.href;
  } catch {
    return raw;
  }
}

/** Canonical absolut ber-trailing-slash dari input apa pun. */
export function absCanonical(input: unknown, site: StructuredDataSite): string {
  return absUrl(String(input ?? '').trim() || '/', site);
}

/**
 * Serialisasi aman untuk <script type="application/ld+json">: semua `<`
 * di-escape menjadi \u003c agar tidak bisa menutup tag script, plus U+2028/2029.
 */
export function serializeJsonLd(data: unknown): string {
  const backslash = String.fromCharCode(92);
  return JSON.stringify(data)
    .split('<')
    .join(backslash + 'u003c')
    .split(String.fromCharCode(0x2028))
    .join(backslash + 'u2028')
    .split(String.fromCharCode(0x2029))
    .join(backslash + 'u2029');
}

export interface ParsedMidwifeName {
  name: string;
  honorificPrefix?: string;
  honorificSuffix?: string;
}

const HONORIFIC_PREFIX_RE = /^(bidan|bd\.?)\s+/i;
const DEGREE_TOKEN_RE = /^[A-Za-z][A-Za-z.]*\.[A-Za-z.]+$/;

/**
 * Pisahkan nama bidan menjadi nama bersih + honorific.
 * - Prefix "Bidan"/"Bd." di depan -> honorificPrefix (apa adanya, tidak dikarang).
 * - Gelar setelah koma pertama -> honorificSuffix.
 * - Bila tanpa koma, token gelar di akhir yang mengandung '.' (mis. "M.Keb")
 *   -> honorificSuffix.
 * Contoh: "Bidan Ayu Lestari, A.Md.Keb" -> {prefix:"Bidan", name:"Ayu Lestari",
 * suffix:"A.Md.Keb"}; "Yusi Febyan Asyifa M.Keb" -> {name:"Yusi Febyan Asyifa",
 * suffix:"M.Keb"}.
 */
export function parseMidwifeName(fullName: unknown): ParsedMidwifeName {
  let rest = String(fullName ?? '').replace(/\s+/g, ' ').trim();
  let honorificPrefix: string | undefined;
  const prefixMatch = rest.match(HONORIFIC_PREFIX_RE);
  if (prefixMatch) {
    honorificPrefix = prefixMatch[1].trim();
    rest = rest.slice(prefixMatch[0].length).trim();
  }

  let honorificSuffix: string | undefined;
  const commaIndex = rest.indexOf(',');
  if (commaIndex !== -1) {
    const afterComma = rest.slice(commaIndex + 1).trim();
    if (afterComma) honorificSuffix = afterComma.replace(/\s+/g, ' ');
    rest = rest.slice(0, commaIndex).trim();
  } else {
    const tokens = rest.split(' ').filter(Boolean);
    const suffixTokens: string[] = [];
    while (tokens.length > 1) {
      const last = tokens[tokens.length - 1].replace(/\.$/, '');
      if (!DEGREE_TOKEN_RE.test(last)) break;
      suffixTokens.unshift(last);
      tokens.pop();
    }
    if (suffixTokens.length > 0) honorificSuffix = suffixTokens.join(' ');
    rest = tokens.join(' ');
  }

  const result: ParsedMidwifeName = { name: rest.trim() };
  if (honorificPrefix) result.honorificPrefix = honorificPrefix;
  if (honorificSuffix) result.honorificSuffix = honorificSuffix;
  return result;
}

/** Kunci nama ternormalisasi untuk pencocokan penulis <-> midwife aktif. */
export function normalizeAuthorKey(name: unknown): string {
  return parseMidwifeName(name)
    .name.toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function mediaInputUrl(media: any): string {
  if (!media) return '';
  if (typeof media === 'string') return media.trim();
  return String(media.url || '').trim();
}

/** URL media CMS menjadi absolut (memakai resolver payload yang sama). */
function absMediaUrl(media: any, site: StructuredDataSite): string {
  const resolved = mediaUrl(mediaInputUrl(media));
  return resolved ? absUrl(resolved, site) : '';
}

function phoneWithPlus(settings: StructuredDataSettings, site: StructuredDataSite): string {
  const raw = String(
    settings?.whatsappNumber || site?.whatsapp?.number || siteConfig.whatsappNumber || ''
  ).trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return raw.startsWith('+') ? `+${digits}` : `+${digits}`;
}

function instagramUrl(settings: StructuredDataSettings): string {
  const value = cleanText(settings?.instagram || '');
  if (!value) return cleanText(siteConfig.instagramUrl);
  if (/^https?:\/\//i.test(value)) return value;
  return `https://instagram.com/${value.replace(/^@/, '')}`;
}

function areaNames(settings: StructuredDataSettings): string[] {
  const fromCities = Array.isArray(settings?.coverageCities)
    ? settings.coverageCities.map((c: any) => cleanText(typeof c === 'string' ? c : c?.name || c?.area))
    : [];
  const fromAreas = Array.isArray(settings?.coverageAreas)
    ? settings.coverageAreas.map((a: any) => cleanText(typeof a === 'string' ? a : a?.area || a?.name))
    : [];
  const names = [...fromCities, ...fromAreas].filter(Boolean);
  return names.length > 0 ? [...new Set(names)] : [...(siteConfig.coverageAreas || [])];
}

function areaServedNodes(names: string[]): Array<Record<string, any>> {
  return names.filter(Boolean).map((name) => ({ '@type': 'AdministrativeArea', name }));
}

/** Logo organisasi: brand CMS bila terisi, fallback terpusat logo-icon.
 *  Sumber yang sama dipakai UI (BaseLayout meneruskan logoUrl yang sama
 *  ke Navbar/Footer; halaman sales memakai site.brand.logoUrl langsung)
 *  sehingga logo schema selalu logo yang tampil di website. */
export function organizationLogoUrl(site: StructuredDataSite): string {
  const configured = cleanText(site?.brand?.logoUrl || '') || cleanText(siteConfig.logoUrl || '');
  return absUrl(configured || '/images/logo-icon.webp', site);
}

/**
 * Node Organization/LocalBusiness. Field opsional hanya dari data
 * site/settings yang sudah ada; tidak mengarang harga/rating baru.
 *
 * Catatan keputusan bisnis (lihat `docs/adr-002-schema-non-medis.md`):
 * layanan Kala adalah pijat rekreasi/wellness, bukan entitas medis, sehingga
 * schema sengaja TIDAK memakai tipe `MedicalBusiness`/`MedicalWebPage`.
 */
export function buildOrganizationNode(input: {
  site: StructuredDataSite;
  settings?: StructuredDataSettings;
}): Record<string, any> {
  const { site, settings } = input;
  const base = siteBase(site);
  const telephone = phoneWithPlus(settings, site);
  const opens = cleanText(settings?.structuredHours?.opens || '') || '08:00';
  const closes = cleanText(settings?.structuredHours?.closes || '') || '17:00';

  const node: Record<string, any> = {
    // LocalBusiness rekreasional/wellness. Tanpa MedicalBusiness, tanpa
    // subtipe yang mengklaim kompetensi medis.
    '@type': ['Organization', 'LocalBusiness'],
    '@id': organizationId(site),
    name: cleanText(site?.name) || siteConfig.name,
    legalName: siteConfig.legalName,
    url: `${base}/`,
    foundingDate: String(siteConfig.foundedYear),
    description: siteConfig.description,
    logo: {
      '@type': 'ImageObject',
      '@id': logoId(site),
      url: organizationLogoUrl(site),
    },
    image: absUrl('/images/og-kala-homecare.png', site),
    priceRange: siteConfig.priceRange,
    currenciesAccepted: 'IDR',
    paymentAccepted: 'Tunai, Transfer Bank, QRIS',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
        opens,
        closes,
      },
    ],
    areaServed: areaServedNodes(areaNames(settings)),
    // Bisnis homecare tanpa alamat publik: cukup locality/region/country
    // (bukan alamat fiktif). Lengkapi streetAddress bila nanti tersedia.
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Surabaya',
      addressRegion: 'Jawa Timur',
      addressCountry: 'ID',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: siteConfig.geo.latitude,
      longitude: siteConfig.geo.longitude,
    },
    sameAs: [instagramUrl(settings)],
  };
  if (telephone) node.telephone = telephone;
  return node;
}

/**
 * Node Person untuk bidan ter-resolve. Hanya dibuat bila slug ada;
 * nama bersih dipisah dari honorific, STR hanya bila field ada di CMS.
 */
export function buildPersonNode(
  midwife: PayloadMidwife | Record<string, any> | null | undefined,
  site: StructuredDataSite
): Record<string, any> | null {
  const slug = cleanText((midwife as any)?.slug || '');
  if (!slug || !midwife) return null;
  const parsed = parseMidwifeName((midwife as any).name);
  if (!parsed.name) return null;

  const node: Record<string, any> = {
    '@type': 'Person',
    '@id': personId(site, slug),
    url: absUrl(`/bidan/${slug}`, site),
    name: parsed.name,
  };
  if (parsed.honorificPrefix) node.honorificPrefix = parsed.honorificPrefix;
  if (parsed.honorificSuffix) node.honorificSuffix = parsed.honorificSuffix;

  const jobTitle = cleanText((midwife as any).title);
  if (jobTitle) node.jobTitle = jobTitle;
  const bio = cleanText((midwife as any).bio);
  if (bio) node.description = bio;
  const photoUrl = absMediaUrl((midwife as any).photo, site);
  if (photoUrl) node.image = photoUrl;

  const specialties = Array.isArray((midwife as any).specialties)
    ? (midwife as any).specialties
        .map((s: any) => cleanText(typeof s === 'string' ? s : s?.specialty))
        .filter(Boolean)
    : [];
  if (specialties.length > 0) node.knowsAbout = specialties;

  const strNumber = cleanText((midwife as any).strNumber);
  if (strNumber) {
    node.identifier = {
      '@type': 'PropertyValue',
      name: 'Nomor Surat Tanda Registrasi (STR) Bidan',
      value: strNumber,
    };
  }

  node.worksFor = { '@id': organizationId(site) };
  return node;
}

/**
 * Resolusi profil penulis dari relasi CMS / pencocokan nama terhadap
 * daftar midwife aktif yang di-fetch halaman (`fetchPayloadMidwives`
 * sudah memfilter active=true).
 */
export function resolveAuthorMidwife(
  article: Record<string, any> | null | undefined,
  midwives: Array<PayloadMidwife | Record<string, any>> | null | undefined
): PayloadMidwife | null {
  const list = Array.isArray(midwives) ? midwives : [];
  const bySlug = (slug: string) =>
    list.find((m) => cleanText((m as any)?.slug) === slug) || null;
  const byId = (id: string | number) =>
    list.find((m) => String((m as any)?.id ?? '') === String(id) && String(id) !== '') || null;
  const byName = (name: unknown) => {
    const key = normalizeAuthorKey(name);
    if (!key) return null;
    return list.find((m) => normalizeAuthorKey((m as any)?.name) === key) || null;
  };

  const relation: any = article?.authorMidwife;
  if (relation && typeof relation === 'object') {
    // Hanya objek dari daftar midwife aktif yang di-fetch halaman boleh
    // dikembalikan. Relasi yang profilnya tidak dibangun (tidak ada di
    // daftar aktif) tidak pernah diteruskan apa adanya: hasilnya null
    // (atau kecocokan nama terhadap daftar aktif di bawah), sehingga
    // byline tampil tanpa link dan tanpa node Person karangan.
    const slug = cleanText(relation.slug);
    if (slug) {
      const slugMatch = bySlug(slug);
      if (slugMatch) return slugMatch as PayloadMidwife;
    }
    const idMatch = relation.id != null ? byId(relation.id) : null;
    if (idMatch) return idMatch as PayloadMidwife;
    const nameMatch = byName(relation.name || article?.author);
    if (nameMatch) return nameMatch as PayloadMidwife;
  } else if (typeof relation === 'string' || typeof relation === 'number') {
    const match = byId(relation) || bySlug(cleanText(relation));
    if (match) return match as PayloadMidwife;
  }

  return byName(article?.author) as PayloadMidwife | null;
}

function isExcludedCitationHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  return EXCLUDED_CITATION_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

function isSameOrigin(hostname: string, protocol: string, site: StructuredDataSite): boolean {
  try {
    const base = new URL(`${siteBase(site)}/`);
    const strip = (h: string) => h.toLowerCase().replace(/^www\./, '');
    return strip(hostname) === strip(base.hostname) && strip(protocol) === strip(base.protocol);
  } catch {
    return false;
  }
}

/**
 * Citation otomatis dari konten Lexical: hanya link eksternal http/https
 * yang benar-benar ada di pohon konten. Same-origin, WhatsApp, dan sosial
 * dikecualikan; urutan dipertahankan dan di-dedupe.
 */
export function collectExternalCitations(content: any, site: StructuredDataSite): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'link' || node.type === 'autolink') {
      // Sumber yang sama persis dengan renderer Lexical (renderNode di
      // lexical.ts memakai node.fields?.url): node.url/node.href bukan
      // bentuk AST Payload Lexical yang dirender, jadi tidak boleh menjadi
      // citation untuk link yang tidak tampil.
      const raw = cleanText(node.fields?.url || '');
      if (raw && /^https?:\/\//i.test(raw)) {
        try {
          const parsed = new URL(raw);
          if (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            !isSameOrigin(parsed.hostname, parsed.protocol, site) &&
            !isExcludedCitationHost(parsed.hostname) &&
            !seen.has(raw)
          ) {
            seen.add(raw);
            found.push(raw);
          }
        } catch {
          // URL tidak valid: tidak pernah menjadi citation.
        }
      }
    }
    if (Array.isArray(node.children)) node.children.forEach(visit);
    if (node.fields && typeof node.fields === 'object' && node.type === 'block') {
      // Blok FAQ/rich-text bersarang tetap di-walk lewat children standar;
      // fields tidak menyimpan node link yang dirender terpisah.
    }
  };

  visit(content?.root || content);
  return found;
}

/** Normalisasi satu item FAQ mentah (q/a atau question/answer) ke FaqItem. */
function toFaqItem(raw: any): FaqItem | null {
  const question = cleanText(raw?.q ?? raw?.question);
  const answer = cleanText(raw?.a ?? raw?.answer);
  if (!question || !answer) return null;
  return { question, answer };
}

/**
 * Kumpulkan FAQ yang BENAR-BENAR dirender dari layout builder:
 * blok faq aktif, section/columns, templateRef, dan richText (blok FAQ
 * Lexical di dalamnya). Blok disabled dilewati seperti BlockRenderer.
 */
export function collectFaqsFromLayout(layout: any): FaqItem[] {
  const out: FaqItem[] = [];
  const visitBlock = (block: any): void => {
    if (!block || typeof block !== 'object') return;
    if (block.disabled === true) return;
    const type = String(block.blockType || '');

    if (type === 'faq') {
      const items = Array.isArray(block.faqs) ? block.faqs : block.items;
      if (Array.isArray(items)) {
        items.map(toFaqItem).forEach((item) => item && out.push(item));
      }
      return;
    }
    if (type === 'section') {
      (Array.isArray(block.columns) ? block.columns : []).forEach((column: any) => {
        (Array.isArray(column?.content) ? column.content : []).forEach(visitBlock);
      });
      return;
    }
    if (type === 'templateRef') {
      const inner =
        (Array.isArray(block.template?.layout) && block.template.layout) ||
        (Array.isArray(block.templateRef?.layout) && block.templateRef.layout) ||
        (Array.isArray(block.layout) && block.layout) ||
        [];
      (inner as any[]).forEach(visitBlock);
      return;
    }
    if (type === 'richText') {
      extractFaqItems(block.content).forEach((item) => out.push(item));
      return;
    }
    if (type === 'tabs') {
      // TabsBlock CMS: block.tabs = [{ label, content: richText }]; renderer
      // web-kala merender tiap tab.content sebagai Lexical, sehingga blok
      // FAQ Lexical di dalamnya benar-benar tampil (panel tab). Kumpulkan
      // FAQ dari content tiap tab, sama seperti blok richText.
      (Array.isArray(block.tabs) ? block.tabs : []).forEach((tab: any) => {
        if (tab && typeof tab === 'object' && !tab.disabled) {
          extractFaqItems(tab.content).forEach((item) => out.push(item));
        }
      });
      return;
    }
    if (Array.isArray(block.layout)) block.layout.forEach(visitBlock);
    if (Array.isArray(block.blocks)) block.blocks.forEach(visitBlock);
  };

  (Array.isArray(layout) ? layout : []).forEach(visitBlock);
  return out;
}

/** Node FAQPage; null bila tidak ada FAQ yang dirender. */
export function buildFaqPageNode(
  faqs: FaqItem[] | null | undefined,
  canonical: string
): Record<string, any> | null {
  const items = (faqs || []).filter((f) => cleanText(f?.question) && cleanText(f?.answer));
  if (items.length === 0) return null;
  return {
    '@type': 'FAQPage',
    '@id': `${canonical}#faq`,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: cleanText(item.question),
      acceptedAnswer: { '@type': 'Answer', text: cleanText(item.answer) },
    })),
  };
}

/**
 * Node BreadcrumbList. Item terakhir tidak membawa `item` (halaman ini
 * sendiri); semua URL lain absolut ber-trailing-slash.
 */
export function buildBreadcrumbNode(
  items: BreadcrumbInput | null | undefined,
  canonical: string,
  site: StructuredDataSite
): Record<string, any> | null {
  const list = (items || []).filter((i) => cleanText(i?.name));
  if (list.length === 0) return null;
  return {
    '@type': 'BreadcrumbList',
    '@id': `${canonical}#breadcrumb`,
    itemListElement: list.map((item, index) => {
      const entry: Record<string, any> = {
        '@type': 'ListItem',
        position: index + 1,
        name: cleanText(item.name),
      };
      if (index < list.length - 1 && cleanText(item.url)) {
        entry.item = absUrl(item.url, site);
      }
      return entry;
    }),
  };
}

function toIsoDate(value: unknown): string | undefined {
  if (value == null || value === '') return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function graph(nodes: Array<Record<string, any> | null>): Record<string, any> {
  return {
    '@context': 'https://schema.org',
    '@graph': nodes.filter((n): n is Record<string, any> => Boolean(n)),
  };
}

export interface ArticleGraphInput {
  site: StructuredDataSite;
  settings?: StructuredDataSettings;
  canonical: string;
  /** Judul SEO (metaTitle) untuk nama WebPage. */
  title: string;
  /** Headline BlogPosting: teks H1 artikel (bukan metaTitle). */
  headline: string;
  description: string;
  image?: string;
  datePublished?: string | Date;
  dateModified?: string | Date;
  authorName: string;
  authorMidwife?: PayloadMidwife | Record<string, any> | null;
  articleSection: string;
  categoryUrl: string;
  breadcrumbs: BreadcrumbInput;
  faqs?: FaqItem[];
  citations?: string[];
  keywords?: string[];
}

/** Graph artikel: Organization, Person (bila profil ada), WebPage, BlogPosting, BreadcrumbList, FAQPage (bila ada). */
export function buildArticleGraph(input: ArticleGraphInput): Record<string, any> {
  const { site } = input;
  const canonical = absCanonical(input.canonical, site);
  const webpageId = `${canonical}#webpage`;
  const articleId = `${canonical}#article`;
  const breadcrumb = buildBreadcrumbNode(input.breadcrumbs, canonical, site);
  const person = buildPersonNode(input.authorMidwife || null, site);
  const image = input.image ? absUrl(input.image, site) : '';
  const categoryAbs = absUrl(input.categoryUrl, site);

  const webpage: Record<string, any> = {
    /* WebPage biasa, bukan MedicalWebPage: konten bersifat edukasi/rekreasi. */
    '@type': 'WebPage',
    '@id': webpageId,
    url: canonical,
    name: cleanText(input.title) || cleanText(input.headline),
    inLanguage: 'id-ID',
    mainEntity: { '@id': articleId },
  };
  if (breadcrumb) webpage.breadcrumb = { '@id': breadcrumb['@id'] };

  const parsedAuthor = parseMidwifeName(input.authorName);
  const authorRef: Record<string, any> = person
    ? { '@id': person['@id'] }
    : {
        '@type': 'Person',
        name: parsedAuthor.name || cleanText(input.authorName),
        ...(parsedAuthor.honorificPrefix ? { honorificPrefix: parsedAuthor.honorificPrefix } : {}),
        ...(parsedAuthor.honorificSuffix ? { honorificSuffix: parsedAuthor.honorificSuffix } : {}),
      };

  const posting: Record<string, any> = {
    '@type': 'BlogPosting',
    '@id': articleId,
    headline: cleanText(input.headline),
    description: cleanText(input.description),
    inLanguage: 'id-ID',
    articleSection: cleanText(input.articleSection) || 'Umum',
    author: authorRef,
    publisher: { '@id': organizationId(site) },
    mainEntityOfPage: { '@id': webpageId },
    isPartOf: { '@type': 'CollectionPage', url: categoryAbs },
  };
  if (image) posting.image = [image];
  const published = toIsoDate(input.datePublished);
  if (published) posting.datePublished = published;
  const modified = toIsoDate(input.dateModified);
  if (modified) posting.dateModified = modified;
  const keywords = (input.keywords || []).map(cleanText).filter(Boolean);
  if (keywords.length > 0) posting.keywords = keywords.join(', ');
  const citations = [...new Set((input.citations || []).map((c) => String(c).trim()).filter(Boolean))];
  if (citations.length > 0) posting.citation = citations;

  return graph([
    buildOrganizationNode({ site, settings: input.settings }),
    person,
    webpage,
    posting,
    breadcrumb,
    buildFaqPageNode(input.faqs, canonical),
  ]);
}

export interface LandingGraphInput {
  site: StructuredDataSite;
  settings?: StructuredDataSettings;
  canonical: string;
  faqs?: FaqItem[];
  campaign?: Record<string, any> | null;
  description?: string;
}

/** Graph landing iklan: Organization + Service (+ FAQPage bila FAQ tampil). */
export function buildLandingGraph(input: LandingGraphInput): Record<string, any> {
  const { site, campaign } = input;
  const canonical = absCanonical(input.canonical, site);
  const serviceName =
    cleanText(campaign?.headline) || cleanText(campaign?.title) || siteConfig.name;
  const serviceDescription =
    cleanText(input.description) || cleanText(campaign?.subheadline) || cleanText(campaign?.title);

  const service: Record<string, any> = {
    '@type': 'Service',
    '@id': `${canonical}#service`,
    name: serviceName,
    serviceType: 'Baby massage, newborn care, kids massage, postpartum care',
    provider: { '@id': organizationId(site) },
    areaServed: areaServedNodes(areaNames(input.settings)),
    url: canonical,
  };
  if (serviceDescription) service.description = serviceDescription;

  return graph([
    buildOrganizationNode({ site, settings: input.settings }),
    service,
    buildFaqPageNode(input.faqs, canonical),
  ]);
}

export interface PageGraphInput {
  site: StructuredDataSite;
  settings?: StructuredDataSettings;
  canonical: string;
  title?: string;
  description?: string;
  breadcrumbs?: BreadcrumbInput;
  faqs?: FaqItem[];
}

/** Graph halaman umum: Organization + WebPage (+ BreadcrumbList, FAQPage). */
export function buildPageGraph(input: PageGraphInput): Record<string, any> {
  const { site } = input;
  const canonical = absCanonical(input.canonical, site);
  const breadcrumb = buildBreadcrumbNode(input.breadcrumbs, canonical, site);
  const webpage: Record<string, any> = {
    '@type': 'WebPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    inLanguage: 'id-ID',
    publisher: { '@id': organizationId(site) },
  };
  const name = cleanText(input.title);
  if (name) webpage.name = name;
  const description = cleanText(input.description);
  if (description) webpage.description = description;
  if (breadcrumb) webpage.breadcrumb = { '@id': breadcrumb['@id'] };

  return graph([
    buildOrganizationNode({ site, settings: input.settings }),
    webpage,
    breadcrumb,
    buildFaqPageNode(input.faqs, canonical),
  ]);
}

export interface HomeGraphInput extends Omit<PageGraphInput, 'breadcrumbs'> {
  /** Pertegas OfferCatalog dari layanan yang tampil; default dari data schema lama. */
  includeOfferCatalog?: boolean;
}

/** Graph beranda: Organization (+ OfferCatalog lama) + WebSite + WebPage (+ FAQPage). */
export function buildHomeGraph(input: HomeGraphInput): Record<string, any> {
  const { site } = input;
  const canonical = absCanonical(input.canonical, site);
  const organization = buildOrganizationNode({ site, settings: input.settings });

  if (input.includeOfferCatalog !== false && Array.isArray(siteConfig.featuredServices)) {
    // Hanya harga nyata dari konfigurasi layanan yang masuk schema; tidak
    // ada tanggal berlaku karangan (priceValidUntil tidak diisi dari data).
    organization.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: 'Layanan Unggulan Kala Moms and Baby Spa',
      itemListElement: siteConfig.featuredServices.map((srv: any, index: number) => {
        const offer: Record<string, any> = {
          '@type': 'Offer',
          itemOffered: {
            '@type': 'Service',
            name: srv.name,
            description: srv.description,
            provider: { '@id': organizationId(site) },
          },
          position: index + 1,
        };
        const offerPrice = Number(srv.numericPrice);
        if (Number.isFinite(offerPrice) && offerPrice > 0) {
          offer.price = offerPrice;
          offer.priceCurrency = 'IDR';
        }
        return offer;
      }),
    };
  }

  const website: Record<string, any> = {
    '@type': 'WebSite',
    '@id': websiteId(site),
    url: absCanonical('/', site),
    name: cleanText(site?.name) || siteConfig.name,
    inLanguage: 'id-ID',
    publisher: { '@id': organizationId(site) },
  };

  const webpage: Record<string, any> = {
    '@type': 'WebPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    inLanguage: 'id-ID',
    isPartOf: { '@id': websiteId(site) },
    publisher: { '@id': organizationId(site) },
  };
  const name = cleanText(input.title);
  if (name) webpage.name = name;
  const description = cleanText(input.description);
  if (description) webpage.description = description;

  return graph([
    organization,
    website,
    webpage,
    buildFaqPageNode(input.faqs, canonical),
  ]);
}

export interface PersonGraphInput extends PageGraphInput {
  midwife: PayloadMidwife | Record<string, any>;
}

/** Graph profil bidan: Organization + Person + WebPage + BreadcrumbList. */
export function buildPersonGraph(input: PersonGraphInput): Record<string, any> {
  const { site } = input;
  const canonical = absCanonical(input.canonical, site);
  const person = buildPersonNode(input.midwife, site);
  const breadcrumb = buildBreadcrumbNode(input.breadcrumbs, canonical, site);
  const webpage: Record<string, any> = {
    '@type': 'WebPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    inLanguage: 'id-ID',
    publisher: { '@id': organizationId(site) },
  };
  if (person) webpage.mainEntity = { '@id': person['@id'] };
  if (breadcrumb) webpage.breadcrumb = { '@id': breadcrumb['@id'] };
  const name = cleanText(input.title);
  if (name) webpage.name = name;
  const description = cleanText(input.description);
  if (description) webpage.description = description;

  return graph([
    buildOrganizationNode({ site, settings: input.settings }),
    person,
    webpage,
    breadcrumb,
    buildFaqPageNode(input.faqs, canonical),
  ]);
}

export interface ServiceGraphInput extends PageGraphInput {
  service: { name: string; description?: string; price?: number; duration?: string };
}

/** Graph layanan: Organization + Service + WebPage + BreadcrumbList. */
export function buildServiceGraph(input: ServiceGraphInput): Record<string, any> {
  const { site } = input;
  const canonical = absCanonical(input.canonical, site);
  const breadcrumb = buildBreadcrumbNode(input.breadcrumbs, canonical, site);
  const serviceIdValue = `${canonical}#service`;

  const service: Record<string, any> = {
    '@type': 'Service',
    '@id': serviceIdValue,
    name: cleanText(input.service?.name),
    provider: { '@id': organizationId(site) },
    areaServed: areaServedNodes(areaNames(input.settings)),
    url: canonical,
  };
  const serviceDescription = cleanText(input.service?.description);
  if (serviceDescription) service.description = serviceDescription;
  const price = Number(input.service?.price || 0);
  if (Number.isFinite(price) && price > 0) {
    // Offers hanya bila harga nyata valid dari data layanan; tanggal
    // berlaku (priceValidUntil) tidak dikarang dari builder.
    service.offers = {
      '@type': 'Offer',
      price,
      priceCurrency: 'IDR',
      url: canonical,
      availability: 'https://schema.org/InStock',
    };
  }

  const webpage: Record<string, any> = {
    '@type': 'WebPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    inLanguage: 'id-ID',
    publisher: { '@id': organizationId(site) },
    mainEntity: { '@id': serviceIdValue },
  };
  if (breadcrumb) webpage.breadcrumb = { '@id': breadcrumb['@id'] };
  const name = cleanText(input.title);
  if (name) webpage.name = name;
  const description = cleanText(input.description);
  if (description) webpage.description = description;

  return graph([
    buildOrganizationNode({ site, settings: input.settings }),
    service,
    webpage,
    breadcrumb,
    buildFaqPageNode(input.faqs, canonical),
  ]);
}
