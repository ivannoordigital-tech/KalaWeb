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
