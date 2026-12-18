import React from 'react'
import Link from 'next/link'
import { cookies } from 'next/headers'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import {
  articleSeoAdapter,
  pageSeoAdapter,
  landingPageSeoAdapter,
  calculateSeoScore,
  type SeoAuditResult,
} from '../../lib/seo-engine'
import { getDeployStatus, fetchRealCloudflareDeployStatus } from '../../utilities/triggerDeployHook'
import { getUserRole } from '../../access/roles'
import { hasUsableSeoMetrics } from '../../lib/seo-engine/display'
import { ACTIVE_SITE_COOKIE, getActiveSiteId } from '../../utilities/activeSite'
import { getPendingScheduledEvents } from '../../utilities/scheduledPublish'
import { deriveScheduleDisplay, formatScheduleTimeWIB, type ScheduledEvent } from '../../lib/scheduleDisplay'

interface CustomDashboardProps {
  payload?: any
  user?: any
  initPageResult?: {
    req?: {
      user?: any
      payload?: any
    }
  }
}

export async function CustomDashboard(props?: CustomDashboardProps) {
  // Use payload instance with fallback
  const req = props?.initPageResult?.req
  const user = props?.user || req?.user
  const role = getUserRole(user)
  const payload = props?.payload || req?.payload || (await getPayload({ config: configPromise }))

  // Role labels and badges (UX-004)
  const roleLabels: Record<string, { label: string; bg: string; color: string; border: string }> = {
    superadmin: { label: 'Super Administrator', bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' },
    operator: { label: 'Operator Klinik', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
    author: { label: 'Penulis (Author)', bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' },
    seo: { label: 'SEO Specialist', bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
    midwife_coordinator: { label: 'Koordinator Bidan', bg: '#fdf2f8', color: '#be185d', border: '#fbcfe8' },
    marketing: { label: 'Marketing Specialist', bg: '#fff7ed', color: '#c2410c', border: '#ffedd5' },
    automation: { label: 'Agen Otomasi / API Bot', bg: '#ecfeff', color: '#0e7490', border: '#a5f3fc' },
  }
  const currentRoleInfo = (role && roleLabels[role]) || { label: 'Tamu / Tanpa Login', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }

  // Action permissions (UX-001)
  const canCreateArticles = role === 'superadmin' || role === 'operator' || role === 'author' || role === 'seo'
  const canCreatePages = role === 'superadmin' || role === 'operator' || role === 'marketing' || role === 'seo'
  const canManageMidwives = role === 'superadmin' || role === 'operator' || role === 'midwife_coordinator'
  const canUploadMedia = role !== null

  // SITE-CONTEXT-004: baca cookie situs aktif dan muat profil situs.
  let activeSiteId: string | null = null
  try {
    const cookieStore = await cookies()
    activeSiteId = cookieStore.get(ACTIVE_SITE_COOKIE)?.value || null
  } catch {
    activeSiteId = null
  }
  if (!activeSiteId && req) {
    activeSiteId = getActiveSiteId(req)
  }

  let activeSiteDoc: any = null
  if (activeSiteId) {
    try {
      activeSiteDoc = await payload.findByID({
        collection: 'sites',
        id: activeSiteId,
        depth: 0,
        overrideAccess: true,
      })
    } catch {
      activeSiteDoc = null
    }
    if (!activeSiteDoc) {
      activeSiteId = null
    }
  }

  const activeSiteName: string = activeSiteDoc?.name || 'Semua situs'
  const activeSiteSlug: string | null = activeSiteDoc?.slug || null
  const isMainOrAll = !activeSiteSlug || activeSiteSlug === 'main'
  const siteDomains = Array.isArray(activeSiteDoc?.domains) ? activeSiteDoc.domains : []
  const primaryDomain = siteDomains.find((d: any) => d?.isPrimary) || siteDomains[0]
  const activeSiteUrl = primaryDomain?.host
    ? `https://${primaryDomain.host}`
    : 'https://kalababyspa.com'
  const siteWhere = activeSiteId ? { site: { equals: activeSiteId } } : undefined

  // Fetch recent items across collections with overrideAccess: true for dashboard aggregation
  let articles: any[] = []
  let pages: any[] = []
  let landingPages: any[] = []

  try {
    const hasLegacyLp = Boolean(payload.collections?.['landing-pages'])
    const [articlesRes, pagesRes, lpRes] = await Promise.all([
      payload.find({
        collection: 'articles',
        depth: 1,
        limit: 50,
        sort: '-updatedAt',
        ...(siteWhere ? { where: siteWhere } : {}),
        overrideAccess: true,
      }),
      payload.find({
        collection: 'pages',
        depth: 1,
        limit: 50,
        sort: '-updatedAt',
        ...(siteWhere ? { where: siteWhere } : {}),
        overrideAccess: true,
      }),
      hasLegacyLp
        ? payload.find({
            collection: 'landing-pages',
            depth: 1,
            limit: 50,
            sort: '-updatedAt',
            ...(siteWhere ? { where: siteWhere } : {}),
            overrideAccess: true,
          })
        : Promise.resolve({ docs: [] }),
    ])

    articles = articlesRes?.docs || []
    pages = pagesRes?.docs || []
    landingPages = lpRes?.docs || []
  } catch (err) {
    console.error('Error fetching dashboard items:', err)
  }

  // Combine and sort recent documents, filtering out test artifacts
  const rawDocs = [
    ...articles.map((d: any) => ({
      ...d,
      _type: 'Artikel Edukasi',
      _collSlug: 'articles',
      _adapter: () => articleSeoAdapter(d),
    })),
    ...pages.map((d: any) => {
      const isLanding = d.pageType === 'landing'
      const layoutLabel =
        d.pageLayout === 'canvas'
          ? ' (Kanvas Bersih)'
          : d.pageLayout === 'full_width'
          ? ' (Lebar Penuh)'
          : ''
      return {
        ...d,
        _type: isLanding ? `Halaman Penawaran${layoutLabel}` : `Halaman Informasi${layoutLabel}`,
        _collSlug: 'pages',
        _adapter: () => pageSeoAdapter(d),
      }
    }),
    ...landingPages
      .filter((d: any) => !pages.some((p: any) => p.slug === d.slug))
      .map((d: any) => ({
        ...d,
        _type: 'Halaman Penawaran (Arsip Legacy)',
        _collSlug: 'landing-pages',
        _adapter: () => landingPageSeoAdapter(d),
      })),
  ]

  // Filter out any leftover test documents
  const allDocs = rawDocs.filter((d: any) => {
    const title = (d.title || d.name || '').toLowerCase()
    return !title.startsWith('test ads') && !title.startsWith('test1')
  })

  // Sort recent activities by updatedAt descending
  allDocs.sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  )
  const recentActivities = allDocs.slice(0, 6)

  let upcomingSchedule: ScheduledEvent[] = []
  try {
    upcomingSchedule = await getPendingScheduledEvents(payload)
  } catch {
    upcomingSchedule = []
  }
  const scheduleByKey = new Map<string, ScheduledEvent>()
  for (const ev of upcomingSchedule) {
    const key = `${ev.collection}:${ev.docId}`
    if (!scheduleByKey.has(key)) scheduleByKey.set(key, ev)
  }
  const upcomingTitleByKey = new Map<string, string>()
  // Bila situs aktif dipilih, lookup judul dibatasi situs tsb dan hanya
  // event yang judulnya ditemukan dalam lookup terfilter yang dirender.
  // Tanpa situs aktif, perilaku lama (5 pertama, judul apa adanya).
  const lookupEvents = activeSiteId ? upcomingSchedule : upcomingSchedule.slice(0, 5)
  const buildSiteScopedIdWhere = (ids: string[]) =>
    activeSiteId
      ? { and: [{ id: { in: ids } }, { site: { equals: activeSiteId } }] }
      : { id: { in: ids } }
  try {
    const articleIds = [
      ...new Set(lookupEvents.filter((e) => e.collection === 'articles').map((e) => String(e.docId))),
    ]
    const pageIds = [
      ...new Set(lookupEvents.filter((e) => e.collection === 'pages').map((e) => String(e.docId))),
    ]
    const [upcomingArticlesRes, upcomingPagesRes] = await Promise.all([
      articleIds.length
        ? payload.find({
            collection: 'articles',
            where: buildSiteScopedIdWhere(articleIds) as any,
            depth: 0,
            overrideAccess: true,
            pagination: false,
          })
        : Promise.resolve({ docs: [] }),
      pageIds.length
        ? payload.find({
            collection: 'pages',
            where: buildSiteScopedIdWhere(pageIds) as any,
            depth: 0,
            overrideAccess: true,
            pagination: false,
          })
        : Promise.resolve({ docs: [] }),
    ])
    for (const d of upcomingArticlesRes?.docs || []) {
      upcomingTitleByKey.set(`articles:${d.id}`, d.title || d.name || 'Tanpa Judul')
    }
    for (const d of upcomingPagesRes?.docs || []) {
      upcomingTitleByKey.set(`pages:${d.id}`, d.title || d.name || 'Tanpa Judul')
    }
  } catch {
    // Judul jadwal tidak tersedia; kartu tetap menampilkan tautan dokumen
    // (hanya bila tanpa situs aktif; dengan situs aktif gagal = fail-closed).
  }
  const upcomingNext5 = activeSiteId
    ? upcomingSchedule
        .filter((ev) => upcomingTitleByKey.has(`${ev.collection}:${ev.docId}`))
        .slice(0, 5)
    : upcomingSchedule.slice(0, 5)

  // Real Dynamic SEO Audit Calculation (No Mock Data)
  interface AuditedItem {
    id: string | number
    title: string
    collSlug: string
    score: number
    grade: string
    isPublished: boolean
    hasMetrics: boolean
    issues: Array<{
      code: string
      severity: 'critical' | 'warning'
      message: string
      targetField?: string
    }>
    metrics: {
      titleScore: number
      descScore: number
      keywordScore: number
      h1Score: number
      altScore: number
      slugScore: number
      ogScore: number
    }
  }

  const auditedItems: AuditedItem[] = allDocs.map((doc: any) => {
    const isPublished = doc._status === 'published' || doc.status === 'published'

    if (doc.seoAudit?.score) {
      return {
        id: doc.id,
        title: doc.title || doc.name || 'Tanpa Judul',
        collSlug: doc._collSlug,
        score: doc.seoAudit.score,
        grade: doc.seoAudit.grade || 'fair',
        isPublished,
        hasMetrics: hasUsableSeoMetrics(doc.seoAudit.metrics),
        issues: doc.seoAudit.issues || [],
        metrics:
          doc.seoAudit.metrics || {
            titleScore: 0,
            descScore: 0,
            keywordScore: 0,
            h1Score: 0,
            altScore: 0,
            slugScore: 0,
            ogScore: 0,
          },
      }
    }

    const input = doc._adapter()
    const result: SeoAuditResult = calculateSeoScore(input)
    return {
      id: doc.id,
      title: doc.title || doc.name || 'Tanpa Judul',
      collSlug: doc._collSlug,
      score: result.score,
      grade: result.grade,
      isPublished,
      hasMetrics: hasUsableSeoMetrics(result.metrics),
      issues: result.issues || [],
      metrics: result.metrics,
    }
  })

  const totalContentCount = auditedItems.length
  const publishedItems = auditedItems.filter((i) => i.isPublished)
  const draftItems = auditedItems.filter((i) => !i.isPublished)
  const articleDraftCount = auditedItems.filter(
    (i) => i.collSlug === 'articles' && !i.isPublished,
  ).length

  // Calculate average score prioritizing published content
  const targetForScore = publishedItems.length > 0 ? publishedItems : auditedItems
  const avgScore =
    targetForScore.length > 0
      ? Math.round(targetForScore.reduce((acc, d) => acc + d.score, 0) / targetForScore.length)
      : 0

  let avgGradeText = 'Belum Ada Data'
  let avgGradeBg = '#f1f5f9'
  let avgGradeColor = '#475569'

  if (targetForScore.length > 0) {
    if (avgScore >= 80) {
      avgGradeText = 'Baik'
      avgGradeBg = '#dcfce7'
      avgGradeColor = '#15803d'
    } else if (avgScore >= 60) {
      avgGradeText = 'Cukup'
      avgGradeBg = '#fef3c7'
      avgGradeColor = '#b45309'
    } else {
      avgGradeText = 'Perlu diperbaiki'
      avgGradeBg = '#fee2e2'
      avgGradeColor = '#b91c1c'
    }
  }

  // Real Category Progress Percentages from actual metrics.
  // Hanya hitung dokumen yang metriknya benar-benar tersedia; jangan
  // mencampur metrik kosong (0) seolah-olah nilai riil.
  let titleDescPct = 0
  let imageAltPct = 0
  let headingPct = 0
  let keywordPct = 0

  const metricItems = auditedItems.filter((item) => item.hasMetrics)

  if (metricItems.length > 0) {
    const rawTitleDesc =
      metricItems.reduce(
        (sum, d) => sum + ((d.metrics.titleScore + d.metrics.descScore) / 40) * 100,
        0
      ) / metricItems.length
    const rawAlt =
      metricItems.reduce((sum, d) => sum + (d.metrics.altScore / 15) * 100, 0) /
      metricItems.length
    const rawHeading =
      metricItems.reduce((sum, d) => sum + (d.metrics.h1Score / 15) * 100, 0) /
      metricItems.length
    const rawKeyword =
      metricItems.reduce(
        (sum, d) => sum + ((d.metrics.keywordScore + d.metrics.slugScore) / 25) * 100,
        0
      ) / metricItems.length

    titleDescPct = Math.min(100, Math.round(rawTitleDesc))
    imageAltPct = Math.min(100, Math.round(rawAlt))
    headingPct = Math.min(100, Math.round(rawHeading))
    keywordPct = Math.min(100, Math.round(rawKeyword))
  }

  // Real Attention Items: docs with issues or score < 80, sorted by severity
  const attentionItems: Array<{
    id: string | number
    title: string
    collSlug: string
    issueMessage: string
    severity: 'critical' | 'warning'
  }> = []

  for (const doc of auditedItems) {
    if (doc.issues.length > 0) {
      const topIssue = doc.issues.find((i) => i.severity === 'critical') || doc.issues[0]
      attentionItems.push({
        id: doc.id,
        title: doc.title,
        collSlug: doc.collSlug,
        issueMessage: topIssue.message,
        severity: topIssue.severity,
      })
    } else if (doc.score < 80) {
      attentionItems.push({
        id: doc.id,
        title: doc.title,
        collSlug: doc.collSlug,
        issueMessage: 'Skor SEO di bawah 80, periksa kelengkapan judul dan deskripsi.',
        severity: doc.score < 60 ? 'critical' : 'warning',
      })
    }
  }

  // Show top 3 attention items (per user specification: "Tampilkan 3 teratas + Lihat semua")
  const displayedAttention = attentionItems.slice(0, 3)
  const totalAttentionCount = attentionItems.length

  // Live Deploy Status & Last Published Timestamp (Sinkron dengan Cloudflare API dan DB per site)
  if (isMainOrAll) {
    try {
      await fetchRealCloudflareDeployStatus(payload)
    } catch (e) {
      // Non-blocking jika offline
    }
  }
  const mainDeployStatus = getDeployStatus()
  const hasCloudflareApi = Boolean(
    isMainOrAll
      ? process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID
      : activeSiteDoc?.deploy?.hookUrl,
  )

  // Ambil riwayat deploy terbaru dari koleksi deployments sesuai situs aktif
  let latestDeploymentDoc: any = null
  try {
    const deploysRes = await payload.find({
      collection: 'deployments',
      limit: 1,
      sort: '-createdAt',
      ...(siteWhere ? { where: siteWhere } : {}),
      overrideAccess: true,
    })
    latestDeploymentDoc = deploysRes?.docs?.[0] || null
  } catch (e) {}

  const deployStatus = isMainOrAll
    ? mainDeployStatus
    : {
        status: (latestDeploymentDoc?.status as any) || 'idle',
        isBuilding:
          latestDeploymentDoc?.status === 'queued' || latestDeploymentDoc?.status === 'building',
        estimatedSecondsRemaining: 60,
        lastCompletedAt: latestDeploymentDoc?.completedAt || undefined,
        lastTriggeredAt: latestDeploymentDoc?.startedAt || latestDeploymentDoc?.createdAt || undefined,
      }

  const latestPublishedDoc = allDocs.find(
    (d: any) => d._status === 'published' || d.status === 'published'
  )
  const lastActiveTimestamp =
    deployStatus.lastCompletedAt ||
    deployStatus.lastTriggeredAt ||
    latestPublishedDoc?.updatedAt ||
    null

  const lastActiveFormatted = lastActiveTimestamp
    ? new Date(lastActiveTimestamp).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null

  // T0.6: Panel "Sumber Konten" (jumlah per sumber, filter aktif, konten tanpa site, build terakhir)
  const hasLegacyLpCollection = Boolean(payload.collections?.['landing-pages'])
  const contentSourceSpecs = [
    { slug: 'articles', label: 'Artikel' },
    { slug: 'pages', label: 'Halaman (Pages)' },
    ...(hasLegacyLpCollection ? [{ slug: 'landing-pages', label: 'Landing (Arsip)' }] : []),
    { slug: 'services', label: 'Layanan' },
    { slug: 'service-areas', label: 'Area' },
    { slug: 'midwives', label: 'Bidan' },
    { slug: 'testimonials', label: 'Testimoni' },
    { slug: 'faq', label: 'FAQ' },
  ] as const

  let contentSourceCounts: Array<{ slug: string; label: string; total: number; missingSite: number }> = []
  let missingSiteTotal = 0

  try {
    const counts = await Promise.all(
      contentSourceSpecs.map(async (spec) => {
        const [totalRes, missingRes] = await Promise.all([
          payload.count({
            collection: spec.slug as any,
            ...(siteWhere ? { where: siteWhere as any } : {}),
            overrideAccess: true,
          }),
          payload.count({
            collection: spec.slug as any,
            where: { site: { exists: false } } as any,
            overrideAccess: true,
          }),
        ])
        return {
          slug: spec.slug,
          label: spec.label,
          total: Number(totalRes?.totalDocs || 0),
          missingSite: Number(missingRes?.totalDocs || 0),
        }
      })
    )
    contentSourceCounts = counts
    missingSiteTotal = counts.reduce((sum, c) => sum + c.missingSite, 0)
  } catch {
    contentSourceCounts = []
  }

  return (
    <main
      style={{
        padding: '24px 32px 48px 32px',
        maxWidth: '1280px',
        margin: '0 auto',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        color: 'var(--theme-text)',
      }}
    >
      {/* 1. Header Dasbor & Status Situs */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '28px',
          paddingBottom: '20px',
          borderBottom: '1px solid var(--theme-elevation-150)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '6px' }}>
            <h1
              style={{
                margin: 0,
                fontSize: '28px',
                fontWeight: 750,
                letterSpacing: '-0.02em',
                color: 'var(--theme-text)',
              }}
            >
              Dasbor
            </h1>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 12px',
                borderRadius: '9999px',
                fontSize: '12px',
                fontWeight: 700,
                backgroundColor: activeSiteId ? '#ecfeff' : '#f1f5f9',
                color: activeSiteId ? '#0e7490' : '#475569',
                border: `1px solid ${activeSiteId ? '#a5f3fc' : '#cbd5e1'}`,
              }}
            >
              <span>🌐</span>
              <span>{activeSiteName}</span>
              {activeSiteDoc?.status && activeSiteDoc.status !== 'active' && (
                <span style={{ opacity: 0.75 }}>({activeSiteDoc.status})</span>
              )}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--theme-elevation-600)' }}>
            {activeSiteId
              ? `Ringkasan performa dan konten khusus situs ${activeSiteName}.`
              : 'Ringkasan performa seluruh situs dan hal yang perlu dikerjakan hari ini.'}
          </p>
        </div>

        {/* Status Penerbitan & Tautan Lihat Situs */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* Badge Peran Pengguna (Role Badge - UX-004) */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '9999px',
              fontSize: '12px',
              fontWeight: 600,
              backgroundColor: currentRoleInfo.bg,
              color: currentRoleInfo.color,
              border: `1px solid ${currentRoleInfo.border}`,
            }}
          >
            <span>👤</span>
            <span>{currentRoleInfo.label}</span>
          </div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '9999px',
              fontSize: '12px',
              fontWeight: 600,
              backgroundColor: deployStatus.isBuilding
                ? '#fef3c7'
                : deployStatus.status === 'failed'
                ? '#fee2e2'
                : !hasCloudflareApi
                ? '#fffbeb'
                : '#ecfdf5',
              color: deployStatus.isBuilding
                ? '#b45309'
                : deployStatus.status === 'failed'
                ? '#b91c1c'
                : !hasCloudflareApi
                ? '#92400e'
                : '#047857',
              border: `1px solid ${
                deployStatus.isBuilding
                  ? '#fde68a'
                  : deployStatus.status === 'failed'
                  ? '#fca5a5'
                  : !hasCloudflareApi
                  ? '#fde68a'
                  : '#a7f3d0'
              }`,
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: deployStatus.isBuilding
                  ? '#f59e0b'
                  : deployStatus.status === 'failed'
                  ? '#ef4444'
                  : !hasCloudflareApi
                  ? '#f59e0b'
                  : '#10b981',
              }}
            />
            <span>
              {deployStatus.isBuilding
                ? `Membangun (~${deployStatus.estimatedSecondsRemaining}s)`
                : deployStatus.status === 'failed'
                ? 'Build Terakhir Gagal'
                : isMainOrAll && hasCloudflareApi
                ? `Situs Live & Sinkron${lastActiveFormatted ? ` (${lastActiveFormatted})` : ''}`
                : !isMainOrAll && latestDeploymentDoc
                ? `Deploy terakhir: ${latestDeploymentDoc.status}${lastActiveFormatted ? ` (${lastActiveFormatted})` : ''}`
                : !isMainOrAll && !hasCloudflareApi
                ? 'Deploy hook situs belum diset'
                : `Konten diperbarui${lastActiveFormatted ? ` (${lastActiveFormatted})` : ''} • status deploy belum terverifikasi`}
            </span>
          </div>

          <a
            href={activeSiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#0f172a',
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              textDecoration: 'none',
              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
            }}
          >
            <span>🌐</span>
            <span>Lihat Website</span>
            <span style={{ color: '#64748b', fontSize: '12px' }}>↗</span>
          </a>
        </div>
      </div>

      {/* 2. Kartu Aksi Cepat Sesuai Hak Akses Role (UX-001) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '16px',
          marginBottom: '32px',
        }}
      >
        {/* Card 1: Tulis Artikel (atau Bidan jika koordinator) */}
        {canCreateArticles ? (
          <Link
            href="/admin/collections/articles/create"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '16px',
              padding: '20px',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              transition: 'border-color 0.15s ease',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: '#f0fdf4',
                color: '#16a34a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              ✍️
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: '#0f172a' }}>
                Tulis Artikel Baru
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
                Publikasikan panduan kesehatan ibu dan buah hati dengan checklist SEO otomatis.
              </p>
            </div>
          </Link>
        ) : (
          <Link
            href="/admin/collections/midwives"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '16px',
              padding: '20px',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: '#fdf2f8',
                color: '#be185d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              👩‍⚕️
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: '#0f172a' }}>
                Kelola Tim Bidan & STR
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
                Kelola data keahlian klinis dan validasi nomor Surat Tanda Registrasi nakes.
              </p>
            </div>
          </Link>
        )}

        {/* Card 2: Buat Halaman (atau Testimoni jika tidak punya izin pages) */}
        {canCreatePages ? (
          <Link
            href="/admin/collections/pages/create"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '16px',
              padding: '20px',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
              transition: 'border-color 0.15s ease',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: '#eff6ff',
                color: '#2563eb',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              📄
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: '#0f172a' }}>
                Buat Halaman Baru
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
                Susun halaman informasi klinik atau halaman penawaran khusus kampanye iklan.
              </p>
            </div>
          </Link>
        ) : (
          <Link
            href="/admin/collections/testimonials"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '16px',
              padding: '20px',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: '#fffbeb',
                color: '#b45309',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              💬
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: '#0f172a' }}>
                Moderasi Testimoni Pasien
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
                Tinjau izin tayang (consent) ulasan pasien sebelum ditampilkan di website.
              </p>
            </div>
          </Link>
        )}

        {/* Card 3: Unggah Media */}
        <Link
          href="/admin/collections/media/create"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '16px',
            padding: '20px',
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            textDecoration: 'none',
            color: 'inherit',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            transition: 'border-color 0.15s ease',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              backgroundColor: '#f8fafc',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '20px',
              flexShrink: 0,
            }}
          >
            🖼️
          </div>
          <div>
            <h2
              style={{
                margin: '0 0 4px 0',
                fontSize: '16px',
                fontWeight: 650,
                color: '#0f172a',
              }}
            >
              Unggah Media
            </h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
              Kompresi format WebP otomatis dan verifikasi teks alt aksesibilitas.
            </p>
          </div>
        </Link>
      </div>

      {/* UX-006: Inbox Status & Tindakan Tim (Perlu Review, Perlu Deploy, Status Build) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '16px',
          marginBottom: '32px',
        }}
      >
        {/* Inbox 1: Perlu Review */}
        <div
          style={{
            padding: '16px 20px',
            backgroundColor: draftItems.length > 0 ? '#fffbeb' : '#f8fafc',
            borderRadius: '12px',
            border: `1px solid ${draftItems.length > 0 ? '#fde68a' : '#e2e8f0'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '24px' }}>📝</span>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Perlu Review / Draft
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: draftItems.length > 0 ? '#92400e' : '#0f172a' }}>
                {draftItems.length > 0 ? `${draftItems.length} dokumen draf` : 'Semua konten sudah terbit'}
              </div>
            </div>
          </div>
          {draftItems.length > 0 && (
            <Link
              href="/admin/collections/articles?status=draft"
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#b45309',
                backgroundColor: '#fef3c7',
                padding: '4px 10px',
                borderRadius: '6px',
                textDecoration: 'none',
              }}
            >
              Lihat {articleDraftCount > 0 ? `${articleDraftCount} ` : ''}draf artikel →
            </Link>
          )}
        </div>

        {/* Inbox 2: Status Deploy Cloudflare */}
        <div
          style={{
            padding: '16px 20px',
            backgroundColor:
              deployStatus.status === 'failed'
                ? '#fef2f2'
                : deployStatus.isBuilding
                ? '#fffbeb'
                : !hasCloudflareApi
                ? '#fffbeb'
                : '#f0fdf4',
            borderRadius: '12px',
            border: `1px solid ${
              deployStatus.status === 'failed'
                ? '#fca5a5'
                : deployStatus.isBuilding || !hasCloudflareApi
                ? '#fde68a'
                : '#bbf7d0'
            }`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '24px' }}>
              {deployStatus.status === 'failed' ? '❌' : deployStatus.isBuilding ? '⚙️' : !hasCloudflareApi ? '⚠️' : '🚀'}
            </span>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Sinkronisasi Cloudflare
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: deployStatus.status === 'failed' ? '#b91c1c' : deployStatus.isBuilding || !hasCloudflareApi ? '#92400e' : '#15803d' }}>
                {deployStatus.status === 'failed'
                  ? 'Gagal Build (Perlu Bantuan)'
                  : deployStatus.isBuilding
                  ? `Membangun (~ ${deployStatus.estimatedSecondsRemaining}s)`
                  : isMainOrAll && hasCloudflareApi
                  ? 'Situs Live & Sinkron'
                  : !isMainOrAll && latestDeploymentDoc
                  ? `Terakhir: ${latestDeploymentDoc.status}`
                  : !isMainOrAll && !hasCloudflareApi
                  ? 'Deploy hook belum diset'
                  : 'Status deploy belum terverifikasi'}
              </div>
              {latestDeploymentDoc?.triggerReason && (
                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                  Terakhir: {latestDeploymentDoc.triggerReason} ({latestDeploymentDoc.status})
                </div>
              )}
            </div>
          </div>
          <Link
            href="/admin/collections/deployments"
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: '#0f172a',
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              padding: '4px 10px',
              borderRadius: '6px',
              textDecoration: 'none',
            }}
          >
            Riwayat Deploy
          </Link>
        </div>

        {/* Inbox 3: Panduan SOP & Etika Medis (UX-005) */}
        <div
          style={{
            padding: '16px 20px',
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '24px' }}>📖</span>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Pusat Bantuan & SOP
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                Panduan Kerja & Etika Medis
              </div>
            </div>
          </div>
          <Link
            href="/admin/collections/help-center"
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: '#0369a1',
              backgroundColor: '#f0f9ff',
              padding: '4px 10px',
              borderRadius: '6px',
              textDecoration: 'none',
            }}
          >
            Buka SOP →
          </Link>
        </div>
      </div>

      {/* T0.6: Panel Sumber Konten */}
      <section
        aria-label="Sumber Konten"
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          padding: '16px 20px',
          marginBottom: '24px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '12px',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
              Sumber Konten
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
              Filter aktif: <strong>{activeSiteName}</strong>
              {activeSiteSlug ? ` (${activeSiteSlug})` : ''} · Build terakhir:{' '}
              <strong>{deployStatus.status}</strong>
              {lastActiveFormatted ? ` (${lastActiveFormatted})` : ''}
            </p>
          </div>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: '999px',
              backgroundColor: missingSiteTotal > 0 ? '#fef2f2' : '#f0fdf4',
              color: missingSiteTotal > 0 ? '#b91c1c' : '#15803d',
              border: `1px solid ${missingSiteTotal > 0 ? '#fecaca' : '#bbf7d0'}`,
            }}
          >
            {missingSiteTotal > 0
              ? `⚠️ ${missingSiteTotal} dokumen tanpa site`
              : '✓ 0 dokumen tanpa site'}
          </span>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: '8px',
          }}
        >
          {contentSourceCounts.map((item) => (
            <Link
              key={item.slug}
              href={`/admin/collections/${item.slug}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                textDecoration: 'none',
                color: '#0f172a',
              }}
            >
              <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                {item.label}
              </span>
              <span style={{ fontSize: '18px', fontWeight: 700, marginTop: '2px' }}>
                {item.total}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* 3. Baris Tengah: Perlu Perhatian SEO & Kesehatan SEO */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)',
          gap: '24px',
          marginBottom: '32px',
        }}
      >
        {/* Kolom Kiri: Perlu Perhatian SEO (Maks 3 item + Lihat Semua) */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '24px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '20px',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
              Perlu perhatian SEO
            </h2>
            <span style={{ fontSize: '13px', color: '#475569', fontWeight: 500 }}>
              {totalContentCount > 0
                ? `${totalAttentionCount} dari ${totalContentCount} konten`
                : 'Belum ada dokumen'}
            </span>
          </div>

          {/* Kondisi 1: Dokumen Perlu Perbaikan Ada */}
          {displayedAttention.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
              {displayedAttention.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '14px 16px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #f1f5f9',
                    borderRadius: '10px',
                    gap: '12px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 700,
                        backgroundColor: item.severity === 'critical' ? '#fee2e2' : '#fef3c7',
                        color: item.severity === 'critical' ? '#b91c1c' : '#b45309',
                        lineHeight: 1.2,
                        marginTop: '2px',
                        flexShrink: 0,
                      }}
                    >
                      {item.severity === 'critical' ? 'Penting' : 'Saran'}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <h3
                        style={{
                          margin: '0 0 3px 0',
                          fontSize: '14px',
                          fontWeight: 650,
                          color: '#0f172a',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.title === 'Tanpa Judul'
                          ? `Tanpa Judul (${item.collSlug === 'articles' ? 'Artikel' : 'Halaman'})`
                          : item.title}
                      </h3>
                      <p
                        style={{
                          margin: 0,
                          fontSize: '13px',
                          color: '#475569',
                          lineHeight: 1.4,
                        }}
                      >
                        {item.issueMessage}
                      </p>
                    </div>
                  </div>

                  <Link
                    href={`/admin/collections/${item.collSlug}/${item.id}`}
                    aria-label={`Perbaiki SEO: ${item.title}`}
                    title={`Perbaiki SEO: ${item.title}`}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#0f172a',
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                      flexShrink: 0,
                    }}
                  >
                    Perbaiki
                  </Link>
                </div>
              ))}

              {/* Tautan Lihat Semua jika lebih dari 3 isu */}
              {totalAttentionCount > 3 && (
                <div style={{ paddingTop: '8px', textAlign: 'right' }}>
                  <Link
                    href="/admin/collections/articles?where[seoScore][less_than]=80"
                    style={{
                      fontSize: '13px',
                      color: '#0369a1',
                      fontWeight: 600,
                      textDecoration: 'none',
                    }}
                  >
                    Lihat semua {totalAttentionCount} isu SEO selengkapnya →
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* Kondisi 2: Semua Konten Lolos SEO */}
          {totalContentCount > 0 && displayedAttention.length === 0 && (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '32px 16px',
                textAlign: 'center',
                backgroundColor: '#f0fdf4',
                borderRadius: '10px',
                border: '1px dashed #bbf7d0',
              }}
            >
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>🎉</div>
              <h3
                style={{
                  margin: '0 0 6px 0',
                  fontSize: '15px',
                  fontWeight: 650,
                  color: '#15803d',
                }}
              >
                Semua Konten Memenuhi Standar SEO
              </h3>
              <p
                style={{
                  margin: 0,
                  fontSize: '13px',
                  color: '#166534',
                  maxWidth: '380px',
                  lineHeight: 1.45,
                }}
              >
                Seluruh {totalContentCount} halaman dan artikel telah memiliki metadata lengkap dan
                lolos standar Google.
              </p>
            </div>
          )}

          {/* Kondisi 3: Belum Ada Konten */}
          {totalContentCount === 0 && (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '32px 16px',
                textAlign: 'center',
                backgroundColor: '#f8fafc',
                borderRadius: '10px',
                border: '1px dashed #cbd5e1',
              }}
            >
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>📝</div>
              <h3
                style={{
                  margin: '0 0 6px 0',
                  fontSize: '15px',
                  fontWeight: 650,
                  color: '#0f172a',
                }}
              >
                Belum Ada Halaman atau Artikel
              </h3>
              <p
                style={{
                  margin: '0 0 16px 0',
                  fontSize: '13px',
                  color: '#475569',
                  maxWidth: '380px',
                  lineHeight: 1.45,
                }}
              >
                Data audit SEO akan otomatis dihitung saat Anda mulai membuat artikel atau halaman
                pertama.
              </p>
              <Link
                href="/admin/collections/articles/create"
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  backgroundColor: '#0369a1',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                Tulis Artikel Pertama →
              </Link>
            </div>
          )}
        </div>

        {/* Kolom Kanan: Kesehatan SEO (Dihitung dari Data Nyata) */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '24px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
              Kesehatan SEO
            </h2>
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              {publishedItems.length} Terbit • {draftItems.length} Draf
            </span>
          </div>

          {/* Big Real Score Counter */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              marginBottom: '24px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
              <span
                style={{
                  fontSize: '44px',
                  fontWeight: 800,
                  color: '#0f172a',
                  lineHeight: 1,
                  letterSpacing: '-0.03em',
                }}
              >
                {avgScore}
              </span>
              <span style={{ fontSize: '18px', color: '#64748b', fontWeight: 500 }}>/ 100</span>
            </div>
            <span
              style={{
                padding: '4px 12px',
                borderRadius: '9999px',
                fontSize: '12px',
                fontWeight: 700,
                backgroundColor: avgGradeBg,
                color: avgGradeColor,
              }}
            >
              {avgGradeText}
            </span>
          </div>

          {/* 4 Real Progress Bars (hanya dari metrik yang valid) */}
          {metricItems.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <ProgressBar
                label="Judul dan meta description"
                percent={titleDescPct}
                barColor={titleDescPct >= 80 ? '#16a34a' : titleDescPct >= 60 ? '#f59e0b' : '#dc2626'}
              />
              <ProgressBar
                label="Teks alt gambar"
                percent={imageAltPct}
                barColor={imageAltPct >= 80 ? '#16a34a' : imageAltPct >= 60 ? '#f59e0b' : '#dc2626'}
              />
              <ProgressBar
                label="Struktur heading (H1)"
                percent={headingPct}
                barColor={headingPct >= 80 ? '#16a34a' : headingPct >= 60 ? '#f59e0b' : '#dc2626'}
              />
              <ProgressBar
                label="Kata kunci fokus & slug URL"
                percent={keywordPct}
                barColor={keywordPct >= 80 ? '#16a34a' : keywordPct >= 60 ? '#f59e0b' : '#dc2626'}
              />
              {metricItems.length < totalContentCount && (
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
                  Rincian metrik tersedia untuk {metricItems.length} dari {totalContentCount} konten.
                  Jalankan audit ulang untuk melengkapi sisanya.
                </p>
              )}
            </div>
          ) : (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                fontSize: '13px',
                color: '#475569',
                lineHeight: 1.5,
              }}
            >
              Metrik rinci belum tersedia. Skor di atas berasal dari audit tersimpan; jalankan
              audit ulang agar rincian per kategori dapat ditampilkan.
            </div>
          )}

          <p
            style={{
              margin: '20px 0 0 0',
              fontSize: '12px',
              color: '#64748b',
              lineHeight: 1.4,
              borderTop: '1px solid #f1f5f9',
              paddingTop: '12px',
            }}
          >
            ⚡ Skor rata-rata dihitung dari konten terbit. Rincian per kategori hanya ditampilkan
            jika metrik audit tersedia.
          </p>
        </div>
      </div>

      {/* Jadwal Terbit/Turun Mendatang */}
      <section
        aria-label="Jadwal Terbit/Turun Mendatang"
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          padding: '24px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          marginBottom: '24px',
        }}
      >
        <h2 style={{ margin: '0 0 16px 0', fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
          Jadwal Terbit/Turun Mendatang
        </h2>
        {upcomingNext5.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {upcomingNext5.map((ev) => {
              const key = `${ev.collection}:${ev.docId}`
              const title = upcomingTitleByKey.get(key) || `Dokumen #${ev.docId}`
              return (
                <div
                  key={String(ev.jobId)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '12px 16px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #f1f5f9',
                    borderRadius: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 700,
                        backgroundColor: '#fef3c7',
                        color: '#b45309',
                        lineHeight: 1.2,
                        flexShrink: 0,
                      }}
                    >
                      {ev.type === 'publish' ? 'Terbit' : 'Turun'}
                    </span>
                    <Link
                      href={`/admin/collections/${ev.collection}/${ev.docId}`}
                      style={{
                        fontSize: '14px',
                        fontWeight: 650,
                        color: '#0f172a',
                        textDecoration: 'none',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={title}
                    >
                      {title}
                    </Link>
                  </div>
                  <span style={{ fontSize: '13px', color: '#475569', whiteSpace: 'nowrap' }}>
                    {formatScheduleTimeWIB(ev.waitUntil)}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>
            Belum ada jadwal terbit/turun mendatang.
          </p>
        )}
      </section>

      {/* 4. Baris Bawah: Aktivitas Terakhir (Kiri) & Status Sistem & Panduan (Kanan) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)',
          gap: '24px',
        }}
      >
        {/* Kolom Kiri: Aktivitas Terakhir */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '24px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
              Aktivitas terakhir
            </h2>
            <Link
              href="/admin/collections/pages"
              style={{
                fontSize: '13px',
                color: '#0369a1',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Lihat semua halaman →
            </Link>
          </div>

          {recentActivities.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#475569',
                      }}
                    >
                      JUDUL
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#475569',
                      }}
                    >
                      JENIS
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#475569',
                      }}
                    >
                      STATUS
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#475569',
                      }}
                    >
                      DIPERBARUI
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recentActivities.map((doc, idx) => {
                    const ev =
                      doc._collSlug === 'articles' || doc._collSlug === 'pages'
                        ? scheduleByKey.get(`${doc._collSlug}:${doc.id}`) || null
                        : null
                    const scheduleInfo = deriveScheduleDisplay({
                      isPublished: (doc._status || doc.status) === 'published',
                      event: ev,
                    })
                    const statusLabel = scheduleInfo.label
                    let statusBg = '#f1f5f9'
                    let statusColor = '#475569'
                    if (scheduleInfo.isScheduled) {
                      statusBg = '#fef3c7'
                      statusColor = '#b45309'
                    } else if (scheduleInfo.label === 'Published') {
                      statusBg = '#dcfce7'
                      statusColor = '#15803d'
                    }

                    const timeStr = doc.updatedAt
                      ? new Date(doc.updatedAt).toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Hari ini'

                    return (
                      <tr
                        key={idx}
                        style={{
                          borderBottom: '1px solid #f8fafc',
                          fontSize: '13px',
                        }}
                      >
                        <td
                          style={{
                            padding: '12px 10px',
                            fontWeight: 600,
                            maxWidth: '240px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {doc._collSlug === 'landing-pages' ? (
                            <span
                              style={{ color: '#475569' }}
                              title="Dokumen arsip legacy. Tidak tersedia sebagai menu edit; migrasikan ke Halaman jika masih dipakai."
                            >
                              {doc.title || doc.name || 'Tanpa Judul'}
                              <span style={{ marginLeft: '6px', fontSize: '10px', fontWeight: 600 }}>ARSIP</span>
                            </span>
                          ) : (
                            <Link
                              href={`/admin/collections/${doc._collSlug}/${doc.id}`}
                              style={{ color: '#0f172a', textDecoration: 'none' }}
                              title={doc.title || doc.name || 'Tanpa Judul'}
                            >
                              {doc.title || doc.name || 'Tanpa Judul'}
                            </Link>
                          )}
                        </td>
                        <td
                          style={{
                            padding: '12px 10px',
                            color: '#475569',
                            fontSize: '12px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {doc._type}
                        </td>
                        <td style={{ padding: '12px 10px', whiteSpace: 'nowrap' }}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: '9999px',
                              fontSize: '11px',
                              fontWeight: 600,
                              backgroundColor: statusBg,
                              color: statusColor,
                            }}
                          >
                            {statusLabel}
                          </span>
                        </td>
                        <td
                          style={{
                            padding: '12px 10px',
                            color: '#475569',
                            fontSize: '12px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {timeStr}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              style={{
                padding: '36px 16px',
                textAlign: 'center',
                backgroundColor: '#f8fafc',
                borderRadius: '8px',
                border: '1px dashed #e2e8f0',
              }}
            >
              <div style={{ fontSize: '28px', marginBottom: '8px' }}>📁</div>
              <h3
                style={{
                  margin: '0 0 4px 0',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#0f172a',
                }}
              >
                Belum Ada Aktivitas Terbaru
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>
                Setiap perubahan atau pembuatan konten baru akan tercatat di sini secara otomatis.
              </p>
            </div>
          )}
        </div>

        {/* Kolom Kanan: Status Sistem & Panduan Penerbitan */}
        <div
          style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            padding: '24px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
            Status Sistem & Panduan
          </h2>

          {/* Info Card 1: Penerbitan Otomatis */}
          <div
            style={{
              padding: '14px 16px',
              backgroundColor: '#f8fafc',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span style={{ fontSize: '16px' }}>⚡</span>
              <strong style={{ fontSize: '13px', color: '#0f172a' }}>
                Penerbitan Otomatis (Cloudflare Pages)
              </strong>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: '#475569', lineHeight: 1.45 }}>
              Saat Anda menekan <strong>Terbitkan</strong> pada artikel atau halaman, Cloudflare
              otomatis membangun ulang website statis dalam 60–90 detik tanpa perlu tindakan teknis
              manual.
            </p>
          </div>

          {/* Info Card 2: Layanan WhatsApp Pasien */}
          <div
            style={{
              padding: '14px 16px',
              backgroundColor: '#f8fafc',
              borderRadius: '10px',
              border: '1px solid #f1f5f9',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span style={{ fontSize: '16px' }}>💬</span>
              <strong style={{ fontSize: '13px', color: '#0f172a' }}>
                Integrasi Chat Reservasi WhatsApp
              </strong>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: '#475569', lineHeight: 1.45 }}>
              Seluruh tombol WhatsApp pada halaman penawaran menyematkan kode referensi otomatis agar
              admin CS mengetahui sumber iklan pasien dengan tepat.
            </p>
          </div>

          {/* Info Card 3: Bantuan Operasional */}
          <div
            style={{
              marginTop: 'auto',
              paddingTop: '8px',
              borderTop: '1px solid #f1f5f9',
            }}
          >
            <Link
              href="/admin/collections/help-center"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderRadius: '8px',
                backgroundColor: '#eff6ff',
                color: '#1d4ed8',
                fontSize: '13px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <span>📖 Buka Pusat Bantuan & SOP Admin</span>
              <span>→</span>
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}

function ProgressBar({
  label,
  percent,
  barColor,
}: {
  label: string
  percent: number
  barColor: string
}) {
  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '13px',
          marginBottom: '6px',
        }}
      >
        <span style={{ color: '#334155', fontWeight: 500 }}>{label}</span>
        <span style={{ fontWeight: 700, color: '#0f172a' }}>{percent}%</span>
      </div>
      <div
        style={{
          width: '100%',
          height: '7px',
          backgroundColor: '#e2e8f0',
          borderRadius: '9999px',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${percent}%`,
            height: '100%',
            backgroundColor: barColor,
            borderRadius: '9999px',
            transition: 'width 0.4s ease',
          }}
        />
      </div>
    </div>
  )
}

export default CustomDashboard
