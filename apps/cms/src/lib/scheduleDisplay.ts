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

/**
 * Satu sumber label status tampilan admin.
 * Nilai API/enum (_status, event.type) tetap Inggris; label UI pakai glosarium ini.
 */
export const STATUS_GLOSSARY = {
  draft: 'Draf',
  published: 'Terbit',
  scheduledPublish: 'Terjadwal',
  scheduledUnpublish: 'Terjadwal Turun',
  overduePublish: 'Terjadwal (Lewat)',
  overdueUnpublish: 'Terjadwal Turun (Lewat)',
  inactive: 'Nonaktif',
} as const

export type StatusGlossaryKey = keyof typeof STATUS_GLOSSARY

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
      return {
        label: STATUS_GLOSSARY.overduePublish,
        badgeClass: 'scheduled',
        detail: `Seharusnya terbit ${formatScheduleTimeWIB(event.waitUntil)}`,
        isScheduled: true,
      }
    }
    return {
      label: STATUS_GLOSSARY.scheduledPublish,
      badgeClass: 'scheduled',
      detail: `Dijadwalkan terbit: ${formatScheduleTimeWIB(event.waitUntil)}`,
      isScheduled: true,
    }
  }
  if (event?.type === 'unpublish') {
    if (isOverdue) {
      return {
        label: STATUS_GLOSSARY.overdueUnpublish,
        badgeClass: 'scheduled',
        detail: `Seharusnya turun ${formatScheduleTimeWIB(event.waitUntil)}`,
        isScheduled: true,
      }
    }
    return {
      label: STATUS_GLOSSARY.scheduledUnpublish,
      badgeClass: 'scheduled',
      detail: `Dijadwalkan turun: ${formatScheduleTimeWIB(event.waitUntil)}`,
      isScheduled: true,
    }
  }
  return isPublished
    ? { label: STATUS_GLOSSARY.published, badgeClass: 'published', detail: '', isScheduled: false }
    : { label: STATUS_GLOSSARY.draft, badgeClass: 'draft', detail: '', isScheduled: false }
}
