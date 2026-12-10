/**
 * T2.5: Auto-redirect 301 saat slug dokumen berubah.
 * Mencegah 404 ketika URL halaman atau artikel diubah setelah tayang.
 */
export async function createSlugChangeRedirect(params: {
  payload: any
  site?: any
  oldPath: string
  newPath: string
  notes?: string
}) {
  const { payload, site, oldPath, newPath, notes } = params
  if (!payload || !oldPath || !newPath || oldPath === newPath) return
  if (!oldPath.startsWith('/') || !newPath.startsWith('/')) return

  const siteId = site && typeof site === 'object' ? site.id : site

  try {
    const existing = await payload.find({
      collection: 'redirects',
      where: siteId
        ? { and: [{ from: { equals: oldPath } }, { site: { equals: siteId } }] }
        : { from: { equals: oldPath } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })

    if (existing.docs.length > 0) {
      await payload.update({
        collection: 'redirects',
        id: existing.docs[0].id,
        data: {
          to: newPath,
          type: '301',
          active: true,
          ...(notes ? { notes } : {}),
        },
        overrideAccess: true,
      })
      return
    }

    await payload.create({
      collection: 'redirects',
      data: {
        ...(siteId ? { site: siteId } : {}),
        from: oldPath,
        to: newPath,
        type: '301',
        active: true,
        notes: notes || 'Auto-redirect saat slug berubah',
      },
      overrideAccess: true,
    })
  } catch (err) {
    console.warn(`[autoRedirect] Gagal membuat redirect ${oldPath} -> ${newPath}:`, err)
  }
}
