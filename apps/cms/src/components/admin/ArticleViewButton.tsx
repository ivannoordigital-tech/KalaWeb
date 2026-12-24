'use client'

import React from 'react'
import { useDocumentInfo } from '@payloadcms/ui'

/**
 * Tombol "View" di header dokumen artikel: membuka versi live/published
 * di website (berbeda dari tombol Preview yang membuka draf).
 */
export const ArticleViewButton: React.FC = () => {
  const { id, collectionSlug, hasPublishedDoc } = useDocumentInfo()

  if (!id || collectionSlug !== 'articles' || !hasPublishedDoc) return null

  return (
    <a
      href={`/api/view-redirect?collection=articles&id=${encodeURIComponent(String(id))}`}
      target="_blank"
      rel="noopener noreferrer"
      title="Lihat artikel versi terbit di website (live)"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '8px 12px',
        borderRadius: 4,
        border: '1px solid var(--theme-elevation-200)',
        background: 'var(--theme-elevation-0)',
        color: 'var(--theme-text)',
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1,
        textDecoration: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      View
      <span aria-hidden="true" style={{ fontSize: 11, color: 'var(--theme-elevation-500)' }}>
        ↗
      </span>
    </a>
  )
}

export default ArticleViewButton
