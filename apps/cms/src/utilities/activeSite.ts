/**
 * MULTI-SITE-004: konteks situs aktif untuk admin.
 *
 * Pilihan situs disimpan di cookie first-party (`kala_active_site_id`) oleh
 * komponen SiteSwitcher. Server membaca cookie yang sama untuk:
 * - `admin.baseFilter` pada koleksi yang punya relasi `site`
 * - default `site` saat membuat dokumen baru
 */
export const ACTIVE_SITE_COOKIE = 'kala_active_site_id'

export function getActiveSiteId(req: any): string | null {
  try {
    const cookieHeader =
      (req?.headers && typeof req.headers.get === 'function' && req.headers.get('cookie')) ||
      req?.headers?.cookie ||
      ''
    const match = String(cookieHeader).match(
      new RegExp(`(?:^|;\\s*)${ACTIVE_SITE_COOKIE}=([^;]+)`)
    )
    return match ? decodeURIComponent(match[1]) : null
  } catch {
    return null
  }
}

/**
 * Isi `data.site` dari cookie situs aktif, fallback ke site `main`.
 * Dipakai hook beforeValidate koleksi konten.
 */
export async function ensureSiteFromRequest(data: any, req: any) {
  if (!data || data.site) return data

  const active = getActiveSiteId(req)
  if (active) {
    data.site = active
    return data
  }

  try {
    const main = await req.payload.find({
      collection: 'sites',
      where: { slug: { equals: 'main' } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (main?.docs?.[0]) {
      data.site = main.docs[0].id
    }
  } catch {
    // Biarkan kosong; migration/backfill akan mengisi.
  }

  return data
}

/**
 * Base filter untuk list view.
 * `includeGlobal` dipakai koleksi yang boleh punya dokumen tanpa site
 * (media shared, redirect global).
 */
export function activeSiteFilter(
  options: { includeGlobal?: boolean } = {}
): (args: { req: any }) => any {
  return ({ req }: { req: any }) => {
    const id = getActiveSiteId(req)
    if (!id) return null
    if (options.includeGlobal) {
      return {
        or: [{ site: { equals: id } }, { site: { exists: false } }],
      }
    }
    return { site: { equals: id } }
  }
}
