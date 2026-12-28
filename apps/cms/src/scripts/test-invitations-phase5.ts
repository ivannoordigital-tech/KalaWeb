/**
 * Test Suite Fase 5 - Undangan Digital Kala
 * (purge otomatis, endpoint cron, counter batch, backup/log, sistemd).
 *
 * Semua bagian utama berjalan TANPA database:
 * - purgeExpired: seleksi draft 30 hari / published purge_at, orphan media,
 *   audit >90 hari, dry-run, lock busy/acquired, error lanjut, idempoten,
 *   tombstone, hapus file media (temp dir), audit tanpa PII.
 * - Endpoint internal purge & health (auth secret kosong/salah/benar, dry_run,
 *   method lain 405, no-store).
 * - Endpoint counter (validasi ketat, batch increment fallback & SQL atomik,
 *   ignored untuk draft/expired, auth proxy key).
 * - Notifikasi Telegram opsional (skip tanpa env, tidak gagal).
 * - Pemeriksaan statis script/systemd/logrotate/backup.
 *
 * Integrasi DB nyata di-skip jujur bila PostgreSQL lokal tidak aktif.
 * Jalankan: npm run test:invitations:phase5 --workspace=cms-kala
 */
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {
  INVITATION_AUDIT_RETENTION_DAYS,
  buildDraftPurgeWhere,
  buildPublishedPurgeWhere,
  purgeExpired,
  purgeInvitation,
  type PurgeLock,
} from '../lib/invitations/purge'
import { buildPurgeNotificationText, notifyInvitationPurge } from '../lib/invitations/monitor'
import { invitationsCronEndpoints } from '../endpoints/invitationsCron'
import {
  COUNTER_MAX_BATCH,
  invitationsCounterEndpoints,
  validateCounterSubmission,
} from '../endpoints/invitationsCounter'
import { generateEditToken, hashEditToken } from '../lib/invitations/token'

// ---------------------------------------------------------------------------
// Lingkungan test (nilai khusus test; bukan secret produksi)
// ---------------------------------------------------------------------------
const TEST_CRON_SECRET = 'test-cron-secret-undangan-phase5-minimal-32-karakter-2026'
const TEST_PROXY_KEY = 'test-proxy-key-undangan-phase5-minimal-32-karakter-2026'
const TEST_PEPPER = 'test-pepper-undangan-phase5-minimal-32-karakter-2026'

process.env.INVITATION_CRON_SECRET = TEST_CRON_SECRET
process.env.INVITATION_INTERNAL_SECRET = TEST_PROXY_KEY
process.env.INVITATION_TOKEN_PEPPER = TEST_PEPPER
process.env.INVITATION_PUBLIC_BASE_URL = 'https://kala.test'
delete process.env.CLOUDFLARE_API_TOKEN
delete process.env.CLOUDFLARE_ZONE_ID
delete process.env.TELEGRAM_BOT_TOKEN
delete process.env.TELEGRAM_ADMIN_CHAT_ID
delete process.env.R2_BUCKET
delete process.env.R2_ENDPOINT
delete process.env.R2_ACCESS_KEY_ID
delete process.env.R2_SECRET_ACCESS_KEY

let passed = 0
let failed = 0
let skipped = 0

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`LULUS: ${description}`)
    passed += 1
  } else {
    console.error(`GAGAL: ${description}${detail ? ` - ${detail}` : ''}`)
    failed += 1
  }
}

const NOW = new Date('2026-12-28T05:00:00.000Z')
const DAY_MS = 24 * 60 * 60 * 1000

function isoDaysAgo(days: number): string {
  return new Date(NOW.getTime() - days * DAY_MS).toISOString()
}
function isoDaysAhead(days: number): string {
  return new Date(NOW.getTime() + days * DAY_MS).toISOString()
}

// ---------------------------------------------------------------------------
// Mock Payload
// ---------------------------------------------------------------------------
interface MockFailOnce {
  collection: string
  id: string | number
}

interface MockConfig {
  invitations?: any[]
  media?: any[]
  rsvps?: any[]
  tombstones?: any[]
  audits?: any[]
  failOnceDelete?: MockFailOnce[]
  cascadeRsvp?: boolean
  pool?: any
}

function toTime(value: any): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const t = Date.parse(value)
    return Number.isNaN(t) ? NaN : t
  }
  return NaN
}

function matchWhere(doc: any, where: any): boolean {
  if (!where || typeof where !== 'object') return true
  if (Array.isArray(where.and)) {
    if (!where.and.every((w: any) => matchWhere(doc, w))) return false
  }
  if (Array.isArray(where.or)) {
    if (!where.or.some((w: any) => matchWhere(doc, w))) return false
  }
  for (const [field, cond] of Object.entries(where)) {
    if (field === 'and' || field === 'or') continue
    const value = doc?.[field]
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      const c = cond as any
      if ('equals' in c) {
        if (String(value) !== String(c.equals)) return false
      }
      if ('not_equals' in c) {
        if (String(value) === String(c.not_equals)) return false
      }
      if ('in' in c) {
        const list = Array.isArray(c.in) ? c.in : []
        if (!list.some((x: any) => String(x) === String(value))) return false
      }
      if ('exists' in c) {
        const exists = value !== null && value !== undefined && value !== ''
        if (exists !== Boolean(c.exists)) return false
      }
      if ('less_than' in c) {
        if (value === null || value === undefined) return false
        const a = toTime(value)
        const b = toTime(c.less_than)
        if (Number.isNaN(a) || Number.isNaN(b) || !(a < b)) return false
      }
      if ('less_than_equal' in c) {
        if (value === null || value === undefined) return false
        const a = toTime(value)
        const b = toTime(c.less_than_equal)
        if (Number.isNaN(a) || Number.isNaN(b) || !(a <= b)) return false
      }
    } else if (String(value) !== String(cond)) {
      return false
    }
  }
  return true
}

function createMockPayload(config: MockConfig = {}) {
  const calls: Array<{ op: string; args: any }> = []
  const stores: Record<string, any[]> = {
    invitations: [...(config.invitations || [])],
    media: [...(config.media || [])],
    'invitation-rsvps': [...(config.rsvps || [])],
    'invitation-tombstones': [...(config.tombstones || [])],
    'invitation-audit-logs': [...(config.audits || [])],
  }
  const failOnce = new Set(
    (config.failOnceDelete || []).map((f) => `${f.collection}:${String(f.id)}`)
  )
  const cascadeRsvp = config.cascadeRsvp !== false
  let nextId = 1000

  const payload: any = {
    calls,
    stores,
    db: config.pool ? { pool: config.pool } : undefined,
    deleteCalls: () => calls.filter((c) => c.op === 'delete'),
    updateCalls: () => calls.filter((c) => c.op === 'update'),

    async find(args: any) {
      calls.push({ op: 'find', args })
      let docs = (stores[args.collection] || []).filter((d) =>
        matchWhere(d, args.where)
      )
      if (args.sort === '-createdAt') {
        docs = [...docs].sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        )
      } else if (args.sort === 'id') {
        docs = [...docs].sort((a, b) => Number(a.id) - Number(b.id))
      }
      const totalDocs = docs.length
      const limit = args.limit !== undefined && args.limit !== null ? Number(args.limit) : totalDocs
      const page = Number(args.page || 1)
      const start = (Math.max(page, 1) - 1) * limit
      const paged = limit > 0 ? docs.slice(start, start + limit) : docs
      return {
        docs: paged,
        totalDocs,
        totalPages: limit > 0 ? Math.max(1, Math.ceil(totalDocs / limit)) : 1,
        page,
      }
    },

    async count(args: any) {
      calls.push({ op: 'count', args })
      const matched = (stores[args.collection] || []).filter((d) =>
        matchWhere(d, args.where)
      )
      return { totalDocs: matched.length }
    },

    async findByID(args: any) {
      calls.push({ op: 'findByID', args })
      const found = (stores[args.collection] || []).find(
        (d) => String(d.id) === String(args.id)
      )
      if (!found) {
        const err: any = new Error('Dokumen tidak ditemukan')
        err.status = 404
        throw err
      }
      return found
    },

    async create(args: any) {
      calls.push({ op: 'create', args })
      const nowIso = new Date().toISOString()
      const doc = {
        id: nextId++,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...args.data,
      }
      stores[args.collection] = [...(stores[args.collection] || []), doc]
      return doc
    },

    async update(args: any) {
      calls.push({ op: 'update', args })
      const store = stores[args.collection] || []
      const idx = store.findIndex((d) => String(d.id) === String(args.id))
      if (idx < 0) {
        const err: any = new Error('Dokumen tidak ditemukan')
        err.status = 404
        throw err
      }
      store[idx] = {
        ...store[idx],
        ...args.data,
        updatedAt: new Date().toISOString(),
      }
      return store[idx]
    },

    async delete(args: any) {
      calls.push({ op: 'delete', args })
      const key = `${args.collection}:${String(args.id)}`
      if (failOnce.has(key)) {
        failOnce.delete(key)
        const err: any = new Error('Simulasi gagal hapus')
        err.status = 500
        throw err
      }
      const store = stores[args.collection] || []
      const idx = store.findIndex((d) => String(d.id) === String(args.id))
      if (idx < 0) {
        const err: any = new Error('Dokumen tidak ditemukan')
        err.status = 404
        throw err
      }
      const [removed] = store.splice(idx, 1)
      if (args.collection === 'invitations' && cascadeRsvp) {
        stores['invitation-rsvps'] = (stores['invitation-rsvps'] || []).filter(
          (r) => String(r.invitation) !== String(args.id)
        )
      }
      return removed
    },
  }
  return payload
}

function makeHeaders(obj: Record<string, string>) {
  const map = new Map(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]))
  return {
    get(name: string) {
      return map.get(name.toLowerCase()) ?? null
    },
  }
}

function makeReq(opts: {
  path: string
  method?: string
  headers?: Record<string, string>
  body?: any
  payload?: any
}): any {
  return {
    url: `http://localhost/api${opts.path}`,
    method: (opts.method || 'POST').toUpperCase(),
    headers: makeHeaders(opts.headers || {}),
    payload: opts.payload,
    routeParams: {},
    context: {},
    json: async () => opts.body ?? {},
  }
}

function findEndpoint(list: any[], method: string, pathName: string): any {
  const ep = list.find(
    (e) => String(e.method).toLowerCase() === method.toLowerCase() && e.path === pathName
  )
  if (!ep) throw new Error(`Endpoint tidak ditemukan: ${method} ${pathName}`)
  return ep
}

const postPurge = findEndpoint(invitationsCronEndpoints as any[], 'post', '/invitations/internal/purge')
const getPurge = findEndpoint(invitationsCronEndpoints as any[], 'get', '/invitations/internal/purge')
const getHealth = findEndpoint(invitationsCronEndpoints as any[], 'get', '/invitations/internal/health')
const postCounter = findEndpoint(invitationsCounterEndpoints as any[], 'post', '/invitations/public/counter')

// ---------------------------------------------------------------------------
// Fixture standar
// ---------------------------------------------------------------------------
const PUBLISHED_DUE = {
  id: 1,
  customerSlug: 'bunda-ani',
  status: 'published',
  eventDate: '2026-10-01',
  publishedAt: isoDaysAgo(88),
  purgeAt: isoDaysAgo(1),
  draftExpiresAt: null,
  viewCount: 42,
  ctaClickCount: 7,
  updatedAt: isoDaysAgo(30),
}
const DRAFT_OLD = {
  id: 2,
  customerSlug: 'draft-lama',
  status: 'draft',
  publishedAt: null,
  purgeAt: null,
  draftExpiresAt: isoDaysAgo(2),
  updatedAt: isoDaysAgo(40),
}
const DRAFT_RECENT = {
  id: 3,
  customerSlug: 'draft-baru',
  status: 'draft',
  publishedAt: null,
  purgeAt: null,
  draftExpiresAt: isoDaysAhead(29),
  updatedAt: isoDaysAgo(1),
}
const PUBLISHED_FUTURE = {
  id: 4,
  customerSlug: 'bunda-budi',
  status: 'published',
  eventDate: '2026-12-20',
  publishedAt: isoDaysAgo(5),
  purgeAt: isoDaysAhead(40),
  draftExpiresAt: null,
  updatedAt: isoDaysAgo(2),
}

function buildFixture(extra: Partial<MockConfig> = {}): MockConfig {
  return {
    invitations: [
      { ...PUBLISHED_DUE },
      { ...DRAFT_OLD },
      { ...DRAFT_RECENT },
      { ...PUBLISHED_FUTURE },
    ],
    media: [
      {
        id: 201,
        filename: 'pub-orig.webp',
        invitation: 1,
        sizes: { thumbnail: { filename: 'pub-thumb.webp' }, hero: { filename: 'pub-hero.webp' } },
      },
      {
        id: 202,
        filename: 'draft-orig.webp',
        invitation: 2,
        sizes: { thumbnail: { filename: 'draft-thumb.webp' }, hero: { filename: 'draft-hero.webp' } },
      },
      { id: 203, filename: 'orphan-orig.webp', invitation: 999 },
      { id: 204, filename: 'orphan-thumb.webp', invitation: { id: 998 } },
      { id: 205, filename: 'tak-terkait.webp', invitation: null },
    ],
    rsvps: [
      { id: 301, invitation: 1, guestName: 'Tamu Rahasia', attendance: 'hadir' },
      { id: 302, invitation: 4, guestName: 'Tamu Lain', attendance: 'hadir' },
    ],
    tombstones: [],
    audits: [
      { id: 401, invitationId: '1', action: 'create', createdAt: isoDaysAgo(100) },
      { id: 402, invitationId: '4', action: 'create', createdAt: isoDaysAgo(10) },
    ],
    ...extra,
  }
}

async function run() {
  console.log('========================================================================')
  console.log('TEST FASE 5 - UNDANGAN DIGITAL KALA (PURGE, CRON, COUNTER, OPS)')
  console.log('========================================================================\n')

  // Siapkan folder media sementara agar penghapusan file nyata bisa divertifikasi.
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kala-inv-media-phase5-'))
  const prevMediaDir = process.env.INVITATION_MEDIA_DIR
  process.env.INVITATION_MEDIA_DIR = mediaDir
  const mediaFiles = [
    'pub-orig.webp',
    'pub-thumb.webp',
    'pub-hero.webp',
    'draft-orig.webp',
    'draft-thumb.webp',
    'draft-hero.webp',
    'orphan-orig.webp',
    'orphan-thumb.webp',
    'tak-terkait.webp',
  ]
  for (const name of mediaFiles) fs.writeFileSync(path.join(mediaDir, name), 'x')

  try {
    // -----------------------------------------------------------------------
    // A. Builder where
    // -----------------------------------------------------------------------
    console.log('--- A. Builder where purge ---')
    {
      const draftWhere: any = buildDraftPurgeWhere(NOW)
      assert(
        'where draft memuat status draft + or(draftExpiresAt/updatedAt)',
        draftWhere.and?.[0]?.status?.equals === 'draft' &&
          Array.isArray(draftWhere.and?.[1]?.or) &&
          draftWhere.and[1].or.length === 2
      )
      const pubWhere: any = buildPublishedPurgeWhere(NOW)
      assert(
        'where published memuat status published + purgeAt <= now',
        pubWhere.and?.[0]?.status?.equals === 'published' &&
          pubWhere.and?.[1]?.purgeAt?.less_than_equal === NOW.toISOString()
      )
      assert('retensi audit = 90 hari', INVITATION_AUDIT_RETENTION_DAYS === 90)
    }

    // -----------------------------------------------------------------------
    // B. purgeExpired dry-run
    // -----------------------------------------------------------------------
    console.log('\n--- B. purgeExpired dry-run ---')
    {
      const payload = createMockPayload(buildFixture())
      const summary = await purgeExpired({ payload, now: NOW, dryRun: true, lock: null })
      assert('dryRun flag true', summary.dryRun === true && summary.busy === false)
      assert('dry-run menghitung draftDue=1', summary.draftDue === 1, String(summary.draftDue))
      assert('dry-run menghitung publishedDue=1', summary.publishedDue === 1, String(summary.publishedDue))
      assert('dry-run menghitung orphanMediaDue=2', summary.orphanMediaDue === 2, String(summary.orphanMediaDue))
      assert('dry-run menghitung auditDue=1', summary.auditDue === 1, String(summary.auditDue))
      assert('dry-run tidak menghapus apa pun', payload.deleteCalls().length === 0)
      assert('dry-run tidak mengubah jumlah data', payload.stores.invitations.length === 4 && payload.stores.media.length === 5 && payload.stores['invitation-audit-logs'].length === 2)
      assert('dry-run tidak membuat tombstone/audit', payload.stores['invitation-tombstones'].length === 0 && payload.calls.filter((c: any) => c.op === 'create').length === 0)
      assert('file media tetap ada saat dry-run', fs.existsSync(path.join(mediaDir, 'pub-orig.webp')) && fs.existsSync(path.join(mediaDir, 'orphan-orig.webp')))
    }

    // -----------------------------------------------------------------------
    // C. purgeExpired nyata
    // -----------------------------------------------------------------------
    console.log('\n--- C. purgeExpired nyata ---')
    {
      const payload = createMockPayload(buildFixture())
      const summary = await purgeExpired({ payload, now: NOW, dryRun: false, lock: null })
      assert('draftDue=1, draftsPurged=1', summary.draftDue === 1 && summary.draftsPurged === 1)
      assert('publishedDue=1, publishedPurged=1', summary.publishedDue === 1 && summary.publishedPurged === 1)
      assert('orphanMediaDue=2, orphanMediaDeleted=2', summary.orphanMediaDue === 2 && summary.orphanMediaDeleted === 2)
      assert('auditDue=1, auditDeleted=1', summary.auditDue === 1 && summary.auditDeleted === 1)
      assert('tanpa failure', summary.failures.length === 0, JSON.stringify(summary.failures))

      const remainingIds = payload.stores.invitations.map((d: any) => d.id).sort()
      assert(
        'undangan due terhapus; yang belum due tetap ada',
        JSON.stringify(remainingIds) === JSON.stringify([3, 4]),
        JSON.stringify(remainingIds)
      )
      assert(
        'tombstone hanya untuk published (bunda-ani, expired), draft tanpa tombstone',
        payload.stores['invitation-tombstones'].length === 1 &&
          payload.stores['invitation-tombstones'][0].customerSlug === 'bunda-ani' &&
          payload.stores['invitation-tombstones'][0].reason === 'expired'
      )
      assert('RSVP undangan published ikut terhapus (cascade)', payload.stores['invitation-rsvps'].length === 1 && payload.stores['invitation-rsvps'][0].invitation === 4)
      assert('media terkait undangan due + orphan terhapus; media tak terkait tetap', payload.stores.media.length === 1 && payload.stores.media[0].id === 205)
      assert(
        'file semua varian media terhapus dari disk',
        !fs.existsSync(path.join(mediaDir, 'pub-orig.webp')) &&
          !fs.existsSync(path.join(mediaDir, 'pub-thumb.webp')) &&
          !fs.existsSync(path.join(mediaDir, 'pub-hero.webp')) &&
          !fs.existsSync(path.join(mediaDir, 'draft-orig.webp')) &&
          !fs.existsSync(path.join(mediaDir, 'orphan-orig.webp')) &&
          !fs.existsSync(path.join(mediaDir, 'orphan-thumb.webp')) &&
          fs.existsSync(path.join(mediaDir, 'tak-terkait.webp'))
      )
      assert(
        'counter (viewCount/ctaClickCount) ikut hilang bersama baris undangan',
        !payload.stores.invitations.some((d: any) => d.id === 1)
      )
      const audits = payload.stores['invitation-audit-logs']
      assert(
        'audit lama >90 hari terhapus, audit baru tetap (+2 audit purge)',
        audits.length === 3 && !audits.some((a: any) => a.id === 401) && audits.some((a: any) => a.id === 402)
      )
      const purgeAudits = audits.filter((a: any) => a.action === 'purge')
      assert(
        'audit purge cron tercatat dengan source cron_purge & tombstone_created',
        purgeAudits.length === 2 &&
          purgeAudits.every((a: any) => a.meta?.source === 'cron_purge') &&
          purgeAudits.some((a: any) => a.invitationSlug === 'bunda-ani' && a.meta?.tombstone_created === true) &&
          purgeAudits.some((a: any) => a.invitationSlug === 'draft-lama' && a.meta?.tombstone_created === false)
      )
      const serializedAudit = JSON.stringify(audits)
      assert(
        'audit purge tanpa nama tamu/isi RSVP/token',
        !serializedAudit.includes('Tamu Rahasia') &&
          !serializedAudit.toLowerCase().includes('token') &&
          !serializedAudit.includes('guest_name')
      )
      assert(
        'actor audit sistem',
        purgeAudits.every((a: any) => a.actorType === 'system')
      )

      // Idempoten: run kedua tidak menghapus apa-apa lagi.
      const summary2 = await purgeExpired({ payload, now: NOW, dryRun: false, lock: null })
      assert(
        'run kedua idempoten (semua due=0, tanpa failure)',
        summary2.draftDue === 0 &&
          summary2.publishedDue === 0 &&
          summary2.orphanMediaDue === 0 &&
          summary2.auditDue === 0 &&
          summary2.failures.length === 0
      )
      assert('tombstone tidak duplikat setelah run kedua', payload.stores['invitation-tombstones'].length === 1)
    }

    // -----------------------------------------------------------------------
    // C2. purgeInvitation: media dari `invitation.photos` + query invitation (H-1)
    // -----------------------------------------------------------------------
    console.log('\n--- C2. purgeInvitation media dari photos (gabungan + dedup) ---')
    {
      const mediaDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kala-inv-media-photos-'))
      const prevDir = process.env.INVITATION_MEDIA_DIR
      process.env.INVITATION_MEDIA_DIR = mediaDir2
      for (const name of [
        'linked-orig.webp',
        'linked-thumb.webp',
        'linked-hero.webp',
        'photo-only-orig.webp',
        'photo-only-thumb.webp',
        'photo-only-hero.webp',
      ]) {
        fs.writeFileSync(path.join(mediaDir2, name), 'x')
      }
      try {
        const payload = createMockPayload({
          invitations: [
            {
              id: 70,
              customerSlug: 'bunda-photos',
              status: 'draft',
              photos: [601, { id: 602 }],
              updatedAt: isoDaysAgo(40),
              draftExpiresAt: isoDaysAgo(1),
            },
          ],
          media: [
            {
              id: 601,
              filename: 'photo-only-orig.webp',
              invitation: null,
              sizes: {
                thumbnail: { filename: 'photo-only-thumb.webp' },
                hero: { filename: 'photo-only-hero.webp' },
              },
            },
            {
              id: 602,
              filename: 'linked-orig.webp',
              invitation: 70,
              sizes: {
                thumbnail: { filename: 'linked-thumb.webp' },
                hero: { filename: 'linked-hero.webp' },
              },
            },
            // Media terhubung ke undangan lain yang kebetulan ada di photos (legacy):
            // tidak boleh ikut terhapus.
            { id: 603, filename: 'foreign-orig.webp', invitation: 999 },
          ],
        })
        const invitation = payload.stores.invitations[0]
        invitation.photos = [601, { id: 602 }, 603]
        const res = await purgeInvitation({
          payload,
          invitation,
          reason: 'expired',
          action: 'purge',
          auditSource: 'cron_purge',
          env: { INVITATION_MEDIA_DIR: mediaDir2 },
        })
        const mediaDeletes = payload
          .deleteCalls()
          .filter((c: any) => c.args.collection === 'media')
          .map((c: any) => String(c.args.id))
        assert('purgeInvitation menghapus media dari photos tanpa invitation + query invitation', res.mediaDeleted === 2 && mediaDeletes.sort().join(',') === '601,602')
        assert('media yang sama tidak dihapus dua kali', mediaDeletes.length === new Set(mediaDeletes).size)
        assert('media milik undangan lain di photos tidak ikut dihapus', !mediaDeletes.includes('603') && payload.stores.media.some((m: any) => m.id === 603))
        assert(
          'file varian media dari photos ikut terhapus',
          !fs.existsSync(path.join(mediaDir2, 'photo-only-orig.webp')) &&
            !fs.existsSync(path.join(mediaDir2, 'photo-only-thumb.webp')) &&
            !fs.existsSync(path.join(mediaDir2, 'photo-only-hero.webp')) &&
            !fs.existsSync(path.join(mediaDir2, 'linked-orig.webp')) &&
            !fs.existsSync(path.join(mediaDir2, 'linked-thumb.webp')) &&
            !fs.existsSync(path.join(mediaDir2, 'linked-hero.webp'))
        )
      } finally {
        if (prevDir === undefined) delete process.env.INVITATION_MEDIA_DIR
        else process.env.INVITATION_MEDIA_DIR = prevDir
        try {
          fs.rmSync(mediaDir2, { recursive: true, force: true })
        } catch {}
      }
    }

    // -----------------------------------------------------------------------
    // D. Lock
    // -----------------------------------------------------------------------
    console.log('\n--- D. Advisory lock ---')
    {
      const busyPayload = createMockPayload(buildFixture())
      let released = 0
      const busyLock: PurgeLock = {
        async acquire() {
          return false
        },
        async release() {
          released += 1
        },
      }
      const busy = await purgeExpired({ payload: busyPayload, now: NOW, dryRun: false, lock: busyLock })
      assert('lock busy -> busy=true tanpa proses', busy.busy === true && busy.draftDue === 0 && busy.publishedDue === 0)
      assert('lock busy tidak menghapus/mengubah data', busyPayload.deleteCalls().length === 0 && busyPayload.stores.invitations.length === 4)
      assert('lock busy tidak memanggil release', released === 0)

      const okPayload = createMockPayload(buildFixture())
      let acquired = 0
      let releasedOk = 0
      const okLock: PurgeLock = {
        async acquire() {
          acquired += 1
          return true
        },
        async release() {
          releasedOk += 1
        },
      }
      const res = await purgeExpired({ payload: okPayload, now: NOW, dryRun: true, lock: okLock })
      assert('lock acquired -> locked=true & release dipanggil', acquired === 1 && releasedOk === 1 && res.locked === true)
    }

    // -----------------------------------------------------------------------
    // E. Error per item lanjut & retry
    // -----------------------------------------------------------------------
    console.log('\n--- E. Error per item lanjut & retry ---')
    {
      const payload = createMockPayload(
        buildFixture({ failOnceDelete: [{ collection: 'invitations', id: 2 }] })
      )
      const summary = await purgeExpired({ payload, now: NOW, dryRun: false, lock: null })
      assert('satu item gagal tidak menghentikan item lain', summary.draftsPurged === 0 && summary.publishedPurged === 1)
      assert(
        'failure draft id=2 tercatat',
        summary.failures.length === 1 && summary.failures[0].type === 'draft' && summary.failures[0].id === 2
      )
      assert('item gagal masih ada untuk retry hari berikutnya', payload.stores.invitations.some((d: any) => d.id === 2))
      const retry = await purgeExpired({ payload, now: NOW, dryRun: false, lock: null })
      assert('retry berhasil menghapus draft tersisa', retry.draftsPurged === 1 && retry.failures.length === 0)
    }

    // -----------------------------------------------------------------------
    // F. Idempotensi purgeInvitation (hilang + tombstone sudah ada)
    // -----------------------------------------------------------------------
    console.log('\n--- F. Idempotensi purgeInvitation ---')
    {
      const payload = createMockPayload({
        tombstones: [{ id: 1, customerSlug: 'sudah-hapus', reason: 'expired' }],
      })
      const res = await purgeInvitation({
        payload,
        invitation: { id: 777, customerSlug: 'sudah-hapus', status: 'published', publishedAt: isoDaysAgo(70) },
        reason: 'expired',
        action: 'purge',
        auditSource: 'cron_purge',
      })
      assert('invitation hilang + tombstone ada -> sukses idempoten', res.alreadyDeleted === true && res.tombstoneCreated === false)
      assert('tidak membuat tombstone/audit duplikat', payload.stores['invitation-tombstones'].length === 1 && payload.calls.filter((c: any) => c.op === 'create').length === 0)

      const payload2 = createMockPayload()
      const res2 = await purgeInvitation({
        payload: payload2,
        invitation: { id: 778, customerSlug: 'baru-hilang', status: 'published', publishedAt: isoDaysAgo(70) },
        reason: 'expired',
        action: 'purge',
        auditSource: 'cron_purge',
      })
      assert('invitation hilang tanpa tombstone -> tombstone dibuat', res2.alreadyDeleted === true && res2.tombstoneCreated === true && payload2.stores['invitation-tombstones'].length === 1)
    }

    // -----------------------------------------------------------------------
    // G. Endpoint internal purge & health
    // -----------------------------------------------------------------------
    console.log('\n--- G. Endpoint internal purge & health ---')
    {
      const headersOk = { authorization: `Bearer ${TEST_CRON_SECRET}` }

      const emptyEnv = process.env.INVITATION_CRON_SECRET
      delete process.env.INVITATION_CRON_SECRET
      const res503 = await postPurge.handler(
        makeReq({ path: '/invitations/internal/purge', headers: headersOk, payload: createMockPayload(buildFixture()) })
      )
      assert('secret env kosong -> 503 (tidak buka akses)', res503.status === 503)
      process.env.INVITATION_CRON_SECRET = emptyEnv

      const resNoAuth = await postPurge.handler(
        makeReq({ path: '/invitations/internal/purge', payload: createMockPayload(buildFixture()) })
      )
      assert('tanpa Authorization -> 401', resNoAuth.status === 401)

      const resWrong = await postPurge.handler(
        makeReq({
          path: '/invitations/internal/purge',
          headers: { authorization: 'Bearer salah-sekali-1234567890-1234567890-1234567890' },
          payload: createMockPayload(buildFixture()),
        })
      )
      assert('secret salah -> 401 generik', resWrong.status === 401)
      const wrongJson = await resWrong.json()
      assert('401 tidak membocorkan secret', !JSON.stringify(wrongJson).includes(TEST_CRON_SECRET))

      const dryPayload = createMockPayload(buildFixture())
      const resDry = await postPurge.handler(
        makeReq({ path: '/invitations/internal/purge?dry_run=1', headers: headersOk, payload: dryPayload })
      )
      const dryJson = await resDry.json()
      assert('dry_run=1 -> 200 dryRun true', resDry.status === 200 && dryJson.dryRun === true && dryJson.status === 'ok')
      assert('dry_run tidak menghapus data', dryPayload.deleteCalls().length === 0 && dryJson.publishedPurged === 0)
      assert('respons purge Cache-Control no-store', resDry.headers.get('cache-control') === 'no-store')
      assert('respons purge noindex & no-referrer', resDry.headers.get('x-robots-tag') === 'noindex, nofollow' && resDry.headers.get('referrer-policy') === 'no-referrer')

      const realPayload = createMockPayload(buildFixture())
      const resReal = await postPurge.handler(
        makeReq({ path: '/invitations/internal/purge', headers: headersOk, payload: realPayload })
      )
      const realJson = await resReal.json()
      assert('purge nyata -> 200, publishedPurged=1', resReal.status === 200 && realJson.publishedPurged === 1 && realJson.draftsPurged === 1)

      // H-3: kegagalan parsial -> HTTP non-200 (500) dengan JSON ringkasan yang sama.
      const failPayload = createMockPayload(
        buildFixture({ failOnceDelete: [{ collection: 'invitations', id: 2 }] })
      )
      const resFail = await postPurge.handler(
        makeReq({ path: '/invitations/internal/purge', headers: headersOk, payload: failPayload })
      )
      const failJson = await resFail.json()
      assert(
        'purge gagal sebagian -> HTTP 500 + status error + failures di JSON',
        resFail.status === 500 &&
          failJson.status === 'error' &&
          Array.isArray(failJson.failures) &&
          failJson.failures.length === 1 &&
          failJson.publishedPurged === 1
      )
      assert('respons gagal parsial tetap no-store', resFail.headers.get('cache-control') === 'no-store')

      // Dry-run dengan kegagalan hitung tetap 200 (dry-run tidak gagal).
      const dryFailPayload = createMockPayload({
        invitations: buildFixture().invitations,
        media: buildFixture().media,
        rsvps: buildFixture().rsvps,
        tombstones: buildFixture().tombstones,
        audits: buildFixture().audits,
        failOnceDelete: [{ collection: 'invitations', id: 2 }],
      })
      const resDryFail = await postPurge.handler(
        makeReq({ path: '/invitations/internal/purge?dry_run=1', headers: headersOk, payload: dryFailPayload })
      )
      assert('dry_run tetap 200', resDryFail.status === 200 && (await resDryFail.json()).dryRun === true)

      const res405 = await getPurge.handler(makeReq({ path: '/invitations/internal/purge', method: 'GET', headers: headersOk }))
      assert('method selain POST -> 405 + Allow POST', res405.status === 405 && res405.headers.get('allow') === 'POST')

      const healthNoAuth = await getHealth.handler(
        makeReq({ path: '/invitations/internal/health', method: 'GET' })
      )
      assert('health tanpa secret -> 401', healthNoAuth.status === 401)
      const healthOk = await getHealth.handler(
        makeReq({ path: '/invitations/internal/health', method: 'GET', headers: headersOk })
      )
      const healthJson = await healthOk.json()
      assert('health secret benar -> 200 status ok', healthOk.status === 200 && healthJson.status === 'ok' && healthJson.service === 'invitations-purge')
      assert('health melaporkan mediaStorage local tanpa env R2', healthJson.mediaStorage === 'local')

      const savedR2 = {
        R2_BUCKET: process.env.R2_BUCKET,
        R2_ENDPOINT: process.env.R2_ENDPOINT,
        R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
        R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
      }
      process.env.R2_BUCKET = 'bucket-test'
      process.env.R2_ENDPOINT = 'https://r2.test.invalid'
      process.env.R2_ACCESS_KEY_ID = 'test-key'
      process.env.R2_SECRET_ACCESS_KEY = 'test-secret-value'
      try {
        const healthR2 = await getHealth.handler(
          makeReq({ path: '/invitations/internal/health', method: 'GET', headers: headersOk })
        )
        const healthR2Json = await healthR2.json()
        assert(
          'health melaporkan mediaStorage r2 bila env R2 lengkap (tanpa bocorkan secret)',
          healthR2.status === 200 &&
            healthR2Json.mediaStorage === 'r2' &&
            !JSON.stringify(healthR2Json).includes('test-secret-value') &&
            !JSON.stringify(healthR2Json).includes('test-key')
        )
      } finally {
        for (const [key, value] of Object.entries(savedR2)) {
          if (value === undefined) delete (process.env as any)[key]
          else (process.env as any)[key] = value
        }
      }
    }

    // -----------------------------------------------------------------------
    // H. Counter endpoint CMS
    // -----------------------------------------------------------------------
    console.log('\n--- H. Endpoint counter CMS ---')
    {
      const valid = validateCounterSubmission({ slug: 'bunda-ani', views: 3, clicks: 2 })
      assert('counter valid diterima', valid.ok === true && valid.data.views === 3 && valid.data.clicks === 2)
      const onlyViews = validateCounterSubmission({ slug: 'bunda-ani', views: 5 })
      assert('hanya views (>0) diterima, clicks=0', onlyViews.ok === true && onlyViews.data.views === 5 && onlyViews.data.clicks === 0)
      const onlyClicks = validateCounterSubmission({ slug: 'bunda-ani', clicks: 1 })
      assert('hanya clicks (>0) diterima, views=0', onlyClicks.ok === true && onlyClicks.data.clicks === 1)

      const invalidCases: Array<[string, any]> = [
        ['bukan objek', 'x'],
        ['array', []],
        ['slug hilang', { views: 1 }],
        ['slug invalid', { slug: 'Bunda Ani!', views: 1 }],
        ['slug reserved', { slug: 'edit', views: 1 }],
        ['field asing', { slug: 'bunda-ani', views: 1, ip: '1.2.3.4' }],
        ['negatif', { slug: 'bunda-ani', views: -1 }],
        ['float', { slug: 'bunda-ani', views: 1.5 }],
        ['NaN', { slug: 'bunda-ani', views: Number.NaN }],
        ['string angka', { slug: 'bunda-ani', views: '5' }],
        ['null', { slug: 'bunda-ani', views: null }],
        ['melebihi batas', { slug: 'bunda-ani', views: COUNTER_MAX_BATCH + 1 }],
        ['keduanya 0', { slug: 'bunda-ani', views: 0, clicks: 0 }],
        ['tanpa angka', { slug: 'bunda-ani' }],
      ]
      for (const [label, body] of invalidCases) {
        const res = validateCounterSubmission(body)
        assert(`counter invalid ditolak: ${label}`, res.ok === false)
      }

      const proxyHeaders = { 'x-kala-proxy-key': TEST_PROXY_KEY }
      const makeInvitation = (overrides: Record<string, unknown> = {}) => ({
        id: 50,
        customerSlug: 'bunda-ani',
        status: 'published',
        purgeAt: isoDaysAhead(20),
        viewCount: 2,
        ctaClickCount: 1,
        ...overrides,
      })

      // Fallback payload.update (tanpa pool)
      const p1 = createMockPayload({ invitations: [makeInvitation()] })
      const r1 = await postCounter.handler(
        makeReq({
          path: '/invitations/public/counter',
          headers: proxyHeaders,
          body: { slug: 'bunda-ani', views: 3, clicks: 2 },
          payload: p1,
        })
      )
      const j1 = await r1.json()
      assert('counter published -> 200 ok', r1.status === 200 && j1.status === 'ok')
      const updated = p1.stores.invitations[0]
      assert('counter batch menambah viewCount & ctaClickCount', updated.viewCount === 5 && updated.ctaClickCount === 3)
      assert('update counter tidak membuat audit log (skipInvitationAudit)', p1.calls.find((c: any) => c.op === 'update')?.args?.context?.skipInvitationAudit === true)
      assert('respons counter no-store', r1.headers.get('cache-control') === 'no-store')

      const pDraft = createMockPayload({ invitations: [makeInvitation({ status: 'draft' })] })
      const rDraft = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', headers: proxyHeaders, body: { slug: 'bunda-ani', views: 3 }, payload: pDraft })
      )
      const jDraft = await rDraft.json()
      assert('counter draft -> 200 ignored tanpa update', rDraft.status === 200 && jDraft.status === 'ignored' && pDraft.updateCalls().length === 0)

      const pExpired = createMockPayload({ invitations: [makeInvitation({ purgeAt: isoDaysAgo(1) })] })
      const rExpired = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', headers: proxyHeaders, body: { slug: 'bunda-ani', views: 3 }, payload: pExpired })
      )
      assert('counter undangan lewat purge_at -> ignored', (await rExpired.json()).status === 'ignored' && pExpired.updateCalls().length === 0)

      const pMissing = createMockPayload({ invitations: [] })
      const rMissing = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', headers: proxyHeaders, body: { slug: 'bunda-ani', views: 3 }, payload: pMissing })
      )
      assert('counter slug tidak ada -> ignored', (await rMissing.json()).status === 'ignored')

      const rBad = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', headers: proxyHeaders, body: { slug: 'bunda-ani', views: -2 }, payload: createMockPayload({ invitations: [makeInvitation()] }) })
      )
      assert('counter body invalid -> 400', rBad.status === 400)

      const rNoAuth = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', body: { slug: 'bunda-ani', views: 1 }, payload: createMockPayload({ invitations: [makeInvitation()] }) })
      )
      assert('counter tanpa proxy key -> 401', rNoAuth.status === 401)

      // SQL atomik via pool
      const sqlCalls: Array<{ sql: string; params: any[] }> = []
      let updateCalls = 0
      const atomicPool = {
        async query(sql: string, params: any[]) {
          sqlCalls.push({ sql, params })
          return { rowCount: 1, rows: [] }
        },
      }
      const pAtomic = createMockPayload({ invitations: [makeInvitation()], pool: atomicPool })
      pAtomic.update = async () => {
        updateCalls += 1
        return {}
      }
      const rAtomic = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', headers: proxyHeaders, body: { slug: 'bunda-ani', views: 4, clicks: 1 }, payload: pAtomic })
      )
      assert('counter SQL atomik -> 200 ok', rAtomic.status === 200 && (await rAtomic.json()).status === 'ok')
      assert(
        'satu UPDATE atomik per batch (bukan per view)',
        sqlCalls.length === 1 &&
          /UPDATE\s+"invitations"/i.test(sqlCalls[0].sql) &&
          sqlCalls[0].sql.includes('view_count') &&
          sqlCalls[0].sql.includes('cta_click_count') &&
          JSON.stringify(sqlCalls[0].params) === JSON.stringify([4, 1, 50]) &&
          updateCalls === 0
      )

      const pAtomicZero = createMockPayload({
        invitations: [makeInvitation()],
        pool: { async query() { return { rowCount: 0, rows: [] } } },
      })
      const rAtomicZero = await postCounter.handler(
        makeReq({ path: '/invitations/public/counter', headers: proxyHeaders, body: { slug: 'bunda-ani', views: 4 }, payload: pAtomicZero })
      )
      assert('SQL rowCount 0 (expired bersamaan) -> ignored', (await rAtomicZero.json()).status === 'ignored')
    }

    // -----------------------------------------------------------------------
    // I. Monitoring Telegram opsional
    // -----------------------------------------------------------------------
    console.log('\n--- I. Monitoring/notifikasi opsional ---')
    {
      const summary: any = {
        dryRun: false,
        busy: false,
        locked: true,
        draftDue: 1,
        draftsPurged: 1,
        publishedDue: 2,
        publishedPurged: 1,
        orphanMediaDue: 0,
        orphanMediaDeleted: 0,
        auditDue: 3,
        auditDeleted: 3,
        failures: [{ type: 'published', id: 9, message: 'Simulasi' }],
      }
      const text = buildPurgeNotificationText(summary)
      assert('teks notifikasi berisi ringkasan jumlah', text.includes('Draft: 1/1') && text.includes('Published: 1/2') && text.includes('Gagal: 1'))
      assert('teks notifikasi tanpa token/PII', !text.includes(TEST_CRON_SECRET) && !text.includes(TEST_PEPPER))

      const skip = await notifyInvitationPurge(summary, {
        env: {},
        fetchImpl: (async () => { throw new Error('tidak boleh dipanggil') }) as any,
      })
      assert('tanpa env Telegram -> skip tanpa fetch', skip.skipped === true && skip.sent === false)

      let sentUrl = ''
      let sentBody: any = null
      const okNotify = await notifyInvitationPurge(summary, {
        env: { TELEGRAM_BOT_TOKEN: 'test-bot-token', TELEGRAM_ADMIN_CHAT_ID: '12345' },
        fetchImpl: (async (url: any, init: any) => {
          sentUrl = String(url)
          sentBody = JSON.parse(init.body)
          return new Response('{"ok":true}', { status: 200 })
        }) as any,
      })
      assert('env Telegram lengkap -> terkirim', okNotify.sent === true)
      assert('body Telegram hanya chat_id + teks ringkasan', sentBody?.chat_id === '12345' && typeof sentBody?.text === 'string' && sentUrl.includes('api.telegram.org'))

      const failNotify = await notifyInvitationPurge(summary, {
        env: { TELEGRAM_BOT_TOKEN: 'test-bot-token', TELEGRAM_ADMIN_CHAT_ID: '12345' },
        fetchImpl: (async () => { throw new Error('network') }) as any,
      })
      assert('gagal Telegram tidak throw (job tidak gagal)', failNotify.sent === false && failNotify.reason === 'network_error')
    }

    // -----------------------------------------------------------------------
    // J. Pemeriksaan statis script/systemd/backup/log
    // -----------------------------------------------------------------------
    console.log('\n--- J. Pemeriksaan statis ops (systemd, backup, log) ---')
    {
      const repoRoot = process.cwd().endsWith(`${path.sep}apps${path.sep}cms`)
        ? path.resolve(process.cwd(), '..', '..')
        : process.cwd()
      const readRepo = (rel: string) => fs.readFileSync(path.resolve(repoRoot, rel), 'utf8')
      const readMaybe = (rel: string) => {
        try {
          return fs.readFileSync(path.resolve(repoRoot, rel), 'utf8')
        } catch {
          return ''
        }
      }

      const service = readRepo('apps/cms/ops/systemd/kala-invitations-purge.service')
      assert('systemd service: Type=oneshot', service.includes('Type=oneshot'))
      assert('systemd service: EnvironmentFile terbatas', service.includes('EnvironmentFile=/etc/kala/invitations-purge.env'))
      assert('systemd service: memanggil script purge', service.includes('/opt/kalaweb/apps/cms/scripts/invitations-purge.sh'))
      assert('systemd service: log ke journald', service.includes('StandardOutput=journal') && service.includes('SyslogIdentifier=kala-invitations-purge'))
      const serviceActiveLines = service
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n')
      assert('systemd service: tanpa secret literal', !service.includes(TEST_CRON_SECRET) && !serviceActiveLines.includes('INVITATION_CRON_SECRET='))

      const timer = readRepo('apps/cms/ops/systemd/kala-invitations-purge.timer')
      assert('systemd timer: harian 02:00 Asia/Jakarta', timer.includes('OnCalendar=*-*-* 02:00:00 Asia/Jakarta'))
      assert('systemd timer: Persistent=true', timer.includes('Persistent=true'))
      assert('systemd timer: WantedBy=timers.target', timer.includes('WantedBy=timers.target'))

      const purgeScript = readRepo('apps/cms/scripts/invitations-purge.sh')
      assert('script purge: set -euo pipefail', purgeScript.includes('set -euo pipefail'))
      assert('script purge: dukung --dry-run', purgeScript.includes('--dry-run') && purgeScript.includes('dry_run=1'))
      assert('script purge: Authorization Bearer dari env (bukan literal)', purgeScript.includes('Authorization: Bearer ${INVITATION_CRON_SECRET}') && !purgeScript.includes(TEST_CRON_SECRET))
      assert('script purge: curl --fail --max-time', purgeScript.includes('--fail') && purgeScript.includes('--max-time 120'))
      assert('script purge: tidak mencetak nilai secret', !/echo[^\n]*\$\{?INVITATION_CRON_SECRET/.test(purgeScript))

      const backupMedia = readRepo('apps/cms/scripts/backup-media.sh')
      assert('backup-media: set -euo pipefail', backupMedia.includes('set -euo pipefail'))
      assert('backup-media: volume Docker cms_media', backupMedia.includes('cms_media'))
      assert('backup-media: retensi default 30 hari', backupMedia.includes('RETENTION_DAYS="${RETENTION_DAYS:-30}"'))
      assert('backup-media: hapus file > retensi', backupMedia.includes('-mtime +"${RETENTION_DAYS}"') && backupMedia.includes('-delete'))
      assert('backup-media: fallback folder lokal', backupMedia.includes('public/media'))

      const backupPostgres = readRepo('apps/cms/scripts/backup-postgres.sh')
      assert('backup-postgres: retensi tetap 30 hari', backupPostgres.includes('RETENTION_DAYS=30') && backupPostgres.includes('-mtime +${RETENTION_DAYS} -delete'))

      const logrotate = readRepo('apps/cms/ops/logrotate/kala-invitations')
      assert('logrotate: rotasi & maxage 30 hari', logrotate.includes('rotate 30') && logrotate.includes('maxage 30'))

      const configSrc = readRepo('apps/cms/src/collections/Invitations.ts')
      assert('koleksi Invitations mendaftarkan endpoint cron & counter', configSrc.includes('invitationsCronEndpoints') && configSrc.includes('invitationsCounterEndpoints'))

      const envExample = readRepo('apps/cms/.env.example')
      assert('env example memuat INVITATION_CRON_SECRET tanpa nilai asli', envExample.includes('INVITATION_CRON_SECRET=') && !envExample.includes(TEST_CRON_SECRET))

      const slugSrc = readRepo('apps/cms/src/lib/invitations/slug.ts')
      const webFormatSrc = readRepo('apps/web-kala/src/lib/invitations/format.ts')
      assert('slug "klik" direservasi di CMS & web', slugSrc.includes("'klik'") && webFormatSrc.includes("'klik'"))

      const purgeSrc = readRepo('apps/cms/src/lib/invitations/purge.ts')
      const counterSrc = readRepo('apps/cms/src/endpoints/invitationsCounter.ts')
      assert('modul purge/counter tidak memakai console.log berisi token', !purgeSrc.includes('INVITATION_CRON_SECRET') && !counterSrc.includes('INVITATION_INTERNAL_SECRET'))
      assert('counter CMS memakai UPDATE batch', counterSrc.includes('UPDATE "invitations"') && counterSrc.includes('COALESCE("view_count"'))
      const workflowSrc = readMaybe('.github/workflows/scheduled-build.yml')
      assert(
        'workflow GitHub Actions deploy hook tidak dipakai untuk purge terjadwal',
        !workflowSrc.includes('internal/purge') && !workflowSrc.includes('invitations-purge')
      )
    }
  } finally {
    if (prevMediaDir === undefined) delete process.env.INVITATION_MEDIA_DIR
    else process.env.INVITATION_MEDIA_DIR = prevMediaDir
    try {
      fs.rmSync(mediaDir, { recursive: true, force: true })
    } catch {
      // abaikan
    }
  }

  // -------------------------------------------------------------------------
  // K. Integrasi DB lokal (kondisional)
  // -------------------------------------------------------------------------
  console.log('\n--- K. Integrasi Database (Kondisional) ---')
  const dbStatus = await checkLocalDb()
  if (!dbStatus.available) {
    skipped += 1
    console.log(`SKIP: Test integrasi DB Fase 5 dilewati - ${dbStatus.reason}`)
    console.log('      Jalankan ulang saat PostgreSQL lokal aktif; tidak ada hasil palsu.')
  } else {
    try {
      await runDbIntegration()
    } catch (err: any) {
      console.error('GAGAL: Integrasi DB Fase 5 error:', err?.message || err)
      failed += 1
    }
  }

  console.log(`\nRingkasan: ${passed} lulus, ${failed} gagal, ${skipped} seksi dilewati (DB).`)
  if (failed === 0) {
    console.log(
      'SEMUA TEST NON-DB FASE 5 LULUS.' +
        (skipped > 0 ? ' (Integrasi DB belum diverifikasi lokal.)' : '')
    )
  }
  process.exit(failed > 0 ? 1 : 0)
}

function checkLocalDb(): Promise<{ available: boolean; reason: string }> {
  return new Promise((resolve) => {
    const uri = process.env.DATABASE_URI || ''
    if (!uri) {
      resolve({ available: false, reason: 'DATABASE_URI tidak diset.' })
      return
    }
    let cfg: URL
    try {
      cfg = new URL(uri)
    } catch {
      resolve({ available: false, reason: 'DATABASE_URI tidak valid.' })
      return
    }
    const localHosts = new Set(['localhost', '127.0.0.1', '::1'])
    if (!localHosts.has(cfg.hostname)) {
      resolve({
        available: false,
        reason: `DATABASE_URI mengarah ke host non-lokal (${cfg.hostname}); test DB sengaja tidak dijalankan.`,
      })
      return
    }
    const port = Number(cfg.port || 5432)
    const socket = net.connect({ host: cfg.hostname === 'localhost' ? '127.0.0.1' : cfg.hostname, port })
    let settled = false
    const done = (available: boolean, reason: string) => {
      if (settled) return
      settled = true
      try {
        socket.destroy()
      } catch {}
      resolve({ available, reason })
    }
    socket.setTimeout(1500)
    socket.once('connect', () => done(true, 'tersedia'))
    socket.once('timeout', () =>
      done(false, `PostgreSQL lokal tidak merespons di ${cfg.hostname}:${port} (timeout).`)
    )
    socket.once('error', (err: any) =>
      done(
        false,
        `PostgreSQL lokal tidak tersedia di ${cfg.hostname}:${port} (${err?.code || err?.message || 'error'}).`
      )
    )
  })
}

/**
 * Integrasi DB nyata (hanya saat PostgreSQL lokal aktif):
 * - Buat published dengan event_date lampau (purge_at lampau) + draft yang
 *   di-backdate lewat SQL, verifikasi seleksi `build*PurgeWhere` menemukannya.
 * - purgeInvitation menghapus + tombstone; draft tidak membuat tombstone.
 * - Counter SQL atomik menambah view_count/cta_click_count.
 * Data uji dibersihkan di finally.
 */
async function runDbIntegration(): Promise<void> {
  const payloadMod = await import('payload')
  const configMod = await import('../payload.config')
  const payload: any = await payloadMod.getPayload({ config: await configMod.default })
  const suffix = Date.now().toString(36)
  const slugPublished = `p5-pub-${suffix}`.slice(0, 40)
  const slugDraft = `p5-draft-${suffix}`.slice(0, 40)
  const slugCounter = `p5-count-${suffix}`.slice(0, 40)
  let pubId: string | number | null = null
  let draftId: string | number | null = null
  let counterId: string | number | null = null
  try {
    const token = generateEditToken()
    const draft = await payload.create({
      collection: 'invitations',
      data: {
        customerName: 'Test Phase 5',
        customerSlug: slugPublished,
        status: 'draft',
        templateId: 'kala-01',
        editTokenHash: hashEditToken(token, TEST_PEPPER),
        eventTitle: 'Acara Expired',
        celebratedName: 'Test',
        eventDate: '2020-01-01',
        locationName: 'Surabaya',
        mapsUrl: 'https://maps.app.goo.gl/abc123',
      } as any,
      overrideAccess: true,
    })
    pubId = draft.id
    const published = await payload.update({
      collection: 'invitations',
      id: draft.id,
      data: { status: 'published' } as any,
      overrideAccess: true,
      context: { invitationsAllowStatusChange: true, skipInvitationAudit: true },
    })
    assert(
      'DB: published lampau punya purge_at <= now',
      published.status === 'published' && new Date(published.purgeAt).getTime() <= Date.now()
    )
    const foundDue = await payload.find({
      collection: 'invitations',
      where: { and: [{ id: { equals: draft.id } }, buildPublishedPurgeWhere(new Date())] } as any,
      limit: 1,
      overrideAccess: true,
    })
    assert('DB: where published due menemukan undangan uji', foundDue.docs?.length === 1)

    const draft2 = await payload.create({
      collection: 'invitations',
      data: {
        customerName: 'Test Phase 5 Draft',
        customerSlug: slugDraft,
        status: 'draft',
        templateId: 'kala-01',
        editTokenHash: hashEditToken(generateEditToken(), TEST_PEPPER),
      } as any,
      overrideAccess: true,
    })
    draftId = draft2.id
    const pool = payload.db?.pool
    await pool.query(
      `UPDATE "invitations" SET "updated_at" = NOW() - INTERVAL '40 days', "draft_expires_at" = NOW() - INTERVAL '10 days' WHERE "id" = $1`,
      [draft2.id]
    )
    const foundDraft = await payload.find({
      collection: 'invitations',
      where: { and: [{ id: { equals: draft2.id } }, buildDraftPurgeWhere(new Date())] } as any,
      limit: 1,
      overrideAccess: true,
    })
    assert('DB: where draft due menemukan draft >30 hari', foundDraft.docs?.length === 1)

    const resPub = await purgeInvitation({
      payload,
      invitation: published,
      reason: 'expired',
      actor: { type: 'system', id: null },
      action: 'purge',
      auditSource: 'cron_purge',
    })
    pubId = null
    assert('DB: purge published membuat tombstone', resPub.tombstoneCreated === true)
    const tomb = await payload.find({
      collection: 'invitation-tombstones',
      where: { customerSlug: { equals: slugPublished } } as any,
      overrideAccess: true,
    })
    assert('DB: tombstone tersimpan', tomb.docs?.length === 1)
    const gone = await payload.find({
      collection: 'invitations',
      where: { customerSlug: { equals: slugPublished } } as any,
      overrideAccess: true,
    })
    assert('DB: undangan published benar-benar terhapus', gone.docs?.length === 0)

    const resDraft = await purgeInvitation({
      payload,
      invitation: draft2,
      reason: 'expired',
      actor: { type: 'system', id: null },
      action: 'purge',
      auditSource: 'cron_purge',
    })
    draftId = null
    assert('DB: purge draft tidak membuat tombstone', resDraft.tombstoneCreated === false)
    const tombDraft = await payload.find({
      collection: 'invitation-tombstones',
      where: { customerSlug: { equals: slugDraft } } as any,
      overrideAccess: true,
    })
    assert('DB: draft tidak punya tombstone', tombDraft.docs?.length === 0)

    // Cleanup tombstone uji
    if (tomb.docs?.[0]?.id !== undefined) {
      await payload.delete({ collection: 'invitation-tombstones', id: tomb.docs[0].id, overrideAccess: true })
    }

    // Counter atomik
    const counterDoc = await payload.create({
      collection: 'invitations',
      data: {
        customerName: 'Test Counter',
        customerSlug: slugCounter,
        status: 'draft',
        templateId: 'kala-01',
        editTokenHash: hashEditToken(generateEditToken(), TEST_PEPPER),
        eventDate: '2027-01-01',
      } as any,
      overrideAccess: true,
    })
    counterId = counterDoc.id
    const counterPublished = await payload.update({
      collection: 'invitations',
      id: counterDoc.id,
      data: { status: 'published' } as any,
      overrideAccess: true,
      context: { invitationsAllowStatusChange: true, skipInvitationAudit: true },
    })
    const __unused = counterPublished
    void __unused
    const counterRes = await postCounter.handler(
      makeReq({
        path: '/invitations/public/counter',
        headers: { 'x-kala-proxy-key': TEST_PROXY_KEY },
        body: { slug: slugCounter, views: 4, clicks: 2 },
        payload,
      })
    )
    assert('DB: endpoint counter -> 200 ok', counterRes.status === 200)
    const afterCount = await payload.findByID({ collection: 'invitations', id: counterDoc.id, overrideAccess: true })
    assert(
      'DB: view_count/cta_click_count bertambah batch',
      Number(afterCount.viewCount || 0) >= 4 && Number(afterCount.ctaClickCount || 0) >= 2
    )
    await purgeInvitation({
      payload,
      invitation: afterCount,
      reason: 'deleted_admin',
      action: 'delete',
      auditSource: 'test',
    })
    counterId = null
  } finally {
    const cleanup = async (collection: string, id: string | number | null) => {
      if (id === null) return
      try {
        await payload.delete({ collection, id, overrideAccess: true })
      } catch {}
    }
    await cleanup('invitations', pubId)
    await cleanup('invitations', draftId)
    await cleanup('invitations', counterId)
    for (const slug of [slugPublished, slugDraft, slugCounter]) {
      try {
        const t = await payload.find({ collection: 'invitation-tombstones', where: { customerSlug: { equals: slug } } as any, overrideAccess: true })
        for (const doc of t.docs || []) {
          await payload.delete({ collection: 'invitation-tombstones', id: doc.id, overrideAccess: true })
        }
      } catch {}
    }
  }
}

run().catch((err) => {
  console.error('Fatal error test Fase 5:', err)
  process.exit(1)
})
