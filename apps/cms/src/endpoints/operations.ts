import type { Endpoint } from 'payload'
import { getUserRole } from '../access/roles'
import { getActiveSiteId } from '../utilities/activeSite'
import { resolveSiteDeploy } from '../utilities/siteDeploy'
import { triggerCloudflareDeploy } from '../utilities/triggerDeployHook'
import { validateRollbackRequest } from '../lib/rollbackRequest'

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

type RollbackCollection = 'pages' | 'articles'

function isRollbackCollection(value: unknown): value is RollbackCollection {
  return value === 'pages' || value === 'articles'
}

export function resolveRollbackTarget(docs: any[]): any | null {
  // Ambil versi published sebelumnya (skip versi paling baru [0] jika sudah published)
  const previousPublished = docs.slice(1).find((v: any) => v?.version?._status === 'published')
  const fallbackPrev = docs[1]
  return previousPublished || fallbackPrev || null
}

function buildRollbackSummary(versionDoc: any) {
  const version = versionDoc?.version || {}
  return {
    id: versionDoc?.id ?? null,
    title: typeof version?.title === 'string' ? version.title : null,
    slug: typeof version?.slug === 'string' ? version.slug : null,
    status: typeof version?._status === 'string' ? version._status : null,
    createdAt: versionDoc?.createdAt ?? version?.createdAt ?? null,
    updatedAt: versionDoc?.updatedAt ?? version?.updatedAt ?? null,
    wasPublished: version?._status === 'published',
  }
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

      const { collection, id } = body || {}
      if (!id || !isRollbackCollection(collection)) {
        return Response.json(
          { error: 'Bad Request: collection (pages/articles) dan id wajib disertakan.' },
          { status: 400 },
        )
      }

      try {
        const request = validateRollbackRequest(body)

        if (request.mode === 'preview') {
          const versionsRes = await req.payload.findVersions({
            collection,
            where: { parent: { equals: id } },
            sort: '-updatedAt',
            limit: 10,
            depth: 0,
            req,
          })
          const target = resolveRollbackTarget(versionsRes.docs || [])
          if (!target?.id) {
            return Response.json(
              { error: 'Tidak ada versi sebelumnya untuk di-rollback.' },
              { status: 404 },
            )
          }
          return Response.json({
            ok: true,
            preview: true,
            versionId: target.id,
            summary: buildRollbackSummary(target),
          })
        }

        if (request.mode === 'invalid') {
          return Response.json({ error: request.reason }, { status: 400 })
        }

        // Eksekusi: verifikasi versi milik collection+id.
        const verifyRes = await req.payload.findVersions({
          collection,
          where: {
            and: [
              { id: { equals: request.versionId } },
              { parent: { equals: id } },
            ],
          },
          limit: 1,
          depth: 0,
          req,
        })
        const targetVersion = verifyRes?.docs?.[0]
        if (!targetVersion) {
          return Response.json(
            { error: 'Versi rollback tidak ditemukan untuk dokumen ini.' },
            { status: 404 },
          )
        }

        const restored = await req.payload.restoreVersion({
          collection,
          id: String(request.versionId),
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
          restoredVersionId: request.versionId,
          summary: buildRollbackSummary(targetVersion),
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
