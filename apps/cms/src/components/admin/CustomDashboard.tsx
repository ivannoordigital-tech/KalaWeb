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
import { getUserRole, roleHasCapability } from '../../access/roles'
import { hasUsableSeoMetrics } from '../../lib/seo-engine/display'
import { hasSeoAttention } from '../../lib/seo-engine/attention'
import { ACTIVE_SITE_COOKIE, getActiveSiteId } from '../../utilities/activeSite'
import { getPendingScheduledEvents, getSchedulePreview } from '../../utilities/scheduledPublish'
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
    superadmin: { label: 'Super Administrator', bg: 'var(--kala-info-surface)', color: 'var(--kala-info-text)', border: 'var(--kala-info-border)' },
    operator: { label: 'Operator Klinik', bg: 'var(--kala-info-surface)', color: 'var(--kala-info-text)', border: 'var(--kala-info-border)' },
    author: { label: 'Penulis (Author)', bg: 'var(--kala-success-surface)', color: 'var(--kala-success-text)', border: 'var(--kala-success-border)' },
    seo: { label: 'SEO Specialist', bg: 'var(--kala-warning-surface)', color: 'var(--kala-warning-text)', border: 'var(--kala-warning-border)' },
    midwife_coordinator: { label: 'Koordinator Bidan', bg: 'var(--kala-danger-surface)', color: 'var(--kala-danger-text)', border: 'var(--kala-danger-border)' },
    marketing: { label: 'Marketing Specialist', bg: 'var(--kala-warning-surface)', color: 'var(--kala-warning-text)', border: 'var(--kala-warning-border)' },
    automation: { label: 'Agen Otomasi / API Bot', bg: 'var(--kala-info-surface)', color: 'var(--kala-info-text)', border: 'var(--kala-info-border)' },
  }
  const currentRoleInfo = (role && roleLabels[role]) || { label: 'Tamu / Tanpa Login', bg: 'var(--theme-elevation-100)', color: 'var(--theme-elevation-600)', border: 'var(--theme-elevation-200)' }

  // Action permissions (UX-001) — capability map (sumber: access/capabilities.ts)
  const canCreateArticles = roleHasCapability(user, 'manageArticles')
  const canCreatePages = roleHasCapability(user, 'managePages')
  const canManageMidwives = roleHasCapability(user, 'manageMidwives')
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

  let upcomingNext5: Array<{ event: ScheduledEvent; title: string }> = []
  try {
    upcomingNext5 = await getSchedulePreview(payload, {
      siteId: activeSiteId || undefined,
      limit: 5,
    })
  } catch {
    upcomingNext5 = []
  }

  // scheduleByKey dibatasi docIds recentActivities per koleksi (bounded), bukan seluruh pending universe.
  const scheduleByKey = new Map<string, ScheduledEvent>()
  try {
    const recentArticleIds = [...new Set(recentActivities.filter((d: any) => d._collSlug === 'articles').map((d: any) => String(d.id)))]
    const recentPageIds = [...new Set(recentActivities.filter((d: any) => d._collSlug === 'pages').map((d: any) => String(d.id)))]
    const [articleEvents, pageEvents] = await Promise.all([
      recentArticleIds.length
        ? getPendingScheduledEvents(payload, { collection: 'articles', docIds: recentArticleIds })
        : Promise.resolve([]),
      recentPageIds.length
        ? getPendingScheduledEvents(payload, { collection: 'pages', docIds: recentPageIds })
        : Promise.resolve([]),
    ])
    for (const ev of [...articleEvents, ...pageEvents]) {
      const key = `${ev.collection}:${ev.docId}`
      if (!scheduleByKey.has(key)) scheduleByKey.set(key, ev)
    }
  } catch {
    // Abaikan; badge jadwal di aktivitas terakhir hanya tidak tampil.
  }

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

    if (typeof doc.seoAudit?.score === 'number') {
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

  // Count real "Belum terbit" (_status != published), bukan sampel limit 50.
  let articleUnpublishedCount = articleDraftCount
  let pageUnpublishedCount = draftItems.filter((i) => i.collSlug === 'pages').length
  try {
    const unpublishedWhere = (extra?: any) => {
      const and: any[] = [{ _status: { not_equals: 'published' } }]
      if (extra) and.push(extra)
      return { and }
    }
    const [aCount, pCount] = await Promise.all([
      payload.count({
        collection: 'articles',
        where: unpublishedWhere(siteWhere),
        overrideAccess: true,
      }),
      payload.count({
        collection: 'pages',
        where: unpublishedWhere(siteWhere),
        overrideAccess: true,
      }),
    ])
    if (typeof aCount?.totalDocs === 'number') articleUnpublishedCount = aCount.totalDocs
    if (typeof pCount?.totalDocs === 'number') pageUnpublishedCount = pCount.totalDocs
  } catch {
    // fallback ke sampel audit jika count gagal
  }

  // Calculate average score prioritizing published content
  const targetForScore = publishedItems.length > 0 ? publishedItems : auditedItems
  const avgScore =
    targetForScore.length > 0
      ? Math.round(targetForScore.reduce((acc, d) => acc + d.score, 0) / targetForScore.length)
      : 0

  let avgGradeText = 'Belum Ada Data'
  let avgGradeBg = 'var(--theme-elevation-100)'
  let avgGradeColor = 'var(--theme-elevation-600)'

  if (targetForScore.length > 0) {
    if (avgScore >= 80) {
      avgGradeText = 'Baik'
      avgGradeBg = 'var(--kala-success-surface)'
      avgGradeColor = 'var(--kala-success-text)'
    } else if (avgScore >= 60) {
      avgGradeText = 'Cukup'
      avgGradeBg = 'var(--kala-warning-surface)'
      avgGradeColor = 'var(--kala-warning-text)'
    } else {
      avgGradeText = 'Perlu diperbaiki'
      avgGradeBg = 'var(--kala-danger-surface)'
      avgGradeColor = 'var(--kala-danger-text)'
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
    if (!hasSeoAttention({ score: doc.score, issues: doc.issues })) continue
    if (doc.issues.length > 0) {
      const topIssue = doc.issues.find((i) => i.severity === 'critical') || doc.issues[0]
      attentionItems.push({
        id: doc.id,
        title: doc.title,
        collSlug: doc.collSlug,
        issueMessage: topIssue.message,
        severity: topIssue.severity,
      })
    } else {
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
      className="kala-dashboard"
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
                backgroundColor: activeSiteId ? 'var(--kala-info-surface)' : 'var(--theme-elevation-100)',
                color: activeSiteId ? 'var(--kala-info-text)' : 'var(--theme-elevation-600)',
                border: `1px solid ${activeSiteId ? 'var(--kala-info-border)' : 'var(--theme-elevation-200)'}`,
              }}
            >
              <span aria-hidden="true">🌐</span>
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
            <span aria-hidden="true">👤</span>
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
                ? 'var(--kala-warning-surface)'
                : deployStatus.status === 'failed'
                ? 'var(--kala-danger-surface)'
                : !hasCloudflareApi
                ? 'var(--kala-warning-surface)'
                : 'var(--kala-success-surface)',
              color: deployStatus.isBuilding
                ? 'var(--kala-warning-text)'
                : deployStatus.status === 'failed'
                ? 'var(--kala-danger-text)'
                : !hasCloudflareApi
                ? 'var(--kala-warning-text)'
                : 'var(--kala-success-text)',
              border: `1px solid ${
                deployStatus.isBuilding
                  ? 'var(--kala-warning-border)'
                  : deployStatus.status === 'failed'
                  ? 'var(--kala-danger-border)'
                  : !hasCloudflareApi
                  ? 'var(--kala-warning-border)'
                  : 'var(--kala-success-border)'
              }`,
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: deployStatus.isBuilding
                  ? 'var(--kala-warning-text)'
                  : deployStatus.status === 'failed'
                  ? 'var(--kala-danger-text)'
                  : !hasCloudflareApi
                  ? 'var(--kala-warning-text)'
                  : 'var(--kala-success-text)',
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
              color: 'var(--theme-text)',
              backgroundColor: 'var(--theme-elevation-0)',
              border: '1px solid var(--theme-elevation-200)',
              textDecoration: 'none',
              boxShadow: 'var(--kala-shadow-card)',
            }}
          >
            <span aria-hidden="true">🌐</span>
            <span>Lihat Website</span>
            <span style={{ color: 'var(--theme-elevation-500)', fontSize: '12px' }}>↗</span>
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
              backgroundColor: 'var(--theme-elevation-0)',
              borderRadius: '12px',
              border: '1px solid var(--theme-elevation-150)',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: 'var(--kala-shadow-card)',
              transition: 'border-color 0.15s ease',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: 'var(--kala-success-surface)',
                color: 'var(--kala-success-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              <span aria-hidden="true">✍️</span>
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: 'var(--theme-text)' }}>
                Tulis Artikel Baru
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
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
              backgroundColor: 'var(--theme-elevation-0)',
              borderRadius: '12px',
              border: '1px solid var(--theme-elevation-150)',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: 'var(--kala-shadow-card)',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: 'var(--kala-danger-surface)',
                color: 'var(--kala-danger-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              <span aria-hidden="true">👩‍⚕️</span>
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: 'var(--theme-text)' }}>
                Kelola Tim Bidan & STR
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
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
              backgroundColor: 'var(--theme-elevation-0)',
              borderRadius: '12px',
              border: '1px solid var(--theme-elevation-150)',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: 'var(--kala-shadow-card)',
              transition: 'border-color 0.15s ease',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: 'var(--kala-info-surface)',
                color: 'var(--kala-info-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              <span aria-hidden="true">📄</span>
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: 'var(--theme-text)' }}>
                Buat Halaman Baru
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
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
              backgroundColor: 'var(--theme-elevation-0)',
              borderRadius: '12px',
              border: '1px solid var(--theme-elevation-150)',
              textDecoration: 'none',
              color: 'inherit',
              boxShadow: 'var(--kala-shadow-card)',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: 'var(--kala-warning-surface)',
                color: 'var(--kala-warning-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              <span aria-hidden="true">💬</span>
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 650, color: 'var(--theme-text)' }}>
                Moderasi Testimoni Pasien
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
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
            backgroundColor: 'var(--theme-elevation-0)',
            borderRadius: '12px',
            border: '1px solid var(--theme-elevation-150)',
            textDecoration: 'none',
            color: 'inherit',
            boxShadow: 'var(--kala-shadow-card)',
            transition: 'border-color 0.15s ease',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              backgroundColor: 'var(--theme-elevation-50)',
              color: 'var(--theme-elevation-600)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '20px',
              flexShrink: 0,
            }}
          >
            <span aria-hidden="true">🖼️</span>
          </div>
          <div>
            <h2
              style={{
                margin: '0 0 4px 0',
                fontSize: '16px',
                fontWeight: 650,
                color: 'var(--theme-text)',
              }}
            >
              Unggah Media
            </h2>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
              Kompresi format WebP otomatis dan verifikasi teks alt aksesibilitas.
            </p>
          </div>
        </Link>
      </div>

      {/* UX-006: Inbox Status & Tindakan Tim (Perlu Ditinjau, Perlu Deploy, Status Build) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '16px',
          marginBottom: '32px',
        }}
      >
        {/* Inbox 1: Belum terbit (real count, bukan sampel 50) */}
        <div
          style={{
            padding: '16px 20px',
            backgroundColor: (articleUnpublishedCount + pageUnpublishedCount) > 0 ? 'var(--kala-warning-surface)' : 'var(--theme-elevation-50)',
            borderRadius: '12px',
            border: `1px solid ${(articleUnpublishedCount + pageUnpublishedCount) > 0 ? 'var(--kala-warning-border)' : 'var(--theme-elevation-150)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span aria-hidden="true" style={{ fontSize: '24px' }}>📝</span>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--theme-elevation-500)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Belum terbit
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: (articleUnpublishedCount + pageUnpublishedCount) > 0 ? 'var(--kala-warning-text)' : 'var(--theme-text)' }}>
                {(articleUnpublishedCount + pageUnpublishedCount) > 0 ? `${articleUnpublishedCount + pageUnpublishedCount} dokumen belum terbit` : 'Semua konten sudah terbit'}
              </div>
            </div>
          </div>
          {(articleUnpublishedCount + pageUnpublishedCount) > 0 && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <Link
                href="/admin/collections/articles?status=unpublished"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--kala-warning-text)',
                  backgroundColor: 'var(--kala-warning-surface)',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  textDecoration: 'none',
                }}
              >
                Artikel: {articleUnpublishedCount}
              </Link>
              <Link
                href="/admin/collections/pages?status=unpublished"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--kala-warning-text)',
                  backgroundColor: 'var(--kala-warning-surface)',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  textDecoration: 'none',
                }}
              >
                Halaman: {pageUnpublishedCount}
              </Link>
            </div>
          )}
        </div>

        {/* Inbox 2: Status Deploy Cloudflare */}
        <div
          style={{
            padding: '16px 20px',
            backgroundColor:
              deployStatus.status === 'failed'
                ? 'var(--kala-danger-surface)'
                : deployStatus.isBuilding
                ? 'var(--kala-warning-surface)'
                : !hasCloudflareApi
                ? 'var(--kala-warning-surface)'
                : 'var(--kala-success-surface)',
            borderRadius: '12px',
            border: `1px solid ${
              deployStatus.status === 'failed'
                ? 'var(--kala-danger-border)'
                : deployStatus.isBuilding || !hasCloudflareApi
                ? 'var(--kala-warning-border)'
                : 'var(--kala-success-border)'
            }`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span aria-hidden="true" style={{ fontSize: '24px' }}>
              {deployStatus.status === 'failed' ? '❌' : deployStatus.isBuilding ? '⚙️' : !hasCloudflareApi ? '⚠️' : '🚀'}
            </span>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--theme-elevation-500)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Sinkronisasi Cloudflare
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: deployStatus.status === 'failed' ? 'var(--kala-danger-text)' : deployStatus.isBuilding || !hasCloudflareApi ? 'var(--kala-warning-text)' : 'var(--kala-success-text)' }}>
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
                <div style={{ fontSize: '11px', color: 'var(--theme-elevation-500)', marginTop: '2px' }}>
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
              color: 'var(--theme-text)',
              backgroundColor: 'var(--theme-elevation-0)',
              border: '1px solid var(--theme-elevation-200)',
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
            backgroundColor: 'var(--theme-elevation-0)',
            borderRadius: '12px',
            border: '1px solid var(--theme-elevation-150)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span aria-hidden="true" style={{ fontSize: '24px' }}>📖</span>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--theme-elevation-500)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Pusat Bantuan & SOP
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--theme-text)' }}>
                Panduan Kerja & Etika Medis
              </div>
            </div>
          </div>
          <Link
            href="/admin/collections/help-center"
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--kala-info-text)',
              backgroundColor: 'var(--kala-info-surface)',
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
          backgroundColor: 'var(--theme-elevation-0)',
          borderRadius: '12px',
          border: '1px solid var(--theme-elevation-150)',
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
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--theme-text)' }}>
              Sumber Konten
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--theme-elevation-500)' }}>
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
              backgroundColor: missingSiteTotal > 0 ? 'var(--kala-danger-surface)' : 'var(--kala-success-surface)',
              color: missingSiteTotal > 0 ? 'var(--kala-danger-text)' : 'var(--kala-success-text)',
              border: `1px solid ${missingSiteTotal > 0 ? 'var(--kala-danger-border)' : 'var(--kala-success-border)'}`,
            }}
          >
            {missingSiteTotal > 0
              ? <><span aria-hidden="true">⚠️</span> {missingSiteTotal} dokumen tanpa site</>
              : <><span aria-hidden="true">✓</span> 0 dokumen tanpa site</>}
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
                border: '1px solid var(--theme-elevation-150)',
                backgroundColor: 'var(--theme-elevation-50)',
                textDecoration: 'none',
                color: 'var(--theme-text)',
              }}
            >
              <span style={{ fontSize: '11px', color: 'var(--theme-elevation-500)', fontWeight: 600 }}>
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
        className="kala-dash-two-col"
        style={{
          display: 'grid',
          marginBottom: '32px',
        }}
      >
        {/* Kolom Kiri: Perlu Perhatian SEO (Maks 3 item + Lihat Semua) */}
        <div
          style={{
            backgroundColor: 'var(--theme-elevation-0)',
            borderRadius: '12px',
            border: '1px solid var(--theme-elevation-150)',
            padding: '24px',
            boxShadow: 'var(--kala-shadow-card)',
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
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--theme-text)' }}>
              Perlu perhatian SEO
            </h2>
            <span style={{ fontSize: '13px', color: 'var(--theme-elevation-600)', fontWeight: 500 }}>
              {totalContentCount > 0
                ? `${totalAttentionCount} dari ${totalContentCount} konten terbaru (sampel 50)`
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
                    backgroundColor: 'var(--theme-elevation-50)',
                    border: '1px solid var(--theme-elevation-100)',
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
                        backgroundColor: item.severity === 'critical' ? 'var(--kala-danger-surface)' : 'var(--kala-warning-surface)',
                        color: item.severity === 'critical' ? 'var(--kala-danger-text)' : 'var(--kala-warning-text)',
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
                          color: 'var(--theme-text)',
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
                          color: 'var(--theme-elevation-600)',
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
                      backgroundColor: 'var(--theme-elevation-0)',
                      border: '1px solid var(--theme-elevation-200)',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--theme-text)',
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                      boxShadow: 'var(--kala-shadow-card)',
                      flexShrink: 0,
                    }}
                  >
                    Perbaiki
                  </Link>
                </div>
              ))}

              {/* Tautan Lihat Semua jika lebih dari 3 isu */}
              {totalAttentionCount > 3 && (
                <div style={{ paddingTop: '8px', textAlign: 'right', display: 'flex', gap: '12px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <Link
                    href="/admin/collections/articles?seoAttention=1"
                    style={{
                      fontSize: '13px',
                      color: 'var(--kala-info-text)',
                      fontWeight: 600,
                      textDecoration: 'none',
                    }}
                  >
                    Lihat artikel perlu perhatian SEO {'->'}
                  </Link>
                  <Link
                    href="/admin/collections/pages?seoAttention=1"
                    style={{
                      fontSize: '13px',
                      color: 'var(--kala-info-text)',
                      fontWeight: 600,
                      textDecoration: 'none',
                    }}
                  >
                    Halaman perlu perhatian SEO {'->'}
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
                backgroundColor: 'var(--kala-success-surface)',
                borderRadius: '10px',
                border: '1px dashed var(--kala-success-border)',
              }}
            >
              <div style={{ fontSize: '32px', marginBottom: '8px' }}><span aria-hidden="true">🎉</span></div>
              <h3
                style={{
                  margin: '0 0 6px 0',
                  fontSize: '15px',
                  fontWeight: 650,
                  color: 'var(--kala-success-text)',
                }}
              >
                Semua Konten Memenuhi Standar SEO
              </h3>
              <p
                style={{
                  margin: 0,
                  fontSize: '13px',
                  color: 'var(--kala-success-text)',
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
                backgroundColor: 'var(--theme-elevation-50)',
                borderRadius: '10px',
                border: '1px dashed var(--theme-elevation-200)',
              }}
            >
              <div style={{ fontSize: '32px', marginBottom: '8px' }}><span aria-hidden="true">📝</span></div>
              <h3
                style={{
                  margin: '0 0 6px 0',
                  fontSize: '15px',
                  fontWeight: 650,
                  color: 'var(--theme-text)',
                }}
              >
                Belum Ada Halaman atau Artikel
              </h3>
              <p
                style={{
                  margin: '0 0 16px 0',
                  fontSize: '13px',
                  color: 'var(--theme-elevation-600)',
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
                  backgroundColor: 'var(--kala-info-text)',
                  color: 'var(--theme-elevation-0)',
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
            backgroundColor: 'var(--theme-elevation-0)',
            borderRadius: '12px',
            border: '1px solid var(--theme-elevation-150)',
            padding: '24px',
            boxShadow: 'var(--kala-shadow-card)',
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
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--theme-text)' }}>
              Kesehatan SEO
            </h2>
            <span style={{ fontSize: '12px', color: 'var(--theme-elevation-500)' }}>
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
                  color: 'var(--theme-text)',
                  lineHeight: 1,
                  letterSpacing: '-0.03em',
                }}
              >
                {avgScore}
              </span>
              <span style={{ fontSize: '18px', color: 'var(--theme-elevation-500)', fontWeight: 500 }}>/ 100</span>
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
                barColor={titleDescPct >= 80 ? 'var(--kala-success-text)' : titleDescPct >= 60 ? 'var(--kala-warning-text)' : 'var(--kala-danger-text)'}
              />
              <ProgressBar
                label="Teks alt gambar"
                percent={imageAltPct}
                barColor={imageAltPct >= 80 ? 'var(--kala-success-text)' : imageAltPct >= 60 ? 'var(--kala-warning-text)' : 'var(--kala-danger-text)'}
              />
              <ProgressBar
                label="Struktur heading (H1)"
                percent={headingPct}
                barColor={headingPct >= 80 ? 'var(--kala-success-text)' : headingPct >= 60 ? 'var(--kala-warning-text)' : 'var(--kala-danger-text)'}
              />
              <ProgressBar
                label="Kata kunci fokus & slug URL"
                percent={keywordPct}
                barColor={keywordPct >= 80 ? 'var(--kala-success-text)' : keywordPct >= 60 ? 'var(--kala-warning-text)' : 'var(--kala-danger-text)'}
              />
              {metricItems.length < totalContentCount && (
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--theme-elevation-500)' }}>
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
                backgroundColor: 'var(--theme-elevation-50)',
                border: '1px solid var(--theme-elevation-150)',
                fontSize: '13px',
                color: 'var(--theme-elevation-600)',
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
              color: 'var(--theme-elevation-500)',
              lineHeight: 1.4,
              borderTop: '1px solid var(--theme-elevation-100)',
              paddingTop: '12px',
            }}
          >
            <span aria-hidden="true">⚡</span> Skor rata-rata dihitung dari konten terbit. Rincian per kategori hanya ditampilkan
            jika metrik audit tersedia.
          </p>
        </div>
      </div>

      {/* Jadwal Terbit/Turun Mendatang & Lewat */}
      <section
        aria-label="Jadwal Terbit/Turun Mendatang & Lewat"
        style={{
          backgroundColor: 'var(--theme-elevation-0)',
          borderRadius: '12px',
          border: '1px solid var(--theme-elevation-150)',
          padding: '24px',
          boxShadow: 'var(--kala-shadow-card)',
          marginBottom: '24px',
        }}
      >
        <h2 style={{ margin: '0 0 16px 0', fontSize: '17px', fontWeight: 700, color: 'var(--theme-text)' }}>
          Jadwal Terbit/Turun Mendatang &amp; Lewat
        </h2>
        {upcomingNext5.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {upcomingNext5.map(({ event: ev, title }) => {
              const info = deriveScheduleDisplay({ isPublished: ev.type === 'unpublish', event: ev })
              return (
                <div
                  key={String(ev.jobId)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '12px 16px',
                    backgroundColor: 'var(--theme-elevation-50)',
                    border: '1px solid var(--theme-elevation-100)',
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
                        backgroundColor: 'var(--kala-warning-surface)',
                        color: 'var(--kala-warning-text)',
                        lineHeight: 1.2,
                        flexShrink: 0,
                      }}
                    >
                      {info.label}
                    </span>
                    <Link
                      href={`/admin/collections/${ev.collection}/${ev.docId}`}
                      style={{
                        fontSize: '14px',
                        fontWeight: 650,
                        color: 'var(--theme-text)',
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
                  <span style={{ fontSize: '13px', color: 'var(--theme-elevation-600)', whiteSpace: 'nowrap' }}>
                    {formatScheduleTimeWIB(ev.waitUntil)}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)' }}>
            Belum ada jadwal terbit/turun mendatang atau lewat.
          </p>
        )}
      </section>

      {/* 4. Baris Bawah: Aktivitas Terakhir (Kiri) & Status Sistem & Panduan (Kanan) */}
      <div
        className="kala-dash-two-col"
        style={{
          display: 'grid',
        }}
      >
        {/* Kolom Kiri: Aktivitas Terakhir */}
        <div
          style={{
            backgroundColor: 'var(--theme-elevation-0)',
            borderRadius: '12px',
            border: '1px solid var(--theme-elevation-150)',
            padding: '24px',
            boxShadow: 'var(--kala-shadow-card)',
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
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--theme-text)' }}>
              Aktivitas terakhir
            </h2>
            <Link
              href="/admin/collections/pages"
              style={{
                fontSize: '13px',
                color: 'var(--kala-info-text)',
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
                  <tr style={{ borderBottom: '1px solid var(--theme-elevation-150)' }}>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--theme-elevation-600)',
                      }}
                    >
                      JUDUL
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--theme-elevation-600)',
                      }}
                    >
                      JENIS
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--theme-elevation-600)',
                      }}
                    >
                      STATUS
                    </th>
                    <th
                      style={{
                        padding: '8px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: 'var(--theme-elevation-600)',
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
                    let statusBg = 'var(--theme-elevation-100)'
                    let statusColor = 'var(--theme-elevation-600)'
                    if (scheduleInfo.isScheduled) {
                      statusBg = 'var(--kala-warning-surface)'
                      statusColor = 'var(--kala-warning-text)'
                    } else if ((doc._status || doc.status) === 'published') {
                      statusBg = 'var(--kala-success-surface)'
                      statusColor = 'var(--kala-success-text)'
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
                          borderBottom: '1px solid var(--theme-elevation-50)',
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
                              style={{ color: 'var(--theme-elevation-600)' }}
                              title="Dokumen arsip legacy. Tidak tersedia sebagai menu edit; migrasikan ke Halaman jika masih dipakai."
                            >
                              {doc.title || doc.name || 'Tanpa Judul'}
                              <span style={{ marginLeft: '6px', fontSize: '10px', fontWeight: 600 }}>ARSIP</span>
                            </span>
                          ) : (
                            <Link
                              href={`/admin/collections/${doc._collSlug}/${doc.id}`}
                              style={{ color: 'var(--theme-text)', textDecoration: 'none' }}
                              title={doc.title || doc.name || 'Tanpa Judul'}
                            >
                              {doc.title || doc.name || 'Tanpa Judul'}
                            </Link>
                          )}
                        </td>
                        <td
                          style={{
                            padding: '12px 10px',
                            color: 'var(--theme-elevation-600)',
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
                            color: 'var(--theme-elevation-600)',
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
                backgroundColor: 'var(--theme-elevation-50)',
                borderRadius: '8px',
                border: '1px dashed var(--theme-elevation-150)',
              }}
            >
              <div style={{ fontSize: '28px', marginBottom: '8px' }}><span aria-hidden="true">📁</span></div>
              <h3
                style={{
                  margin: '0 0 4px 0',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: 'var(--theme-text)',
                }}
              >
                Belum Ada Aktivitas Terbaru
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--theme-elevation-600)' }}>
                Setiap perubahan atau pembuatan konten baru akan tercatat di sini secara otomatis.
              </p>
            </div>
          )}
        </div>

        {/* Kolom Kanan: Status Sistem & Panduan Penerbitan */}
        <div
          style={{
            backgroundColor: 'var(--theme-elevation-0)',
            borderRadius: '12px',
            border: '1px solid var(--theme-elevation-150)',
            padding: '24px',
            boxShadow: 'var(--kala-shadow-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--theme-text)' }}>
            Status Sistem & Panduan
          </h2>

          {/* Info Card 1: Penerbitan Otomatis */}
          <div
            style={{
              padding: '14px 16px',
              backgroundColor: 'var(--theme-elevation-50)',
              borderRadius: '10px',
              border: '1px solid var(--theme-elevation-100)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span aria-hidden="true" style={{ fontSize: '16px' }}>⚡</span>
              <strong style={{ fontSize: '13px', color: 'var(--theme-text)' }}>
                Penerbitan Otomatis (Cloudflare Pages)
              </strong>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
              Saat Anda menekan <strong>Terbitkan</strong> pada artikel atau halaman, Cloudflare
              otomatis membangun ulang website statis dalam 60–90 detik tanpa perlu tindakan teknis
              manual.
            </p>
          </div>

          {/* Info Card 2: Layanan WhatsApp Pasien */}
          <div
            style={{
              padding: '14px 16px',
              backgroundColor: 'var(--theme-elevation-50)',
              borderRadius: '10px',
              border: '1px solid var(--theme-elevation-100)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span aria-hidden="true" style={{ fontSize: '16px' }}>💬</span>
              <strong style={{ fontSize: '13px', color: 'var(--theme-text)' }}>
                Integrasi Chat Reservasi WhatsApp
              </strong>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--theme-elevation-600)', lineHeight: 1.45 }}>
              Seluruh tombol WhatsApp pada halaman penawaran menyematkan kode referensi otomatis agar
              admin CS mengetahui sumber iklan pasien dengan tepat.
            </p>
          </div>

          {/* Info Card 3: Bantuan Operasional */}
          <div
            style={{
              marginTop: 'auto',
              paddingTop: '8px',
              borderTop: '1px solid var(--theme-elevation-100)',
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
                backgroundColor: 'var(--kala-info-surface)',
                color: 'var(--kala-info-text)',
                fontSize: '13px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <span><span aria-hidden="true">📖 </span>Buka Pusat Bantuan & SOP Admin</span>
              <span aria-hidden="true">→</span>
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
        <span style={{ color: 'var(--theme-elevation-800)', fontWeight: 500 }}>{label}</span>
        <span style={{ fontWeight: 700, color: 'var(--theme-text)' }}>{percent}%</span>
      </div>
      <div
        style={{
          width: '100%',
          height: '7px',
          backgroundColor: 'var(--theme-elevation-150)',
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

