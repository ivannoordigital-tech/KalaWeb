'use client'

import React, { useState } from 'react'
import { useAuth, useDocumentInfo } from '@payloadcms/ui'
import { roleHasCapability } from '../../access/capabilities'
import { ConfirmDialog } from './ConfirmDialog'

type RollbackSummary = {
  id?: number | string | null
  title?: string | null
  slug?: string | null
  status?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  wasPublished?: boolean
}

function formatDateId(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(date)
}

/**
 * T3.4: Tombol Rollback 1 Klik ke versi sebelumnya + deploy langsung.
 */
export const OneClickRollbackButton: React.FC = () => {
  const { user } = useAuth()
  const { id, collectionSlug } = useDocumentInfo()
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ versionId: number | string; summary: RollbackSummary } | null>(null)
  const [restoredSummary, setRestoredSummary] = useState<RollbackSummary | null>(null)

  if (!roleHasCapability(user, 'rollback')) {
    return null
  }

  if (!id || (collectionSlug !== 'pages' && collectionSlug !== 'articles')) {
    return null
  }

  const requestPreview = async () => {
    setLoading(true)
    setStatus(null)
    setRestoredSummary(null)
    try {
      const res = await fetch('/api/rollback-version', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection: collectionSlug, id, preview: true }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`)
      }
      setPreview({ versionId: json.versionId, summary: json.summary || {} })
    } catch (err: any) {
      setStatus(`Gagal: ${err?.message || 'Gagal memuat pratinjau rollback.'}`)
    } finally {
      setLoading(false)
    }
  }

  const confirmRollback = async () => {
    if (!preview) return
    setLoading(true)
    setStatus(null)
    try {
      const res = await fetch('/api/rollback-version', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection: collectionSlug,
          id,
          versionId: preview.versionId,
          confirm: true,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`)
      }
      setRestoredSummary(json.summary || preview.summary || null)
      setStatus(`Berhasil: ${json.message || 'Versi sebelumnya dipulihkan.'}`)
      setPreview(null)
    } catch (err: any) {
      setStatus(`Gagal: ${err?.message || 'Rollback gagal.'}`)
    } finally {
      setLoading(false)
    }
  }

  const summary = preview?.summary

  return (
    <div style={{ marginTop: 10 }}>
      <button
        type="button"
        onClick={() => void requestPreview()}
        disabled={loading}
        style={{
          width: '100%',
          padding: '7px 10px',
          borderRadius: 6,
          border: '1px solid var(--theme-elevation-200)',
          background: 'var(--theme-elevation-0)',
          color: 'var(--theme-text)',
          fontSize: 12,
          fontWeight: 600,
          cursor: loading ? 'wait' : 'pointer',
        }}
      >
        {loading ? 'Memproses…' : 'Pulihkan Versi Sebelumnya…'}
      </button>
      {status && (
        <p
          style={{
            margin: '6px 0 0',
            fontSize: 11,
            fontWeight: 600,
            color: status.startsWith('Berhasil:') ? 'var(--kala-success-text)' : 'var(--kala-danger-text)',
          }}
        >
          {status}
        </p>
      )}
      {restoredSummary && !preview && (
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--theme-elevation-800)' }}>
          <div><strong>Judul:</strong> {restoredSummary.title || '—'}</div>
          <div><strong>Slug:</strong> {restoredSummary.slug || '—'}</div>
          <div><strong>Status:</strong> {restoredSummary.status || '—'}</div>
          <div><strong>Waktu versi:</strong> {formatDateId(restoredSummary.updatedAt || restoredSummary.createdAt)}</div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 8,
              width: '100%',
              padding: '7px 10px',
              borderRadius: 6,
              border: '1px solid var(--kala-success-text)',
              background: 'var(--kala-success-text)',
              color: 'var(--theme-elevation-0)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Muat Ulang Halaman
          </button>
        </div>
      )}

      <ConfirmDialog
        open={preview !== null}
        title="Pulihkan versi sebelumnya?"
        description="Versi sebelumnya akan dipulihkan lalu deploy ulang dipicu. Tindakan ini mengganti konten yang sedang aktif."
        confirmLabel="Pulihkan & Deploy"
        cancelLabel="Batal"
        variant="danger"
        confirmDisabled={loading}
        onCancel={() => setPreview(null)}
        onConfirm={() => void confirmRollback()}
      >
        {summary ? (
          <div style={{ display: 'grid', gap: 6, fontSize: 13, color: 'var(--theme-elevation-800)' }}>
            <div><strong>Judul:</strong> {summary.title || '—'}</div>
            <div><strong>Slug:</strong> {summary.slug || '—'}</div>
            <div><strong>Status:</strong> {summary.status || '—'}</div>
            <div><strong>Waktu versi:</strong> {formatDateId(summary.updatedAt || summary.createdAt)}</div>
            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--kala-warning-text)', background: 'var(--kala-warning-surface)', border: '1px solid var(--kala-warning-border)', padding: '8px 10px', borderRadius: 6 }}>
              Konsekuensi: konten aktif akan diganti versi ini dan situs akan memicu deploy ulang.
            </div>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}

export default OneClickRollbackButton

