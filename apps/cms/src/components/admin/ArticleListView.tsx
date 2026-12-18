'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { deriveScheduleDisplay, type ScheduledEvent } from '../../lib/scheduleDisplay'

/**
 * Daftar artikel ala WordPress: kolom Title/Author/Categories/Tags/Date,
 * aksi baris saat hover di bawah judul, dan Quick Edit inline.
 *
 * Semua aksi memakai REST API Payload yang sama dengan panel admin
 * (cookie sesi masuk ikut terkirim), jadi aturan akses & validasi
 * publikasi artikel tetap berlaku apa adanya.
 */

type ArticleRow = Record<string, any> & {
  _schedule?: ScheduledEvent | null
  _listStatus?: string
  _publishedDisplay?: boolean
}

type StatusFilter = 'all' | 'draft' | 'published' | 'scheduled'

const CATEGORIES: Array<{ value: string; label: string }> = [
  { value: 'bayi', label: 'Bayi & Newborn' },
  { value: 'ibu-menyusui', label: 'Ibu Menyusui & Postpartum' },
  { value: 'layanan', label: 'Layanan & Paket Homecare' },
  { value: 'kehamilan', label: 'Kehamilan & Persiapan Lahir' },
]

const PER_PAGE = 25

function categoryLabel(value: string): string {
  return CATEGORIES.find((c) => c.value === value)?.label || value || '—'
}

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

function toLocalInputValue(value?: string): string {
  if (!value) return ''
  const d = new Date(value)
  if (isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function parseApiError(json: any, fallback: string): string {
  const first = json?.errors?.[0]
  const fieldErrors = first?.data?.errors
  if (Array.isArray(fieldErrors) && fieldErrors.length > 0) {
    return fieldErrors.map((e: any) => e?.message || '').filter(Boolean).join(' ')
  }
  return first?.message || json?.message || fallback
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

function stripImmutable(doc: Record<string, any>): Record<string, any> {
  const copy: Record<string, any> = { ...doc }
  delete copy.id
  delete copy.createdAt
  delete copy.updatedAt
  delete copy.deletedAt
  return copy
}

/** Buang id baris array tersisa (seoAudit.issues) agar duplikasi membuat baris baru. Tags/keywords kini text field. */
function stripArrayRowIds(doc: Record<string, any>): Record<string, any> {
  const copy: Record<string, any> = { ...doc }
  if (copy.seoAudit && Array.isArray(copy.seoAudit.issues)) {
    copy.seoAudit = {
      ...copy.seoAudit,
      issues: copy.seoAudit.issues.map((row: any) => {
        if (!row || typeof row !== 'object') return row
        const { id: _rowId, ...rest } = row
        return rest
      }),
    }
  }
  return copy
}

interface QuickEditForm {
  title: string
  slug: string
  pubDateLocal: string
  category: string
  tagsText: string
  status: 'draft' | 'published'
  isSticky: boolean
}

export const ArticleListView: React.FC = () => {
  const [docs, setDocs] = useState<ArticleRow[]>([])
  const [page, setPage] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<QuickEditForm | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [scheduledByDocId, setScheduledByDocId] = useState<Record<string, ScheduledEvent>>({})

  useEffect(() => {
    const match = document.cookie.match(/(?:^|;\s*)kala_active_site_id=([^;]+)/)
    if (match) setActiveSiteId(decodeURIComponent(match[1]))
  }, [])

  const load = useCallback(
    async (pageNum: number, searchText: string, statusArg: StatusFilter = statusFilter) => {
      setLoading(true)
      setError('')
      const params = new URLSearchParams({
        status: statusArg,
        q: searchText.trim(),
        limit: String(PER_PAGE),
        page: String(pageNum),
      })
      const { ok, json } = await fetchJson(`/api/articles-admin-list?${params.toString()}`)
      if (!ok) {
        setError(parseApiError(json, json?.error || 'Gagal memuat daftar artikel.'))
        setDocs([])
        setScheduledByDocId({})
      } else {
        const rows: ArticleRow[] = Array.isArray(json?.docs) ? json.docs : []
        const nextScheduledByDocId: Record<string, ScheduledEvent> = {}
        rows.forEach((row) => {
          if (row._schedule) nextScheduledByDocId[String(row.id)] = row._schedule
        })
        setScheduledByDocId(nextScheduledByDocId)
        setDocs(rows)
        setTotalDocs(Number(json?.totalDocs || 0))
        setTotalPages(Number(json?.totalPages || 1))
        setPage(Number(json?.page || pageNum))
      }
      setLoading(false)
    },
    [statusFilter]
  )

  useEffect(() => {
    const statusParam = new URLSearchParams(window.location.search).get('status')
    if (statusParam === 'draft' || statusParam === 'published' || statusParam === 'scheduled') {
      setStatusFilter(statusParam)
      void load(1, '', statusParam)
    } else {
      void load(1, '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reload = useCallback(() => load(page, search), [load, page, search])

  const allPageSelected = useMemo(
    () => docs.length > 0 && docs.every((d) => selected.has(String(d.id))),
    [docs, selected]
  )

  const toggleSelectAll = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allPageSelected) docs.forEach((d) => next.delete(String(d.id)))
      else docs.forEach((d) => next.add(String(d.id)))
      return next
    })
  }

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openQuickEdit = (doc: ArticleRow) => {
    setEditingId(String(doc.id))
    setForm({
      title: String(doc.title || ''),
      slug: String(doc.slug || ''),
      pubDateLocal: toLocalInputValue(doc.pubDate),
      category: String(doc.category || 'bayi'),
      tagsText:
        typeof doc.tags === 'string'
          ? doc.tags
          : Array.isArray(doc.tags)
            ? doc.tags.map((t: any) => t?.tag).filter(Boolean).join(', ')
            : '',
      status: (doc._publishedDisplay ?? doc._status === 'published') ? 'published' : 'draft',
      isSticky: Boolean(doc.isSticky),
    })
  }

  const saveQuickEdit = async (doc: ArticleRow) => {
    if (!form) return
    setSaving(true)
    setError('')
    try {
      const { ok: getOk, json: current } = await fetchJson(`/api/articles/${doc.id}?depth=0&draft=true`)
      if (!getOk) throw new Error(parseApiError(current, 'Gagal memuat artikel untuk diedit.'))
      const merged = stripImmutable(current || {})
      merged.title = form.title.trim()
      merged.slug = form.slug.trim()
      merged.pubDate = new Date(form.pubDateLocal).toISOString()
      merged.category = form.category.trim()
      merged.tags = form.tagsText.trim()
      merged.isSticky = form.isSticky
      merged._status = form.status
      merged._expectedUpdatedAt = current?.updatedAt
      const { ok, json } = await fetchJson(`/api/articles/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify(merged),
      })
      if (!ok) throw new Error(parseApiError(json, 'Gagal menyimpan Quick Edit.'))
      setEditingId(null)
      setForm(null)
      setNotice(`Artikel "${merged.title}" berhasil diperbarui.`)
      await reload()
    } catch (err: any) {
      setError(err?.message || 'Gagal menyimpan Quick Edit.')
    } finally {
      setSaving(false)
    }
  }

  const trashDoc = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
    if (!window.confirm(`Pindahkan "${label}" ke Sampah? Artikel dapat dipulihkan dari Sampah selama belum dihapus permanen.`)) return
    setBusyId(String(doc.id))
    setError('')
    const { ok, json } = await fetchJson(`/api/articles/${doc.id}`, { method: 'DELETE' })
    setBusyId(null)
    if (!ok) {
      setError(parseApiError(json, 'Gagal memindahkan artikel ke Sampah.'))
      return
    }
    setNotice(`"${label}" dipindahkan ke Sampah.`)
    await reload()
  }

  const duplicateDoc = async (doc: ArticleRow) => {
    setBusyId(String(doc.id))
    setError('')
    try {
      const { ok: getOk, json: current } = await fetchJson(`/api/articles/${doc.id}?depth=0&draft=true`)
      if (!getOk) throw new Error(parseApiError(current, 'Gagal membaca artikel untuk diduplikasi.'))
      const copy = stripArrayRowIds(stripImmutable(current || {}))
      copy.title = `${String(copy.title || 'Artikel')} (Salinan)`
      copy._status = 'draft'
      const baseSlug = String(copy.slug || 'artikel').replace(/-\d+$/, '')
      let candidate = `${baseSlug}-salinan`
      let suffix = 2
      // Hindari tabrakan indeks unik (site, slug).
      for (;;) {
        const params = new URLSearchParams({ depth: '0', limit: '1', draft: 'true' })
        params.set('where[slug][equals]', candidate)
        const { json: check } = await fetchJson(`/api/articles?${params.toString()}`)
        const exists = Array.isArray(check?.docs) && check.docs.length > 0
        if (!exists) break
        candidate = `${baseSlug}-salinan-${suffix}`
        suffix += 1
        if (suffix > 20) throw new Error('Slug salinan tidak dapat dibuat unik. Ganti slug artikel asli terlebih dahulu.')
      }
      copy.slug = candidate
      const { ok, json } = await fetchJson('/api/articles', {
        method: 'POST',
        body: JSON.stringify(copy),
      })
      if (!ok) throw new Error(parseApiError(json, 'Gagal menduplikasi artikel.'))
      setNotice(`Salinan dibuat sebagai draft: "${copy.title}".`)
      await reload()
    } catch (err: any) {
      setError(err?.message || 'Gagal menduplikasi artikel.')
    } finally {
      setBusyId(null)
    }
  }

  const bulkTrash = async () => {
    const ids = Array.from(selected)
    if (ids.length === 0) return
    if (!window.confirm(`Pindahkan ${ids.length} artikel terpilih ke Sampah?`)) return
    setError('')
    let failed = 0
    for (const id of ids) {
      const { ok } = await fetchJson(`/api/articles/${id}`, { method: 'DELETE' })
      if (!ok) failed += 1
    }
    setSelected(new Set())
    setNotice(failed > 0 ? `Selesai dengan ${failed} kegagalan.` : `${ids.length} artikel dipindahkan ke Sampah.`)
    await reload()
  }

  const bulkPublish = async () => {
    const ids = Array.from(selected)
    if (ids.length === 0) return
    setError('')
    let failed = 0
    for (const id of ids) {
      const { ok: getOk, json: current } = await fetchJson(`/api/articles/${id}?depth=0&draft=true`)
      if (!getOk) {
        failed += 1
        continue
      }
      const merged = stripImmutable(current || {})
      merged._status = 'published'
      merged._expectedUpdatedAt = current?.updatedAt
      const { ok } = await fetchJson(`/api/articles/${id}`, { method: 'PATCH', body: JSON.stringify(merged) })
      if (!ok) failed += 1
    }
    setSelected(new Set())
    setNotice(
      failed > 0
        ? `Sebagian gagal diterbitkan (${failed}). Artikel yang belum lengkap akan ditolak validasi publikasi.`
        : `${ids.length} artikel berhasil diterbitkan.`
    )
    await reload()
  }

  const cancelSchedule = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
    if (!window.confirm(`Batalkan jadwal untuk "${label}"?`)) return
    setBusyId(String(doc.id))
    setError('')
    setNotice('')
    try {
      const { ok, json } = await fetchJson('/api/schedule-cancel', {
        method: 'POST',
        body: JSON.stringify({ collection: 'articles', id: doc.id }),
      })
      if (!ok) throw new Error(parseApiError(json, json?.error || 'Gagal membatalkan jadwal.'))
      const deleted = Number(json?.deleted ?? 0) || 0
      await reload()
      if (deleted > 0) {
        setNotice(`Jadwal untuk "${label}" dibatalkan.`)
      } else {
        setError(
          `Tidak ada jadwal tertunda yang dibatalkan untuk "${label}". Jadwal mungkin sudah terproses atau waktunya sudah lewat.`,
        )
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal membatalkan jadwal.')
    } finally {
      setBusyId(null)
    }
  }

  const publishNow = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
    if (!window.confirm(`Terbitkan "${label}" sekarang? Jadwal tertunda akan dibatalkan.`)) return
    setBusyId(String(doc.id))
    setError('')
    try {
      const { ok: getOk, json: current } = await fetchJson(`/api/articles/${doc.id}?depth=0&draft=true`)
      if (!getOk) throw new Error(parseApiError(current, 'Gagal memuat artikel untuk diterbitkan.'))
      const merged = stripImmutable(current || {})
      merged._status = 'published'
      merged._expectedUpdatedAt = current?.updatedAt
      const { ok, json } = await fetchJson(`/api/articles/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify(merged),
      })
      if (!ok) throw new Error(parseApiError(json, json?.error || 'Gagal menerbitkan artikel sekarang.'))
      setNotice(`"${label}" diterbitkan sekarang.`)
      await reload()
    } catch (err: any) {
      setError(err?.message || 'Gagal menerbitkan artikel sekarang.')
    } finally {
      setBusyId(null)
    }
  }

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setSearch(searchInput)
    void load(1, searchInput)
  }

  return (
    <div className="kala-articles">
      <style>{`
        .kala-articles{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1d2327}
        .kala-articles *{box-sizing:border-box}
        .kala-articles-head{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin:0 0 16px}
        .kala-articles-title{font-size:23px;font-weight:400;margin:0}
        .kala-articles-search{display:flex;gap:8px;align-items:center}
        .kala-articles-input{border:1px solid #8c8f94;border-radius:4px;padding:6px 10px;font-size:14px;min-height:32px;background:#fff;color:#1d2327}
        .kala-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid #2271b1;background:#2271b1;color:#fff;border-radius:4px;padding:6px 14px;font-size:13px;cursor:pointer;text-decoration:none;min-height:32px}
        .kala-btn:hover{background:#135e96}
        .kala-btn.secondary{background:#f6f7f7;color:#2271b1}
        .kala-btn.secondary:hover{background:#f0f0f1;color:#135e96}
        .kala-btn:disabled{opacity:.55;cursor:default}
        .kala-notice{background:#fff;border:1px solid #c3c4c7;border-left:4px solid #00a32a;padding:10px 14px;margin:0 0 14px;font-size:13px}
        .kala-error{background:#fff;border:1px solid #c3c4c7;border-left:4px solid #d63638;padding:10px 14px;margin:0 0 14px;font-size:13px;white-space:pre-wrap}
        .kala-bulk{display:none;gap:8px;align-items:center;margin:0 0 12px;font-size:13px}
        .kala-bulk.show{display:flex}
        .kala-table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #c3c4c7}
        .kala-table th{text-align:left;font-size:14px;font-weight:600;padding:10px;background:#fff;border-bottom:1px solid #c3c4c7}
        .kala-table td{padding:10px;font-size:14px;vertical-align:top;border-bottom:1px solid #f0f0f1}
        .kala-row-actions{opacity:0;font-size:13px;margin-top:4px}
        .kala-table tbody tr:hover .kala-row-actions,.kala-row-actions:focus-within{opacity:1}
        @media (hover:none){.kala-row-actions{opacity:1}}
        .kala-row-actions a,.kala-row-actions button{color:#2271b1;text-decoration:none;background:none;border:0;padding:0;font-size:13px;cursor:pointer}
        .kala-row-actions a:hover,.kala-row-actions button:hover{color:#135e96;text-decoration:underline}
        .kala-row-actions .danger{color:#b32d2e}
        .kala-sep{color:#c3c4c7;margin:0 4px}
        .kala-badge{display:inline-block;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:600}
        .kala-badge.draft{background:#f0f0f1;color:#50575e}
        .kala-badge.published{background:#d7f2e2;color:#0a5c2e}
        .kala-badge.scheduled{background:#fef3c7;color:#b45309}
        .kala-muted{color:#646970;font-size:12px}
        .kala-tags{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .kala-qe{background:#f6f7f7}
        .kala-qe-grid{display:grid;grid-template-columns:1.25fr .8fr 1fr;gap:24px}
        @media (max-width:900px){.kala-qe-grid{grid-template-columns:1fr}}
        .kala-qe label{display:block;font-size:13px;margin:0 0 6px}
        .kala-qe input[type="text"],.kala-qe input[type="datetime-local"],.kala-qe select,.kala-qe textarea{width:100%;border:1px solid #8c8f94;border-radius:4px;padding:7px 10px;font-size:14px;background:#fff;color:#1d2327}
        .kala-qe .field{margin-bottom:14px}
        .kala-qe .hint{color:#646970;font-size:12px;margin-top:4px}
        .kala-qe .checklist{display:flex;flex-direction:column;gap:8px;font-size:14px}
        .kala-qe .checklist label{display:flex;gap:8px;align-items:center;margin:0;font-size:14px}
        .kala-qe-foot{display:flex;gap:8px;margin-top:8px}
        .kala-pager{display:flex;gap:10px;align-items:center;margin-top:14px;font-size:13px}
        .kala-empty{padding:28px;text-align:center;color:#646970;background:#fff;border:1px solid #c3c4c7}
      `}</style>

      <div className="kala-articles-head">
        <h1 className="kala-articles-title">
          Artikel Edukasi
          {activeSiteId ? <span className="kala-muted"> · Situs aktif #{activeSiteId}</span> : null}
        </h1>
        <form className="kala-articles-search" onSubmit={submitSearch}>
          <input
            className="kala-articles-input"
            type="search"
            value={searchInput}
            placeholder="Cari judul artikel…"
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Cari judul artikel"
          />
          <select
            className="kala-articles-input"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value as StatusFilter
              setStatusFilter(next)
              void load(1, search, next)
            }}
            aria-label="Filter status artikel"
          >
            <option value="all">Semua Status</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="scheduled">Terjadwal</option>
          </select>
          <button className="kala-btn secondary" type="submit">
            Cari Artikel
          </button>
          <a className="kala-btn" href="/admin/collections/articles/create">
            Buat Artikel
          </a>
        </form>
      </div>

      {notice ? <div className="kala-notice">{notice}</div> : null}
      {error ? <div className="kala-error">{error}</div> : null}

      <div className={`kala-bulk${selected.size > 0 ? ' show' : ''}`}>
        <strong>{selected.size} terpilih</strong>
        <button className="kala-btn secondary" type="button" onClick={() => void bulkPublish()}>
          Terbitkan
        </button>
        <button className="kala-btn secondary" type="button" onClick={() => void bulkTrash()}>
          Pindahkan ke Sampah
        </button>
        <button className="kala-btn secondary" type="button" onClick={() => setSelected(new Set())}>
          Batal Pilih
        </button>
      </div>

      {loading ? (
        <div className="kala-empty">Memuat artikel…</div>
      ) : docs.length === 0 ? (
        <div className="kala-empty">Tidak ada artikel yang cocok.</div>
      ) : (
        <table className="kala-table">
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input type="checkbox" checked={allPageSelected} onChange={toggleSelectAll} aria-label="Pilih semua di halaman ini" />
              </th>
              <th>Title</th>
              <th style={{ width: 170 }}>Author</th>
              <th style={{ width: 170 }}>Categories</th>
              <th style={{ width: 220 }}>Tags</th>
              <th style={{ width: 200 }}>Date</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((doc) => {
              const id = String(doc.id)
              const isEditing = editingId === id
              const tagsText =
                typeof doc.tags === 'string'
                  ? doc.tags
                  : Array.isArray(doc.tags)
                    ? doc.tags.map((t: any) => t?.tag).filter(Boolean).join(', ')
                    : ''
              const scheduledEvent = scheduledByDocId[id] || doc._schedule || null
              const isPublishedDoc = Boolean(doc._publishedDisplay ?? doc._status === 'published')
              const statusInfo = deriveScheduleDisplay({
                isPublished: isPublishedDoc,
                event: scheduledEvent,
              })
              const showPublishNow = Boolean(
                statusInfo.isScheduled && scheduledEvent?.type === 'publish' && !isPublishedDoc,
              )
              return (
                <React.Fragment key={id}>
                  <tr>
                    <td>
                      <input
                        type="checkbox"
                        checked={selected.has(id)}
                        onChange={() => toggleSelect(id)}
                        aria-label={`Pilih ${doc.title || 'artikel ini'}`}
                      />
                    </td>
                    <td>
                      <a href={`/admin/collections/articles/${id}`} style={{ fontWeight: 600, color: '#1d2327', textDecoration: 'none' }}>
                        {doc.title || '(no title)'}
                      </a>{' '}
                      <span className={`kala-badge ${statusInfo.badgeClass}`}>{statusInfo.label}</span>
                      {doc.isSticky ? <span className="kala-badge draft">Sticky</span> : null}
                      <div className="kala-row-actions">
                        <a href={`/admin/collections/articles/${id}`}>Edit</a>
                        <span className="kala-sep">|</span>
                        <button type="button" onClick={() => (isEditing ? (setEditingId(null), setForm(null)) : openQuickEdit(doc))}>
                          Quick Edit
                        </button>
                        <span className="kala-sep">|</span>
                        <button type="button" className="danger" disabled={busyId === id} onClick={() => void trashDoc(doc)}>
                          Trash
                        </button>
                        <span className="kala-sep">|</span>
                        <a href={`/api/preview-redirect?collection=articles&id=${id}`} target="_blank" rel="noreferrer">
                          Preview
                        </a>
                        {statusInfo.isScheduled ? (
                          <>
                            <span className="kala-sep">|</span>
                            <button type="button" disabled={busyId === id} onClick={() => void cancelSchedule(doc)}>
                              Batalkan Jadwal
                            </button>
                            {showPublishNow ? (
                              <>
                                <span className="kala-sep">|</span>
                                <button type="button" disabled={busyId === id} onClick={() => void publishNow(doc)}>
                                  Terbitkan Sekarang
                                </button>
                              </>
                            ) : null}
                          </>
                        ) : null}
                        <span className="kala-sep">|</span>
                        <button type="button" disabled={busyId === id} onClick={() => void duplicateDoc(doc)}>
                          Duplicate
                        </button>
                      </div>
                    </td>
                    <td>{doc.author || '—'}</td>
                    <td>{categoryLabel(String(doc.category || ''))}</td>
                    <td>
                      <div className="kala-tags" title={tagsText}>
                        {tagsText || '—'}
                      </div>
                    </td>
                    <td>
                      <div>{statusInfo.label}</div>
                      {statusInfo.detail ? <div className="kala-muted">{statusInfo.detail}</div> : null}
                      <div className="kala-muted">Last Modified</div>
                      <div>{formatModified(doc.updatedAt)}</div>
                    </td>
                  </tr>
                  {isEditing && form ? (
                    <tr className="kala-qe">
                      <td colSpan={6}>
                        <div style={{ fontWeight: 600, letterSpacing: 0.4, marginBottom: 14 }}>QUICK EDIT</div>
                        <div className="kala-qe-grid">
                          <div>
                            <div className="field">
                              <label htmlFor={`qe-title-${id}`}>Title</label>
                              <input
                                id={`qe-title-${id}`}
                                type="text"
                                value={form.title}
                                onChange={(e) => setForm({ ...form, title: e.target.value })}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`qe-slug-${id}`}>Slug</label>
                              <input
                                id={`qe-slug-${id}`}
                                type="text"
                                value={form.slug}
                                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`qe-date-${id}`}>Date</label>
                              <input
                                id={`qe-date-${id}`}
                                type="datetime-local"
                                step={60}
                                value={form.pubDateLocal}
                                onChange={(e) => setForm({ ...form, pubDateLocal: e.target.value })}
                              />
                            </div>
                          </div>
                          <div>
                            <label htmlFor={`qe-category-${id}`}>Categories</label>
                            <input
                              id={`qe-category-${id}`}
                              type="text"
                              list="qe-category-suggestions"
                              value={form.category}
                              placeholder="Pilih atau ketik kategori baru…"
                              onChange={(e) => setForm({ ...form, category: e.target.value.trim() })}
                            />
                            <datalist id="qe-category-suggestions">
                              {CATEGORIES.map((cat) => (
                                <option key={cat.value} value={cat.value} label={cat.label} />
                              ))}
                            </datalist>
                            <div className="hint">
                              Satu kategori utama per artikel (dipakai breadcrumb). Belum ada kategorinya? Ketik slug
                              kategori baru, mis. "balita-sehat".
                            </div>
                          </div>
                          <div>
                            <div className="field">
                              <label htmlFor={`qe-tags-${id}`}>Tags</label>
                              <textarea
                                id={`qe-tags-${id}`}
                                rows={3}
                                value={form.tagsText}
                                onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                              />
                              <div className="hint">Separate tags with commas</div>
                            </div>
                            <div className="field">
                              <label htmlFor={`qe-status-${id}`}>Status</label>
                              <select
                                id={`qe-status-${id}`}
                                value={form.status}
                                onChange={(e) => setForm({ ...form, status: e.target.value as 'draft' | 'published' })}
                              >
                                <option value="draft">Draft</option>
                                <option value="published">Published</option>
                              </select>
                              {statusInfo.isScheduled ? (
                                <div className="hint">Mengubah status manual akan membatalkan jadwal tertunda.</div>
                              ) : null}
                            </div>
                            <label>
                              <input
                                type="checkbox"
                                checked={form.isSticky}
                                onChange={(e) => setForm({ ...form, isSticky: e.target.checked })}
                              />{' '}
                              Make this post sticky
                            </label>
                          </div>
                        </div>
                        <div className="kala-qe-foot">
                          <button className="kala-btn" type="button" disabled={saving} onClick={() => void saveQuickEdit(doc)}>
                            {saving ? 'Menyimpan…' : 'Update'}
                          </button>
                          <button
                            className="kala-btn secondary"
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setEditingId(null)
                              setForm(null)
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              )
            })}
          </tbody>
        </table>
      )}

      <div className="kala-pager">
        <button className="kala-btn secondary" type="button" disabled={page <= 1 || loading} onClick={() => void load(page - 1, search)}>
          ← Sebelumnya
        </button>
        <span>
          Halaman {page} dari {totalPages} · {totalDocs} artikel
        </span>
        <button
          className="kala-btn secondary"
          type="button"
          disabled={page >= totalPages || loading}
          onClick={() => void load(page + 1, search)}
        >
          Berikutnya →
        </button>
      </div>
    </div>
  )
}
