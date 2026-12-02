/**
 * MULTI-SITE-002: konfigurasi situs saat build.
 *
 * Sumber kebenaran: koleksi `Sites` di CMS.
 * - `SITE_SLUG` memilih situs yang dibangun (default: main).
 * - Domain primer dipakai untuk canonical, sitemap, OG, dan robots.
 * - Tidak ada fallback antar situs. Fallback hanya untuk `main` saat CMS
 *   belum punya koleksi Sites (masa transisi Phase 1 -> Phase 2).
 */
import { PAYLOAD_URL, mediaUrl } from './payload';
import { siteConfig } from '../config/site';

export const SITE_SLUG = String(
  (typeof import.meta !== 'undefined' && import.meta.env?.SITE_SLUG) ||
    process.env.SITE_SLUG ||
    'main'
).trim();

export interface SiteTracking {
  mode: 'builtin' | 'external-tracker' | 'none';
  externalTrackerUrl: string;
  tenantHint?: string;
  ctaBaseUrl: string;
  ctaDivisi: string;
  metaPixelId: string;
  metaPixelOwner: 'builtin' | 'external-tracker';
  gtmId: string;
  ga4Id: string;
  gadsConversionId?: string;
  tiktokPixelId?: string;
  clarityId: string;
  consentMode: 'after-consent' | 'always';
}

export interface SiteSeo {
  titleSuffix: string;
  defaultDescription: string;
  robots: 'index' | 'noindex';
  sitemapEnabled: boolean;
}

export interface SiteConfig {
  id: string | number | null;
  name: string;
  slug: string;
  status: string;
  domains: Array<{ host: string; isPrimary?: boolean }>;
  primaryHost: string;
  baseUrl: string;
  tracking: SiteTracking;
  whatsapp: { number: string; formatted: string; greeting?: string };
  seo: SiteSeo;
  brand: { logoUrl?: string; primaryColor?: string; accentColor?: string };
}

const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
const allowFallback =
  isDev ||
  (typeof import.meta !== 'undefined' && import.meta.env?.ALLOW_FALLBACK === 'true') ||
  process.env.ALLOW_FALLBACK === 'true';

function mainFallback(): SiteConfig {
  return {
    id: null,
    name: siteConfig.name,
    slug: 'main',
    status: 'active',
    domains: [{ host: 'kalababyspa.com', isPrimary: true }],
    primaryHost: 'kalababyspa.com',
    baseUrl: 'https://kalababyspa.com',
    tracking: {
      mode: 'builtin',
      externalTrackerUrl: 'https://app.kalababyspa.online/assets/external-tracker.js',
      ctaBaseUrl: 'https://app.kalababyspa.online/cta',
      ctaDivisi: 'iklan-utama',
      metaPixelId: siteConfig.analytics.metaPixelId || '',
      metaPixelOwner: 'builtin',
      gtmId: siteConfig.analytics.gtmId || '',
      ga4Id: siteConfig.analytics.ga4MeasurementId || '',
      gadsConversionId: siteConfig.analytics.gadsConversionId || '',
      tiktokPixelId: siteConfig.analytics.tiktokPixelId || '',
      clarityId: siteConfig.analytics.clarityProjectId || '',
      consentMode: 'after-consent',
    },
    whatsapp: {
      number: siteConfig.whatsappNumber,
      formatted: siteConfig.whatsappNumberFormatted,
      greeting: 'Halo Bu Bidan, saya mau reservasi homecare',
    },
    seo: {
      titleSuffix: siteConfig.name,
      defaultDescription: siteConfig.description,
      robots: 'index',
      sitemapEnabled: true,
    },
    brand: {},
  };
}

function normalizeSite(doc: any): SiteConfig {
  const domains = Array.isArray(doc?.domains)
    ? doc.domains.filter((d: any) => d && typeof d.host === 'string')
    : [];
  const primary = domains.find((d: any) => d.isPrimary) || domains[0];
  const primaryHost = String(primary?.host || '').trim();
  const baseUrl = primaryHost ? `https://${primaryHost}` : '';

  const t = doc?.tracking || {};
  const seo = doc?.seo || {};
  const wa = doc?.whatsapp || {};

  return {
    id: doc?.id ?? null,
    name: doc?.name || siteConfig.name,
    slug: doc?.slug || SITE_SLUG,
    status: doc?.status || 'active',
    domains,
    primaryHost,
    baseUrl: baseUrl || `https://${primaryHost || 'kalababyspa.com'}`,
    tracking: {
      mode: t.mode || 'builtin',
      externalTrackerUrl:
        t.externalTrackerUrl || 'https://app.kalababyspa.online/assets/external-tracker.js',
      tenantHint: t.tenantHint || undefined,
      ctaBaseUrl: t.ctaBaseUrl || 'https://app.kalababyspa.online/cta',
      ctaDivisi: t.ctaDivisi || 'iklan-utama',
      metaPixelId: t.metaPixelId || '',
      metaPixelOwner: t.metaPixelOwner || 'builtin',
      gtmId: t.gtmId || '',
      ga4Id: t.ga4Id || '',
      gadsConversionId: t.gadsConversionId || '',
      tiktokPixelId: t.tiktokPixelId || '',
      clarityId: t.clarityId || '',
      consentMode: t.consentMode || 'after-consent',
    },
    whatsapp: {
      number: wa.number || (SITE_SLUG === 'main' ? siteConfig.whatsappNumber : ''),
      formatted: wa.formatted || (SITE_SLUG === 'main' ? siteConfig.whatsappNumberFormatted : ''),
      greeting: wa.greeting || undefined,
    },
    seo: {
      titleSuffix: seo.titleSuffix || doc?.name || siteConfig.name,
      defaultDescription: seo.defaultDescription || siteConfig.description,
      robots: seo.robots === 'noindex' ? 'noindex' : 'index',
      sitemapEnabled: seo.sitemapEnabled !== false,
    },
    brand: {
      logoUrl: doc?.brand?.logoUrl ? mediaUrl(doc.brand.logoUrl) : undefined,
      primaryColor: doc?.brand?.primaryColor || undefined,
      accentColor: doc?.brand?.accentColor || undefined,
    },
  };
}

async function loadSiteConfig(): Promise<SiteConfig> {
  const url = `${PAYLOAD_URL}/api/sites?where[slug][equals]=${encodeURIComponent(
    SITE_SLUG
  )}&depth=0&limit=1`;

  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`Payload error: ${res.status} ${res.statusText}`);
    const data = await res.json();
    const doc = data?.docs?.[0];
    if (!doc) {
      // Koleksi Sites belum ada isinya (migration belum jalan).
      if (SITE_SLUG === 'main') {
        console.warn('[SiteConfig] Site "main" belum ada di CMS. Menggunakan fallback main.');
        return mainFallback();
      }
      throw new Error(`Site "${SITE_SLUG}" tidak ditemukan di CMS.`);
    }
    if (SITE_SLUG !== 'main' && doc.status !== 'active') {
      throw new Error(
        `Site "${SITE_SLUG}" berstatus "${doc.status}". Aktifkan dulu di CMS sebelum build.`
      );
    }
    return normalizeSite(doc);
  } catch (err) {
    if (SITE_SLUG === 'main' && allowFallback) {
      console.warn(`[SiteConfig] Gagal memuat site main: ${(err as Error).message}. Fallback dipakai.`);
      return mainFallback();
    }
    if (SITE_SLUG === 'main') {
      // Paritas dengan PayloadClient: build produksi gagal agar deployment lama tetap live.
      throw new Error(
        `[SiteConfig] FATAL: gagal memuat konfigurasi site "main" (${PAYLOAD_URL}): ${
          (err as Error).message
        }. Build dihentikan.`
      );
    }
    throw err;
  }
}

let sitePromise: Promise<SiteConfig> | null = null;

export function getSiteConfig(): Promise<SiteConfig> {
  if (!sitePromise) sitePromise = loadSiteConfig();
  return sitePromise;
}

export function getAnalyticsFromSite(site: SiteConfig) {
  return {
    gtmId: site.tracking.gtmId,
    metaPixelId: site.tracking.metaPixelId,
    ga4MeasurementId: site.tracking.ga4Id,
    gadsConversionId: site.tracking.gadsConversionId || '',
    tiktokPixelId: site.tracking.tiktokPixelId || '',
    clarityProjectId: site.tracking.clarityId,
  };
}
