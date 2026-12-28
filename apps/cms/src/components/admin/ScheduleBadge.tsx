'use client'

import React from 'react'
import { deriveScheduleDisplay, type ScheduledEvent } from '../../lib/scheduleDisplay'

type Props = {
  isPublished: boolean
  event?: ScheduledEvent | null
  showDetail?: boolean
}

export function ScheduleBadge({ isPublished, event, showDetail }: Props) {
  const info = deriveScheduleDisplay({ isPublished, event })
  const isScheduled = info.isScheduled
  const isLive = info.badgeClass === 'published'

  const style: React.CSSProperties = isScheduled
    ? {
        backgroundColor: 'var(--theme-warning-100)',
        color: 'var(--theme-warning-800)',
        border: '1px solid var(--theme-warning-300)',
      }
    : isLive
      ? {
          backgroundColor: 'var(--theme-success-100)',
          color: 'var(--theme-success-800)',
          border: '1px solid var(--theme-success-300)',
        }
      : {
          backgroundColor: 'var(--theme-elevation-100)',
          color: 'var(--theme-elevation-700)',
          border: '1px solid var(--theme-elevation-200)',
        }

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          width: 'fit-content',
          padding: '2px 8px',
          borderRadius: 9999,
          fontSize: 11,
          fontWeight: 700,
          lineHeight: 1.4,
          whiteSpace: 'nowrap',
          ...style,
        }}
      >
        {info.label}
      </span>
      {showDetail && info.detail ? (
        <span style={{ fontSize: 11, color: 'var(--theme-elevation-600)', lineHeight: 1.3 }}>
          {info.detail}
        </span>
      ) : null}
    </span>
  )
}
