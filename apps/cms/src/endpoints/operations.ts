import type { Endpoint } from 'payload'
import { getUserRole } from '../access/roles'
import { getActiveSiteId } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'

export async function resolveAuthenticatedUser(req: any) {
  let user = req.user
  if (!user && req.payload?.auth) {
    try {
      const authRes = await req.payload.auth({ headers: req.headers })
      user = authRes?.user || null
    } catch {}
  }
  return user
}

export const operationsEndpoints: Endpoint[] = [
  /**
   * T3.3: Retry / pemicu ulang deploy Cloudflare Pages secara langsung.
   */
  {
    path: '/deploy-retry',
    method: 'post',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }
      const role = getUserRole(user)
      if (role !== 'superadmin' && role !== 'operator') {
        return Response.json(
          { error: 'Forbidden: Hanya superadmin atau operator yang dapat me-retry deploy.' },
          { status: 403 },
        )
      }

      let body: any = {}
      try {
        if (typeof req.json === 'function') body = await req.json()
      } catch {}

      const siteId = body?.siteId || getActiveSiteId(req)
      const deployTarget = await resolveSiteDeploy(req, siteId || undefined)
      triggerCloudflareDeploy(
        {
          resource: 'Deployments',
          action: 'publish',
          immediate: true,
          ...deployTarget,
        },
        req.payload,
      )

      return Response.json({
        ok: true,
        site: deployTarget.site || 'main',
        message: 'Deploy ulang dijadwalkan segera.',
      })
    },
  },
  /**
   * T3.4: Rollback 1 klik ke versi published sebelumnya + pemicu deploy langsung.
   */
  {
    path: '/rollback-version',
    method: 'post',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }
      // Akun mesin (automation) tidak boleh memicu rollback/deploy.
      // Guard Articles tetap menolak restore versi published, tetapi endpoint ini
      // juga memicu deploy Cloudflare — batasi ke manusia.
      const role = getUserRole(user)
      if (role !== 'superadmin' && role !== 'operator') {
        return Response.json(
          { error: 'Forbidden: Hanya superadmin atau operator yang dapat melakukan rollback.' },
          { status: 403 },
        )
      }

      let body: any = {}
      try {
        if (typeof req.json === 'function') body = await req.json()
      } catch {}

      const { collection, id, versionId } = body || {}
      if (!id || (collection !== 'pages' && collection !== 'articles')) {
        return Response.json(
          { error: 'Bad Request: collection (pages/articles) dan id wajib disertakan.' },
          { status: 400 },
        )
      }

      try {
        let targetVersionId = versionId
        if (!targetVersionId) {
          const versionsRes = await req.payload.findVersions({
            collection,
            where: { parent: { equals: id } },
            sort: '-updatedAt',
            limit: 10,
            depth: 0,
            req,
          })
          // Ambil versi published sebelumnya (skip versi paling baru [0] jika sudah published)
          const docs = versionsRes.docs || []
          const previousPublished = docs.slice(1).find((v: any) => v?.version?._status === 'published')
          const fallbackPrev = docs[1]
          targetVersionId = (previousPublished || fallbackPrev)?.id
        }

        if (!targetVersionId) {
          return Response.json(
            { error: 'Tidak ada versi sebelumnya untuk di-rollback.' },
            { status: 404 },
          )
        }

        const restored = await req.payload.restoreVersion({
          collection,
          id: targetVersionId,
          req,
        })

        const deployTarget = await resolveSiteDeploy(req, (restored as any)?.site)
        triggerCloudflareDeploy(
          {
            resource: collection === 'articles' ? 'Articles' : 'Pages',
            action: 'publish',
            slug: (restored as any)?.slug,
            immediate: true,
            ...deployTarget,
          },
          req.payload,
        )

        return Response.json({
          ok: true,
          restoredVersionId: targetVersionId,
          message: 'Versi sebelumnya dipulihkan dan deploy ulang dimulai.',
        })
      } catch (err: any) {
        return Response.json(
          { error: err?.message || 'Gagal memulihkan versi.' },
          { status: err?.status || 500 },
        )
      }
    },
  },
]
