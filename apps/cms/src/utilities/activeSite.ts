import { APIError, type Access, type AccessArgs, type Where } from 'payload'

/**
 * MULTI-SITE-004: konteks situs aktif untuk admin.
 *
 * Pilihan situs disimpan di cookie first-party (`kala_active_site_id`) oleh
 * komponen SiteSwitcher. Server membaca cookie yang sama untuk:
 * - `admin.baseFilter` pada koleksi yang punya relasi `site`
 * - default `site` saat membuat dokumen baru
 * - pengamanan direct URL & relasi agar dokumen situs lain tidak bocor/teredit saat situs aktif dipilih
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

export function buildSiteConstraint(id: string, includeGlobal = false): Where {
  if (includeGlobal) {
    return {
      or: [{ site: { equals: id } }, { site: { exists: false } }],
    }
  }
  return { site: { equals: id } }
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
    return buildSiteConstraint(id, Boolean(options.includeGlobal))
  }
}

function combineAccessConstraint(base: boolean | Where, siteWhere: Where): boolean | Where {
  if (!base) return false
  if (base === true) return siteWhere
  return { and: [base, siteWhere] }
}

/**
 * SITE-CONTEXT-005 (Phase 5): batasi akses baca admin (`req.user` + cookie situs aktif)
 * agar direct URL dan dropdown relasi tidak membuka dokumen situs lain.
 * Request publik (`!req.user`) atau tanpa cookie (API bot, "Semua situs") tidak terpengaruh.
 */
export function scopedReadAccess(
  baseRead: Access,
  options: { includeGlobal?: boolean } = {}
): Access {
  return async (args: AccessArgs) => {
    const baseResult = await baseRead(args)
    if (!baseResult) return false

    const req = args.req
    if (!req?.user) return baseResult

    const activeSiteId = getActiveSiteId(req)
    if (!activeSiteId) return baseResult

    return combineAccessConstraint(
      baseResult as boolean | Where,
      buildSiteConstraint(activeSiteId, Boolean(options.includeGlobal))
    )
  }
}

/**
 * SITE-CONTEXT-005 (Phase 5): batasi update/delete dokumen saat cookie situs aktif dipilih.
 * Menolak edit/hapus dokumen situs lain (403) dan menolak pemindahan dokumen lintas site
 * selama filter situs aktif sedang aktif.
 */
export function scopedMutationAccess(
  baseAccess: Access,
  options: { includeGlobal?: boolean } = {}
): Access {
  return async (args: AccessArgs) => {
    const baseResult = await baseAccess(args)
    if (!baseResult) return false

    const req = args.req
    if (!req?.user) return baseResult

    const activeSiteId = getActiveSiteId(req)
    if (!activeSiteId) return baseResult

    if (args.data && typeof args.data === 'object' && 'site' in args.data && args.data.site) {
      const targetSite =
        typeof args.data.site === 'object' ? (args.data.site as any).id : args.data.site
      if (targetSite && String(targetSite) !== String(activeSiteId)) {
        throw new APIError(
          'Akses ditolak: dokumen tidak dapat dipindahkan ke situs lain saat filter situs aktif dipilih. Pilih "Semua situs" terlebih dahulu.',
          403
        )
      }
    }

    return combineAccessConstraint(
      baseResult as boolean | Where,
      buildSiteConstraint(activeSiteId, Boolean(options.includeGlobal))
    )
  }
}
