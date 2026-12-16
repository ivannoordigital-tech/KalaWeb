/**
 * Payload CMS Client for KalaWeb
 * Handles fetching dynamic content (Articles, Services, Testimonials, FAQs, Areas, Midwives, SiteSettings)
 * with strict production protection (build failure on Cloudflare Pages) and graceful local dev fallback.
 */

export const PAYLOAD_URL = (typeof import.meta !== 'undefined' && import.meta.env?.PAYLOAD_URL) || process.env.PAYLOAD_URL || 'https://admin.kalababyspa.com';
export const MEDIA_CDN_URL = (typeof import.meta !== 'undefined' && import.meta.env?.MEDIA_CDN_URL) || process.env.MEDIA_CDN_URL || PAYLOAD_URL;

/** MULTI-SITE: filter REST Payload berdasarkan relasi site. */
function siteQuery(siteId?: string | number): string {
  return siteId ? `&where[site][equals]=${encodeURIComponent(String(siteId))}` : '';
}

/**
 * MED-001: Resolusi URL media CMS ke URL absolut / CDN.
 * - Mengembalikan fallback jika media kosong.
 * - Mendukung format string maupun objek Media Payload ({ url, alt }).
 * - Mempertahankan URL absolut (https://...) dan data URI.
 * - Mempertahankan aset statis lokal frontend (/images/..., /favicon...).
 * - Menangani path relatif CMS (/media/... atau media/...) dengan menambahkan prefix CDN/Payload URL.
 */
export function mediaUrl(
  media?: string | { url?: string; [key: string]: any } | null,
  fallback: string = ''
): string {
  if (!media) return fallback;
  const raw = typeof media === 'string' ? media.trim() : (media.url ? String(media.url).trim() : '');
  if (!raw) return fallback;

  // URL absolut atau data URI
  if (/^(?:https?:)?\/\//i.test(raw) || raw.startsWith('data:') || raw.startsWith('blob:')) {
    return raw;
  }

  // Aset statis lokal frontend (web-kala public folder)
  if (raw.startsWith('/images/') || raw.startsWith('/favicon') || raw.startsWith('/icons/') || raw.startsWith('/fonts/')) {
    return raw;
  }

  // Aset upload CMS (relatif -> absolut)
  const baseUrl = MEDIA_CDN_URL.replace(/\/+$/, '');
  const cleanPath = raw.replace(/^\/+/, '');
  return baseUrl + '/' + cleanPath;
}

/**
 * Helper untuk mengambil teks alt dari objek media Payload secara aman.
 */
export function mediaAlt(
  media?: string | { alt?: string; title?: string; [key: string]: any } | null,
  fallback: string = ''
): string {
  if (!media || typeof media === 'string') return fallback;
  return media.alt || media.title || fallback;
}

const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
// Fallback is allowed in local development OR when explicitly permitted via ALLOW_FALLBACK=true.
// In production builds (Cloudflare Pages), if CMS is unreachable, the build fails to keep previous deployment live.
export const allowFallback = isDev || (typeof import.meta !== 'undefined' && import.meta.env?.ALLOW_FALLBACK === 'true') || process.env.ALLOW_FALLBACK === 'true';

function handleFetchError(resource: string, err: Error): void {
  if (!allowFallback) {
    throw new Error(
      `[PayloadClient] FATAL PRODUCTION ERROR: Failed to fetch "${resource}" from CMS (${PAYLOAD_URL}): ${err.message}. ` +
      `Aborting build so Cloudflare Pages retains the last live deployment intact.`
    );
  }
  console.warn(`[PayloadClient] Warning: CMS offline/unreachable for "${resource}" (${err.message}). Using local fallback mode.`);
}

export interface PayloadArticle {
  id: string;
  title: string;
  slug: string;
  description: string;
  pubDate: string;
  updatedDate: string;
  publishedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  author: string;
  authorTitle: string;
  /** Relasi penulis ke koleksi Midwives (Fase 4 CMS); belum tentu ada di data lama. */
  authorMidwife?: PayloadMidwife | string | number | null;
  category: string;
  heroImage?: {
    url?: string;
    alt?: string;
  };
  heroImageUrlFallback?: string;
  heroImageAlt?: string;
  keywords?: string;
  content: any;
  tags?: string;
  quickSummary?: string;
  isSticky?: boolean;
  status: 'draft' | 'published';
  seo?: {
    metaTitle?: string;
    ogImage?: { url: string; alt?: string };
    noIndex?: boolean;
    canonicalUrl?: string;
  };
}

export interface PayloadService {
  id: string;
  name: string;
  slug: string;
  serviceId?: string;
  target: string;
  duration: string;
  originalPrice?: string;
  price: string;
  numericPrice: number;
  shortDescription?: string;
  description: string;
  includedItems?: Array<{ item: string }> | string[];
  badge?: string;
  recommended?: boolean;
  popular?: boolean;
  refCode: string;
  message?: string;
}

export interface PayloadTestimonial {
  id: string;
  author: string;
  area?: string;
  location?: string;
  service: string;
  quote: string;
  photo?: {
    url?: string;
    alt?: string;
  };
  date?: string;
  permissionGranted?: boolean;
  externalRef?: string;
}

export interface PayloadFAQ {
  id: string;
  question: string;
  answer: string;
  category: 'layanan' | 'keamanan-medis' | 'reservasi-homecare' | 'biaya-wilayah';
  order?: number;
}

export interface PayloadServiceArea {
  id: string;
  name: string;
  slug: string;
  city: 'Surabaya' | 'Sidoarjo';
  uniqueDescription: string;
  landmarks?: Array<{ name: string }>;
  estimatedArrivalMinutes?: string;
  availableServices?: Array<{ serviceName: string }>;
}

export interface PayloadMidwife {
  id: string;
  name: string;
  slug: string;
  title: string;
  strNumber: string;
  experienceYears?: number;
  specialties?: Array<{ specialty: string }>;
  bio: string;
  photo?:
    | string
    | {
        url?: string;
        alt?: string;
      };
  /** Status aktif bidan di CMS (daftar yang di-fetch sudah difilter active=true). */
  active?: boolean;
}

export interface PayloadRedirect {
  id: string;
  from: string;
  to: string;
  type: '301' | '302';
  active: boolean;
  notes?: string;
}

export interface PayloadLandingPage {
  id?: string;
  title: string;
  slug: string;
  refCode: string;
  activePixels?: string[];
  campaignBaseRef?: string;
  variant?: 'A' | 'B' | 'C' | string;
  price?: string;
  duration?: string;
  headline?: string;
  subheadline?: string;
  painPoints?: Array<{ point: string }> | string[];
  solutions?: Array<{ title: string; desc: string }>;
  steps?: Array<{ num: string; title: string; desc: string }>;
  testimonial?: { quote: string; author: string; area: string };
  faqs?: Array<{ q: string; a: string }>;
  layout?: any[];
  pageLayout?: 'canvas_minimal' | 'canvas' | 'default' | 'full_width';
  active?: boolean;
}

export interface PayloadPage {
  id?: string;
  title: string;
  slug: string;
  site?: { id?: string | number; slug?: string; name?: string } | string | number;
  pageType?: 'standard' | 'landing';
  pageLayout?: 'default' | 'canvas' | 'full_width';
  refCode?: string;
  variant?: string;
  activePixels?: string[];
  description?: string;
  heroImage?: { url?: string; alt?: string };
  content?: any;
  layout?: any[];
  showWhatsAppCta?: boolean;
  whatsappCustomMessage?: string;
  seo?: {
    metaTitle?: string;
    ogImage?: { url?: string; alt?: string };
    noIndex?: boolean;
    canonicalUrl?: string;
  };
}

export interface SiteSettingsData {
  whatsappNumber?: string;
  whatsappNumberFormatted?: string;
  instagram?: string;
  operationalHours?: string;
  structuredHours?: {
    opens?: string;
    closes?: string;
  };
  coverageCities?: Array<{ name: string }>;
  analytics?: {
    gtmId?: string;
    metaPixelId?: string;
    ga4MeasurementId?: string;
    gadsConversionId?: string;
    tiktokPixelId?: string;
    clarityProjectId?: string;
  };
  operationalSchedule?: {
    timezone?: string;
    days?: Array<{
      day: string;
      closed?: boolean;
      open?: string;
      close?: string;
    }>;
    afterHoursAnnouncement?: string;
  };
  heroBadgeText?: string;
  socialProofText?: string;
  articlePromo?: {
    enabled?: boolean;
    badge?: string;
    title?: string;
    text?: string;
    ctaLabel?: string;
    ctaUrl?: string;
  };
  announcementBanner?: string;
  bannerStartDate?: string;
  bannerEndDate?: string;
  coverageAreas?: Array<{ area: string }>;
  homepage?: {
    heroHeadline?: string;
    heroTagline?: string;
    heroDescription?: string;
    painPoints?: Array<{ title: string; description: string }>;
    benefits?: Array<{ title: string; description: string }>;
    promotion?: {
      title?: string;
      description?: string;
      serviceName?: string;
      price?: string;
      originalPrice?: string;
      numericPrice?: number;
      badge?: string;
      note?: string;
      capacityNote?: string;
      capacityPerDay?: number;
      refCode?: string;
      message?: string;
    };
    bookingSteps?: Array<{ title: string; description: string }>;
    trustBadges?: Array<{ title: string; description?: string }>;
    differentiators?: Array<{ title: string; description: string }>;
    sectionHeadings?: {
      servicesTitle?: string;
      servicesSubtitle?: string;
      reviewsTitle?: string;
      faqTitle?: string;
    };
    bottomCta?: {
      headline?: string;
      subheadline?: string;
      buttonText?: string;
    };
  };
}

/**
 * Fetch published articles from Payload CMS
 */
export async function fetchPayloadArticles(siteId?: string | number): Promise<PayloadArticle[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/articles?where[_status][equals]=published&depth=1&limit=100${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('articles', err as Error);
    return [];
  }
}

/**
 * Fetch services from Payload CMS
 */
export async function fetchPayloadServices(siteId?: string | number): Promise<PayloadService[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/services?where[active][equals]=true&sort=order&limit=50${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('services', err as Error);
    return [];
  }
}

/**
 * Fetch verified testimonials from Payload CMS
 */
export async function fetchPayloadTestimonials(siteId?: string | number): Promise<PayloadTestimonial[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/testimonials?where[active][equals]=true&where[permissionGranted][equals]=true&sort=order&limit=50${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('testimonials', err as Error);
    return [];
  }
}

/**
 * Fetch FAQs from Payload CMS
 */
export async function fetchPayloadFAQs(siteId?: string | number): Promise<PayloadFAQ[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/faq?where[active][equals]=true&sort=order&limit=50${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('faq', err as Error);
    return [];
  }
}

/**
 * Fetch service areas from Payload CMS
 */
export async function fetchPayloadServiceAreas(siteId?: string | number): Promise<PayloadServiceArea[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/service-areas?where[active][equals]=true&limit=50${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('service-areas', err as Error);
    return [];
  }
}

/**
 * Fetch midwives team from Payload CMS
 */
export async function fetchPayloadMidwives(siteId?: string | number): Promise<PayloadMidwife[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/midwives?where[active][equals]=true&limit=50${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('midwives', err as Error);
    return [];
  }
}

function normalizeSiteSettings(data: any): SiteSettingsData | null {
  if (!data) return null;
  const normalized: SiteSettingsData = {
    ...data,
    announcementBanner: data.announcementBanner || data.bannerGroup?.announcementBanner || '',
    bannerStartDate: data.bannerStartDate || data.bannerGroup?.bannerStartDate,
    bannerEndDate: data.bannerEndDate || data.bannerGroup?.bannerEndDate,
  };
  if (typeof normalized.socialProofText === 'string') {
    normalized.socialProofText = normalized.socialProofText
      .replace(/500\+\s*Bunda/gi, '1000+ Orang Tua')
      .replace(/500\+/g, '1000+');
  }
  if (typeof normalized.heroBadgeText === 'string') {
    normalized.heroBadgeText = normalized.heroBadgeText
      .replace(/500\+\s*Bunda/gi, '1000+ Orang Tua')
      .replace(/500\+/g, '1000+');
  }
  return normalized;
}

/**
 * Fetch per-site homepage/contact settings from Payload CMS (`site-home-settings`).
 * Fallback to legacy global `site-settings` ONLY for site `main` during transition.
 */
export async function fetchSiteSettings(siteId?: string | number): Promise<SiteSettingsData | null> {
  const siteSlug = String(
    (typeof import.meta !== 'undefined' && import.meta.env?.SITE_SLUG) ||
      process.env.SITE_SLUG ||
      'main'
  ).trim();

  try {
    if (siteId) {
      const res = await fetch(
        `${PAYLOAD_URL}/api/site-home-settings?where[site][equals]=${encodeURIComponent(
          String(siteId)
        )}&depth=1&limit=1`,
        {
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (res.ok) {
        const body = await res.json();
        const doc = body?.docs?.[0];
        if (doc) {
          return normalizeSiteSettings(doc);
        }
      } else if (res.status !== 404) {
        throw new Error(`Payload error: ${res.statusText}`);
      }
    }

    // Tidak ada fallback konten antar site. Hanya site `main` yang boleh fallback ke global lama.
    if (siteSlug !== 'main') {
      return null;
    }

    const res = await fetch(`${PAYLOAD_URL}/api/globals/site-settings`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return normalizeSiteSettings(data);
  } catch (err) {
    handleFetchError('site-settings', err as Error);
    return null;
  }
}

/**
 * Fetch dynamic SEO redirects from Payload CMS
 */
export async function fetchPayloadRedirects(siteId?: string | number): Promise<PayloadRedirect[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/redirects?where[active][equals]=true&depth=0&limit=500`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    const docs: any[] = data.docs || [];
    if (!siteId) return docs;
    // Redirect global (site kosong) tetap dipakai; redirect site lain diabaikan.
    return docs.filter((r) => {
      if (!r.site) return true;
      const id = typeof r.site === 'object' ? r.site.id : r.site;
      return String(id) === String(siteId);
    });
  } catch (err) {
    handleFetchError('redirects', err as Error);
    return [];
  }
}

export interface PayloadBlockTemplate {
  id: string;
  name: string;
  slug: string;
  category?: 'promo' | 'galeri' | 'edukasi' | 'review' | 'umum';
  description?: string;
  layout: any[];
}

/**
 * Fetch active ads landing pages from Payload CMS
 */
export async function fetchPayloadLandingPages(siteId?: string | number): Promise<PayloadLandingPage[]> {
  const siteSlug = String(
    (typeof import.meta !== 'undefined' && import.meta.env?.SITE_SLUG) ||
      process.env.SITE_SLUG ||
      'main'
  ).trim();
  try {
    let res = await fetch(`${PAYLOAD_URL}/api/landing-pages?where[active][equals]=true&where[_status][equals]=published&depth=3&limit=100${siteQuery(siteId)}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    // Masa transisi: jika CMS belum menjalankan migration Phase 2, query site mengembalikan 400.
    if (res.status === 400 && siteId && siteSlug === 'main') {
      res = await fetch(`${PAYLOAD_URL}/api/landing-pages?where[active][equals]=true&where[_status][equals]=published&depth=3&limit=100`, {
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
    }
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('landing-pages', err as Error);
    return [];
  }
}

/**
 * Fetch published custom pages from Payload CMS
 */
export async function fetchPayloadPages(siteId?: string | number): Promise<PayloadPage[]> {
  try {
    const siteFilter = siteId ? `&where[site][equals]=${encodeURIComponent(String(siteId))}` : '';
    const res = await fetch(`${PAYLOAD_URL}/api/pages?where[_status][equals]=published&depth=3&limit=100${siteFilter}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('pages', err as Error);
    return [];
  }
}

/**
 * Slug khusus untuk halaman beranda yang disusun lewat Page Builder.
 * Halaman ini tetap tampil di `/`, bukan di `/home`.
 */
export const HOMEPAGE_SLUG = 'home';

/**
 * Fetch halaman beranda yang disusun lewat Page Builder.
 * Mengembalikan null jika belum ada, sehingga frontend memakai desain statis lama.
 */
export async function fetchHomepagePage(siteId?: string | number): Promise<PayloadPage | null> {
  try {
    const siteFilter = siteId ? `&where[site][equals]=${encodeURIComponent(String(siteId))}` : '';
    const res = await fetch(
      `${PAYLOAD_URL}/api/pages?where[slug][equals]=${HOMEPAGE_SLUG}&where[_status][equals]=published&depth=3&limit=1${siteFilter}`,
      {
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs?.[0] || null;
  } catch (err) {
    handleFetchError('homepage', err as Error);
    return null;
  }
}

/**
 * Fetch block templates from Payload CMS
 */
export async function fetchPayloadBlockTemplates(): Promise<PayloadBlockTemplate[]> {
  try {
    const res = await fetch(`${PAYLOAD_URL}/api/block-templates?depth=2&limit=100`, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.statusText}`);
    const data = await res.json();
    return data.docs || [];
  } catch (err) {
    handleFetchError('block-templates', err as Error);
    return [];
  }
}
