import type { Endpoint } from 'payload'
import { resolveAuthenticatedUser } from './operations'
import { resolveSiteDeploy } from '../utilities/siteDeploy'
import { buildLiveViewPath, isLiveViewCollection } from '../utilities/liveView'

const DEFAULT_LIVE_BASE_URL = 'https://kalababyspa.com'

/**
 * Tombol "View": arahkan ke URL artikel/halaman yang benar-benar tayang
 * (versi published di domain situs), bukan ke route preview draft.
 */
export const viewEndpoints: Endpoint[] = [
  {
    path: '/view-redirect',
    method: 'get',
    handler: async (req) => {
      const user = await resolveAuthenticatedUser(req)
      if (!user) {
        return new Response('Unauthorized: Sesi login CMS diperlukan.', {
          status: 401,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }

      const url = new URL(req.url || '/api/view-redirect', 'http://localhost:3000')
      const collection = url.searchParams.get('collection')
      const id = url.searchParams.get('id')

      if (!collection || !id) {
        return new Response('Bad Request: Parameter collection dan id wajib disertakan.', {
          status: 400,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }

      if (!isLiveViewCollection(collection)) {
        return new Response('Bad Request: Koleksi tidak didukung untuk tautan View.', {
          status: 400,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }

      let doc: any
      try {
        // draft: false -> hanya versi yang sudah diterbitkan yang diambil.
        doc = await (req.payload.findByID as any)({
          collection,
          id,
          draft: false,
          depth: 0,
          overrideAccess: true,
        })
      } catch {
        return new Response('Dokumen tidak ditemukan atau belum diterbitkan.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }

      if (!doc || doc._status !== 'published') {
        return new Response('Dokumen belum diterbitkan. Gunakan Preview untuk melihat draf.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }

      const path = buildLiveViewPath(collection, doc)
      if (!path) {
        return new Response('Slug dokumen belum diisi.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      }

      const { baseUrl } = await resolveSiteDeploy(req, (doc as any).site)
      const base = (baseUrl || DEFAULT_LIVE_BASE_URL).replace(/\/+$/, '')
      return Response.redirect(`${base}${path}`, 302)
    },
  },
]
