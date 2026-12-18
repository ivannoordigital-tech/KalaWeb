export type ScheduleCollection = 'articles' | 'pages'
export type ScheduleEventType = 'publish' | 'unpublish'

export interface ScheduledEvent {
  jobId: number | string
  collection: ScheduleCollection
  docId: string
  type: ScheduleEventType
  waitUntil: string
  timezone?: string
}

export function formatScheduleTimeWIB(iso: string, timeZone = 'Asia/Jakarta'): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const formatted = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone,
  }).format(d)
  return `${formatted} WIB`
}

export function deriveScheduleDisplay(args: {
  isPublished: boolean
  event?: ScheduledEvent | null
}) {
  const { isPublished, event } = args
  const isOverdue = Boolean(event) && new Date(event!.waitUntil).getTime() < Date.now()
  if (event?.type === 'publish') {
    if (isOverdue) {
      return { label: 'Terjadwal (Lewat)', badgeClass: 'scheduled', detail: `Seharusnya terbit ${formatScheduleTimeWIB(event.waitUntil)}`, isScheduled: true }
    }
    return { label: 'Terjadwal', badgeClass: 'scheduled', detail: `Terbit ${formatScheduleTimeWIB(event.waitUntil)}`, isScheduled: true }
  }
  if (event?.type === 'unpublish') {
    if (isOverdue) {
      return { label: 'Terjadwal Turun (Lewat)', badgeClass: 'scheduled', detail: `Seharusnya turun ${formatScheduleTimeWIB(event.waitUntil)}`, isScheduled: true }
    }
    return { label: 'Terjadwal Turun', badgeClass: 'scheduled', detail: `Turun ${formatScheduleTimeWIB(event.waitUntil)}`, isScheduled: true }
  }
  return isPublished
    ? { label: 'Published', badgeClass: 'published', detail: '', isScheduled: false }
    : { label: 'Draft', badgeClass: 'draft', detail: '', isScheduled: false }
}
