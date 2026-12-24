'use client'

import React from 'react'
import { useDocumentInfo, useFormFields } from '@payloadcms/ui'
import { isFuturePublishDate, parsePublishDate } from '../../lib/articleSchedule'
import { formatScheduleTimeWIB } from '../../lib/scheduleDisplay'

/**
 * Petunjuk langsung di bawah field Tanggal Terbit agar editor tahu apakah
 * artikel akan terbit sekarang atau dijadwalkan otomatis.
 */
export const ArticleScheduleHint: React.FC = () => {
  const pubDate = useFormFields(([fields]) => fields?.pubDate?.value) as string | undefined
  const { hasPublishedDoc } = useDocumentInfo()
  const date = parsePublishDate(pubDate)

  if (!date) {
    return (
      <div className="hint" style={{ marginTop: 6, fontSize: 12, color: 'var(--theme-elevation-600)' }}>
        Pilih tanggal dan jam terbit artikel.
      </div>
    )
  }

  const future = isFuturePublishDate(date)
  const formatted = formatScheduleTimeWIB(date.toISOString())

  return (
    <div
      style={{
        marginTop: 8,
        padding: '8px 10px',
        borderRadius: 6,
        border: `1px solid ${future ? 'var(--kala-warning-border)' : 'var(--kala-success-border)'}`,
        background: future ? 'var(--kala-warning-surface)' : 'var(--kala-success-surface)',
        color: future ? 'var(--kala-warning-text)' : 'var(--kala-success-text)',
        fontSize: 12,
        lineHeight: 1.45,
      }}
    >
      {future ? (
        <>
          <strong>Dijadwalkan terbit:</strong> {formatted}.
          <br />
          Simpan perubahan untuk menjadwalkan otomatis (tanpa menu jadwal terpisah).
          {hasPublishedDoc ? ' Versi live saat ini tetap tayang sampai waktu tersebut.' : ''}
        </>
      ) : (
        <>
          <strong>Tanggal terbit:</strong> {formatted}.
          <br />
          {hasPublishedDoc
            ? 'Klik Terbitkan Perubahan untuk memperbarui tanggal terbit di website.'
            : 'Artikel akan terbit sekarang saat Anda klik Terbitkan.'}
        </>
      )}
    </div>
  )
}

export default ArticleScheduleHint
