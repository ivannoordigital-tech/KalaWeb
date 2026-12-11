'use client'

import React from 'react'
import { useField } from '@payloadcms/ui'

/**
 * Field Ringkasan Cepat: textarea biasa, satu poin per baris.
 *
 * Infrastruktur tombol "Generate dengan AI" disiapkan di komponen ini
 * (AI_SUMMARY_ENABLED), tetapi masih dimatikan (false) sesuai permintaan:
 * tombol tidak dirender untuk sekarang. Nanti bila endpoint AI tersedia,
 * cukup implementasikan POST handler di onClick di bawah lalu nyalakan flag.
 */
const AI_SUMMARY_ENABLED = false

export const QuickSummaryField: React.FC<any> = (props) => {
  const path: string = props?.path || 'quickSummary'
  const field = useField<string>({ path })
  const value = typeof field.value === 'string' ? field.value : ''
  const description: string | undefined = props?.admin?.description

  const generateWithAi = async () => {
    // Kontrak endpoint masa depan:
    // POST /api/ai-generate-summary  body: { title, description, content }
    // respons: { lines: string[] }  -> gabung "\n" lalu setValue(...)
    // Endpoint belum dibuat — tombol ini belum aktif.
    void value
  }

  return (
    <div>
      <label htmlFor={path} style={{ display: 'block', marginBottom: 6 }}>
        {props?.label || 'Ringkasan Cepat'}
      </label>
      <textarea
        id={path}
        value={value}
        rows={5}
        placeholder={'Satu poin per baris, contoh:\nPoin pertama…\nPoin kedua…\nPoin ketiga…'}
        onChange={(e) => field.setValue(e.target.value)}
        style={{ width: '100%', minHeight: 96 }}
      />
      {description ? <p style={{ marginTop: 6, fontSize: 12 }}>{description}</p> : null}
      {AI_SUMMARY_ENABLED ? (
        <button
          type="button"
          onClick={() => void generateWithAi()}
          style={{ marginTop: 8 }}
        >
          Generate Ringkasan dengan AI
        </button>
      ) : null}
    </div>
  )
}
