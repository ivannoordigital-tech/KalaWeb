'use client'

import React from 'react'

const ACTIVE_SITE_COOKIE = 'kala_active_site_id'

export const SiteContextResetButton: React.FC = () => {
  const handleFocusSwitcher = () => {
    const el = document.getElementById('kala-site-switcher') as HTMLSelectElement | null
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus()
      return
    }
    // Fallback jika switcher belum terpasang di DOM: reset ke Semua situs
    document.cookie = `${ACTIVE_SITE_COOKIE}=; path=/; max-age=0; samesite=lax`
    window.location.reload()
  }

  const handleShowAll = () => {
    document.cookie = `${ACTIVE_SITE_COOKIE}=; path=/; max-age=0; samesite=lax`
    window.location.reload()
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <button
        type="button"
        onClick={handleFocusSwitcher}
        style={{
          background: 'none',
          border: 'none',
          padding: 0,
          color: '#1d4ed8',
          fontWeight: 600,
          fontSize: 13,
          textDecoration: 'underline',
          cursor: 'pointer',
        }}
      >
        Ganti
      </button>
      <button
        type="button"
        onClick={handleShowAll}
        style={{
          background: '#ffffff',
          border: '1px solid #bfdbfe',
          borderRadius: 6,
          padding: '2px 8px',
          color: '#1e40af',
          fontWeight: 500,
          fontSize: 12,
          cursor: 'pointer',
        }}
      >
        Lihat semua situs
      </button>
    </span>
  )
}

export default SiteContextResetButton
