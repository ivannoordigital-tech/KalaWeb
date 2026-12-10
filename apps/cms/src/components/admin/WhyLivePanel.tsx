import React from 'react'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { getDeployStatus } from '../../utilities/triggerDeployHook'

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
  const status = doc?._status === 'published' ? 'Tayang (Published)' : 'Draf (Belum Tayang)'
  const isPublished = doc?._status === 'published'

  let siteLabel = 'Belum dipilih'
  const rawSite = doc?.site
  const siteId = rawSite && typeof rawSite === 'object' ? rawSite.id : rawSite

  let lastDeployLabel = 'Belum ada catatan deploy'
  try {
    const payload = props?.payload || (await getPayload({ config: configPromise }))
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
  if (!isPublished) reasons.push('Status masih Draf (tekan Publish untuk menayangkan)')
  if (!siteId) reasons.push('Situs belum dipilih')
  if (props?.collectionSlug === 'articles' && !doc?.medicalReviewer) {
    reasons.push('Peninjau medis belum diisi')
  }

  return (
    <div
      style={{
        marginTop: 12,
        padding: '12px 14px',
        borderRadius: 8,
        border: `1px solid ${isPublished && siteId ? '#bbf7d0' : '#e2e8f0'}`,
        background: '#f8fafc',
        fontSize: 12,
        color: '#0f172a',
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Kenapa (tidak) tayang?</div>
      <div style={{ display: 'grid', gap: 4 }}>
        <div>
          Status: <strong style={{ color: isPublished ? '#15803d' : '#b45309' }}>{status}</strong>
        </div>
        <div>
          Situs: <strong>{siteLabel}</strong>
        </div>
        {props?.collectionSlug === 'articles' && (
          <div>
            Reviewer: <strong>{doc?.medicalReviewer || 'Belum diisi'}</strong>
          </div>
        )}
        <div>
          Deploy terakhir: <strong>{lastDeployLabel}</strong>
        </div>
      </div>
      {reasons.length > 0 && (
        <ul style={{ margin: '8px 0 0', paddingLeft: 16, color: '#b45309', fontSize: 11 }}>
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default WhyLivePanel
