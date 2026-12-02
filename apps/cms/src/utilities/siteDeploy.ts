/**
 * MULTI-SITE-003: resolusi target deploy dari relasi `site`.
 * Dipakai oleh hook afterChange/afterDelete koleksi konten.
 */
export async function resolveSiteDeploy(req: any, siteRef: any) {
  const siteId = siteRef && typeof siteRef === 'object' ? siteRef.id : siteRef
  if (!siteId) return { site: 'main' as const }

  try {
    const site = await req.payload.findByID({
      collection: 'sites',
      id: siteId,
      depth: 0,
      overrideAccess: true,
    })
    if (!site) return { site: 'main' as const, siteId }
    const domains = Array.isArray((site as any).domains) ? (site as any).domains : []
    const primary = domains.find((d: any) => d.isPrimary) || domains[0]
    return {
      site: (site as any).slug || 'main',
      siteId,
      hookUrl: (site as any).deploy?.hookUrl || undefined,
      baseUrl: primary?.host ? `https://${primary.host}` : undefined,
      projectName: (site as any).deploy?.projectName || undefined,
    }
  } catch {
    return { site: 'main' as const, siteId }
  }
}
