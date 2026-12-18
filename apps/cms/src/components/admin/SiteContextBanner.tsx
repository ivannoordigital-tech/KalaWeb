import React from 'react'
import Link from 'next/link'
import { cookies } from 'next/headers'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { ACTIVE_SITE_COOKIE } from '../../utilities/activeSite'
import { SiteContextResetButton } from './SiteContextResetButton'

interface SiteContextBannerProps {
  collectionSlug?: string
  collectionConfig?: { slug?: string }
  payload?: any
}

const GLOBAL_OPTIONAL_COLLECTIONS = new Set(['media', 'redirects'])

/**
 * T0.2 + T2.4:
 * - Banner konteks situs di atas daftar koleksi (saat filter situs aktif).
 * - Empty state dengan 3 aksi ("Buat baru / Dari template / Lihat panduan") saat koleksi kosong.
 */
export async function SiteContextBanner(props?: SiteContextBannerProps) {
  let activeSiteId: string | null = null
  try {
    const cookieStore = await cookies()
    activeSiteId = cookieStore.get(ACTIVE_SITE_COOKIE)?.value || null
  } catch {
    activeSiteId = null
  }

  const slug = props?.collectionSlug || props?.collectionConfig?.slug
  if (!slug) {
    return null
  }

  try {
    const payload = props?.payload || (await getPayload({ config: configPromise }))

    let siteLabel: string | null = null
    let hiddenCount = 0

    if (activeSiteId) {
      const siteDoc = await payload
        .findByID({
          collection: 'sites',
          id: activeSiteId,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => null)

      if (siteDoc) {
        siteLabel = (siteDoc as any).slug || (siteDoc as any).name || activeSiteId
        const hiddenWhere = GLOBAL_OPTIONAL_COLLECTIONS.has(slug)
          ? { and: [{ site: { exists: true } }, { site: { not_equals: activeSiteId } }] }
          : { or: [{ site: { not_equals: activeSiteId } }, { site: { exists: false } }] }

        const hiddenRes = await payload.count({
          collection: slug as any,
          where: hiddenWhere as any,
          overrideAccess: true,
        })
        hiddenCount = Number(hiddenRes?.totalDocs || 0)
      }
    }

    const visibleWhere =
      activeSiteId && siteLabel
        ? GLOBAL_OPTIONAL_COLLECTIONS.has(slug)
          ? { or: [{ site: { equals: activeSiteId } }, { site: { exists: false } }] }
          : { site: { equals: activeSiteId } }
        : undefined

    const visibleRes = await payload.count({
      collection: slug as any,
      ...(visibleWhere ? { where: visibleWhere as any } : {}),
      overrideAccess: true,
    })
    const visibleCount = Number(visibleRes?.totalDocs || 0)

    return (
      <>
        {siteLabel && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              padding: '10px 14px',
              marginBottom: 14,
              borderRadius: 8,
              background: 'var(--kala-info-surface)',
              border: '1px solid var(--kala-info-border)',
              color: 'var(--kala-info-text)',
              fontSize: 13,
            }}
          >
            <span>
              <strong>Situs: {siteLabel}</strong> ({hiddenCount} dokumen situs lain tersembunyi).{' '}
              <SiteContextResetButton />
            </span>
          </div>
        )}

        {visibleCount === 0 && (
          <div
            style={{
              padding: '16px 18px',
              marginBottom: 16,
              borderRadius: 10,
              background: 'var(--theme-elevation-50)',
              border: '1px dashed var(--theme-elevation-200)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--theme-text)' }}>
                Belum ada data di koleksi ini{siteLabel ? ` untuk situs "${siteLabel}"` : ''}.
              </div>
              <div style={{ fontSize: 12, color: 'var(--theme-elevation-500)', marginTop: 2 }}>
                Mulai dengan membuat dokumen baru, menyalin dari template, atau membaca panduan.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link
                href={`/admin/collections/${slug}/create`}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  background: 'var(--theme-text)',
                  color: 'var(--theme-elevation-0)',
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                + Buat baru
              </Link>
              <Link
                href="/admin/collections/page-templates"
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  background: 'var(--theme-elevation-0)',
                  border: '1px solid var(--theme-elevation-200)',
                  color: 'var(--theme-text)',
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                Dari template
              </Link>
              <Link
                href="/admin/collections/help-center"
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  background: 'var(--theme-elevation-0)',
                  border: '1px solid var(--theme-elevation-200)',
                  color: 'var(--kala-info-text)',
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                Lihat panduan
              </Link>
            </div>
          </div>
        )}
      </>
    )
  } catch {
    return null
  }
}

export default SiteContextBanner
