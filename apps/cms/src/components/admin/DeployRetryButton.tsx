'use client'

import React, { useState } from 'react'
import { useAuth } from '@payloadcms/ui'
import { roleHasCapability } from '../../access/capabilities'

/**
 * T3.3: Tombol Retry Deploy di halaman daftar Riwayat Deploy.
 */
export const DeployRetryButton: React.FC = () => {
  const { user } = useAuth()
  const canRetryDeploy = roleHasCapability(user, 'retryDeploy')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  if (!canRetryDeploy) return null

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
      setMessage(json.message || 'Deploy ulang dimulai.')
    } catch (err: any) {
      setMessage(err?.message || 'Gagal memicu deploy ulang.')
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
        background: 'var(--theme-elevation-50)',
        border: '1px solid var(--theme-elevation-150)',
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
          background: 'var(--theme-text)',
          color: 'var(--theme-elevation-0)',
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
