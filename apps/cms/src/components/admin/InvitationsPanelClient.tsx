'use client'

import React, { useCallback, useEffect, useState } from 'react'

interface InvitationRow {
  id: number | string
  customerName?: string
  customerSlug?: string
  status?: string
  eventTitle?: string
  eventDate?: string | null
  purgeAt?: string | null
  draftExpiresAt?: string | null
  updatedAt?: string
}

interface TokenModalState {
  kind: 'create' | 'regenerate'
  customerName?: string
  editUrl: string
}

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 10,
  padding: 16,
  marginBottom: 16,
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  fontSize: 13,
  color: '#0f172a',
  background: '#ffffff',
  boxSizing: 'border-box',
}

const primaryButton: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: 6,
  border: 'none',
  background: '#0f172a',
  color: '#ffffff',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
}

const secondaryButton: React.CSSProperties = {
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  background: '#ffffff',
  color: '#0f172a',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  textDecoration: 'none',
}

const dangerButton: React.CSSProperties = {
  ...secondaryButton,
  borderColor: '#fecaca',
  color: '#b91c1c',
  background: '#fef2f2',
}

function formatWib(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  try {
    return date.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(value)
  }
}

/**
 * Panel admin Undangan (client):
 * - Form "Buat undangan" (nama pelanggan + slug) -> endpoint admin create.
 * - Modal link edit tampil SEKALI dengan tombol salin.
 * - Daftar undangan + aksi "Buat ulang link edit" dan "Hapus undangan" (konfirmasi).
 */
export const InvitationsPanelClient: React.FC<{ role?: string }> = ({ role }) => {
  const [rows, setRows] = useState<InvitationRow[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [customerName, setCustomerName] = useState('')
  const [customerSlug, setCustomerSlug] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [modal, setModal] = useState<TokenModalState | null>(null)
  const [copied, setCopied] = useState(false)

  const loadList = useCallback(async () => {
    setLoading(true)
    setListError(null)
    try {
      const res = await fetch('/api/invitations?limit=100&depth=0&sort=-updatedAt', {
        credentials: 'include',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memuat daftar undangan (HTTP ${res.status}).`)
      }
      setRows(Array.isArray(json?.docs) ? json.docs : [])
    } catch (err: any) {
      setListError(err?.message || 'Gagal memuat daftar undangan.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadList()
  }, [loadList])

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setFormError(null)
    setNotice(null)
    setSubmitting(true)
    try {
      const res = await fetch('/api/invitations/admin/create', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: customerName,
          customer_slug: customerSlug,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `Gagal membuat undangan (HTTP ${res.status}).`)
      }
      setCustomerName('')
      setCustomerSlug('')
      setCopied(false)
      setModal({
        kind: 'create',
        customerName: customerName.trim(),
        editUrl: json.edit_url,
      })
      await loadList()
    } catch (err: any) {
      setFormError(err?.message || 'Gagal membuat undangan.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRegenerate = async (row: InvitationRow) => {
    const label = row.customerName || row.customerSlug || String(row.id)
    const confirmed = window.confirm(
      `Buat ulang link edit untuk "${label}"? Link edit lama tidak akan berlaku lagi.`
    )
    if (!confirmed) return
    setBusyId(String(row.id))
    setNotice(null)
    try {
      const res = await fetch('/api/invitations/admin/regenerate-token', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `Gagal membuat ulang link edit (HTTP ${res.status}).`)
      }
      setCopied(false)
      setModal({
        kind: 'regenerate',
        customerName: label,
        editUrl: json.edit_url,
      })
    } catch (err: any) {
      setNotice(`✗ ${err?.message || 'Gagal membuat ulang link edit.'}`)
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (row: InvitationRow) => {
    const label = row.customerName || row.customerSlug || String(row.id)
    const isPublished = row.status === 'published'
    const confirmText = isPublished
      ? `Hapus undangan "${label}" secara PERMANEN? Data, foto, dan RSVP akan dihapus; slug akan dikunci (tombstone) dan URL publik lama mengembalikan 410. Tindakan ini tidak dapat dibatalkan.`
      : `Hapus draft undangan "${label}" secara PERMANEN? Tindakan ini tidak dapat dibatalkan.`
    const confirmed = window.confirm(confirmText)
    if (!confirmed) return
    setBusyId(String(row.id))
    setNotice(null)
    try {
      const res = await fetch('/api/invitations/admin/delete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || `Gagal menghapus undangan (HTTP ${res.status}).`)
      }
      setNotice(`✓ Undangan "${label}" telah dihapus permanen.`)
      await loadList()
    } catch (err: any) {
      setNotice(`✗ ${err?.message || 'Gagal menghapus undangan.'}`)
    } finally {
      setBusyId(null)
    }
  }

  const handleCopy = async () => {
    if (!modal?.editUrl) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(modal.editUrl)
      } else {
        throw new Error('Clipboard API tidak tersedia')
      }
      setCopied(true)
    } catch {
      setCopied(false)
      setNotice('Salin link secara manual dari kotak link di modal.')
    }
  }

  return (
    <div style={{ marginBottom: 20 }}>
      {/* Form Buat Undangan */}
      <section style={cardStyle} aria-label="Buat Undangan">
        <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
          Buat Undangan Baru
        </h2>
        <p style={{ margin: '0 0 12px', fontSize: 12, color: '#64748b' }}>
          Masukkan nama pelanggan dan slug URL. Link edit rahasia akan dibuat otomatis dan hanya
          ditampilkan <strong>satu kali</strong>. Role Anda: <strong>{role || 'operator'}</strong>.
        </p>
        <form onSubmit={handleCreate} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 220px', minWidth: 200 }}>
            <label htmlFor="inv-customer-name" style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Nama Pelanggan
            </label>
            <input
              id="inv-customer-name"
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Contoh: Bunda Ani"
              maxLength={80}
              required
              style={inputStyle}
            />
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 200 }}>
            <label htmlFor="inv-customer-slug" style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Slug Pelanggan (URL)
            </label>
            <input
              id="inv-customer-slug"
              type="text"
              value={customerSlug}
              onChange={(e) => setCustomerSlug(e.target.value)}
              placeholder="contoh: bunda-ani"
              maxLength={40}
              required
              style={inputStyle}
            />
            <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
              Huruf kecil, angka, tanda hubung; 3–40 karakter; bukan kata/route terlarang. URL publik:
              /undangan/&lt;slug&gt;. Tidak dapat diubah setelah publish.
            </div>
          </div>
          <button type="submit" disabled={submitting} style={{ ...primaryButton, opacity: submitting ? 0.6 : 1 }}>
            {submitting ? 'Membuat…' : '+ Buat undangan'}
          </button>
        </form>
        {formError && (
          <div role="alert" style={{ marginTop: 10, fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 10px' }}>
            ✗ {formError}
          </div>
        )}
        <p style={{ margin: '10px 0 0', fontSize: 11, color: '#64748b' }}>
          Catatan: tombol &quot;Create&quot; bawaan Payload sengaja ditolak server agar undangan tidak
          pernah dibuat tanpa token. Gunakan form ini.
        </p>
      </section>

      {notice && (
        <div role="status" style={{ marginBottom: 12, fontSize: 12, color: '#0f172a', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '8px 10px' }}>
          {notice}
        </div>
      )}

      {/* Daftar undangan + aksi */}
      <section style={cardStyle} aria-label="Daftar Undangan dan Aksi">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0f172a' }}>
            Aksi Cepat Undangan
          </h2>
          <button type="button" onClick={loadList} style={secondaryButton} disabled={loading}>
            {loading ? 'Memuat…' : '↻ Muat ulang'}
          </button>
        </div>
        {listError && (
          <div role="alert" style={{ fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 10px' }}>
            ✗ {listError}
          </div>
        )}
        {!listError && !loading && rows.length === 0 && (
          <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
            Belum ada undangan. Buat undangan pertama melalui form di atas.
          </p>
        )}
        {rows.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Pelanggan</th>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Slug</th>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Status</th>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Tanggal Acara</th>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Purge At</th>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Auto-Hapus Draft</th>
                  <th style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const busy = busyId === String(row.id)
                  return (
                    <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '8px' }}>{row.customerName || '—'}</td>
                      <td style={{ padding: '8px', fontFamily: 'monospace' }}>{row.customerSlug || '—'}</td>
                      <td style={{ padding: '8px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            background: row.status === 'published' ? '#dcfce7' : '#fef3c7',
                            color: row.status === 'published' ? '#15803d' : '#b45309',
                          }}
                        >
                          {row.status === 'published' ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>{row.eventDate || '—'}</td>
                      <td style={{ padding: '8px' }}>{formatWib(row.purgeAt)}</td>
                      <td style={{ padding: '8px' }}>{formatWib(row.draftExpiresAt)}</td>
                      <td style={{ padding: '8px' }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <a href={`/admin/collections/invitations/${row.id}`} style={secondaryButton}>
                            Edit data
                          </a>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(row)}
                            disabled={busy}
                            style={{ ...secondaryButton, opacity: busy ? 0.6 : 1 }}
                          >
                            Buat ulang link edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(row)}
                            disabled={busy}
                            style={{ ...dangerButton, opacity: busy ? 0.6 : 1 }}
                          >
                            Hapus undangan
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Link Edit — tampil sekali */}
      {modal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Link Edit Undangan"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 9999,
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 12,
              padding: 20,
              maxWidth: 560,
              width: '100%',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
              {modal.kind === 'create' ? 'Undangan berhasil dibuat' : 'Link edit baru dibuat'}
            </h3>
            <div
              role="alert"
              style={{
                marginBottom: 12,
                padding: '10px 12px',
                borderRadius: 8,
                background: '#fffbeb',
                border: '1px solid #fde68a',
                color: '#92400e',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              <strong>Penting:</strong> Link edit hanya ditampilkan <strong>satu kali</strong> ini.
              Salin dan kirimkan ke pelanggan sekarang. Setelah modal ditutup, link tidak dapat
              dilihat lagi; gunakan &quot;Buat ulang link edit&quot; bila hilang (link lama tidak berlaku).
            </div>
            {modal.customerName && (
              <div style={{ fontSize: 12, color: '#475569', marginBottom: 6 }}>
                Pelanggan: <strong>{modal.customerName}</strong>
              </div>
            )}
            <label htmlFor="inv-edit-url" style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Link Edit (token di fragmen URL)
            </label>
            <input
              id="inv-edit-url"
              type="text"
              readOnly
              value={modal.editUrl}
              onFocus={(e) => e.currentTarget.select()}
              style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 12, background: '#f8fafc' }}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              <button type="button" onClick={handleCopy} style={primaryButton}>
                {copied ? '✓ Tersalin' : 'Salin link edit'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setModal(null)
                  setCopied(false)
                }}
                style={secondaryButton}
              >
                Saya sudah menyalin — tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default InvitationsPanelClient
