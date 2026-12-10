'use client'

import React, { useState } from 'react'
import { useDocumentInfo } from '@payloadcms/ui'

/**
 * T3.4: Tombol Rollback 1 Klik ke versi sebelumnya + deploy langsung.
 */
export const OneClickRollbackButton: React.FC = () => {
  const { id, collectionSlug } = useDocumentInfo()
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  if (!id || (collectionSlug !== 'pages' && collectionSlug !== 'articles')) {
    return null
  }

  const handleRollback = async () => {
    setLoading(true)
    setStatus(null)
    try {
      const res = await fetch('/api/rollback-version', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection: collectionSlug, id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`)
      }
      setStatus(`✓ ${json.message || 'Versi sebelumnya dipulihkan.'}`)
      setTimeout(() => window.location.reload(), 1200)
    } catch (err: any) {
      setStatus(`✗ ${err?.message || 'Rollback gagal.'}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button
        type="button"
        onClick={handleRollback}
        disabled={loading}
        style={{
          width: '100%',
          padding: '7px 10px',
          borderRadius: 6,
          border: '1px solid #cbd5e1',
          background: '#ffffff',
          color: '#0f172a',
          fontSize: 12,
          fontWeight: 600,
          cursor: loading ? 'wait' : 'pointer',
        }}
      >
        {loading ? 'Memulihkan versi…' : '↺ Rollback ke Versi Sebelumnya (1 Klik)'}
      </button>
      {status && (
        <p
          style={{
            margin: '6px 0 0',
            fontSize: 11,
            fontWeight: 600,
            color: status.startsWith('✓') ? '#15803d' : '#b91c1c',
          }}
        >
          {status}
        </p>
      )}
    </div>
  )
}

export default OneClickRollbackButton
