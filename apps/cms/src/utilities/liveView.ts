export const LIVE_VIEW_COLLECTIONS = [
  'articles',
  'pages',
  'landing-pages',
  'services',
  'service-areas',
] as const

export type LiveViewCollection = (typeof LIVE_VIEW_COLLECTIONS)[number]

export function isLiveViewCollection(value: string | null | undefined): value is LiveViewCollection {
  return Boolean(value && (LIVE_VIEW_COLLECTIONS as readonly string[]).includes(value))
}

/**
 * Path publik (live) untuk dokumen yang sudah diterbitkan.
 * Berbeda dengan preview (`/preview/...` / `/editor-view/...`), path ini
 * adalah URL yang dibuka pengunjung website.
 */
export function buildLiveViewPath(collection: LiveViewCollection, doc: any): string | null {
  const rawSlug = typeof doc?.slug === 'string' ? doc.slug.trim().replace(/^\/+|\/+$/g, '') : ''
  if (!rawSlug) return null
  const slug = encodeURIComponent(rawSlug)

  if (collection === 'articles') {
    return `/blog/${slug}/`
  }
  if (collection === 'landing-pages' || (collection === 'pages' && doc?.pageType === 'landing')) {
    return `/sales/${slug}/`
  }
  if (collection === 'pages') {
    return `/${slug}/`
  }
  if (collection === 'services') {
    return `/layanan/${slug}/`
  }
  if (collection === 'service-areas') {
    return `/area/${slug}/`
  }
  return null
}
