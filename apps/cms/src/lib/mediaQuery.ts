export type BuildMediaQueryArgs = {
  query?: string
  folder?: string
  page?: number
  limit?: number
}

export function buildMediaQuery({ query, folder, page = 1, limit = 30 }: BuildMediaQueryArgs): string {
  const params = new URLSearchParams()
  const q = (query || '').trim()
  const f = (folder || '').trim()
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 30

  params.set('sort', '-createdAt')
  params.set('limit', String(safeLimit))
  params.set('page', String(safePage))

  if (q) {
    params.set('where[and][0][or][0][alt][contains]', q)
    params.set('where[and][0][or][1][filename][contains]', q)
    params.set('where[and][0][or][2][tags][contains]', q)
    if (f) {
      params.set('where[and][1][folder][equals]', f)
    }
  } else if (f) {
    params.set('where[folder][equals]', f)
  }

  return params.toString()
}
