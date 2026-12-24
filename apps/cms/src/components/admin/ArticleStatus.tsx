'use client'

import React, { useEffect, useState } from 'react'
import { useDocumentInfo } from '@payloadcms/ui'
import { deriveScheduleDisplay, type ScheduledEvent } from '../../lib/scheduleDisplay'

/**
 * Status dokumen artikel yang sadar-jadwal (menggantikan Status bawaan Payload).
 * Menampilkan Terjadwal / Terjadwal Turun saat ada job publish tertunda, dan
 * menegaskan "Ada Perubahan Draf" untuk artikel terbit yang punya revisi draf.
 */
export const ArticleStatus: React.FC = () => {
  const {
    id,
    collectionSlug,
    hasPublishedDoc,
    unpublishedVersionCount,
    isTrashed,
    lastUpdateTime,
  } = useDocumentInfo()
  const [event, setEvent] = useState<ScheduledEvent | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!id || collectionSlug !== 'articles') {
        if (active) setEvent(null)
        return
      }
      try {
        const res = await fetch(
          `/api/schedule-status?collection=articles&ids=${encodeURIComponent(String(id))}`,
          { credentials: 'include', cache: 'no-store' },
        )
        const json = await res.json()
        const first = Array.isArray(json?.events) ? (json.events[0] as ScheduledEvent) : null
        if (active) setEvent(first || null)
      } catch {
        if (active) setEvent(null)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [id, collectionSlug, lastUpdateTime, unpublishedVersionCount])

  let label = 'Draf'
  let detail = ''

  if (event) {
    const info = deriveScheduleDisplay({
      isPublished: Boolean(hasPublishedDoc),
      event,
    })
    label = info.label
    detail = info.detail
  } else if (isTrashed) {
    label = hasPublishedDoc ? 'Sebelumnya Terbit' : 'Sebelumnya Draf'
  } else if (hasPublishedDoc && (unpublishedVersionCount || 0) > 0) {
    label = 'Terbit — Ada Perubahan Draf'
    detail = 'Perubahan terbaru belum diterbitkan ke website.'
  } else if (hasPublishedDoc) {
    label = 'Terbit'
  }

  return (
    <div className="status" title={`Status: ${label}`}>
      <div className="status__value-wrap">
        <span className="status__label">Status:&nbsp;</span>
        <span className="status__value">{label}</span>
      </div>
      {detail ? (
        <div style={{ fontSize: 11, color: 'var(--theme-elevation-600)', lineHeight: 1.35 }}>
          {detail}
        </div>
      ) : null}
    </div>
  )
}

export default ArticleStatus
