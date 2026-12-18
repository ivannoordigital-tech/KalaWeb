'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import React from 'react'

export const DashboardNavLink: React.FC = () => {
  const pathname = usePathname()
  const isActive = pathname === '/admin' || pathname === '/admin/'

  return (
    <div style={{ padding: '8px 16px 0' }}>
      <Link
        href="/admin"
        aria-current={isActive ? 'page' : undefined}
        style={{
          display: 'block',
          padding: '8px 10px',
          borderRadius: 6,
          fontSize: 13,
          fontWeight: 600,
          textDecoration: 'none',
          color: isActive ? 'var(--theme-text)' : 'var(--theme-elevation-800)',
          background: isActive ? 'var(--theme-elevation-100)' : 'transparent',
        }}
      >
        Dasbor
      </Link>
    </div>
  )
}

export default DashboardNavLink
