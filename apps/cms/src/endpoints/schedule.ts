import type { Endpoint } from 'payload'
import { getUserRole, type UserRole } from '../access/roles'
import { getActiveSiteId } from '../utilities/activeSite'
import {
  cancelPendingScheduledEvents,
  getPendingScheduledEvents,
  parseScheduleCancelId,
} from '../utilities/scheduledPublish'
import { articleSeoAdapter, pageSeoAdapter, calculateSeoScore } from '../lib/seo-engine'
import { hasSeoAttention } from '../lib/seo-engine/attention'
import { resolveAuthenticatedUser } from './operations'

// Role mengikuti access aktual: canManageArticles (articles.ts access.update/create)
// dan canManagePagesAndLPs (pages.ts access.update/create) di access/roles.ts.
const ARTICLE_ROLES: UserRole[] = ['superadmin', 'author', 'seo', 'operator', 'automation']
const PAGE_ROLES: UserRole[] = ['superadmin', 'operator', 'marketing', 'seo']
const LIST_STATUSES = ['all', 'draft', 'published', 'scheduled', 'unpublished'] as const

type ListStatus = (typeof LIST_STATUSES)[number]

function rolesForCollection(collection: string): UserRole[] | null {
  if (collection === 'articles') return ARTICLE_ROLES
  if (collection === 'pages') return PAGE_ROLES
  return null
}

async function parseJsonBody(req: any): Promise<any> {
  let body: any = {}
  try {
    if (typeof req.json === 'function') body = await req.json()
  } catch {}
  return body || {}
}

export const scheduleEndpoints: Endpoint[] = [
  {
    path: '/schedule-status',
    method: 'get',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }

      const url = new URL(req.url || 'http://localhost', 'http://localhost')
      const collection = url.searchParams.get('collection') || ''
      const roles = rolesForCollection(collection)
      if (!roles) {
        return Response.json(
          { error: 'Bad Request: collection (articles/pages) wajib disertakan.' },
          { status: 400 },
        )
      }

      const role = getUserRole(user)
      if (!role || !roles.includes(role)) {
        return Response.json(
          { error: 'Forbidden: Role Anda tidak berhak melihat jadwal koleksi ini.' },
          { status: 403 },
        )
      }

      const idsParam = (url.searchParams.get('ids') || '').trim()
      const docIds = idsParam
        ? idsParam
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : undefined

      try {
        const activeSiteId = getActiveSiteId(req)
        if (activeSiteId) {
          // M2/SITE-CONTEXT-005: batasi ke dokumen situs aktif saja.
          const siteAnd: any[] = [{ site: { equals: activeSiteId } }]
          if (docIds?.length) siteAnd.push({ id: { in: docIds } })
          const docsRes: any = await req.payload.find({
            collection: collection as 'articles' | 'pages',
            where: { and: siteAnd },
            draft: true,
            depth: 0,
            overrideAccess: true,
            pagination: false,
          })
          const siteDocIds: string[] = (Array.isArray(docsRes?.docs) ? docsRes.docs : []).map(
            (d: any) => String(d.id),
          )
          if (siteDocIds.length === 0) {
            return Response.json({ events: [] })
          }
          const events = await getPendingScheduledEvents(req.payload, {
            collection: collection as 'articles' | 'pages',
            docIds: siteDocIds,
          })
          return Response.json({ events })
        }

        const events = await getPendingScheduledEvents(req.payload, {
          collection: collection as 'articles' | 'pages',
          ...(docIds?.length ? { docIds } : {}),
        })
        return Response.json({ events })
      } catch (err: any) {
        return Response.json(
          { error: err?.message || 'Gagal mengambil status jadwal.' },
          { status: err?.status || 500 },
        )
      }
    },
  },
  {
    path: '/schedule-cancel',
    method: 'post',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }

      const body = await parseJsonBody(req)
      const collection = body?.collection
      const roles = typeof collection === 'string' ? rolesForCollection(collection) : null
      const id = parseScheduleCancelId(body?.id)
      if (!roles || !id) {
        return Response.json(
          { error: 'Bad Request: collection (articles/pages) dan id wajib disertakan dan valid.' },
          { status: 400 },
        )
      }

      const role = getUserRole(user)
      if (!role || !roles.includes(role)) {
        return Response.json(
          { error: 'Forbidden: Role Anda tidak berhak membatalkan jadwal koleksi ini.' },
          { status: 403 },
        )
      }

      try {
        const activeSiteId = getActiveSiteId(req)
        if (activeSiteId) {
          // M2/SITE-CONTEXT-005: verifikasi dokumen target termasuk situs aktif
          // sebelum menghapus job apa pun (cancel memakai overrideAccess).
          const docRes: any = await req.payload.find({
            collection: collection as 'articles' | 'pages',
            where: { id: { equals: id } },
            draft: true,
            depth: 0,
            overrideAccess: true,
            limit: 1,
          })
          const targetDoc: any = Array.isArray(docRes?.docs) ? docRes.docs[0] : null
          if (!targetDoc) {
            return Response.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
          }
          const targetSiteId =
            targetDoc.site && typeof targetDoc.site === 'object' ? targetDoc.site.id : targetDoc.site
          if (!targetSiteId || String(targetSiteId) !== String(activeSiteId)) {
            return Response.json(
              { error: 'Forbidden: Dokumen ini tidak termasuk situs aktif.' },
              { status: 403 },
            )
          }
        }

        const deleted = await cancelPendingScheduledEvents(req.payload, {
          collection: collection as 'articles' | 'pages',
          docId: id,
        })
        return Response.json({ ok: true, deleted })
      } catch (err: any) {
        return Response.json(
          { error: err?.message || 'Gagal membatalkan jadwal.' },
          { status: err?.status || 500 },
        )
      }
    },
  },
  {
    path: '/articles-admin-list',
    method: 'get',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }

      const role = getUserRole(user)
      if (!role || !ARTICLE_ROLES.includes(role)) {
        return Response.json(
          { error: 'Forbidden: Role Anda tidak berhak melihat daftar artikel ini.' },
          { status: 403 },
        )
      }

      const url = new URL(req.url || 'http://localhost', 'http://localhost')
      const status = url.searchParams.get('status') || 'all'
      if (!(LIST_STATUSES as readonly string[]).includes(status)) {
        return Response.json(
          { error: 'Bad Request: status harus all, draft, published, scheduled, atau unpublished.' },
          { status: 400 },
        )
      }
      const trashParam = (url.searchParams.get('trash') || '').trim().toLowerCase()
      if (trashParam && trashParam !== 'true' && trashParam !== 'false') {
        return Response.json(
          { error: 'Bad Request: trash harus true atau false.' },
          { status: 400 },
        )
      }
      const trashOnly = trashParam === 'true'
      const seoAttentionParam = (url.searchParams.get('seoAttention') || '').trim().toLowerCase()
      if (seoAttentionParam && !['1', '0', 'true', 'false'].includes(seoAttentionParam)) {
        return Response.json(
          { error: 'Bad Request: seoAttention harus 1, 0, true, atau false.' },
          { status: 400 },
        )
      }
      const seoAttentionOnly = seoAttentionParam === '1' || seoAttentionParam === 'true'
      const q = (url.searchParams.get('q') || '').trim()
      const page = Math.max(1, Number(url.searchParams.get('page') || 1) || 1)
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25) || 25))
      const activeSiteId = getActiveSiteId(req)

      try {
        const draftAnd: any[] = []
        if (q) {
          // Multi-field OR (text-valid saja): title/slug/author/tags/category.
          draftAnd.push({
            or: [
              { title: { contains: q } },
              { slug: { contains: q } },
              { author: { contains: q } },
              { tags: { contains: q } },
              { category: { contains: q } },
            ],
          })
        }
        if (activeSiteId) draftAnd.push({ site: { equals: activeSiteId } })
        if (trashOnly) draftAnd.push({ deletedAt: { exists: true } })

        const draftRes: any = await req.payload.find({
          collection: 'articles',
          draft: true,
          ...(trashOnly ? { trash: true } : {}),
          sort: '-updatedAt',
          depth: 0,
          overrideAccess: true,
          pagination: false,
          ...(draftAnd.length ? { where: { and: draftAnd } } : {}),
        })
        const draftDocs: any[] = Array.isArray(draftRes?.docs) ? draftRes.docs : []
        const ids = draftDocs.map((d: any) => d.id)

        const publishedIds = new Set<string>()
        if (ids.length) {
          const pubRes: any = await req.payload.find({
            collection: 'articles',
            draft: false,
            ...(trashOnly ? { trash: true } : {}),
            // overrideAccess: true melewati filter akses baca, jadi status published
            // wajib difilter eksplisit. Tanpa ini dokumen draf ikut dianggap terbit.
            where: {
              and: [{ id: { in: ids } }, { _status: { equals: 'published' } }],
            },
            depth: 0,
            overrideAccess: true,
            pagination: false,
          })
          const pubDocs: any[] = Array.isArray(pubRes?.docs) ? pubRes.docs : []
          pubDocs.forEach((d: any) => {
            if (d?._status === 'published') publishedIds.add(String(d.id))
          })
        }

        const events = ids.length
          ? await getPendingScheduledEvents(req.payload, {
              collection: 'articles',
              docIds: ids,
            })
          : []
        const eventByDocId = new Map<string, (typeof events)[number]>()
        for (const ev of events) {
          const key = String(ev.docId)
          if (!eventByDocId.has(key)) eventByDocId.set(key, ev)
        }

        const rows = draftDocs.map((doc: any) => {
          const isPublished = publishedIds.has(String(doc.id))
          const ev = eventByDocId.get(String(doc.id)) || null
          const category: Exclude<ListStatus, 'all'> = ev
            ? 'scheduled'
            : isPublished
              ? 'published'
              : 'draft'
          return {
            ...doc,
            _publishedDisplay: isPublished,
            // Dokumen terbit yang versi terbarunya masih draf: tampilkan penanda
            // agar status "Terbit" tidak disalahartikan sebagai isi draf.
            _hasDraftChanges: isPublished && doc._status !== 'published',
            _schedule: ev,
            _listStatus: category,
          }
        })

        let filtered =
          status === 'all'
            ? rows
            : status === 'unpublished'
              ? rows.filter((r: any) => !r._publishedDisplay)
              : rows.filter((r: any) => r._listStatus === status)

        if (seoAttentionOnly) {
          filtered = filtered.filter((r: any) => {
            const stored = r?.seoAudit
            let score: number | null = null
            let issues: Array<{ severity?: string }> = []
            if (stored && typeof stored.score === 'number') {
              score = stored.score
              issues = Array.isArray(stored.issues) ? stored.issues : []
            } else {
              const result = calculateSeoScore(articleSeoAdapter(r))
              score = typeof result.score === 'number' ? result.score : null
              issues = Array.isArray(result.issues) ? result.issues : []
            }
            return hasSeoAttention({ score, issues })
          })
        }

        if (status === 'scheduled') {
          filtered.sort((a: any, b: any) => {
            const aTime = a._schedule?.waitUntil ? new Date(a._schedule.waitUntil).getTime() : 0
            const bTime = b._schedule?.waitUntil ? new Date(b._schedule.waitUntil).getTime() : 0
            return aTime - bTime
          })
        }

        const totalDocs = filtered.length
        const totalPages = Math.max(1, Math.ceil(totalDocs / limit))
        const start = (page - 1) * limit
        const pageRows = filtered.slice(start, start + limit)

        return Response.json({ docs: pageRows, totalDocs, totalPages, page })
      } catch (err: any) {
        return Response.json(
          { error: err?.message || 'Gagal memuat daftar artikel.' },
          { status: err?.status || 500 },
        )
      }
    },
  },
  {
    path: '/pages-admin-list',
    method: 'get',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }

      const role = getUserRole(user)
      if (!role || !PAGE_ROLES.includes(role)) {
        return Response.json(
          { error: 'Forbidden: Role Anda tidak berhak melihat daftar halaman ini.' },
          { status: 403 },
        )
      }

      const url = new URL(req.url || 'http://localhost', 'http://localhost')
      const status = url.searchParams.get('status') || 'all'
      if (!(LIST_STATUSES as readonly string[]).includes(status)) {
        return Response.json(
          { error: 'Bad Request: status harus all, draft, published, scheduled, atau unpublished.' },
          { status: 400 },
        )
      }
      const seoAttentionParam = (url.searchParams.get('seoAttention') || '').trim().toLowerCase()
      if (seoAttentionParam && !['1', '0', 'true', 'false'].includes(seoAttentionParam)) {
        return Response.json(
          { error: 'Bad Request: seoAttention harus 1, 0, true, atau false.' },
          { status: 400 },
        )
      }
      const seoAttentionOnly = seoAttentionParam === '1' || seoAttentionParam === 'true'
      const q = (url.searchParams.get('q') || '').trim()
      const page = Math.max(1, Number(url.searchParams.get('page') || 1) || 1)
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25) || 25))
      const activeSiteId = getActiveSiteId(req)

      try {
        const draftAnd: any[] = []
        if (q) {
          // Field teks valid Pages: title, slug, refCode, description.
          draftAnd.push({
            or: [
              { title: { contains: q } },
              { slug: { contains: q } },
              { refCode: { contains: q } },
              { description: { contains: q } },
            ],
          })
        }
        if (activeSiteId) draftAnd.push({ site: { equals: activeSiteId } })

        const draftRes: any = await req.payload.find({
          collection: 'pages',
          draft: true,
          sort: '-updatedAt',
          depth: 0,
          overrideAccess: true,
          pagination: false,
          ...(draftAnd.length ? { where: { and: draftAnd } } : {}),
        })
        const draftDocs: any[] = Array.isArray(draftRes?.docs) ? draftRes.docs : []
        const ids = draftDocs.map((d: any) => d.id)

        const publishedIds = new Set<string>()
        if (ids.length) {
          const pubRes: any = await req.payload.find({
            collection: 'pages',
            draft: false,
            // overrideAccess: true melewati filter akses baca, jadi status published
            // wajib difilter eksplisit. Tanpa ini dokumen draf ikut dianggap terbit.
            where: {
              and: [{ id: { in: ids } }, { _status: { equals: 'published' } }],
            },
            depth: 0,
            overrideAccess: true,
            pagination: false,
          })
          const pubDocs: any[] = Array.isArray(pubRes?.docs) ? pubRes.docs : []
          pubDocs.forEach((d: any) => {
            if (d?._status === 'published') publishedIds.add(String(d.id))
          })
        }

        const events = ids.length
          ? await getPendingScheduledEvents(req.payload, {
              collection: 'pages',
              docIds: ids,
            })
          : []
        const eventByDocId = new Map<string, (typeof events)[number]>()
        for (const ev of events) {
          const key = String(ev.docId)
          if (!eventByDocId.has(key)) eventByDocId.set(key, ev)
        }

        const rows = draftDocs.map((doc: any) => {
          const isPublished = publishedIds.has(String(doc.id))
          const ev = eventByDocId.get(String(doc.id)) || null
          const category: Exclude<ListStatus, 'all'> = ev
            ? 'scheduled'
            : isPublished
              ? 'published'
              : 'draft'
          return {
            ...doc,
            _publishedDisplay: isPublished,
            // Dokumen terbit yang versi terbarunya masih draf: tampilkan penanda
            // agar status "Terbit" tidak disalahartikan sebagai isi draf.
            _hasDraftChanges: isPublished && doc._status !== 'published',
            _schedule: ev,
            _listStatus: category,
          }
        })

        let filtered =
          status === 'all'
            ? rows
            : status === 'unpublished'
              ? rows.filter((r: any) => !r._publishedDisplay)
              : rows.filter((r: any) => r._listStatus === status)

        if (seoAttentionOnly) {
          filtered = filtered.filter((r: any) => {
            const stored = r?.seoAudit
            let score: number | null = null
            let issues: Array<{ severity?: string }> = []
            if (stored && typeof stored.score === 'number') {
              score = stored.score
              issues = Array.isArray(stored.issues) ? stored.issues : []
            } else {
              // Fallback: hitung dari adapter pages (BUKAN article adapter).
              const result = calculateSeoScore(pageSeoAdapter(r))
              score = typeof result.score === 'number' ? result.score : null
              issues = Array.isArray(result.issues) ? result.issues : []
            }
            return hasSeoAttention({ score, issues })
          })
        }

        if (status === 'scheduled') {
          filtered.sort((a: any, b: any) => {
            const aTime = a._schedule?.waitUntil ? new Date(a._schedule.waitUntil).getTime() : 0
            const bTime = b._schedule?.waitUntil ? new Date(b._schedule.waitUntil).getTime() : 0
            return aTime - bTime
          })
        }

        const totalDocs = filtered.length
        const totalPages = Math.max(1, Math.ceil(totalDocs / limit))
        const start = (page - 1) * limit
        const pageRows = filtered.slice(start, start + limit)

        return Response.json({ docs: pageRows, totalDocs, totalPages, page })
      } catch (err: any) {
        return Response.json(
          { error: err?.message || 'Gagal memuat daftar halaman.' },
          { status: err?.status || 500 },
        )
      }
    },
  },
]
