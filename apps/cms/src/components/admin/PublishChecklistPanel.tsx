'use client'

import React, { useMemo, useState } from 'react'
import { useAllFormFields, useDocumentInfo } from '@payloadcms/ui'
import { Dialog } from './Dialog'
import { heroImageAltError } from '../../lib/heroImageAlt'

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
    const heroImage = getVal('heroImage')
    const heroImageAlt = String(getVal('heroImageAlt') || '').trim()
    const heroImageUrlFallback = String(getVal('heroImageUrlFallback') || '').trim()
    const reviewer = String(getVal('author') || '').trim()

    const isArticle = collectionSlug === 'articles'
    const layoutVal = getVal('layout')
    const hasBlocks =
      (Array.isArray(layoutVal) && layoutVal.length > 0) ||
      (typeof layoutVal === 'number' && layoutVal > 0) ||
      Boolean(fields && Object.keys(fields).some((k) => k.startsWith('layout.0.')))
    const hasArticleContent = Boolean(getVal('content'))
    const articleHeroAltError = heroImageAltError({
      heroImage,
      heroImageAlt,
      heroImageUrlFallback,
    })
    const articleHasHeroImage = Boolean(
      (heroImage && typeof heroImage === 'object'
        ? (heroImage as Record<string, unknown>).id ?? (heroImage as Record<string, unknown>).value
        : heroImage) || heroImageUrlFallback,
    )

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
        label: isArticle
          ? (articleHasHeroImage ? 'Penulis & alt gambar terisi' : 'Penulis terisi (alt gambar tidak wajib)')
          : 'Deskripsi / alt gambar terisi',
        passed: isArticle
          ? reviewer.length > 0 && !articleHeroAltError
          : Boolean(String(getVal('description') || '').trim() || hasBlocks),
        hint: isArticle
          ? (articleHasHeroImage
            ? 'Isi Nama Penulis (Bidan) dan Teks Alt Gambar Hero.'
            : 'Isi Nama Penulis (Bidan). Alt gambar wajib hanya bila foto sampul/fallback diisi.')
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
        border: `1px solid ${allPassed ? 'var(--kala-success-border)' : 'var(--kala-warning-border)'}`,
        background: allPassed ? 'var(--kala-success-surface)' : 'var(--kala-warning-surface)',
        fontSize: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <strong style={{ color: 'var(--theme-text)' }}>Checklist Publish ({passedCount}/5)</strong>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          style={{
            background: 'var(--theme-elevation-0)',
            border: '1px solid var(--theme-elevation-200)',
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
          <li key={item.id} style={{ color: item.passed ? 'var(--kala-success-text)' : 'var(--kala-warning-text)' }}>
            {item.passed ? <span aria-hidden="true">✓ </span> : <span aria-hidden="true">• </span>}{item.label}
          </li>
        ))}
      </ul>

      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={`Checklist Kesiapan Publish (${passedCount}/5)`}
        description={
          allPassed
            ? 'Semua syarat dasar terpenuhi. Dokumen siap diterbitkan.'
            : 'Lengkapi item yang belum selesai sebelum menekan Publish:'
        }
        footer={
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: 8,
              border: 'none',
              background: 'var(--theme-text)',
              color: 'var(--theme-elevation-0)',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Tutup
          </button>
        }
      >
        <div style={{ display: 'grid', gap: 8 }}>
          {items.map((item) => (
            <div
              key={item.id}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: item.passed ? 'var(--kala-success-surface)' : 'var(--kala-danger-surface)',
                border: `1px solid ${item.passed ? 'var(--kala-success-border)' : 'var(--kala-danger-border)'}`,
              }}
            >
              <div style={{ fontWeight: 600, color: item.passed ? 'var(--kala-success-text)' : 'var(--kala-danger-text)' }}>
                {item.passed ? <span aria-hidden="true">✓ </span> : <span aria-hidden="true">✕ </span>}{item.label}
              </div>
              {!item.passed && (
                <div style={{ fontSize: 11, color: 'var(--kala-danger-text)', marginTop: 2 }}>{item.hint}</div>
              )}
            </div>
          ))}
        </div>
      </Dialog>
    </div>
  )
}

export default PublishChecklistPanel
