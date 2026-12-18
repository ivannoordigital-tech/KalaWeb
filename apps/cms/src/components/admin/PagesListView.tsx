'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { type ScheduledEvent } from '../../lib/scheduleDisplay'
import { ConfirmDialog } from './ConfirmDialog'
import { ScheduleBadge } from './ScheduleBadge'

type PageRow = Record<string, any> & {
  _schedule?: ScheduledEvent | null
  _listStatus?: string
  _publishedDisplay?: boolean
}

type StatusFilter = 'all' | 'draft' | 'published' | 'scheduled' | 'unpublished'
type ConfirmState = { kind: 'cancelSchedule'; doc: PageRow } | null

const PER_PAGE = 25

function formatModified(value?: string): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; json: any }> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    ...init,
  })
  let json: any = null
  try {
    json = await res.json()
  } catch {
    json = null
  }
  return { ok: res.ok, status: res.status, json }
}

function parseApiError(json: any, fallback: string): string {
  const first = json?.errors?.[0]
  return first?.message || json?.error || json?.message || fallback
}

function parseUrlState() {
  if (typeof window === 'undefined') {
    return { status: 'all' as StatusFilter, q: '', page: 1, seoAttention: false }
  }
  const sp = new URLSearchParams(window.location.search)
  const rawStatus = (sp.get('status') || 'all').trim().toLowerCase()
  // Legacy URL dari dashboard lama: where[_status][not_equals]=published -> unpublished
  const legacyUnpublished = sp.get('where[_status][not_equals]') === 'published'
  // Legacy URL dari dashboard lama: where[seoScore][less_than]=80 -> seoAttention=1
  const legacySeo = sp.get('where[seoScore][less_than]') === '80'
  const status: StatusFilter =
    rawStatus === 'unpublished' || legacyUnpublished
      ? 'unpublished'
      : rawStatus === 'draft' || rawStatus === 'published' || rawStatus === 'scheduled'
        ? (rawStatus as StatusFilter)
        : 'all'
  const seoAttentionRaw = (sp.get('seoAttention') || '').trim().toLowerCase()
  const seoAttention = legacySeo || seoAttentionRaw === '1' || seoAttentionRaw === 'true'
  const q = (sp.get('q') || '').trim()
  const page = Math.max(1, Number(sp.get('page') || 1) || 1)
  return { status, q, page, seoAttention }
}

function syncUrlState(state: { status: StatusFilter; q: string; page: number; seoAttention: boolean }) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  const sp = url.searchParams
  // Bersihkan key legacy agar URL jadi kanonik.
  sp.delete('where[_status][not_equals]')
  sp.delete('where[seoScore][less_than]')
  if (state.status && state.status !== 'all') sp.set('status', state.status)
  else sp.delete('status')
  if (state.q) sp.set('q', state.q)
  else sp.delete('q')
  if (state.seoAttention) sp.set('seoAttention', '1')
  else sp.delete('seoAttention')
  if (state.page > 1) sp.set('page', String(state.page))
  else sp.delete('page')
  const next = `${url.pathname}?${sp.toString()}`
  window.history.replaceState({}, '', next.endsWith('?') ? url.pathname : next)
}

function siteLabel(doc: PageRow): string {
  const site = doc?.site
  if (!site) return '—'
  if (typeof site === 'object') return site.name || site.title || site.domain || site.slug || String(site.id || '—')
  return String(site)
}

function pageTypeLabel(value: unknown): string {
  return value === 'landing' ? 'Landing' : value === 'standard' ? 'Standar' : '—'
}

export function PagesListView() {
  const [rows, setRows] = useState<PageRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [q, setQ] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [seoAttention, setSeoAttention] = useState(false)
  const [page, setPage] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [confirm, setConfirm] = useState<ConfirmState>(null)
  const [confirmLoading, setConfirmLoading] = useState(false)

  useEffect(() => {
    const s = parseUrlState()
    setStatus(s.status)
    setQ(s.q)
    setSearchInput(s.q)
    setSeoAttention(s.seoAttention)
    setPage(s.page)
  }, [])

  useEffect(() => {
    syncUrlState({ status, q, page, seoAttention })
  }, [status, q, page, seoAttention])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      params.set('status', status)
      params.set('page', String(page))
      params.set('limit', String(PER_PAGE))
      if (q) params.set('q', q)
      if (seoAttention) params.set('seoAttention', '1')
      const { ok, json } = await fetchJson(`/api/pages-admin-list?${params.toString()}`)
      if (!ok) {
        setError(parseApiError(json, 'Gagal memuat daftar halaman.'))
        setRows([])
        setTotalDocs(0)
        setTotalPages(1)
        return
      }
      setRows(Array.isArray(json?.docs) ? json.docs : [])
      setTotalDocs(Number(json?.totalDocs || 0))
      setTotalPages(Math.max(1, Number(json?.totalPages || 1)))
    } catch (err: any) {
      setError(err?.message || 'Gagal memuat daftar halaman.')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [page, q, seoAttention, status])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  const onSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    setQ(searchInput.trim())
  }

  const onCancelSchedule = async (doc: PageRow) => {
    setConfirmLoading(true)
    setNotice(null)
    try {
      const { ok, json } = await fetchJson('/api/schedule-cancel', {
        method: 'POST',
        body: JSON.stringify({ collection: 'pages', id: doc.id }),
      })
      if (!ok) {
        setError(parseApiError(json, 'Gagal membatalkan jadwal.'))
        return
      }
      const deleted = Number(json?.deleted ?? 0)
      if (deleted === 0) {
        setNotice('Tidak ada jadwal tertunda yang dibatalkan (mungkin sudah diproses). Daftar dimuat ulang.')
      } else {
        setNotice(`Jadwal dibatalkan (${deleted}).`)
      }
      setConfirm(null)
      setReloadKey((k) => k + 1)
    } catch (err: any) {
      setError(err?.message || 'Gagal membatalkan jadwal.')
    } finally {
      setConfirmLoading(false)
    }
  }

  const emptyText = useMemo(() => {
    if (q || seoAttention || status !== 'all') return 'Tidak ada halaman yang cocok dengan filter.'
    return 'Belum ada halaman.'
  }, [q, seoAttention, status])

  return (
    <div style={{ padding: '24px 24px 40px', maxWidth: 1400 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, color: 'var(--theme-text)' }}>Semua Halaman</h1>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--theme-elevation-600)' }}>
            Kelola halaman, status terbit, dan jadwal dari satu daftar.
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
        <form onSubmit={onSubmitSearch} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari judul, slug, ref code, atau deskripsi…"
            aria-label="Cari halaman"
            style={{ minWidth: 280, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--theme-elevation-200)', background: 'var(--theme-input-bg)', color: 'var(--theme-text)' }}
          />
          <button type="submit" style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--theme-elevation-250)', background: 'var(--theme-elevation-50)', cursor: 'pointer', fontWeight: 600 }}>Cari</button>
        </form>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--theme-text)' }}>
          Status
          <select
            value={status}
            onChange={(e) => { setPage(1); setStatus(e.target.value as StatusFilter) }}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--theme-elevation-200)', background: 'var(--theme-input-bg)' }}
          >
            <option value="all">Semua</option>
            <option value="draft">Draf</option>
            <option value="published">Terbit</option>
            <option value="scheduled">Terjadwal</option>
            <option value="unpublished">Belum terbit</option>
          </select>
        </label>
        {seoAttention && (
          <button
            type="button"
            onClick={() => { setSeoAttention(false); setPage(1) }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 9999, border: '1px solid var(--kala-warning-text)', background: 'var(--kala-warning-surface)', color: 'var(--kala-warning-text)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            aria-label="Hapus filter perlu perhatian SEO"
            title="Hapus filter perlu perhatian SEO"
          >
            Perlu perhatian SEO <span aria-hidden="true">×</span>
          </button>
        )}
      </div>

      {notice && <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, background: 'var(--kala-info-surface)', color: 'var(--kala-info-text)', border: '1px solid var(--kala-info-border)', fontSize: 13 }}>{notice}</div>}
      {error && <div role="alert" style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, background: 'var(--kala-danger-surface)', color: 'var(--kala-danger-text)', border: '1px solid var(--kala-danger-border)', fontSize: 13 }}>{error}</div>}

      <div style={{ overflowX: 'auto', border: '1px solid var(--theme-elevation-150)', borderRadius: 12, background: 'var(--theme-elevation-0)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', background: 'var(--theme-elevation-50)', color: 'var(--theme-elevation-600)' }}>
              {['Judul', 'Situs', 'Slug', 'Tipe Halaman', 'Skor SEO', 'Terakhir Diubah', 'Aksi'].map((h) => (
                <th key={h} style={{ padding: '10px 12px', borderBottom: '1px solid var(--theme-elevation-150)', fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} style={{ padding: 24, color: 'var(--theme-elevation-500)' }}>Memuat daftar halaman…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} style={{ padding: 24, color: 'var(--theme-elevation-500)' }}>{emptyText}</td></tr>
            ) : (
              rows.map((doc) => {
                const seoScore = doc?.seoAudit && typeof doc.seoAudit.score === 'number' ? doc.seoAudit.score : null
                return (
                  <tr key={String(doc.id)} style={{ borderBottom: '1px solid var(--theme-elevation-100)' }}>
                    <td style={{ padding: '10px 12px', minWidth: 260 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <a href={`/admin/collections/pages/${doc.id}`} style={{ color: 'var(--theme-text)', fontWeight: 700, textDecoration: 'none' }}>
                          {doc.title || 'Tanpa Judul'}
                        </a>
                        <div><ScheduleBadge isPublished={Boolean(doc._publishedDisplay)} event={doc._schedule || null} /></div>
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{siteLabel(doc)}</td>
                    <td style={{ padding: '10px 12px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 }}>{doc.slug || '—'}</td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{pageTypeLabel(doc.pageType)}</td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{seoScore === null ? '—' : seoScore}</td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{formatModified(doc.updatedAt)}</td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <a href={`/admin/collections/pages/${doc.id}`} style={{ color: 'var(--theme-success-700)', fontWeight: 700, textDecoration: 'none' }}>Edit</a>
                        {doc._schedule ? (
                          <button
                            type="button"
                            onClick={() => { setError(null); setConfirm({ kind: 'cancelSchedule', doc }) }}
                            style={{ padding: 0, border: 'none', background: 'none', color: 'var(--kala-danger-text)', cursor: 'pointer', fontWeight: 600 }}
                          >
                            Batalkan Jadwal
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 14, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12, color: 'var(--theme-elevation-600)' }}>
          Menampilkan {rows.length} dari {totalDocs} halaman. Halaman {page} dari {totalPages}.
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid var(--theme-elevation-200)', background: 'var(--theme-elevation-0)', cursor: page <= 1 || loading ? 'not-allowed' : 'pointer', opacity: page <= 1 || loading ? 0.5 : 1 }}
          >
            Sebelumnya
          </button>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid var(--theme-elevation-200)', background: 'var(--theme-elevation-0)', cursor: page >= totalPages || loading ? 'not-allowed' : 'pointer', opacity: page >= totalPages || loading ? 0.5 : 1 }}
          >
            Berikutnya
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirm?.kind === 'cancelSchedule'}
        title="Batalkan jadwal?"
        description={confirm?.kind === 'cancelSchedule' ? `Jadwal terbit/turun untuk "${confirm.doc?.title || 'halaman ini'}" akan dibatalkan.` : ''}
        confirmLabel="Ya, batalkan jadwal"
        cancelLabel="Batal"
        variant="danger"
        confirmDisabled={confirmLoading}
        onConfirm={() => { if (confirm?.kind === 'cancelSchedule') void onCancelSchedule(confirm.doc) }}
        onCancel={() => { if (!confirmLoading) setConfirm(null) }}
      />
    </div>
  )
}

export default PagesListView
