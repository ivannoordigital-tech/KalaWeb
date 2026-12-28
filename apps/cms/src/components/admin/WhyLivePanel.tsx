import React from 'react'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { getDeployStatus } from '../../utilities/triggerDeployHook'
import { getPendingScheduledEvents } from '../../utilities/scheduledPublish'
import { deriveScheduleDisplay } from '../../lib/scheduleDisplay'

interface WhyLivePanelProps {
  data?: any
  doc?: any
  collectionSlug?: string
  payload?: any
}

/**
 * T2.6: Panel "Kenapa (tidak) tayang?" di sidebar dokumen.
 * Menampilkan status, situs, reviewer (jika artikel), dan status deploy terakhir.
 */
export async function WhyLivePanel(props?: WhyLivePanelProps) {
  const doc = props?.doc || props?.data || {}
  const isPublished = doc?._status === 'published'

  const collectionSlug = props?.collectionSlug
  let payload: any = props?.payload
  let pendingEvent = null as Awaited<ReturnType<typeof getPendingScheduledEvents>>[number] | null
  if (doc?.id && (collectionSlug === 'articles' || collectionSlug === 'pages')) {
    try {
      payload = payload || (await getPayload({ config: configPromise }))
      const events = await getPendingScheduledEvents(payload, {
        collection: collectionSlug,
        docIds: [doc.id],
      })
      pendingEvent = events[0] || null
    } catch {
      pendingEvent = null
    }
  }

  const display = deriveScheduleDisplay({ isPublished, event: pendingEvent })

  let siteLabel = 'Belum dipilih'
  const rawSite = doc?.site
  const siteId = rawSite && typeof rawSite === 'object' ? rawSite.id : rawSite

  let lastDeployLabel = 'Belum ada catatan deploy'
  try {
    payload = payload || (await getPayload({ config: configPromise }))
    if (rawSite && typeof rawSite === 'object' && rawSite.name) {
      siteLabel = `${rawSite.name} (${rawSite.slug || rawSite.id})`
    } else if (siteId) {
      const siteDoc = await payload
        .findByID({ collection: 'sites', id: siteId, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (siteDoc) {
        siteLabel = `${(siteDoc as any).name} (${(siteDoc as any).slug})`
      }
    }

    const deployRes = await payload.find({
      collection: 'deployments',
      where: siteId ? { site: { equals: siteId } } : undefined,
      sort: '-createdAt',
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const latest = deployRes.docs?.[0] as any
    if (latest) {
      const when = latest.completedAt || latest.startedAt || latest.createdAt
      const dateStr = when
        ? new Date(when).toLocaleString('id-ID', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })
        : ''
      lastDeployLabel = `${latest.status || 'unknown'}${dateStr ? ` (${dateStr})` : ''}`
    } else {
      const memDeploy = getDeployStatus()
      if (memDeploy?.status && memDeploy.status !== 'idle') {
        lastDeployLabel = memDeploy.status
      }
    }
  } catch {
    // Abaikan error query sidebar agar editor tetap terbuka
  }

  const reasons: string[] = []
  if (!isPublished && pendingEvent?.type !== 'publish')
    reasons.push('Status masih Draf (tekan Publish untuk menayangkan)')
  if (pendingEvent) {
    reasons.push(`${pendingEvent.type === 'publish' ? 'Dijadwalkan terbit' : 'Dijadwalkan turun'}: ${display.detail}`)
  }
  if (!siteId) reasons.push('Situs belum dipilih')
  if (props?.collectionSlug === 'articles' && !doc?.author) {
    reasons.push('Penulis belum diisi')
  }

  return (
    <div
      style={{
        marginTop: 12,
        padding: '12px 14px',
        borderRadius: 8,
        border: `1px solid ${isPublished && siteId ? 'var(--kala-success-border)' : 'var(--theme-elevation-150)'}`,
        background: 'var(--theme-elevation-50)',
        fontSize: 12,
        color: 'var(--theme-text)',
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Kenapa (tidak) tayang?</div>
      <div style={{ display: 'grid', gap: 4 }}>
        <div>
          Status: <strong style={{ color: display.isScheduled ? 'var(--kala-warning-text)' : isPublished ? 'var(--kala-success-text)' : undefined }}>{display.label}{display.detail ? ` — ${display.detail}` : ''}</strong>
        </div>
        <div>
          Situs: <strong>{siteLabel}</strong>
        </div>
        {props?.collectionSlug === 'articles' && (
          <div>
            Penulis: <strong>{doc?.author || 'Belum diisi'}</strong>
          </div>
        )}
        <div>
          Deploy terakhir: <strong>{lastDeployLabel}</strong>
        </div>
      </div>
      {reasons.length > 0 && (
        <ul style={{ margin: '8px 0 0', paddingLeft: 16, color: 'var(--kala-warning-text)', fontSize: 11 }}>
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default WhyLivePanel
