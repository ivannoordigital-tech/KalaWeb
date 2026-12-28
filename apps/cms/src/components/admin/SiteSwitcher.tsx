'use client'

import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useAuth } from '@payloadcms/ui'
import { roleHasCapability } from '../../access/capabilities'
import { ConfirmDialog } from './ConfirmDialog'
import {
  getFormDirtyServerSnapshot,
  getFormDirtySnapshot,
  subscribeFormDirty,
} from '../../lib/formDirtyStore'

const COOKIE = 'kala_active_site_id'
const MAX_AGE = 60 * 60 * 24 * 365

function readCookie(name: string): string {
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
    return match ? decodeURIComponent(match[1]) : ''
  } catch {
    return ''
  }
}

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${MAX_AGE}; samesite=lax`
}

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0; samesite=lax`
}

interface SiteOption {
  id: number | string
  name: string
  slug: string
  status?: string
}

/**
 * Dropdown situs aktif di atas sidebar admin.
 * - Memilih situs -> semua list view yang punya relasi `site` otomatis terfilter.
 * - "Tambah website" -> halaman create Sites.
 */
export const SiteSwitcher: React.FC = () => {
  const { user } = useAuth()
  const canManageSites = roleHasCapability(user, 'manageSites')
  const isDirty = useSyncExternalStore(subscribeFormDirty, getFormDirtySnapshot, getFormDirtyServerSnapshot)
  const [sites, setSites] = useState<SiteOption[]>([])
  const [active, setActive] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingValue, setPendingValue] = useState<string | null>(null)

  const loadSites = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await fetch('/api/sites?limit=100&depth=0&sort=id', { credentials: 'include' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const docs: SiteOption[] = Array.isArray(data?.docs) ? data.docs : []
      setSites(docs)
      const cookieValue = readCookie(COOKIE)
      if (cookieValue && docs.some((s) => String(s.id) === cookieValue)) {
        setActive(cookieValue)
      } else if (cookieValue) {
        clearCookie(COOKIE)
        setActive('')
      } else {
        setActive('')
      }
    } catch {
      setLoadError('Gagal memuat daftar situs.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSites()
  }, [loadSites])

  const applySwitch = (value: string) => {
    if (value === '__add') {
      window.location.href = '/admin/collections/sites/create'
      return
    }
    if (value === '__all') {
      clearCookie(COOKIE)
      window.location.reload()
      return
    }
    if (!value) return
    writeCookie(COOKIE, value)
    setActive(value)
    window.location.reload()
  }

  const onChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value
    if (value === active || (value === '__all' && !active)) return
    if (!isDirty) {
      applySwitch(value)
      return
    }
    // Dirty: jangan cookie/reload/navigasi. Tampilkan konfirmasi.
    setPendingValue(value)
  }

  const pendingLabel = (() => {
    if (!pendingValue) return ''
    if (pendingValue === '__add') return 'Tambah website'
    if (pendingValue === '__all') return 'Semua situs'
    const site = sites.find((s) => String(s.id) === pendingValue)
    return site?.name || 'Situs lain'
  })()

  if (loading) {
    return (
      <div style={{ padding: '12px 16px', color: 'var(--theme-elevation-500)', fontSize: 12 }}>
        Memuat situs…
      </div>
    )
  }

  if (loadError) {
    return (
      <div
        style={{
          padding: '14px 16px 12px',
          borderBottom: '1px solid var(--theme-elevation-100)',
          marginBottom: 4,
          fontSize: 12,
          color: 'var(--theme-error-500, #b91c1c)',
        }}
      >
        <div style={{ marginBottom: 8 }}>{loadError}</div>
        <button
          type="button"
          onClick={() => void loadSites()}
          style={{
            padding: '6px 10px',
            borderRadius: 6,
            border: '1px solid var(--theme-elevation-200)',
            background: 'var(--theme-elevation-0)',
            color: 'var(--theme-text)',
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          Coba lagi
        </button>
      </div>
    )
  }

  if (sites.length === 0) {
    return (
      <div
        style={{
          padding: '14px 16px 12px',
          borderBottom: '1px solid var(--theme-elevation-100)',
          marginBottom: 4,
          fontSize: 12,
          color: 'var(--theme-elevation-500)',
        }}
      >
        <div style={{ marginBottom: 8 }}>Belum ada situs.</div>
        {canManageSites ? (
          <a href="/admin/collections/sites/create" style={{ color: 'var(--theme-elevation-800)', textDecoration: 'underline', fontWeight: 600 }}>
            + Tambah website
          </a>
        ) : null}
      </div>
    )
  }

  return (
    <div
      style={{
        padding: '14px 16px 12px',
        borderBottom: '1px solid var(--theme-elevation-100)',
        marginBottom: 4,
      }}
    >
      <label
        htmlFor="kala-site-switcher"
        style={{
          display: 'block',
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'var(--theme-elevation-500)',
          marginBottom: 6,
        }}
      >
        Situs aktif
      </label>
      <select
        id="kala-site-switcher"
        value={active}
        onChange={onChange}
        style={{
          width: '100%',
          padding: '8px 10px',
          borderRadius: 6,
          border: '1px solid var(--theme-elevation-150)',
          background: 'var(--theme-elevation-0)',
          color: 'var(--theme-text)',
          fontSize: 13,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <option value="__all">Semua situs</option>
        {sites.map((site) => (
          <option key={site.id} value={String(site.id)}>
            {site.name}
            {site.status && site.status !== 'active' ? ` (${site.status === 'draft' ? 'Draf' : site.status === 'archived' ? 'Diarsipkan' : site.status})` : ''}
          </option>
        ))}
        {canManageSites ? <option value="__add">+ Tambah website</option> : null}
      </select>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          marginTop: 7,
          fontSize: 11,
        }}
      >
        {active ? (
          canManageSites ? (
            <a
              href={`/admin/collections/sites/${active}`}
              style={{
                color: 'var(--theme-elevation-800)',
                textDecoration: 'underline',
                fontWeight: 600,
              }}
            >
              Edit situs ini
            </a>
          ) : (
            <span style={{ color: 'var(--theme-elevation-500)' }}>Situs aktif dipilih</span>
          )
        ) : (
          <span style={{ color: 'var(--theme-elevation-400)' }}>Semua situs</span>
        )}
        {canManageSites ? (
          <a
            href="/admin/collections/sites"
            style={{
              color: 'var(--theme-elevation-600)',
              textDecoration: 'underline',
            }}
          >
            Pengaturan Situs
          </a>
        ) : (
          <span style={{ color: 'var(--theme-elevation-400)' }}>Kelola situs</span>
        )}
      </div>

      <ConfirmDialog
        open={pendingValue !== null}
        title="Ganti situs tanpa menyimpan?"
        description={`Perubahan yang belum disimpan bisa hilang. Lanjut pindah ke "${pendingLabel}"?`}
        confirmLabel="Buang Perubahan & Ganti Situs"
        cancelLabel="Batal"
        variant="danger"
        onCancel={() => setPendingValue(null)}
        onConfirm={() => {
          const value = pendingValue
          setPendingValue(null)
          if (value) applySwitch(value)
        }}
      />
    </div>
  )
}

export default SiteSwitcher

