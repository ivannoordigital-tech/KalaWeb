'use client'

import React, { useMemo, useState } from 'react'
import { useAllFormFields, useDocumentInfo } from '@payloadcms/ui'

interface ChecklistItem {
  id: string
  label: string
  passed: boolean
  hint: string
}

/**
 * T2.2: Publish checklist 5 item + modal ringkasan kesiapan tayang.
 */
export const PublishChecklistPanel: React.FC = () => {
  const [fields] = useAllFormFields()
  const { collectionSlug } = useDocumentInfo()
  const [modalOpen, setModalOpen] = useState(false)

  const getVal = (path: string) => fields?.[path]?.value

  const items: ChecklistItem[] = useMemo(() => {
    const title = String(getVal('title') || '').trim()
    const slug = String(getVal('slug') || '').trim()
    const site = getVal('site')
    const metaTitle = String(getVal('seo.metaTitle') || '').trim()
    const metaDesc = String(getVal('seo.metaDescription') || '').trim()
    const heroAlt = String(getVal('heroImageAlt') || '').trim()
    const reviewer = String(getVal('medicalReviewer') || '').trim()

    const isArticle = collectionSlug === 'articles'
    const layoutVal = getVal('layout')
    const hasBlocks =
      (Array.isArray(layoutVal) && layoutVal.length > 0) ||
      (typeof layoutVal === 'number' && layoutVal > 0) ||
      Boolean(fields && Object.keys(fields).some((k) => k.startsWith('layout.0.')))
    const hasArticleContent = Boolean(getVal('content'))

    return [
      {
        id: 'title-slug',
        label: 'Judul & Slug URL terisi',
        passed: title.length > 0 && slug.length > 0,
        hint: 'Isi Judul dan pastikan Slug URL valid.',
      },
      {
        id: 'site',
        label: 'Situs tujuan dipilih',
        passed: Boolean(site),
        hint: 'Pilih situs (mis. main atau ads) di sidebar.',
      },
      {
        id: 'seo',
        label: 'Meta SEO (judul & deskripsi) terisi',
        passed: metaTitle.length >= 5 && metaDesc.length >= 10,
        hint: 'Lengkapi Tab Optimasi SEO (Meta Title & Meta Description).',
      },
      {
        id: 'content',
        label: isArticle ? 'Isi artikel (Lexical) terisi' : 'Minimal 1 blok halaman tersedia',
        passed: isArticle ? hasArticleContent : hasBlocks,
        hint: isArticle
          ? 'Tulis isi artikel pada editor utama.'
          : 'Tambahkan minimal 1 blok di Visual Builder.',
      },
      {
        id: 'compliance',
        label: isArticle ? 'Peninjau medis & alt gambar terisi' : 'Deskripsi / alt gambar terisi',
        passed: isArticle
          ? reviewer.length > 0 && heroAlt.length > 0
          : Boolean(String(getVal('description') || '').trim() || hasBlocks),
        hint: isArticle
          ? 'Isi Nama Bidan Peninjau (STR) dan Teks Alt Gambar Hero.'
          : 'Tambahkan ringkasan deskripsi halaman.',
      },
    ]
  }, [fields, collectionSlug])

  const passedCount = items.filter((i) => i.passed).length
  const allPassed = passedCount === items.length

  return (
    <div
      style={{
        marginTop: 12,
        padding: '12px 14px',
        borderRadius: 8,
        border: `1px solid ${allPassed ? '#bbf7d0' : '#fde68a'}`,
        background: allPassed ? '#f0fdf4' : '#fffbeb',
        fontSize: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <strong style={{ color: '#0f172a' }}>Checklist Publish ({passedCount}/5)</strong>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          style={{
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: 6,
            padding: '2px 8px',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Detail
        </button>
      </div>
      <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
        {items.map((item) => (
          <li key={item.id} style={{ color: item.passed ? '#15803d' : '#92400e' }}>
            {item.passed ? '✓' : '○'} {item.label}
          </li>
        ))}
      </ul>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Checklist Kesiapan Publish"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 12,
              maxWidth: 460,
              width: '100%',
              padding: 20,
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#0f172a' }}>
              Checklist Kesiapan Publish ({passedCount}/5)
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: '#64748b' }}>
              {allPassed
                ? 'Semua syarat dasar terpenuhi. Dokumen siap diterbitkan.'
                : 'Lengkapi item yang belum selesai sebelum menekan Publish:'}
            </p>
            <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
              {items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: item.passed ? '#f0fdf4' : '#fef2f2',
                    border: `1px solid ${item.passed ? '#bbf7d0' : '#fecaca'}`,
                  }}
                >
                  <div style={{ fontWeight: 600, color: item.passed ? '#15803d' : '#b91c1c' }}>
                    {item.passed ? '✓' : '✗'} {item.label}
                  </div>
                  {!item.passed && (
                    <div style={{ fontSize: 11, color: '#7f1d1d', marginTop: 2 }}>{item.hint}</div>
                  )}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: 8,
                border: 'none',
                background: '#0f172a',
                color: '#ffffff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default PublishChecklistPanel
