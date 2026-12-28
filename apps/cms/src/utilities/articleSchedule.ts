import type { Payload } from 'payload'
import { isFuturePublishDate, parsePublishDate } from '../lib/articleSchedule'
import { getPendingScheduledEvents } from './scheduledPublish'

export type ArticleScheduleSyncAction = 'keep' | 'queue' | 'cancel' | 'none'

/**
 * Menyelaraskan job `schedulePublish` artikel dengan field `pubDate`
 * (Tanggal Terbit) sebagai satu-satunya sumber kebenaran.
 *
 * Aturan:
 * - Artikel draft + Tanggal Terbit di masa depan -> pastikan ada satu job
 *   publish terjadwal tepat pada Tanggal Terbit.
 * - Artikel draft + Tanggal Terbit sekarang/lampau -> batalkan job publish
 *   tertunda (tetap draft; tidak auto-publish).
 * - Artikel sudah terbit -> batalkan job publish tertunda; tanggal terbit
 *   live mengikuti pubDate saat diterbitkan/di-deploy.
 * - Artikel di Sampah -> batalkan job publish tertunda.
 *
 * Job bertipe unpublish (fitur lama) tidak disentuh di sini.
 */
export async function syncArticlePublishSchedule(args: {
  payload: Payload
  req?: any
  doc: any
}): Promise<{ action: ArticleScheduleSyncAction; waitUntil?: string }> {
  const { payload, req, doc } = args
  if (!doc?.id) return { action: 'none' }

  const pending = await getPendingScheduledEvents(payload, {
    collection: 'articles',
    docIds: [doc.id],
  })
  const publishEvents = pending.filter((ev) => ev.type === 'publish')

  const shouldSchedule =
    !doc.deletedAt &&
    doc._status !== 'published' &&
    isFuturePublishDate(doc.pubDate)

  if (shouldSchedule) {
    const desired = parsePublishDate(doc.pubDate)
    if (!desired) return { action: 'none' }
    const desiredMs = desired.getTime()
    const desiredIso = desired.toISOString()

    if (
      publishEvents.length === 1 &&
      Math.abs(new Date(publishEvents[0].waitUntil).getTime() - desiredMs) < 1000
    ) {
      return { action: 'keep', waitUntil: desiredIso }
    }

    for (const ev of publishEvents) {
      await (payload as any).delete({
        collection: 'payload-jobs',
        id: ev.jobId,
        overrideAccess: true,
        depth: 0,
        req,
      })
    }

    if (!(payload as any).jobs?.queue) {
      return { action: 'none' }
    }

    // Job dijalankan sebagai sistem (tanpa user) agar tetap berhasil walau
    // penjadwalan dipicu akun otomasi yang tidak boleh publish langsung.
    const input: Record<string, unknown> = {
      type: 'publish',
      doc: { relationTo: 'articles', value: String(doc.id) },
      timezone: 'Asia/Jakarta',
    }

    await (payload as any).jobs.queue({
      task: 'schedulePublish',
      input,
      waitUntil: desired,
      overrideAccess: true,
      req,
    })
    return { action: 'queue', waitUntil: desiredIso }
  }

  if (publishEvents.length > 0) {
    for (const ev of publishEvents) {
      await (payload as any).delete({
        collection: 'payload-jobs',
        id: ev.jobId,
        overrideAccess: true,
        depth: 0,
        req,
      })
    }
    return { action: 'cancel' }
  }

  return { action: 'none' }
}
