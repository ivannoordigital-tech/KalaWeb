'use client'

import React from 'react'
import { usePathname, useRouter } from 'next/navigation'

/**
 * Tombol "Kembali" global di bagian atas semua halaman admin CMS.
 * Menggunakan riwayat browser agar filter/pencarian/halaman sebelumnya tetap utuh.
 * Disembunyikan di Dasbor dan halaman autentikasi.
 */
export const AdminBackButton: React.FC = () => {
  const pathname = usePathname() || ''
  const router = useRouter()

  const isDashboard = pathname === '/admin' || pathname === '/admin/'
  const isAuthPage =
    pathname.startsWith('/admin/login') ||
    pathname.startsWith('/admin/logout') ||
    pathname.startsWith('/admin/forgot-password') ||
    pathname.startsWith('/admin/reset-password') ||
    pathname.startsWith('/admin/create-first-user')

  if (isDashboard || isAuthPage) return null

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
      return
    }
    router.push('/admin')
  }

  return (
    <div
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 16px',
        background: 'var(--theme-elevation-0)',
        borderBottom: '1px solid var(--theme-elevation-150)',
      }}
    >
      <button
        type="button"
        onClick={goBack}
        aria-label="Kembali ke halaman sebelumnya"
        title="Kembali ke halaman sebelumnya"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 12px',
          borderRadius: 6,
          border: '1px solid var(--theme-elevation-200)',
          background: 'var(--theme-elevation-50)',
          color: 'var(--theme-text)',
          fontSize: 13,
          fontWeight: 600,
          lineHeight: 1.2,
          cursor: 'pointer',
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 15, lineHeight: 1 }}>
          ←
        </span>
        <span>Kembali</span>
      </button>
    </div>
  )
}

export default AdminBackButton
