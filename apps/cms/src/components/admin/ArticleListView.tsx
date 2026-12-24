'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  deriveScheduleDisplay,
  formatScheduleTimeWIB,
  type ScheduledEvent,
} from '../../lib/scheduleDisplay'
import {
  isFuturePublishDate,
  parsePublishDate,
  toDateTimeLocalValue,
} from '../../lib/articleSchedule'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * Daftar artikel ala WordPress: kolom Title/Author/Categories/Tags/Date,
 * aksi baris saat hover di bawah judul, dan Edit Cepat inline.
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

type StatusFilter = 'all' | 'draft' | 'published' | 'scheduled' | 'unpublished'

type ConfirmState =
  | { kind: 'trash'; doc: ArticleRow }
  | { kind: 'bulkTrash' }
  | { kind: 'cancelSchedule'; doc: ArticleRow }
  | { kind: 'publishNow'; doc: ArticleRow }
  | { kind: 'restore'; doc: ArticleRow }
  | { kind: 'permanentDelete'; doc: ArticleRow }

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
  const [seoAttention, setSeoAttention] = useState(false)
  const [scheduledByDocId, setScheduledByDocId] = useState<Record<string, ScheduledEvent>>({})
  const [viewTrash, setViewTrash] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [permanentDeleteInput, setPermanentDeleteInput] = useState('')

  useEffect(() => {
    const match = document.cookie.match(/(?:^|;\s*)kala_active_site_id=([^;]+)/)
    if (match) setActiveSiteId(decodeURIComponent(match[1]))
  }, [])

  const load = useCallback(
    async (
      pageNum: number,
      searchText: string,
      statusArg: StatusFilter = statusFilter,
      trashArg: boolean = viewTrash,
      seoAttentionArg: boolean = seoAttention,
    ) => {
      setLoading(true)
      setError('')
      const params = new URLSearchParams({
        status: statusArg,
        q: searchText.trim(),
        limit: String(PER_PAGE),
        page: String(pageNum),
      })
      if (trashArg) params.set('trash', 'true')
      if (seoAttentionArg) params.set('seoAttention', '1')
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
    [statusFilter, viewTrash, seoAttention]
  )

  useEffect(() => {
    const url = new URL(window.location.href)
    const viewParam = url.searchParams.get('view')
    const statusParam = url.searchParams.get('status')
    const seoAttentionParam = (url.searchParams.get('seoAttention') || '').trim().toLowerCase()
    const trashMode = viewParam === 'trash'
    const nextStatus: StatusFilter =
      statusParam === 'draft' ||
      statusParam === 'published' ||
      statusParam === 'scheduled' ||
      statusParam === 'unpublished'
        ? statusParam
        : 'all'
    const nextSeoAttention = seoAttentionParam === '1' || seoAttentionParam === 'true'
    setViewTrash(trashMode)
    setStatusFilter(nextStatus)
    setSeoAttention(nextSeoAttention)
    void load(1, '', nextStatus, trashMode, nextSeoAttention)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reload = useCallback(
    () => load(page, search, statusFilter, viewTrash, seoAttention),
    [load, page, search, statusFilter, viewTrash, seoAttention],
  )

  const syncUrl = useCallback((nextTrash: boolean, nextStatus: StatusFilter, nextSeoAttention: boolean) => {
    const url = new URL(window.location.href)
    if (nextTrash) url.searchParams.set('view', 'trash')
    else url.searchParams.delete('view')
    if (nextStatus === 'all') url.searchParams.delete('status')
    else url.searchParams.set('status', nextStatus)
    if (nextSeoAttention) url.searchParams.set('seoAttention', '1')
    else url.searchParams.delete('seoAttention')
    window.history.replaceState({}, '', url.toString())
  }, [])

  const switchView = (nextTrash: boolean) => {
    setViewTrash(nextTrash)
    setSelected(new Set())
    setEditingId(null)
    setForm(null)
    setError('')
    setNotice('')
    syncUrl(nextTrash, statusFilter, seoAttention)
    void load(1, search, statusFilter, nextTrash, seoAttention)
  }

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
    const isPublishedOrScheduled =
      Boolean(doc._publishedDisplay ?? doc._status === 'published') ||
      doc._listStatus === 'scheduled' ||
      Boolean(doc._schedule)
    setForm({
      title: String(doc.title || ''),
      slug: String(doc.slug || ''),
      pubDateLocal: toDateTimeLocalValue(doc.pubDate),
      category: String(doc.category || 'bayi'),
      tagsText:
        typeof doc.tags === 'string'
          ? doc.tags
          : Array.isArray(doc.tags)
            ? doc.tags.map((t: any) => t?.tag).filter(Boolean).join(', ')
            : '',
      status: isPublishedOrScheduled ? 'published' : 'draft',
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
      const pubDate = parsePublishDate(form.pubDateLocal)
      if (!pubDate) throw new Error('Tanggal terbit tidak valid. Periksa kembali format tanggal dan jam.')
      const future = isFuturePublishDate(pubDate)
      const merged = stripImmutable(current || {})
      merged.title = form.title.trim()
      merged.slug = form.slug.trim()
      merged.pubDate = pubDate.toISOString()
      merged.category = form.category.trim()
      merged.tags = form.tagsText.trim()
      merged.isSticky = form.isSticky
      // Tanggal di masa depan = jadwalkan terbit otomatis (simpan sebagai draf),
      // walau artikel sudah pernah terbit; versi live tetap tayang sampai jadwal tiba.
      merged._status = future ? 'draft' : form.status
      merged._expectedUpdatedAt = current?.updatedAt
      const endpoint = future ? `/api/articles/${doc.id}?draft=true` : `/api/articles/${doc.id}`
      const { ok, json } = await fetchJson(endpoint, {
        method: 'PATCH',
        body: JSON.stringify(merged),
      })
      if (!ok) throw new Error(parseApiError(json, 'Gagal menyimpan Edit Cepat.'))
      setEditingId(null)
      setForm(null)
      setNotice(
        future
          ? `Artikel "${merged.title}" dijadwalkan terbit pada ${formatScheduleTimeWIB(pubDate.toISOString())}.`
          : `Artikel "${merged.title}" berhasil diperbarui.`,
      )
      await reload()
    } catch (err: any) {
      setError(err?.message || 'Gagal menyimpan Edit Cepat.')
    } finally {
      setSaving(false)
    }
  }

  const askTrashDoc = (doc: ArticleRow) => {
    setError('')
    setConfirm({ kind: 'trash', doc })
  }

  const trashDoc = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
    setBusyId(String(doc.id))
    setError('')
    const { ok, json } = await fetchJson(`/api/articles/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ deletedAt: new Date().toISOString() }),
    })
    setBusyId(null)
    if (!ok) {
      setError(parseApiError(json, 'Gagal memindahkan artikel ke Sampah.'))
      return
    }
    setNotice(`"${label}" dipindahkan ke Sampah. Artikel bisa dipulihkan dari Sampah.`)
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

  const askBulkTrash = () => {
    if (selected.size === 0) return
    setError('')
    setConfirm({ kind: 'bulkTrash' })
  }

  const bulkTrash = async () => {
    const ids = Array.from(selected)
    if (ids.length === 0) return
    setError('')
    let failed = 0
    let succeeded = 0
    for (const id of ids) {
      const { ok } = await fetchJson(`/api/articles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ deletedAt: new Date().toISOString() }),
      })
      if (!ok) failed += 1
      else succeeded += 1
    }
    setSelected(new Set())
    setNotice(
      failed > 0
        ? `${succeeded} artikel dipindahkan ke Sampah, ${failed} gagal.`
        : `${succeeded} artikel dipindahkan ke Sampah. Artikel bisa dipulihkan dari Sampah.`
    )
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

  const askCancelSchedule = (doc: ArticleRow) => {
    setError('')
    setNotice('')
    setConfirm({ kind: 'cancelSchedule', doc })
  }

  const cancelSchedule = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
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
          `Tidak ada jadwal tertunda yang dibatalkan untuk "${label}". Jadwal mungkin sudah terproses atau waktunya sudah lewat.`
        )
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal membatalkan jadwal.')
    } finally {
      setBusyId(null)
    }
  }

  const askPublishNow = (doc: ArticleRow) => {
    setError('')
    setConfirm({ kind: 'publishNow', doc })
  }

  const publishNow = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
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

  const askRestore = (doc: ArticleRow) => {
    setError('')
    setConfirm({ kind: 'restore', doc })
  }

  const restoreDoc = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
    setBusyId(String(doc.id))
    setError('')
    const { ok, json } = await fetchJson(`/api/articles/${doc.id}?trash=true`, {
      method: 'PATCH',
      body: JSON.stringify({ deletedAt: null, _status: 'draft' }),
    })
    setBusyId(null)
    if (!ok) {
      setError(parseApiError(json, 'Gagal memulihkan artikel dari Sampah.'))
      return
    }
    setNotice(`"${label}" dipulihkan sebagai Draf. Jadwal lama tidak dipulihkan.`)
    await reload()
  }

  const askPermanentDelete = (doc: ArticleRow) => {
    setError('')
    setPermanentDeleteInput('')
    setConfirm({ kind: 'permanentDelete', doc })
  }

  const permanentDeleteDoc = async (doc: ArticleRow) => {
    const label = doc.title || '(no title)'
    setBusyId(String(doc.id))
    setError('')
    const { ok, json } = await fetchJson(`/api/articles/${doc.id}?trash=true`, {
      method: 'DELETE',
    })
    setBusyId(null)
    if (!ok) {
      setError(parseApiError(json, 'Gagal menghapus permanen artikel.'))
      return
    }
    setNotice(`"${label}" dihapus permanen.`)
    await reload()
  }

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setSearch(searchInput)
    syncUrl(viewTrash, statusFilter, seoAttention)
    void load(1, searchInput, statusFilter, viewTrash, seoAttention)
  }

  const clearFilters = () => {
    setSearchInput('')
    setSearch('')
    setStatusFilter('all')
    setSeoAttention(false)
    syncUrl(viewTrash, 'all', false)
    void load(1, '', 'all', viewTrash, false)
  }

  const closeConfirm = () => {
    setConfirm(null)
    setPermanentDeleteInput('')
  }

  const runConfirm = async () => {
    if (!confirm) return
    const current = confirm
    closeConfirm()
    if (current.kind === 'trash') await trashDoc(current.doc)
    else if (current.kind === 'bulkTrash') await bulkTrash()
    else if (current.kind === 'cancelSchedule') await cancelSchedule(current.doc)
    else if (current.kind === 'publishNow') await publishNow(current.doc)
    else if (current.kind === 'restore') await restoreDoc(current.doc)
    else if (current.kind === 'permanentDelete') await permanentDeleteDoc(current.doc)
  }

  const confirmTitle = (() => {
    if (!confirm) return ''
    if (confirm.kind === 'trash') return 'Pindahkan ke Sampah?'
    if (confirm.kind === 'bulkTrash') return 'Pindahkan artikel terpilih ke Sampah?'
    if (confirm.kind === 'cancelSchedule') return 'Batalkan jadwal?'
    if (confirm.kind === 'publishNow') return 'Terbitkan sekarang?'
    if (confirm.kind === 'restore') return 'Pulihkan artikel?'
    return 'Hapus permanen artikel?'
  })()

  const confirmDescription = (() => {
    if (!confirm) return ''
    if (confirm.kind === 'trash') {
      const label = confirm.doc.title || '(no title)'
      return `"${label}" akan dipindahkan ke Sampah. Artikel bisa dipulihkan dari Sampah.`
    }
    if (confirm.kind === 'bulkTrash') {
      return `${selected.size} artikel terpilih akan dipindahkan ke Sampah. Artikel bisa dipulihkan dari Sampah.`
    }
    if (confirm.kind === 'cancelSchedule') {
      const label = confirm.doc.title || '(no title)'
      return `Jadwal tertunda untuk "${label}" akan dibatalkan.`
    }
    if (confirm.kind === 'publishNow') {
      const label = confirm.doc.title || '(no title)'
      return `"${label}" akan diterbitkan sekarang. Jadwal tertunda akan dibatalkan.`
    }
    if (confirm.kind === 'restore') {
      const label = confirm.doc.title || '(no title)'
      return `"${label}" akan dipulihkan sebagai Draf. Jadwal lama tidak dipulihkan.`
    }
    const label = confirm.doc.title || '(no title)'
    return `"${label}" akan dihapus permanen. Tindakan ini tidak dapat dipulihkan. Versi dan jadwal ikut terhapus.`
  })()

  const confirmLabel = (() => {
    if (!confirm) return 'Lanjutkan'
    if (confirm.kind === 'trash' || confirm.kind === 'bulkTrash') return 'Pindahkan ke Sampah'
    if (confirm.kind === 'cancelSchedule') return 'Batalkan Jadwal'
    if (confirm.kind === 'publishNow') return 'Terbitkan Sekarang'
    if (confirm.kind === 'restore') return 'Pulihkan'
    return 'Hapus Permanen'
  })()

  const permanentDeleteExpected = confirm?.kind === 'permanentDelete'
    ? String(confirm.doc.slug || confirm.doc.title || '').trim()
    : ''
  const permanentDeleteMatched = confirm?.kind !== 'permanentDelete'
    ? true
    : permanentDeleteInput.trim() === permanentDeleteExpected && permanentDeleteExpected.length > 0

  return (
    <div className="kala-articles">
      <style>{`
        .kala-articles{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:var(--theme-elevation-900)}
        .kala-articles *{box-sizing:border-box}
        .kala-articles-head{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin:0 0 16px}
        .kala-articles-title{font-size:23px;font-weight:400;margin:0}
        .kala-articles-search{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
        .kala-articles-input{border:1px solid var(--theme-elevation-400);border-radius:4px;padding:6px 10px;font-size:14px;min-height:32px;background:var(--theme-elevation-0);color:var(--theme-elevation-900)}
        .kala-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--kala-info-text);background:var(--kala-info-text);color:var(--theme-elevation-0);border-radius:4px;padding:6px 14px;font-size:13px;cursor:pointer;text-decoration:none;min-height:32px}
        .kala-btn:hover{background:var(--kala-info-text)}
        .kala-btn.secondary{background:var(--theme-elevation-50);color:var(--kala-info-text)}
        .kala-btn.secondary:hover{background:var(--theme-elevation-100);color:var(--kala-info-text)}
        .kala-btn:disabled{opacity:.55;cursor:default}
        .kala-notice{background:var(--theme-elevation-0);border:1px solid var(--theme-elevation-200);border-left:4px solid var(--kala-success-text);padding:10px 14px;margin:0 0 14px;font-size:13px}
        .kala-error{background:var(--theme-elevation-0);border:1px solid var(--theme-elevation-200);border-left:4px solid var(--kala-danger-text);padding:10px 14px;margin:0 0 14px;font-size:13px;white-space:pre-wrap}
        .kala-bulk{display:none;gap:8px;align-items:center;margin:0 0 12px;font-size:13px}
        .kala-bulk.show{display:flex}
        .kala-table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
        .kala-table{width:100%;min-width:920px;border-collapse:collapse;background:var(--theme-elevation-0);border:1px solid var(--theme-elevation-200)}
        .kala-table th{text-align:left;font-size:14px;font-weight:600;padding:10px;background:var(--theme-elevation-0);border-bottom:1px solid var(--theme-elevation-200)}
        .kala-table td{padding:10px;font-size:14px;vertical-align:top;border-bottom:1px solid var(--theme-elevation-100)}
        .kala-row-actions{opacity:0;font-size:13px;margin-top:4px}
        .kala-table tbody tr:hover .kala-row-actions,.kala-row-actions:focus-within{opacity:1}
        @media (hover:none){.kala-row-actions{opacity:1}}
        .kala-row-actions a,.kala-row-actions button{color:var(--kala-info-text);text-decoration:none;background:none;border:0;padding:0;font-size:13px;cursor:pointer}
        .kala-row-actions a:hover,.kala-row-actions button:hover{color:var(--kala-info-text);text-decoration:underline}
        .kala-row-actions .danger{color:var(--kala-danger-text)}
        .kala-sep{color:var(--theme-elevation-200);margin:0 4px}
        .kala-badge{display:inline-block;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:600}
        .kala-badge.draft{background:var(--theme-elevation-100);color:var(--theme-elevation-600)}
        .kala-badge.published{background:var(--kala-success-surface);color:var(--kala-success-text)}
        .kala-badge.scheduled{background:var(--kala-warning-surface);color:var(--kala-warning-text)}
        .kala-muted{color:var(--theme-elevation-500);font-size:12px}
        .kala-tags{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .kala-qe{background:var(--theme-elevation-50)}
        .kala-qe-grid{display:grid;grid-template-columns:1.25fr .8fr 1fr;gap:24px}
        @media (max-width:900px){.kala-qe-grid{grid-template-columns:1fr}}
        .kala-qe label{display:block;font-size:13px;margin:0 0 6px}
        .kala-qe input[type="text"],.kala-qe input[type="datetime-local"],.kala-qe select,.kala-qe textarea{width:100%;border:1px solid var(--theme-elevation-400);border-radius:4px;padding:7px 10px;font-size:14px;background:var(--theme-elevation-0);color:var(--theme-elevation-900)}
        .kala-qe .field{margin-bottom:14px}
        .kala-qe .hint{color:var(--theme-elevation-500);font-size:12px;margin-top:4px}
        .kala-qe .checklist{display:flex;flex-direction:column;gap:8px;font-size:14px}
        .kala-qe .checklist label{display:flex;gap:8px;align-items:center;margin:0;font-size:14px}
        .kala-qe-foot{display:flex;gap:8px;margin-top:8px}
        .kala-pager{display:flex;gap:10px;align-items:center;margin-top:14px;font-size:13px}
        .kala-empty{padding:28px;text-align:center;color:var(--theme-elevation-500);background:var(--theme-elevation-0);border:1px solid var(--theme-elevation-200)}
        .kala-view-toggle{display:flex;gap:8px;align-items:center;margin:0 0 12px;font-size:13px}
        .kala-view-toggle button{background:none;border:0;padding:0;color:var(--kala-info-text);cursor:pointer;font-size:13px}
        .kala-view-toggle button[aria-current="page"]{color:var(--theme-elevation-900);font-weight:600}
        .kala-view-toggle button:hover{text-decoration:underline}
      `}</style>

      <div className="kala-articles-head">
        <h1 className="kala-articles-title">
          {viewTrash ? 'Sampah Artikel' : 'Artikel Edukasi'}
          {activeSiteId ? <span className="kala-muted"> · Situs aktif #{activeSiteId}</span> : null}
        </h1>
        <form className="kala-articles-search" onSubmit={submitSearch}>
          <input
            className="kala-articles-input"
            type="search"
            value={searchInput}
            placeholder="Cari judul, slug, penulis, tag, kategori..."
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Cari artikel (judul, slug, penulis, tag, kategori)"
          />
          <select
            className="kala-articles-input"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value as StatusFilter
              setStatusFilter(next)
              syncUrl(viewTrash, next, seoAttention)
              void load(1, search, next, viewTrash, seoAttention)
            }}
            aria-label="Filter status artikel"
          >
            <option value="all">Semua Status</option>
            <option value="draft">Draf</option>
            <option value="published">Terbit</option>
            <option value="scheduled">Terjadwal</option>
            <option value="unpublished">Belum terbit</option>
          </select>
          <button className="kala-btn secondary" type="submit">
            Cari Artikel
          </button>
          {!viewTrash ? (
            <a className="kala-btn" href="/admin/collections/articles/create">
              Buat Artikel
            </a>
          ) : null}
        </form>
      </div>

      <div className="kala-view-toggle" aria-label="Tampilan daftar artikel">
        <button type="button" aria-current={!viewTrash ? 'page' : undefined} onClick={() => switchView(false)}>
          Semua Artikel
        </button>
        <span className="kala-sep">|</span>
        <button type="button" aria-current={viewTrash ? 'page' : undefined} onClick={() => switchView(true)}>
          Sampah
        </button>
      </div>

      {seoAttention && !viewTrash ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '0 0 12px', fontSize: 13 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--kala-warning-surface)', color: 'var(--kala-warning-text)', border: '1px solid var(--kala-warning-border)', borderRadius: 999, padding: '4px 10px', fontWeight: 600 }}>
            Perlu perhatian SEO
            <button
              type="button"
              aria-label="Hapus filter Perlu perhatian SEO"
              onClick={() => {
                setSeoAttention(false)
                syncUrl(viewTrash, statusFilter, false)
                void load(1, search, statusFilter, viewTrash, false)
              }}
              style={{ background: 'none', border: 0, cursor: 'pointer', color: 'var(--kala-warning-text)', fontWeight: 700, padding: 0, lineHeight: 1 }}
            >
              ×
            </button>
          </span>
        </div>
      ) : null}

      {notice ? <div className="kala-notice">{notice}</div> : null}
      {error ? <div className="kala-error">{error}</div> : null}

      {!viewTrash ? (
        <div className={`kala-bulk${selected.size > 0 ? ' show' : ''}`}>
          <strong>{selected.size} terpilih</strong>
          <button className="kala-btn secondary" type="button" onClick={() => void bulkPublish()}>
            Terbitkan
          </button>
          <button className="kala-btn secondary" type="button" onClick={askBulkTrash}>
            Pindahkan ke Sampah
          </button>
          <button className="kala-btn secondary" type="button" onClick={() => setSelected(new Set())}>
            Batal Pilih
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="kala-empty">Memuat artikel...</div>
      ) : docs.length === 0 ? (
        <div className="kala-empty">
          {viewTrash ? (
            'Tidak ada artikel di Sampah.'
          ) : (search.trim() || statusFilter !== 'all' || seoAttention) ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <span>Tidak ada artikel yang cocok. Coba hapus filter.</span>
              <button className="kala-btn secondary" type="button" onClick={clearFilters}>
                Reset filter
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <span>Belum ada artikel.</span>
              <a className="kala-btn" href="/admin/collections/articles/create">
                Buat Artikel
              </a>
            </div>
          )}
        </div>
      ) : (
        <div className="kala-table-wrap">
        <table className="kala-table">
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input type="checkbox" checked={allPageSelected} onChange={toggleSelectAll} aria-label="Pilih semua di halaman ini" />
              </th>
              <th>Judul</th>
              <th style={{ width: 170 }}>Penulis</th>
              <th style={{ width: 170 }}>Kategori</th>
              <th style={{ width: 220 }}>Tag</th>
              <th style={{ width: 220 }}>Tanggal Terbit</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((doc) => {
              const id = String(doc.id)
              const isEditing = !viewTrash && editingId === id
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
                      <a href={`/admin/collections/articles/${id}`} style={{ fontWeight: 600, color: 'var(--theme-elevation-900)', textDecoration: 'none' }}>
                        {doc.title || '(no title)'}
                      </a>{' '}
                      <span className={`kala-badge ${statusInfo.badgeClass}`}>{statusInfo.label}</span>
                      {doc._hasDraftChanges ? (
                        <span
                          className="kala-badge draft"
                          title="Ada perubahan draf yang belum diterbitkan"
                        >
                          Ada Perubahan Draf
                        </span>
                      ) : null}
                      {doc.isSticky ? <span className="kala-badge draft">Sticky</span> : null}
                      <div className="kala-row-actions">
                        {viewTrash ? (
                          <>
                            <button type="button" disabled={busyId === id} onClick={() => askRestore(doc)}>
                              Pulihkan
                            </button>
                            <span className="kala-sep">|</span>
                            <button type="button" className="danger" disabled={busyId === id} onClick={() => askPermanentDelete(doc)}>
                              Hapus Permanen
                            </button>
                          </>
                        ) : (
                          <>
                            <a href={`/admin/collections/articles/${id}`}>Edit</a>
                            <span className="kala-sep">|</span>
                            <button type="button" onClick={() => (isEditing ? (setEditingId(null), setForm(null)) : openQuickEdit(doc))}>
                              Edit Cepat
                            </button>
                            <span className="kala-sep">|</span>
                            <button type="button" className="danger" disabled={busyId === id} onClick={() => askTrashDoc(doc)}>
                              Pindahkan ke Sampah
                            </button>
                            <span className="kala-sep">|</span>
                            <a href={`/api/preview-redirect?collection=articles&id=${id}`} target="_blank" rel="noreferrer">
                              Preview
                            </a>
                            {isPublishedDoc && doc.slug ? (
                              <>
                                <span className="kala-sep">|</span>
                                <a
                                  href={`/api/view-redirect?collection=articles&id=${id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Lihat artikel versi terbit di website (live)"
                                >
                                  View
                                </a>
                              </>
                            ) : null}
                            {statusInfo.isScheduled ? (
                              <>
                                <span className="kala-sep">|</span>
                                <button type="button" disabled={busyId === id} onClick={() => askCancelSchedule(doc)}>
                                  Batalkan Jadwal
                                </button>
                                {showPublishNow ? (
                                  <>
                                    <span className="kala-sep">|</span>
                                    <button type="button" disabled={busyId === id} onClick={() => askPublishNow(doc)}>
                                      Terbitkan Sekarang
                                    </button>
                                  </>
                                ) : null}
                              </>
                            ) : null}
                            <span className="kala-sep">|</span>
                            <button type="button" disabled={busyId === id} onClick={() => void duplicateDoc(doc)}>
                              Duplikat
                            </button>
                          </>
                        )}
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
                      <div style={{ fontWeight: 600 }}>
                        {doc.pubDate ? formatScheduleTimeWIB(doc.pubDate) : '—'}
                      </div>
                      {statusInfo.detail ? <div className="kala-muted">{statusInfo.detail}</div> : null}
                      <div className="kala-muted">Diperbarui {formatModified(doc.updatedAt)}</div>
                    </td>
                  </tr>
                  {isEditing && form ? (
                    <tr className="kala-qe">
                      <td colSpan={6}>
                        <div style={{ fontWeight: 600, letterSpacing: 0.4, marginBottom: 14 }}>EDIT CEPAT</div>
                        <div className="kala-qe-grid">
                          <div>
                            <div className="field">
                              <label htmlFor={`qe-title-${id}`}>Judul</label>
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
                              <label htmlFor={`qe-date-${id}`}>Tanggal Terbit</label>
                              <input
                                id={`qe-date-${id}`}
                                type="datetime-local"
                                step={60}
                                value={form.pubDateLocal}
                                onChange={(e) => setForm({ ...form, pubDateLocal: e.target.value })}
                              />
                              <div className="hint">
                                {isFuturePublishDate(parsePublishDate(form.pubDateLocal))
                                  ? `Dijadwalkan terbit otomatis pada ${formatScheduleTimeWIB(
                                      parsePublishDate(form.pubDateLocal)!.toISOString(),
                                    )}.`
                                  : 'Tanggal sekarang/lampau: terbit mengikuti status yang dipilih.'}
                              </div>
                            </div>
                          </div>
                          <div>
                            <label htmlFor={`qe-category-${id}`}>Kategori</label>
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
                              <label htmlFor={`qe-tags-${id}`}>Tag</label>
                              <textarea
                                id={`qe-tags-${id}`}
                                rows={3}
                                value={form.tagsText}
                                onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                              />
                              <div className="hint">Pisahkan tag dengan koma</div>
                            </div>
                            <div className="field">
                              <label htmlFor={`qe-status-${id}`}>Status</label>
                              {isFuturePublishDate(parsePublishDate(form.pubDateLocal)) ? (
                                <>
                                  <div
                                    id={`qe-status-${id}`}
                                    role="status"
                                    style={{
                                      padding: '7px 10px',
                                      borderRadius: 4,
                                      border: '1px solid var(--kala-warning-border)',
                                      background: 'var(--kala-warning-surface)',
                                      color: 'var(--kala-warning-text)',
                                      fontSize: 13,
                                      fontWeight: 600,
                                    }}
                                  >
                                    Terjadwal otomatis
                                  </div>
                                  <div className="hint">
                                    Tanggal di masa depan menentukan jadwal terbit. Tidak perlu pilih status manual.
                                  </div>
                                </>
                              ) : (
                                <>
                                  <select
                                    id={`qe-status-${id}`}
                                    value={form.status}
                                    onChange={(e) => setForm({ ...form, status: e.target.value as 'draft' | 'published' })}
                                  >
                                    <option value="draft">Draf</option>
                                    <option value="published">Terbit</option>
                                  </select>
                                  {statusInfo.isScheduled ? (
                                    <div className="hint">
                                      Mengubah Tanggal Terbit ke waktu lampau akan membatalkan jadwal tertunda.
                                    </div>
                                  ) : null}
                                </>
                              )}
                            </div>
                            <label>
                              <input
                                type="checkbox"
                                checked={form.isSticky}
                                onChange={(e) => setForm({ ...form, isSticky: e.target.checked })}
                              />{' '}
                              Jadikan artikel ini sticky
                            </label>
                          </div>
                        </div>
                        <div className="kala-qe-foot">
                          <button className="kala-btn" type="button" disabled={saving} onClick={() => void saveQuickEdit(doc)}>
                            {saving ? 'Menyimpan...' : 'Simpan'}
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
                              Batal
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
        </div>
      )}

      <div className="kala-pager">
        <button className="kala-btn secondary" type="button" disabled={page <= 1 || loading} onClick={() => void load(page - 1, search, statusFilter, viewTrash)}>
            ← Sebelumnya
        </button>
        <span>
          Halaman {page} dari {totalPages} · {totalDocs} artikel
        </span>
        <button
          className="kala-btn secondary"
          type="button"
          disabled={page >= totalPages || loading}
          onClick={() => void load(page + 1, search, statusFilter, viewTrash)}
        >
          Berikutnya →
        </button>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        cancelLabel="Batal"
        variant={confirm?.kind === 'permanentDelete' ? 'danger' : 'default'}
        confirmDisabled={confirm?.kind === 'permanentDelete' ? !permanentDeleteMatched : false}
        onConfirm={() => void runConfirm()}
        onCancel={closeConfirm}
      >
        {confirm?.kind === 'permanentDelete' ? (
          <div>
            <label htmlFor="kala-permanent-delete-input" style={{ display: 'block', fontSize: '13px', marginBottom: '6px', color: 'var(--theme-elevation-900)' }}>
              Ketik <strong>{permanentDeleteExpected}</strong> untuk konfirmasi hapus permanen.
            </label>
            <input
              id="kala-permanent-delete-input"
              type="text"
              value={permanentDeleteInput}
              onChange={(e) => setPermanentDeleteInput(e.target.value)}
              placeholder={permanentDeleteExpected}
              autoComplete="off"
              style={{ width: '100%', border: '1px solid var(--theme-elevation-400)', borderRadius: '4px', padding: '6px 10px', fontSize: '14px', minHeight: '32px', background: 'var(--theme-elevation-0)', color: 'var(--theme-elevation-900)' }}
            />
            <p style={{ margin: '8px 0 0', color: 'var(--theme-elevation-500)', fontSize: '12px', lineHeight: 1.5 }}>
              Tindakan ini tidak dapat dipulihkan. Versi dan jadwal ikut terhapus.
            </p>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}



