'use client'

import React, { useState } from 'react'
import { useField, useForm } from '@payloadcms/ui'

function stripBlockIds(blocks: any[]): any[] {
  return blocks.map((block) => {
    if (!block || typeof block !== 'object') return block
    const { id: _ignored, ...rest } = block
    if (Array.isArray(rest.children)) {
      rest.children = stripBlockIds(rest.children)
    }
    if (Array.isArray(rest.blocks)) {
      rest.blocks = stripBlockIds(rest.blocks)
    }
    return rest
  })
}

/**
 * T1.7: Tombol "Terapkan Template" di bawah field `template` pada Pages.
 * Menyalin susunan blok dan preset `pageType` / `pageLayout` dari PageTemplate.
 */
export const TemplatePickerField: React.FC = () => {
  const { value: templateValue } = useField<string | number | { id?: string | number } | null>({
    path: 'template',
  })
  const { dispatchFields, setModified } = useForm()
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const templateId =
    templateValue && typeof templateValue === 'object'
      ? templateValue.id
      : templateValue

  const handleApplyTemplate = async () => {
    if (!templateId) {
      setError('Pilih template terlebih dahulu.')
      return
    }

    setLoading(true)
    setError(null)
    setStatus(null)

    try {
      const res = await fetch(`/api/page-templates/${templateId}?depth=0`, {
        credentials: 'include',
      })
      if (!res.ok) {
        throw new Error(`Gagal memuat template (HTTP ${res.status})`)
      }
      const doc = await res.json()
      const blocks = Array.isArray(doc?.layout) ? stripBlockIds(doc.layout) : []

      if (blocks.length > 0) {
        dispatchFields({ type: 'UPDATE', path: 'layout', value: blocks })
      }
      if (doc?.defaultPageType) {
        dispatchFields({ type: 'UPDATE', path: 'pageType', value: doc.defaultPageType })
      }
      if (doc?.defaultPageLayout) {
        dispatchFields({ type: 'UPDATE', path: 'pageLayout', value: doc.defaultPageLayout })
      }
      setModified(true)
      setStatus(`✓ ${blocks.length} blok diterapkan dari "${doc?.name || 'template'}"`)
    } catch (err: any) {
      setError(err?.message || 'Gagal menerapkan template.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ marginTop: 8 }}>
      <button
        type="button"
        onClick={handleApplyTemplate}
        disabled={loading || !templateId}
        style={{
          width: '100%',
          padding: '7px 12px',
          borderRadius: 6,
          border: '1px solid #cbd5e1',
          background: templateId ? '#0f172a' : '#f1f5f9',
          color: templateId ? '#ffffff' : '#94a3b8',
          fontSize: 12,
          fontWeight: 600,
          cursor: templateId && !loading ? 'pointer' : 'not-allowed',
        }}
      >
        {loading ? 'Menerapkan template…' : 'Buat / Salin Blok dari Template'}
      </button>
      {status && (
        <p style={{ margin: '6px 0 0', fontSize: 11, color: '#15803d', fontWeight: 600 }}>
          {status}
        </p>
      )}
      {error && (
        <p style={{ margin: '6px 0 0', fontSize: 11, color: '#b91c1c', fontWeight: 600 }}>
          {error}
        </p>
      )}
    </div>
  )
}

export default TemplatePickerField
