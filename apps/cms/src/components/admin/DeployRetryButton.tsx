'use client'

import React, { useState } from 'react'

/**
 * T3.3: Tombol Retry Deploy di halaman daftar Riwayat Deploy.
 */
export const DeployRetryButton: React.FC = () => {
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const handleRetry = async () => {
    setLoading(true)
    setMessage(null)
    try {
      const res = await fetch('/api/deploy-retry', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`)
      }
      setMessage(`✓ ${json.message || 'Deploy ulang dimulai.'}`)
    } catch (err: any) {
      setMessage(`✗ ${err?.message || 'Gagal memicu deploy ulang.'}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 10,
        padding: '10px 14px',
        marginBottom: 14,
        borderRadius: 8,
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        fontSize: 13,
      }}
    >
      <span>
        <strong>Deploy Cloudflare Pages:</strong>{' '}
        {message || 'Jika build sebelumnya gagal, picu ulang build secara manual.'}
      </span>
      <button
        type="button"
        onClick={handleRetry}
        disabled={loading}
        style={{
          padding: '6px 12px',
          borderRadius: 6,
          border: 'none',
          background: '#0f172a',
          color: '#ffffff',
          fontSize: 12,
          fontWeight: 600,
          cursor: loading ? 'wait' : 'pointer',
        }}
      >
        {loading ? 'Memicu deploy…' : '↻ Retry Deploy'}
      </button>
    </div>
  )
}

export default DeployRetryButton
