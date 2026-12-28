import type { Payload } from 'payload'
import type { ScheduleCollection, ScheduledEvent } from '../lib/scheduleDisplay'

type ScheduledEventsArgs = {
  collection?: ScheduleCollection
  docIds?: Array<string | number>
}

async function queryScheduledEvents(
  payload: Payload,
  args: ScheduledEventsArgs,
  options: { upcomingOnly: boolean },
): Promise<ScheduledEvent[]> {
  // Kriteria pending mengikuti Payload sendiri
  // (node_modules/payload/dist/versions/deleteScheduledPublishJobs.js):
  // completedAt exists:false + processing equals:false + taskSlug schedulePublish,
  // tanpa filter waitUntil. Filter waitUntil hanya untuk tampilan "mendatang".
  const and: any[] = [
    { taskSlug: { equals: 'schedulePublish' } },
    { completedAt: { exists: false } },
    { processing: { equals: false } },
  ]
  if (options.upcomingOnly) {
    and.push({ waitUntil: { greater_than: new Date().toISOString() } })
  }
  if (args.collection) and.push({ 'input.doc.relationTo': { equals: args.collection } })
  if (args.docIds?.length) and.push({ 'input.doc.value': { in: args.docIds.map(String) } })

  const res: any = await (payload as any).find({
    collection: 'payload-jobs',
    where: { and },
    sort: 'waitUntil',
    pagination: false,
    depth: 0,
    overrideAccess: true,
  })

  return (res?.docs || [])
    .map((job: any) => ({
      jobId: job.id,
      collection: (job.input?.doc?.relationTo || args.collection) as ScheduleCollection,
      docId: String(job.input?.doc?.value ?? ''),
      type: job.input?.type === 'unpublish' ? 'unpublish' : 'publish',
      waitUntil: new Date(job.waitUntil).toISOString(),
      timezone: job.input?.timezone || undefined,
    }))
    .filter((e: ScheduledEvent) => Boolean(e.collection) && Boolean(e.docId))
}

export async function getUpcomingScheduledEvents(
  payload: Payload,
  args: { collection?: ScheduleCollection; docIds?: Array<string | number> } = {},
): Promise<ScheduledEvent[]> {
  return queryScheduledEvents(payload, args, { upcomingOnly: true })
}

export async function getPendingScheduledEvents(
  payload: Payload,
  args: { collection?: ScheduleCollection; docIds?: Array<string | number> } = {},
): Promise<ScheduledEvent[]> {
  return queryScheduledEvents(payload, args, { upcomingOnly: false })
}

export async function cancelPendingScheduledEvents(
  payload: Payload,
  args: { collection: ScheduleCollection; docId: string | number },
): Promise<number> {
  const events = await getPendingScheduledEvents(payload, {
    collection: args.collection,
    docIds: [args.docId],
  })
  let deleted = 0
  for (const ev of events) {
    await payload.delete({
      collection: 'payload-jobs',
      id: ev.jobId,
      overrideAccess: true,
      depth: 0,
    })
    deleted += 1
  }
  return deleted
}

export function parseScheduleCancelId(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) return null
    return String(value)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    if (!/^\d+$/.test(trimmed)) return null
    // reject leading-zero-only not required, but "0" already rejected by regex+value check
    if (!/^[1-9]\d*$/.test(trimmed)) return null
    return trimmed
  }
  return null
}

export type SchedulePreviewItem = {
  event: ScheduledEvent
  title: string
}

export async function getSchedulePreview(
  payload: Payload,
  args: { siteId?: string | number | null; limit?: number } = {},
): Promise<SchedulePreviewItem[]> {
  const limit = Math.max(1, Math.min(50, Number(args.limit || 5) || 5))
  const siteId = args.siteId ?? null
  const out: SchedulePreviewItem[] = []

  const and: any[] = [
    { taskSlug: { equals: 'schedulePublish' } },
    { completedAt: { exists: false } },
    { processing: { equals: false } },
  ]

  let page = 1
  const batchSize = 50
  // Batched pagination (bukan pagination:false universe). Berhenti saat limit tercapai / batch habis.
  while (out.length < limit) {
    const res: any = await (payload as any).find({
      collection: 'payload-jobs',
      where: { and },
      sort: 'waitUntil',
      page,
      limit: batchSize,
      depth: 0,
      overrideAccess: true,
    })

    const docs: any[] = Array.isArray(res?.docs) ? res.docs : []
    if (docs.length === 0) break

    const events: ScheduledEvent[] = docs
      .map((job: any) => ({
        jobId: job.id,
        collection: (job.input?.doc?.relationTo || '') as ScheduleCollection,
        docId: String(job.input?.doc?.value ?? ''),
        type: (job.input?.type === 'unpublish' ? 'unpublish' : 'publish') as ScheduledEvent['type'],
        waitUntil: new Date(job.waitUntil).toISOString(),
        timezone: job.input?.timezone || undefined,
      }))
      .filter((e: ScheduledEvent) => (e.collection === 'articles' || e.collection === 'pages') && Boolean(e.docId))

    const byCollection: Record<ScheduleCollection, string[]> = { articles: [], pages: [] }
    for (const ev of events) {
      if (!byCollection[ev.collection].includes(ev.docId)) byCollection[ev.collection].push(ev.docId)
    }

    const titleByKey = new Map<string, string>()
    for (const collection of ['articles', 'pages'] as const) {
      const ids = byCollection[collection]
      if (!ids.length) continue
      const where: any = siteId
        ? { and: [{ id: { in: ids } }, { site: { equals: siteId } }] }
        : { id: { in: ids } }
      const found: any = await (payload as any).find({
        collection,
        where,
        depth: 0,
        overrideAccess: true,
        pagination: false,
      })
      for (const d of (Array.isArray(found?.docs) ? found.docs : [])) {
        titleByKey.set(`${collection}:${String(d.id)}`, d?.title || d?.name || 'Tanpa Judul')
      }
    }

    for (const ev of events) {
      const key = `${ev.collection}:${ev.docId}`
      const title = titleByKey.get(key)
      if (!title) continue // skip tak cocok (mis. beda situs / dokumen hilang)
      out.push({ event: ev, title })
      if (out.length >= limit) break
    }

    const hasNextPage = Boolean(res?.hasNextPage)
    if (!hasNextPage) break
    page += 1
  }

  return out
}
