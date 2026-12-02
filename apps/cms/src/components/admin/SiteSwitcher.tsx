'use client'

import React, { useEffect, useState } from 'react'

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
 * - Memilih situs → semua list view yang punya relasi `site` otomatis terfilter.
 * - "Tambah website" → halaman create Sites.
 */
export const SiteSwitcher: React.FC = () => {
  const [sites, setSites] = useState<SiteOption[]>([])
  const [active, setActive] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    fetch('/api/sites?limit=100&depth=0&sort=id', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        const docs: SiteOption[] = Array.isArray(data?.docs) ? data.docs : []
        setSites(docs)
        const cookieValue = readCookie(COOKIE)
        if (cookieValue && docs.some((s) => String(s.id) === cookieValue)) {
          setActive(cookieValue)
        } else if (cookieValue) {
          clearCookie(COOKIE)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const onChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value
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

  if (loading) {
    return (
      <div style={{ padding: '12px 16px', color: 'var(--theme-elevation-500)', fontSize: 12 }}>
        Memuat situs…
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
            {site.status && site.status !== 'active' ? ` (${site.status})` : ''}
          </option>
        ))}
        <option value="__add">+ Tambah website</option>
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
          <span style={{ color: 'var(--theme-elevation-400)' }}>Semua situs</span>
        )}
        <a
          href="/admin/collections/sites"
          style={{
            color: 'var(--theme-elevation-600)',
            textDecoration: 'underline',
          }}
        >
          Pengaturan Situs
        </a>
      </div>
    </div>
  )
}

export default SiteSwitcher
