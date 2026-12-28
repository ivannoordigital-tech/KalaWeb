/**
 * Test Suite Fase 3 â€” Undangan Digital Kala (editor pelanggan, media, publish).
 *
 * Semua bagian berjalan TANPA database:
 * - Pipeline gambar `sharp` (re-encode WebP, resize <=1600, metadata hilang).
 * - Validasi magic bytes & batas ukuran.
 * - Helper hapus media (residu file lokal, path traversal, purge cache).
 * - Endpoint media/session/publish dengan mock Payload (auth, IDOR, limit 6, paralel).
 * - Builder URL & pemanggilan Cloudflare purge (mock fetch; tanpa jaringan nyata).
 *
 * Integrasi DB nyata (jika ada) di-skip jujur bila PostgreSQL lokal tidak aktif.
 * Jalankan: npm run test:invitations:phase3 --workspace=cms-kala
 */
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {
  addDaysWib,
  computePurgeAt,
  todayWib,
} from '../lib/invitations/wib'
import {
  generateEditToken,
  hashEditToken,
} from '../lib/invitations/token'
import { toEditorSessionDto } from '../lib/invitations/session'
import {
  MAX_PHOTO_BASE64_LENGTH,
  MAX_PHOTO_FILE_BYTES,
  MediaInputError,
  decodeBase64ImagePayload,
  deleteInvitationMedia,
  detectRasterImageFormat,
  inspectRasterImage,
  isR2MediaStorageConfigured,
  processInvitationImage,
  resolveInvitationMediaStorage,
  resolveMediaDir,
} from '../lib/invitations/media'
import {
  buildInvitationPurgeUrls,
  buildMediaCacheUrls,
  collectMediaPurgeUrls,
  purgeCloudflareUrls,
  purgeInvitationCache,
  purgeMediaCache,
} from '../lib/invitations/cache'
import { purgeInvitation } from '../lib/invitations/purge'
import {
  invitationsInternalEndpoints,
} from '../endpoints/invitationsInternal'
import {
  invitationsEditorMediaEndpoints,
} from '../endpoints/invitationsEditorMedia'
import { Invitations } from '../collections/Invitations'

// ---------------------------------------------------------------------------
// Lingkungan test (nilai khusus test; bukan secret produksi)
// ---------------------------------------------------------------------------
const TEST_PEPPER = 'test-pepper-undangan-phase3-minimal-32-karakter-2026'
const TEST_PROXY_KEY = 'test-proxy-key-undangan-phase3-minimal-32-karakter-2026'
process.env.INVITATION_TOKEN_PEPPER = TEST_PEPPER
process.env.INVITATION_INTERNAL_SECRET = TEST_PROXY_KEY
process.env.INVITATION_PUBLIC_BASE_URL = 'https://kala.test'
// Pastikan purge cache tidak memanggil jaringan nyata secara default.
delete process.env.CLOUDFLARE_API_TOKEN
delete process.env.CLOUDFLARE_ZONE_ID
delete process.env.INVITATION_MEDIA_DIR
delete process.env.R2_BUCKET
delete process.env.R2_ENDPOINT
delete process.env.R2_ACCESS_KEY_ID
delete process.env.R2_SECRET_ACCESS_KEY

let passed = 0
let failed = 0
let skipped = 0

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`âœ… LULUS: ${description}`)
    passed += 1
  } else {
    console.error(`âŒ GAGAL: ${description}${detail ? ` â€” ${detail}` : ''}`)
    failed += 1
  }
}

async function expectRejects(
  fn: () => Promise<any>,
  description: string,
  matcher?: (err: any) => boolean,
  detailFn?: (err: any) => string
) {
  let threw = false
  let caught: any = null
  try {
    await fn()
  } catch (err) {
    threw = true
    caught = err
  }
  const ok = threw && (!matcher || matcher(caught))
  assert(
    description,
    ok,
    threw ? (detailFn ? detailFn(caught) : String(caught?.message || caught)) : 'tidak melempar error'
  )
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
  path?: string
  method?: string
  headers?: Record<string, string>
  body?: any
  payload?: any
  routeParams?: Record<string, any>
  user?: any
}): any {
  return {
    url: `http://localhost/api${opts.path || '/'}`,
    method: (opts.method || 'POST').toUpperCase(),
    headers: makeHeaders(opts.headers || {}),
    payload: opts.payload,
    user: opts.user,
    routeParams: opts.routeParams || {},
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

// ---------------------------------------------------------------------------
// Mock Payload
// ---------------------------------------------------------------------------
interface MockPayloadOptions {
  invitations?: any[]
  media?: any[]
  pool?: any
  failUpdateCollections?: string[]
  failCreateMedia?: boolean
  mediaCreateOverride?: (args: any, id: number, stem: string) => any
  updateInvitationResult?: (input: { current: any; args: any }) => any
  deleteMediaNotFound?: boolean
}

function createMockPayload(config: MockPayloadOptions = {}) {
  const calls: Array<{ op: string; args: any }> = []
  const stores: Record<string, any[]> = {
    invitations: [...(config.invitations || [])],
    media: [...(config.media || [])],
    'invitation-rsvps': [],
    'invitation-audit-logs': [],
    'invitation-tombstones': [],
  }
  let nextMediaId = 500
  let nextAuditId = 1

  const filterWhere = (docs: any[], where: any): any[] => {
    if (!where || typeof where !== 'object') return docs
    let out = [...docs]
    if (where.customerSlug?.equals !== undefined) {
      out = out.filter((d) => d.customerSlug === where.customerSlug.equals)
    }
    if (where.editTokenHash?.equals !== undefined) {
      out = out.filter((d) => d.editTokenHash === where.editTokenHash.equals)
    }
    if (where.invitation?.equals !== undefined) {
      const target = where.invitation.equals
      out = out.filter(
        (d) => String(d.invitation) === String(target) || String(d.invitation?.id) === String(target)
      )
    }
    return out
  }

  const resolvePhotos = (photos: any): any[] => {
    if (!Array.isArray(photos)) return []
    return photos.map((p) => {
      if (p && typeof p === 'object') return p
      return stores.media.find((m) => String(m.id) === String(p)) || p
    })
  }

  const payload: any = {
    calls,
    stores,
    db: config.pool ? { pool: config.pool } : undefined,
    auditLogs: () => stores['invitation-audit-logs'],
    created: () => calls.filter((c: any) => c.op === 'create'),
    deleted: () => calls.filter((c: any) => c.op === 'delete'),
    async find(args: any) {
      calls.push({ op: 'find', args })
      let docs = filterWhere(stores[args.collection] || [], args.where)
      const limited = args.limit !== undefined ? docs.slice(0, args.limit) : docs
      return { docs: limited, totalDocs: docs.length }
    },
    async count(args: any) {
      calls.push({ op: 'count', args })
      const docs = filterWhere(stores[args.collection] || [], args.where)
      return { totalDocs: docs.length }
    },
    async findByID(args: any) {
      calls.push({ op: 'findByID', args })
      const store = stores[args.collection] || []
      const found = store.find((d) => String(d.id) === String(args.id))
      return found || null
    },
    async create(args: any) {
      calls.push({ op: 'create', args })
      if (args.collection === 'invitation-audit-logs') {
        const doc = { id: nextAuditId++, ...args.data }
        stores['invitation-audit-logs'].push(doc)
        return doc
      }
      if (args.collection === 'media') {
        if (config.failCreateMedia) throw new Error('create media gagal (mock)')
        const id = nextMediaId++
        const file = args.file || {}
        const baseName = String(file.name || `media-${id}.webp`)
        const stem = baseName.replace(/\.[A-Za-z0-9]+$/, '')
        const doc = config.mediaCreateOverride
          ? config.mediaCreateOverride(args, id, stem)
          : {
              id,
              alt: args.data?.alt,
              invitation: args.data?.invitation,
              filename: baseName,
              mimetype: file.mimetype,
              url: `/media/${baseName}`,
              width: 200,
              height: 300,
              sizes: {
                thumbnail: {
                  filename: `${stem}-400x300.webp`,
                  url: `/media/${stem}-400x300.webp`,
                },
                hero: {
                  filename: `${stem}-1200x630.webp`,
                  url: `/media/${stem}-1200x630.webp`,
                },
              },
            }
        stores.media.push(doc)
        return doc
      }
      const doc = { id: nextAuditId++, ...args.data }
      stores[args.collection] = [...(stores[args.collection] || []), doc]
      return doc
    },
    async update(args: any) {
      calls.push({ op: 'update', args })
      if (config.failUpdateCollections?.includes(args.collection)) {
        throw new Error(`update ${args.collection} gagal (mock)`)
      }
      const store = stores[args.collection] || []
      const index = store.findIndex((d) => String(d.id) === String(args.id))
      if (index < 0) {
        const err: any = new Error('Dokumen tidak ditemukan')
        err.status = 404
        throw err
      }
      const current = store[index]
      let merged =
        args.collection === 'invitations' && config.updateInvitationResult
          ? config.updateInvitationResult({ current, args })
          : { ...current, ...args.data }
      if (args.collection === 'invitations' && Array.isArray((merged as any).photos)) {
        merged = { ...merged, photos: resolvePhotos((merged as any).photos) }
      }
      store[index] = merged
      return merged
    },
    async delete(args: any) {
      calls.push({ op: 'delete', args })
      if (args.collection === 'media' && config.deleteMediaNotFound) {
        const err: any = new Error('Media tidak ditemukan')
        err.status = 404
        throw err
      }
      const store = stores[args.collection] || []
      const index = store.findIndex((d) => String(d.id) === String(args.id))
      if (index < 0) return { id: args.id }
      const removed = store[index]
      store.splice(index, 1)
      return removed
    },
  }
  return payload
}

/** Pool Postgres palsu yang benar-benar menserialisasi pg_advisory_lock per key. */
function createLockingPool() {
  const locks = new Map<number, Promise<void>>()
  const events: string[] = []
  let active = 0
  let maxActive = 0
  return {
    events,
    get maxActive() {
      return maxActive
    },
    async connect() {
      let unlockResolver: (() => void) | null = null
      let heldKey: number | null = null
      return {
        async query(sql: string, params?: any[]) {
          if (/pg_advisory_lock\(/.test(sql)) {
            const key = Number(params?.[0])
            const previous = locks.get(key) || Promise.resolve()
            let release!: () => void
            const tail = new Promise<void>((resolve) => {
              release = resolve
            })
            const myTurn = previous.then(() => tail)
            locks.set(key, myTurn)
            await previous
            heldKey = key
            unlockResolver = release
            active += 1
            if (active > maxActive) maxActive = active
            events.push(`lock:${key}`)
            return { rows: [] }
          }
          if (/pg_advisory_unlock\(/.test(sql)) {
            if (heldKey !== null && unlockResolver) {
              const key = heldKey
              const release = unlockResolver
              heldKey = null
              unlockResolver = null
              active -= 1
              if (locks.get(key) === locks.get(key)) {
                // biarkan tail selesai; antrian berikut menunggu promise tail
              }
              events.push(`unlock:${key}`)
              release()
              // bersihkan map bila tidak ada antrean (tail sudah resolve)
              const maybe = locks.get(key)
              if (maybe) {
                maybe.then(() => {
                  // hanya hapus jika tidak digantikan pemegang baru; aman dibiarkan
                })
              }
            }
            return { rows: [] }
          }
          return { rows: [] }
        },
        release() {
          events.push('release')
        },
      }
    },
  }
}

function makeInvitationSetup(overrides: any = {}) {
  const token = generateEditToken()
  const hash = hashEditToken(token, TEST_PEPPER)
  const id = overrides.id ?? 1
  const status = overrides.status ?? 'draft'
  const eventDate = overrides.eventDate === undefined ? '2099-01-01' : overrides.eventDate
  const doc: any = {
    id,
    customerName: 'Bunda Ani',
    customerSlug: overrides.customerSlug ?? 'bunda-ani',
    status,
    templateId: 'kala-01',
    eventTitle: 'Ulang Tahun',
    celebratedName: 'Aisyah',
    eventDate,
    eventTime: '09.30',
    locationName: 'Rumah',
    mapsUrl: 'https://maps.app.goo.gl/abc',
    openingText: '',
    greetingText: '',
    closingText: '',
    editTokenHash: hash,
    photos: [],
    publishedAt: status === 'published' ? '2026-12-27T00:00:00.000Z' : null,
    purgeAt:
      status === 'published' && eventDate
        ? computePurgeAt(eventDate).toISOString()
        : null,
    draftExpiresAt: status === 'published' ? null : '2027-01-26T00:00:00.000Z',
  }
  return { token, hash, doc }
}

function byHeaders(token?: string, proxyKey = TEST_PROXY_KEY): Record<string, string> {
  const headers: Record<string, string> = { 'x-kala-proxy-key': proxyKey }
  if (token) headers.authorization = `Bearer ${token}`
  return headers
}

function makePhotoDoc(id: number, invitationId: number, filename = `foto-${id}.webp`) {
  const stem = filename.replace(/\.[a-z0-9]+$/i, '')
  return {
    id,
    alt: `Foto ${id}`,
    invitation: invitationId,
    filename,
    url: `/media/${filename}`,
    sizes: {
      thumbnail: { filename: `${stem}-400x300.webp`, url: `/media/${stem}-400x300.webp` },
      hero: { filename: `${stem}-1200x630.webp`, url: `/media/${stem}-1200x630.webp` },
    },
    width: 1200,
    height: 800,
  }
}

// ---------------------------------------------------------------------------
// Jalankan test
// ---------------------------------------------------------------------------
async function run() {
  console.log('========================================================================================')
  console.log('ðŸ§ª TEST FASE 3 â€” UNDANGAN DIGITAL KALA (EDITOR, MEDIA & PUBLISH)')
  console.log('========================================================================================\n')

  // Fixture gambar
  const pngBuffer = await sharp({
    create: { width: 200, height: 120, channels: 3, background: { r: 255, g: 190, b: 156 } },
  })
    .png()
    .toBuffer()
  const jpegBuffer = await sharp({
    create: { width: 320, height: 240, channels: 3, background: { r: 180, g: 100, b: 60 } },
  })
    .jpeg()
    .toBuffer()
  const jpegWithExif = await sharp({
    create: { width: 300, height: 200, channels: 3, background: { r: 200, g: 120, b: 80 } },
  })
    .jpeg()
    .withExif({
      IFD0: { Copyright: 'KalaTest', Make: 'KalaCam' },
      IFD3: {
        GPSLatitudeRef: 'S',
        GPSLatitude: '7/1 15/1 0/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '112/1 45/1 0/1',
      },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer()
  const webpBuffer = await sharp({
    create: { width: 160, height: 90, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .webp({ quality: 80 })
    .toBuffer()
  const largeImage = await sharp({
    create: { width: 3000, height: 2000, channels: 3, background: { r: 240, g: 220, b: 200 } },
  })
    .jpeg()
    .toBuffer()

  // -------------------------------------------------------------------------
  // A. Pipeline gambar (sharp)
  // -------------------------------------------------------------------------
  console.log('--- A. Pipeline Gambar (sharp, magic bytes, batas ukuran) ---')
  assert('magic JPEG terdeteksi', detectRasterImageFormat(jpegBuffer) === 'jpeg')
  assert('magic PNG terdeteksi', detectRasterImageFormat(pngBuffer) === 'png')
  assert('magic WebP terdeteksi', detectRasterImageFormat(webpBuffer) === 'webp')
  assert('PDF ditolak magic bytes', detectRasterImageFormat(Buffer.from('%PDF-1.7\n...')) === null)
  assert('SVG ditolak magic bytes', detectRasterImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')) === null)
  assert('HTML ditolak magic bytes', detectRasterImageFormat(Buffer.from('<html><body><script>alert(1)</script></body></html>')) === null)
  assert('GIF ditolak magic bytes', detectRasterImageFormat(Buffer.from('GIF89a\x01\x00\x01\x00', 'binary')) === null)

  {
    const inputMeta = await sharp(jpegWithExif).metadata()
    assert('fixture JPEG memiliki EXIF + orientation 6 + GPS', Boolean(inputMeta.exif) && inputMeta.orientation === 6)

    const processed = await processInvitationImage(jpegWithExif)
    const outMeta = await sharp(processed.buffer).metadata()
    assert('output re-encode WebP', outMeta.format === 'webp' && processed.format === 'webp')
    assert('EXIF hilang terverifikasi', !outMeta.exif)
    assert('ICC hilang terverifikasi', !outMeta.icc)
    assert('IPTC hilang terverifikasi', !outMeta.iptc)
    assert('XMP hilang terverifikasi', !outMeta.xmp)
    assert('orientasi sudah di-rotate (300x200 orient 6 -> 200x300)', outMeta.width === 200 && outMeta.height === 300 && (outMeta.orientation === undefined || outMeta.orientation === 1), `${outMeta.width}x${outMeta.height} orient ${outMeta.orientation}`)
    assert('output <= batas 5 MB', processed.byteLength <= MAX_PHOTO_FILE_BYTES)
    // Tidak ada string GPS mentah di output (defense in depth)
    const ascii = processed.buffer.toString('latin1')
    assert('tidak ada jejak string GPS/EXIF di buffer output', !ascii.includes('KalaCam') && !ascii.includes('GPSLatitude'))
  }

  {
    const processedLarge = await processInvitationImage(largeImage)
    const meta = await sharp(processedLarge.buffer).metadata()
    assert('resize sisi terpanjang maks 1600 px', Math.max(meta.width || 0, meta.height || 0) === 1600, `${meta.width}x${meta.height}`)
    assert('rasio dipertahankan (3000x2000 -> 1600x1067)', meta.width === 1600 && meta.height === 1067, `${meta.width}x${meta.height}`)
  }

  {
    const processedPng = await processInvitationImage(pngBuffer)
    const meta = await sharp(processedPng.buffer).metadata()
    assert('PNG valid -> WebP tanpa metadata', meta.format === 'webp' && !meta.exif && !meta.icc)
    const processedWebp = await processInvitationImage(webpBuffer)
    assert('WebP valid diterima', processedWebp.format === 'webp' && processedWebp.width === 160 && processedWebp.height === 90)
  }

  // Penolakan format/rusak
  const badInputs: Array<{ label: string; buffer: Buffer }> = [
    { label: 'PDF berekstensi jpg', buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj') },
    { label: 'SVG berekstensi jpg', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') },
    { label: 'HTML berekstensi jpg', buffer: Buffer.from('<!DOCTYPE html><html><body>XSS</body></html>') },
    { label: 'GIF animasi', buffer: Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00', 'binary') },
    { label: 'JPEG rusak (magic saja)', buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('bukan-gambar-valid')]) },
    { label: 'file acak', buffer: Buffer.from('ini bukan gambar sama sekali 1234567890') },
  ]
  for (const bad of badInputs) {
    await expectRejects(
      () => processInvitationImage(bad.buffer),
      `tolak ${bad.label}`,
      (err) => err instanceof MediaInputError && err.status === 400,
      (err) => `status ${err?.status} msg ${err?.message}`
    )
  }

  // Kontrak JSON base64
  {
    const validBody = {
      filename: 'foto.jpg',
      content_type: 'image/jpeg',
      data_base64: jpegBuffer.toString('base64'),
    }
    const decoded = decodeBase64ImagePayload(validBody)
    assert('decode base64 valid', decoded.buffer.equals(jpegBuffer) && decoded.contentType === 'image/jpeg')

    await expectRejects(
      () => Promise.resolve().then(() => decodeBase64ImagePayload({ ...validBody, content_type: 'application/pdf', data_base64: pngBuffer.toString('base64') })),
      'tolak content_type application/pdf walau data PNG',
      (err) => err instanceof MediaInputError && err.status === 400
    )
    await expectRejects(
      () => Promise.resolve().then(() => decodeBase64ImagePayload({ ...validBody, data_base64: 'bukan base64!!' })),
      'tolak base64 tidak valid',
      (err) => err instanceof MediaInputError
    )
    await expectRejects(
      () => Promise.resolve().then(() => decodeBase64ImagePayload({ ...validBody, data_base64: 'A'.repeat(MAX_PHOTO_BASE64_LENGTH + 4) })),
      'tolak string base64 melebihi batas (413)',
      (err) => err instanceof MediaInputError && err.status === 413
    )
    const overFileLen = Math.ceil((MAX_PHOTO_FILE_BYTES + 1024) / 3) * 4
    const overFileBase64 = 'A'.repeat(overFileLen)
    assert('base64 uji ukuran masih di bawah batas string', overFileBase64.length <= MAX_PHOTO_BASE64_LENGTH)
    await expectRejects(
      () => Promise.resolve().then(() => decodeBase64ImagePayload({ ...validBody, data_base64: overFileBase64 })),
      'tolak hasil decode > 5 MB (413)',
      (err) => err instanceof MediaInputError && err.status === 413
    )
  }

  // -------------------------------------------------------------------------
  // B. Builder URL & purge Cloudflare (mock fetch)
  // -------------------------------------------------------------------------
  console.log('\n--- B. Cache Purge Cloudflare (mock fetch) ---')
  assert(
    'URL purge halaman + trailing slash',
    JSON.stringify(buildInvitationPurgeUrls('bunda-ani', { INVITATION_PUBLIC_BASE_URL: 'https://kala.test/' })) ===
      JSON.stringify(['https://kala.test/undangan/bunda-ani', 'https://kala.test/undangan/bunda-ani/'])
  )
  assert('URL purge kosong bila slug kosong', buildInvitationPurgeUrls('', { INVITATION_PUBLIC_BASE_URL: 'https://kala.test' }).length === 0)
  assert(
    'URL media dari nama file + MEDIA_PUBLIC_URL',
    JSON.stringify(buildMediaCacheUrls(['a.webp', 'a.webp', 'b-thumb.webp', '../evil.webp'], { MEDIA_PUBLIC_URL: 'https://media.kala.test/' })) ===
      JSON.stringify(['https://media.kala.test/media/a.webp', 'https://media.kala.test/media/b-thumb.webp'])
  )
  assert('URL media kosong bila env media tidak ada', buildMediaCacheUrls(['a.webp'], {}).length === 0)
  assert(
    'collectMediaPurgeUrls memuat original + thumbnail + hero',
    collectMediaPurgeUrls(
      {
        url: '/media/x.webp',
        sizes: {
          thumbnail: { url: '/media/x-thumb.webp' },
          hero: { url: '/media/x-hero.webp' },
        },
      },
      { MEDIA_CDN_URL: 'https://cdn.kala.test' }
    ).length === 3
  )

  {
    let fetchCalls = 0
    const skipRes = await purgeCloudflareUrls(['https://kala.test/undangan/a'], {
      env: {},
      fetchImpl: (async () => {
        fetchCalls += 1
        return new Response('{}', { status: 200 })
      }) as any,
    })
    assert('purge dilewati tanpa error bila env belum lengkap', skipRes.skipped === true && fetchCalls === 0)
  }

  {
    let captured: any = null
    const token = 'test-cf-token-SECRET-xyz'
    const res = await purgeCloudflareUrls(['https://kala.test/undangan/a', 'https://kala.test/undangan/a/'], {
      env: { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ZONE_ID: 'zone123' },
      fetchImpl: (async (url: any, init: any) => {
        captured = { url: String(url), init }
        return new Response(JSON.stringify({ success: true, result: { id: 'x' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }) as any,
    })
    const body = JSON.parse(captured.init.body)
    assert('purge sukses memanggil API zone + files', res.ok === true && res.purged === 2 && captured.url.includes('/zones/zone123/purge_cache'))
    assert('header Authorization memakai token (tidak di URL/body)', captured.init.headers.Authorization === `Bearer ${token}` && !captured.url.includes(token) && !captured.init.body.includes(token))
    assert('body purge berisi URL halaman', Array.isArray(body.files) && body.files.includes('https://kala.test/undangan/a'))
  }

  {
    const originalError = console.error
    const errors: string[] = []
    console.error = (...args: any[]) => {
      errors.push(args.map((a) => String(a)).join(' '))
    }
    try {
      const res = await purgeCloudflareUrls(['https://kala.test/undangan/a'], {
        env: { CLOUDFLARE_API_TOKEN: 'SECRET-TOKEN-DO-NOT-LOG', CLOUDFLARE_ZONE_ID: 'zone123' },
        fetchImpl: (async () => new Response('err', { status: 500 })) as any,
      })
      assert('purge HTTP error -> ok false (tidak throw)', res.ok === false && res.status === 500)
      const netRes = await purgeCloudflareUrls(['https://kala.test/undangan/a'], {
        env: { CLOUDFLARE_API_TOKEN: 'SECRET-TOKEN-DO-NOT-LOG', CLOUDFLARE_ZONE_ID: 'zone123' },
        fetchImpl: (async () => {
          throw new Error('network down')
        }) as any,
      })
      assert('purge network error -> ok false (tidak throw)', netRes.ok === false && netRes.reason === 'network_error')
      assert('log error tidak memuat token', errors.every((line) => !line.includes('SECRET-TOKEN-DO-NOT-LOG')))
      assert('log error tidak memuat zone ID', errors.every((line) => !line.includes('zone123')))
    } finally {
      console.error = originalError
    }
  }

  {
    const res = await purgeInvitationCache('bunda-ani', {
      env: { INVITATION_PUBLIC_BASE_URL: 'https://kala.test' },
    })
    assert('purgeInvitationCache tanpa token CF -> skipped (TTL fallback)', res.skipped === true && res.ok === false)
    assert('purgeMediaCache tidak throw untuk URL kosong', (await purgeMediaCache([], { env: {} })).skipped === true)
  }

  // -------------------------------------------------------------------------
  // C. Helper hapus media (residu file, path traversal, purge)
  // -------------------------------------------------------------------------
  console.log('\n--- C. Helper Hapus Media (residu file, purge, path traversal) ---')
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kala-inv-p3-'))
  try {
    const mediaDir = path.join(tempRoot, 'media')
    fs.mkdirSync(mediaDir, { recursive: true })
    const mediaDoc = makePhotoDoc(77, 10, 'abc.webp')
    for (const name of ['abc.webp', 'abc-400x300.webp', 'abc-1200x630.webp']) {
      fs.writeFileSync(path.join(mediaDir, name), 'x')
    }
    const outsidePath = path.join(tempRoot, 'outside.txt')
    fs.writeFileSync(outsidePath, 'jangan dihapus')

    const capturedFetch: any[] = []
    const mock = createMockPayload({ media: [mediaDoc] })
    const result = await deleteInvitationMedia({
      payload: mock,
      media: mediaDoc,
      mediaDir,
      env: { MEDIA_PUBLIC_URL: 'https://media.kala.test', CLOUDFLARE_API_TOKEN: 'tok', CLOUDFLARE_ZONE_ID: 'zone' },
      fetchImpl: (async (url: any, init: any) => {
        capturedFetch.push({ url: String(url), init })
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }) as any,
    })
    assert('deleteInvitationMedia memanggil payload.delete overrideAccess true', mock.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'media' && c.args.id === 77 && c.args.overrideAccess === true))
    assert('semua varian (original+thumbnail+hero) terhapus dari disk', result.filesRemoved === 3 && !fs.existsSync(path.join(mediaDir, 'abc.webp')) && !fs.existsSync(path.join(mediaDir, 'abc-400x300.webp')) && !fs.existsSync(path.join(mediaDir, 'abc-1200x630.webp')))
    assert('purge cache media dipanggil dengan 3 URL', result.cachePurge.ok === true && result.cachePurge.purged === 3 && capturedFetch.length === 1)
    const purgeBody = JSON.parse(capturedFetch[0].init.body)
    assert('URL purge media lengkap', purgeBody.files.length === 3 && purgeBody.files.some((u: string) => u.endsWith('/media/abc.webp')) && purgeBody.files.some((u: string) => u.endsWith('/media/abc-400x300.webp')) && purgeBody.files.some((u: string) => u.endsWith('/media/abc-1200x630.webp')))

    // Path traversal tidak boleh menghapus file di luar mediaDir
    const traversalDoc = { ...makePhotoDoc(78, 10, '../outside.txt'), filename: '../outside.txt', sizes: {} }
    const traversalRes = await deleteInvitationMedia({
      payload: createMockPayload({ media: [traversalDoc] }),
      media: traversalDoc,
      mediaDir,
      purge: false,
    })
    assert('path traversal tidak menghapus file di luar folder media', fs.existsSync(outsidePath) && traversalRes.filesRemoved === 0)

    // Purge gagal tidak boleh crash; hasil ditandai gagal
    const mediaDoc2 = { ...makePhotoDoc(79, 10, 'zzz.webp'), sizes: {} }
    const failRes = await deleteInvitationMedia({
      payload: createMockPayload({ media: [mediaDoc2] }),
      media: mediaDoc2,
      mediaDir,
      env: { MEDIA_PUBLIC_URL: 'https://media.kala.test', CLOUDFLARE_API_TOKEN: 'tok', CLOUDFLARE_ZONE_ID: 'zone' },
      fetchImpl: (async () => {
        throw new Error('offline')
      }) as any,
    })
    assert('purge gagal -> tidak crash & ditandai gagal', failRes.cachePurge.ok === false && failRes.cachePurge.reason === 'network_error' && failRes.docDeleted === true)

    // Doc sudah tidak ada (404) -> tetap bersihkan residu
    fs.writeFileSync(path.join(mediaDir, 'residue.webp'), 'x')
    const residueDoc = { ...makePhotoDoc(80, 10, 'residue.webp'), sizes: {} }
    const notFoundRes = await deleteInvitationMedia({
      payload: createMockPayload({ media: [], deleteMediaNotFound: true }),
      media: residueDoc,
      mediaDir,
      purge: false,
    })
    assert('media doc 404 tetap membersihkan file residu', notFoundRes.docDeleted === false && notFoundRes.filesRemoved === 1 && !fs.existsSync(path.join(mediaDir, 'residue.webp')))

    // Topologi media (C-1/H-2): env override & deteksi storage tanpa membocorkan nilai env.
    assert('resolveMediaDir memakai INVITATION_MEDIA_DIR bila diset', resolveMediaDir({ INVITATION_MEDIA_DIR: path.join(tempRoot, 'override') }) === path.resolve(tempRoot, 'override'))
    assert('resolveMediaDir fallback ke public/media bila env kosong', resolveMediaDir({}).replace(/\\/g, '/').endsWith('/public/media'))
    assert(
      'resolveInvitationMediaStorage local bila R2 tidak lengkap',
      resolveInvitationMediaStorage({}) === 'local' &&
        resolveInvitationMediaStorage({ R2_BUCKET: 'b', R2_ENDPOINT: 'https://x', R2_ACCESS_KEY_ID: 'a' }) === 'local'
    )
    assert(
      'resolveInvitationMediaStorage r2 bila keempat env lengkap',
      resolveInvitationMediaStorage({ R2_BUCKET: 'b', R2_ENDPOINT: 'https://x', R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 's' }) === 'r2' &&
        isR2MediaStorageConfigured({ R2_BUCKET: 'b', R2_ENDPOINT: 'https://x', R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 's' }) === true
    )
    assert('deleteInvitationMedia melaporkan storage local tanpa R2', result.storage === 'local' && result.r2FilesDeleted === 0 && result.r2FilesFailed === 0)
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }

  // purgeInvitation memakai helper media + purge halaman
  {
    const savedToken = process.env.CLOUDFLARE_API_TOKEN
    const savedZone = process.env.CLOUDFLARE_ZONE_ID
    const originalFetch = globalThis.fetch
    const fetched: any[] = []
    process.env.CLOUDFLARE_API_TOKEN = 'test-token'
    process.env.CLOUDFLARE_ZONE_ID = 'test-zone'
    ;(globalThis as any).fetch = async (url: any, init: any) => {
      fetched.push({ url: String(url), init })
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    try {
      const mediaDoc = makePhotoDoc(55, 60, 'g.webp')
      const payload = createMockPayload({
        invitations: [{ id: 60, customerSlug: 'bunda-ani', status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' }],
        media: [mediaDoc],
      })
      const result = await purgeInvitation({
        payload,
        invitation: { id: 60, customerSlug: 'bunda-ani', status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' },
        reason: 'deleted_admin',
        actor: { type: 'admin', id: '2' },
        action: 'delete',
      })
      assert('purgeInvitation menghapus media via helper', result.mediaDeleted === 1 && payload.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'media' && c.args.id === 55))
      assert('purgeInvitation mem-purge cache halaman publik', fetched.some((f) => f.url.includes('/purge_cache') && JSON.parse(f.init.body).files.includes('https://kala.test/undangan/bunda-ani')))
      assert('purgeInvitation tetap membuat tombstone & audit', result.tombstoneCreated === true && payload.auditLogs().some((l: any) => l.action === 'delete'))
    } finally {
      ;(globalThis as any).fetch = originalFetch
      if (savedToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN
      else process.env.CLOUDFLARE_API_TOKEN = savedToken
      if (savedZone === undefined) delete process.env.CLOUDFLARE_ZONE_ID
      else process.env.CLOUDFLARE_ZONE_ID = savedZone
    }
  }

  // -------------------------------------------------------------------------
  // D. Endpoint media (auth, IDOR, limit 6, paralel, rollback, validasi)
  // -------------------------------------------------------------------------
  console.log('\n--- D. Endpoint Media Editor (mock Payload) ---')
  const mediaUpload = findEndpoint(invitationsEditorMediaEndpoints as any[], 'post', '/invitations/editor/media')
  const mediaDelete = findEndpoint(invitationsEditorMediaEndpoints as any[], 'delete', '/invitations/editor/media/:id')
  const photosPatch = findEndpoint(invitationsEditorMediaEndpoints as any[], 'patch', '/invitations/editor/photos')
  const editorPatch = findEndpoint(invitationsInternalEndpoints as any[], 'patch', '/invitations/editor/session')
  const editorPublish = findEndpoint(invitationsInternalEndpoints as any[], 'post', '/invitations/editor/publish')

  assert('endpoint Fase 3 terdaftar', Boolean(mediaUpload && mediaDelete && photosPatch))
  assert(
    'FR-E8 (endpoint RSVP editor) belum ada di Fase 3',
    !invitationsInternalEndpoints.concat(invitationsEditorMediaEndpoints as any).some((e: any) => String(e.path).includes('rsvp'))
  )

  const uploadBody = (buf: Buffer, type = 'image/png', extra: Record<string, any> = {}) => ({
    filename: 'foto.png',
    content_type: type,
    data_base64: buf.toString('base64'),
    ...extra,
  })

  {
    const setup = makeInvitationSetup({ id: 101 })
    const payload = createMockPayload({ invitations: [setup.doc] })

    const noKey = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: { authorization: `Bearer ${setup.token}` }, payload, body: uploadBody(pngBuffer) }))
    assert('upload tanpa proxy key -> 401', noKey.status === 401)
    const noToken = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(), payload, body: uploadBody(pngBuffer) }))
    assert('upload tanpa token -> 401', noToken.status === 401)
    const badToken = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders('x'.repeat(43)), payload, body: uploadBody(pngBuffer) }))
    assert('upload token salah -> 401 Link edit tidak berlaku', badToken.status === 401 && (await badToken.json()).error === 'Link edit tidak berlaku.')
    assert('tidak ada media dibuat saat auth gagal', payload.calls.filter((c: any) => c.op === 'create').length === 0)

    // validasi jenis file
    for (const [label, buf, type] of [
      ['PDF .jpg', Buffer.from('%PDF-1.7\n'), 'image/jpeg'],
      ['SVG .jpg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/jpeg'],
      ['HTML .jpg', Buffer.from('<html><script>alert(1)</script></html>'), 'image/jpeg'],
      ['GIF animasi', Buffer.from('GIF89a\x01\x00\x01\x00', 'binary'), 'image/jpeg'],
    ] as const) {
      const p = createMockPayload({ invitations: [setup.doc] })
      const r = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload: p, body: uploadBody(buf, type) }))
      assert(`upload menolak ${label} (400)`, r.status === 400 && p.calls.filter((c: any) => c.op === 'create').length === 0)
    }

    // upload valid
    const p = createMockPayload({ invitations: [setup.doc] })
    const res = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload: p, body: uploadBody(pngBuffer, 'image/png', { alt: 'Foto ulang tahun' }) }))
    const json = await res.json()
    const createArgs = p.calls.find((c: any) => c.op === 'create' && c.args.collection === 'media')?.args
    const updateArgs = p.calls.find((c: any) => c.op === 'update' && c.args.collection === 'invitations')?.args
    assert('upload valid -> 201 ok', res.status === 201 && json.status === 'ok', `status ${res.status}`)
    assert('media dibuat dengan overrideAccess true + invitation id', createArgs?.overrideAccess === true && createArgs?.data?.invitation === 101 && createArgs?.data?.alt === 'Foto ulang tahun')
    assert('file media WebP diacak .webp', createArgs?.file?.mimetype === 'image/webp' && /^[a-f0-9]{32}\.webp$/.test(createArgs?.file?.name))
    assert('buffer media adalah WebP (RIFF..WEBP)', createArgs?.file?.data?.subarray(0, 4).toString('ascii') === 'RIFF' && createArgs?.file?.data?.subarray(8, 12).toString('ascii') === 'WEBP')
    assert('foto ditautkan ke invitation.photos', Array.isArray(updateArgs?.data?.photos) && updateArgs.data.photos.length === 1 && updateArgs.data.photos[0] === json.media?.id)
    assert('respons memuat sesi dengan photos', Array.isArray(json.invitation?.photos) && json.invitation.photos.length === 1 && json.invitation.photos[0].thumbnail_url && json.invitation.photos[0].hero_url)
    assert('respons upload no-store + no-referrer', (res.headers.get('cache-control') || '').includes('no-store') && res.headers.get('referrer-policy') === 'no-referrer')
    assert('audit media_added tanpa token/hash', p.auditLogs().some((l: any) => l.action === 'media_added' && l.actorType === 'customer' && l.meta?.photos_count === 1) && !JSON.stringify(p.auditLogs()).includes(setup.token) && !JSON.stringify(p.auditLogs()).includes(setup.hash))
  }

  // Limit 6 (sudah 6 foto)
  {
    const setup = makeInvitationSetup({ id: 102 })
    const photos = [1, 2, 3, 4, 5, 6].map((n) => makePhotoDoc(n, 102))
    setup.doc.photos = photos
    const payload = createMockPayload({ invitations: [setup.doc], media: photos })
    const res = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload, body: uploadBody(pngBuffer) }))
    assert('upload ke-7 ditolak 409', res.status === 409 && payload.calls.filter((c: any) => c.op === 'create').length === 0)
  }

  // Upload paralel melebihi 6 (5 foto ada, 1 slot sisa)
  {
    const setup = makeInvitationSetup({ id: 103 })
    const existing = [11, 12, 13, 14, 15].map((n) => makePhotoDoc(n, 103))
    setup.doc.photos = existing
    const pool = createLockingPool()
    const payload = createMockPayload({ invitations: [setup.doc], media: [...existing], pool })
    const [r1, r2] = await Promise.all([
      mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload, body: uploadBody(pngBuffer) })),
      mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload, body: uploadBody(jpegBuffer, 'image/jpeg') })),
    ])
    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert('upload paralel (1 slot sisa, 2 request) -> satu 201 satu 409', statuses[0] === 201 && statuses[1] === 409, `status ${statuses.join(',')}`)
    assert('total media tersimpan tetap 6 (tidak melebihi batas)', payload.stores.media.filter((m: any) => String(m.invitation) === '103').length === 6)
    assert('advisory lock dipakai & dilepas', pool.events.some((e) => e.startsWith('lock:')) && pool.events.filter((e) => e.startsWith('unlock:')).length >= 2)
    assert('hanya satu update photos ke 6 elemen', payload.calls.filter((c: any) => c.op === 'update' && c.args.collection === 'invitations').length === 1 && payload.calls.find((c: any) => c.op === 'update' && c.args.collection === 'invitations')?.args?.data?.photos?.length === 6)
  }

  // Rollback saat attach gagal
  {
    const setup = makeInvitationSetup({ id: 104 })
    const payload = createMockPayload({ invitations: [setup.doc], failUpdateCollections: ['invitations'] })
    const res = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload, body: uploadBody(pngBuffer) }))
    assert('attach foto gagal -> 500 generik', res.status === 500 && (await res.json()).error === 'Gagal menyimpan foto. Silakan coba lagi.')
    const createdMedia = payload.calls.find((c: any) => c.op === 'create' && c.args.collection === 'media')
    assert('rollback menghapus media baru', Boolean(createdMedia) && payload.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'media') && payload.stores.media.length === 0)
  }

  // Rollback saat varian tidak lengkap
  {
    const setup = makeInvitationSetup({ id: 105 })
    const payload = createMockPayload({
      invitations: [setup.doc],
      mediaCreateOverride: (args, id) => ({
        id,
        alt: args.data.alt,
        invitation: args.data.invitation,
        filename: args.file.name,
        url: `/media/${args.file.name}`,
        sizes: {},
      }),
    })
    const res = await mediaUpload.handler(makeReq({ path: '/invitations/editor/media', headers: byHeaders(setup.token), payload, body: uploadBody(pngBuffer) }))
    assert('varian thumbnail/hero tidak ada -> 500 + rollback', res.status === 500 && payload.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'media'))
  }

  // --- DELETE media ---
  {
    const setup = makeInvitationSetup({ id: 106, status: 'draft' })
    const ownMedia = makePhotoDoc(700, 106, 'own.webp')
    const foreignMedia = makePhotoDoc(701, 999, 'foreign.webp')
    setup.doc.photos = [ownMedia]

    const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kala-inv-del-'))
    const savedMediaDir = process.env.INVITATION_MEDIA_DIR
    const savedMediaPublicUrl = process.env.MEDIA_PUBLIC_URL
    const savedMediaCdnUrl = process.env.MEDIA_CDN_URL
    const savedToken = process.env.CLOUDFLARE_API_TOKEN
    const savedZone = process.env.CLOUDFLARE_ZONE_ID
    const originalFetch = globalThis.fetch
    const fetched: any[] = []
    process.env.INVITATION_MEDIA_DIR = mediaRoot
    process.env.MEDIA_PUBLIC_URL = 'https://media.kala.test'
    delete process.env.MEDIA_CDN_URL
    process.env.CLOUDFLARE_API_TOKEN = 'tok-del'
    process.env.CLOUDFLARE_ZONE_ID = 'zone-del'
    ;(globalThis as any).fetch = async (url: any, init: any) => {
      fetched.push({ url: String(url), init })
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    try {
      for (const name of ['own.webp', 'own-400x300.webp', 'own-1200x630.webp', 'foreign.webp']) {
        fs.writeFileSync(path.join(mediaRoot, name), 'x')
      }

      const payload = createMockPayload({ invitations: [setup.doc], media: [ownMedia, foreignMedia] })

      // IDOR: token undangan 106 mencoba hapus media milik 999
      const idorRes = await mediaDelete.handler(
        makeReq({
          path: '/invitations/editor/media/701',
          method: 'DELETE',
          headers: byHeaders(setup.token),
          payload,
          routeParams: { id: '701' },
        })
      )
      assert('IDOR: hapus media undangan lain ditolak 404 generik', idorRes.status === 404 && (await idorRes.json()).error === 'Foto tidak ditemukan.')
      assert('IDOR: media & file undangan lain tidak tersentuh', payload.calls.filter((c: any) => c.op === 'delete').length === 0 && fs.existsSync(path.join(mediaRoot, 'foreign.webp')))

      // route id tidak aman
      const badIdRes = await mediaDelete.handler(
        makeReq({
          path: '/invitations/editor/media/..',
          method: 'DELETE',
          headers: byHeaders(setup.token),
          payload,
          routeParams: { id: '../own.webp' },
        })
      )
      assert('route id tidak aman -> 404', badIdRes.status === 404)

      // hapus foto sendiri
      const okRes = await mediaDelete.handler(
        makeReq({
          path: '/invitations/editor/media/700',
          method: 'DELETE',
          headers: byHeaders(setup.token),
          payload,
          routeParams: { id: '700' },
        })
      )
      const okJson = await okRes.json()
      assert('hapus foto sendiri -> 200 ok', okRes.status === 200 && okJson.status === 'ok', `status ${okRes.status}`)
      assert('foto dilepas dari invitation.photos', payload.calls.some((c: any) => c.op === 'update' && c.args.collection === 'invitations' && Array.isArray(c.args.data.photos) && c.args.data.photos.length === 0))
      assert('media doc dihapus overrideAccess true', payload.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'media' && c.args.id === 700 && c.args.overrideAccess === true))
      assert('semua varian file terhapus di disk', !fs.existsSync(path.join(mediaRoot, 'own.webp')) && !fs.existsSync(path.join(mediaRoot, 'own-400x300.webp')) && !fs.existsSync(path.join(mediaRoot, 'own-1200x630.webp')))
      assert('file media undangan lain tetap ada', fs.existsSync(path.join(mediaRoot, 'foreign.webp')))
      assert('purge cache media dipanggil saat hapus', fetched.some((f) => JSON.parse(f.init.body).files.some((u: string) => u.includes('/media/own.webp'))))
      assert('audit media_deleted tercatat', payload.auditLogs().some((l: any) => l.action === 'media_deleted' && l.meta?.media_deleted === 1))

      // not found
      const notFound = await mediaDelete.handler(
        makeReq({ path: '/invitations/editor/media/9999', method: 'DELETE', headers: byHeaders(setup.token), payload, routeParams: { id: '9999' } })
      )
      assert('hapus media tidak ada -> 404', notFound.status === 404)
    } finally {
      ;(globalThis as any).fetch = originalFetch
      if (savedMediaDir === undefined) delete process.env.INVITATION_MEDIA_DIR
      else process.env.INVITATION_MEDIA_DIR = savedMediaDir
      if (savedMediaPublicUrl === undefined) delete process.env.MEDIA_PUBLIC_URL
      else process.env.MEDIA_PUBLIC_URL = savedMediaPublicUrl
      if (savedMediaCdnUrl === undefined) delete process.env.MEDIA_CDN_URL
      else process.env.MEDIA_CDN_URL = savedMediaCdnUrl
      if (savedToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN
      else process.env.CLOUDFLARE_API_TOKEN = savedToken
      if (savedZone === undefined) delete process.env.CLOUDFLARE_ZONE_ID
      else process.env.CLOUDFLARE_ZONE_ID = savedZone
      fs.rmSync(mediaRoot, { recursive: true, force: true })
    }
  }

  // Media pustaka tanpa `media.invitation` tetapi tercantum di `invitation.photos`
  // (admin legacy) boleh dihapus editor (H-1).
  {
    const setup = makeInvitationSetup({ id: 109, status: 'draft' })
    const legacy = {
      id: 711,
      alt: 'Legacy',
      invitation: null,
      filename: 'legacy.webp',
      url: '/media/legacy.webp',
      sizes: {},
      width: 100,
      height: 100,
    }
    setup.doc.photos = [legacy]
    const payload = createMockPayload({ invitations: [setup.doc], media: [legacy] })
    const res = await mediaDelete.handler(
      makeReq({
        path: '/invitations/editor/media/711',
        method: 'DELETE',
        headers: byHeaders(setup.token),
        payload,
        routeParams: { id: '711' },
      })
    )
    assert('hapus media pustaka di photos walau media.invitation kosong -> 200', res.status === 200)
    assert('media legacy benar-benar dihapus', payload.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'media' && c.args.id === 711))
  }

  // --- PATCH photos ---
  {
    const setupA = makeInvitationSetup({ id: 107 })
    const setupB = makeInvitationSetup({ id: 108, customerSlug: 'undangan-b' })
    const m1 = makePhotoDoc(31, 107)
    const m2 = makePhotoDoc(32, 107)
    const m3 = makePhotoDoc(33, 107)
    const foreign = makePhotoDoc(34, 108)
    setupA.doc.photos = [m1, m2, m3]
    setupB.doc.photos = [foreign]
    const headersA = byHeaders(setupA.token)

    const basePayload = () =>
      createMockPayload({
        invitations: [setupA.doc, setupB.doc],
        media: [m1, m2, m3, foreign],
      })

    const pNotArray = basePayload()
    const rNotArray = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: headersA, payload: pNotArray, body: { photo_ids: 'x' } }))
    assert('PATCH photos body bukan array -> 400', rNotArray.status === 400)

    const pDup = basePayload()
    const rDup = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: headersA, payload: pDup, body: { photo_ids: [31, 31] } }))
    assert('PATCH photos duplikat -> 400', rDup.status === 400 && !pDup.calls.some((c: any) => c.op === 'update'))

    const pMany = basePayload()
    const rMany = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: headersA, payload: pMany, body: { photo_ids: [31, 32, 33, 34, 35, 36, 37] } }))
    assert('PATCH photos > 6 -> 400', rMany.status === 400)

    const pForeign = basePayload()
    const rForeign = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: headersA, payload: pForeign, body: { photo_ids: [31, 32, 34] } }))
    assert('PATCH photos berisi foto undangan lain -> 404 (IDOR)', rForeign.status === 404 && !pForeign.calls.some((c: any) => c.op === 'update'))

    const pSubset = basePayload()
    const rSubset = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: headersA, payload: pSubset, body: { photo_ids: [31, 32] } }))
    assert('PATCH photos tidak lengkap -> 400', rSubset.status === 400)

    const pOk = basePayload()
    const rOk = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: headersA, payload: pOk, body: { photo_ids: [33, 31, 32] } }))
    const okJson = await rOk.json()
    const updateArgs = pOk.calls.find((c: any) => c.op === 'update' && c.args.collection === 'invitations')?.args
    assert('PATCH photos reorder sukses -> 200', rOk.status === 200 && okJson.status === 'ok')
    assert('urutan foto dipertahankan [33,31,32]', JSON.stringify(updateArgs?.data?.photos) === JSON.stringify([33, 31, 32]))
    assert('respons memuat urutan foto baru', JSON.stringify(okJson.invitation?.photos?.map((p: any) => p.id)) === JSON.stringify([33, 31, 32]))
    assert('audit photos_reordered tercatat', pOk.auditLogs().some((l: any) => l.action === 'photos_reordered'))

    const pNoAuth = basePayload()
    const rNoAuth = await photosPatch.handler(makeReq({ path: '/invitations/editor/photos', method: 'PATCH', headers: byHeaders(), payload: pNoAuth, body: { photo_ids: [31, 32, 33] } }))
    assert('PATCH photos tanpa token -> 401', rNoAuth.status === 401)
  }

  // PATCH photos dengan media pustaka tanpa pemilik (di photos) diterima; media
  // milik undangan lain tetap 404 walau tercantum di photos (anti-IDOR).
  {
    const setup = makeInvitationSetup({ id: 110 })
    const legacy1 = { id: 41, alt: 'L1', invitation: null, filename: 'l1.webp', url: '/media/l1.webp', sizes: {} }
    const legacy2 = { id: 42, alt: 'L2', invitation: null, filename: 'l2.webp', url: '/media/l2.webp', sizes: {} }
    const foreign = { id: 43, alt: 'F', invitation: 999, filename: 'f.webp', url: '/media/f.webp', sizes: {} }
    setup.doc.photos = [legacy1, legacy2]
    const p = createMockPayload({ invitations: [setup.doc], media: [legacy1, legacy2, foreign] })
    const r = await photosPatch.handler(
      makeReq({
        path: '/invitations/editor/photos',
        method: 'PATCH',
        headers: byHeaders(setup.token),
        payload: p,
        body: { photo_ids: [42, 41] },
      })
    )
    assert('PATCH photos reorder media pustaka tanpa invitation -> 200', r.status === 200 && (await r.json()).status === 'ok')

    const setup2 = makeInvitationSetup({ id: 111 })
    setup2.doc.photos = [foreign]
    const p2 = createMockPayload({ invitations: [setup2.doc], media: [foreign] })
    const r2 = await photosPatch.handler(
      makeReq({
        path: '/invitations/editor/photos',
        method: 'PATCH',
        headers: byHeaders(setup2.token),
        payload: p2,
        body: { photo_ids: [43] },
      })
    )
    assert('PATCH photos media milik undangan lain di photos tetap 404 (IDOR)', r2.status === 404)
  }

  // -------------------------------------------------------------------------
  // E. Session & publish (tanggal, purge, DTO, slug tetap tidak bisa diubah)
  // -------------------------------------------------------------------------
  console.log('\n--- E. Session & Publish (tanggal WIB, purge, DTO) ---')

  {
    const dto = toEditorSessionDto(
      {
        customerSlug: 'bunda-ani',
        photos: [
          {
            id: 9,
            alt: 'Foto',
            url: '/media/a.webp',
            sizes: { thumbnail: { url: '/media/a-thumb.webp' }, hero: { url: '/media/a-hero.webp' } },
            width: 1200,
            height: 800,
          },
        ],
      },
      { today: '2026-12-27' }
    )
    const photo = dto.photos[0]
    assert(
      'DTO editor photos memuat id, url, thumbnail_url, hero_url, alt, width, height',
      photo.id === 9 &&
        photo.url === '/media/a.webp' &&
        photo.thumbnail_url === '/media/a-thumb.webp' &&
        photo.hero_url === '/media/a-hero.webp' &&
        photo.alt === 'Foto' &&
        photo.width === 1200 &&
        photo.height === 800
    )
  }

  const withPurgeFetch = async (fn: (fetched: any[]) => Promise<void>) => {
    const savedToken = process.env.CLOUDFLARE_API_TOKEN
    const savedZone = process.env.CLOUDFLARE_ZONE_ID
    const originalFetch = globalThis.fetch
    const fetched: any[] = []
    process.env.CLOUDFLARE_API_TOKEN = 'tok-session'
    process.env.CLOUDFLARE_ZONE_ID = 'zone-session'
    ;(globalThis as any).fetch = async (url: any, init: any) => {
      fetched.push({ url: String(url), init })
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    try {
      await fn(fetched)
    } finally {
      ;(globalThis as any).fetch = originalFetch
      if (savedToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN
      else process.env.CLOUDFLARE_API_TOKEN = savedToken
      if (savedZone === undefined) delete process.env.CLOUDFLARE_ZONE_ID
      else process.env.CLOUDFLARE_ZONE_ID = savedZone
    }
  }

  await withPurgeFetch(async (fetched) => {
    const today = todayWib()
    const yesterday = addDaysWib(today, -1)
    const tomorrow = addDaysWib(today, 1)

    // publish tanggal kemarin ditolak, hari ini WIB diterima
    const pastSetup = makeInvitationSetup({ id: 201, status: 'draft', eventDate: yesterday })
    const pastPayload = createMockPayload({ invitations: [pastSetup.doc] })
    const pastRes = await editorPublish.handler(
      makeReq({ path: '/invitations/editor/publish', method: 'POST', headers: byHeaders(pastSetup.token), payload: pastPayload, body: {} })
    )
    assert('publish tanggal kemarin WIB ditolak 400', pastRes.status === 400 && !pastPayload.calls.some((c: any) => c.op === 'update'))

    const todaySetup = makeInvitationSetup({ id: 202, status: 'draft', eventDate: today })
    const todayPayload = createMockPayload({
      invitations: [todaySetup.doc],
      updateInvitationResult: ({ current, args }) => ({
        ...current,
        ...args.data,
        status: 'published',
        publishedAt: '2026-12-27T00:00:00.000Z',
        purgeAt: computePurgeAt(current.eventDate).toISOString(),
        draftExpiresAt: null,
      }),
    })
    const todayRes = await editorPublish.handler(
      makeReq({ path: '/invitations/editor/publish', method: 'POST', headers: byHeaders(todaySetup.token), payload: todayPayload, body: {} })
    )
    const todayJson = await todayRes.json()
    assert('publish tanggal hari ini WIB diterima 200', todayRes.status === 200 && todayJson.invitation?.status === 'published')
    assert('publish menghitung purge_at = event+60 hari WIB', todayJson.invitation?.purge_at === computePurgeAt(today).toISOString())
    assert('publish mengosongkan draft_expires_at', todayJson.invitation?.draft_expires_at === null)
    assert('publish memicu purge cache halaman', fetched.some((f) => JSON.parse(f.init.body).files.includes('https://kala.test/undangan/bunda-ani')))

    // PATCH draft boleh tanpa event_date
    const draftSetup = makeInvitationSetup({ id: 203, status: 'draft', eventDate: null })
    draftSetup.doc.photos = []
    const draftPayload = createMockPayload({
      invitations: [draftSetup.doc],
      updateInvitationResult: ({ current, args }) => ({
        ...current,
        ...args.data,
        eventDate: args.data.eventDate === undefined ? current.eventDate : args.data.eventDate,
      }),
    })
    const draftRes = await editorPatch.handler(
      makeReq({ path: '/invitations/editor/session', method: 'PATCH', headers: byHeaders(draftSetup.token), payload: draftPayload, body: { event_date: '', event_title: 'Judul Baru' } })
    )
    const draftJson = await draftRes.json()
    assert('draft boleh tanpa tanggal (PATCH 200)', draftRes.status === 200 && draftJson.invitation?.event_date === null && draftJson.invitation?.event_title === 'Judul Baru')
    assert('PATCH draft tidak memicu purge halaman publik', fetched.length === 1)

    // H-4: draft pelanggan tidak boleh diisi tanggal lampau
    const draftPastPayload = createMockPayload({ invitations: [draftSetup.doc] })
    const draftPastRes = await editorPatch.handler(
      makeReq({ path: '/invitations/editor/session', method: 'PATCH', headers: byHeaders(draftSetup.token), payload: draftPastPayload, body: { event_date: yesterday } })
    )
    const draftPastJson = await draftPastRes.json()
    assert('PATCH draft tanggal lampau ditolak 400', draftPastRes.status === 400 && String(draftPastJson.error).includes('sudah lewat') && !draftPastPayload.calls.some((c: any) => c.op === 'update'))

    // PATCH published: ubah tanggal ke depan -> purge_at dihitung ulang + purge cache
    const pubSetup = makeInvitationSetup({ id: 204, status: 'published', eventDate: tomorrow })
    const newDate = addDaysWib(tomorrow, 5)
    const pubPayload = createMockPayload({
      invitations: [pubSetup.doc],
      updateInvitationResult: ({ current, args }) => ({
        ...current,
        ...args.data,
        purgeAt: computePurgeAt(args.data.eventDate || current.eventDate).toISOString(),
      }),
    })
    const pubRes = await editorPatch.handler(
      makeReq({ path: '/invitations/editor/session', method: 'PATCH', headers: byHeaders(pubSetup.token), payload: pubPayload, body: { event_date: newDate } })
    )
    const pubJson = await pubRes.json()
    assert('ubah tanggal published menghitung ulang purge_at', pubRes.status === 200 && pubJson.invitation?.purge_at === computePurgeAt(newDate).toISOString())
    assert('PATCH published memicu purge cache halaman', fetched.length >= 2 && JSON.parse(fetched[fetched.length - 1].init.body).files.includes('https://kala.test/undangan/bunda-ani'))

    // PATCH published: tanggal lampau ditolak; tanggal acara sudah lewat ditolak hubungi admin
    const pubPastPayload = createMockPayload({ invitations: [pubSetup.doc] })
    const pubPastRes = await editorPatch.handler(
      makeReq({ path: '/invitations/editor/session', method: 'PATCH', headers: byHeaders(pubSetup.token), payload: pubPastPayload, body: { event_date: yesterday } })
    )
    assert('ubah tanggal published ke lampau ditolak 400', pubPastRes.status === 400 && !pubPastPayload.calls.some((c: any) => c.op === 'update'))

    const alreadyPast = makeInvitationSetup({ id: 205, status: 'published', eventDate: '2020-01-01' })
    const alreadyPastPayload = createMockPayload({ invitations: [alreadyPast.doc] })
    const alreadyPastRes = await editorPatch.handler(
      makeReq({ path: '/invitations/editor/session', method: 'PATCH', headers: byHeaders(alreadyPast.token), payload: alreadyPastPayload, body: { event_date: tomorrow } })
    )
    const alreadyJson = await alreadyPastRes.json()
    assert('acara sudah lewat -> pelanggan ditolak dengan pesan hubungi admin', alreadyPastRes.status === 400 && String(alreadyJson.error).includes('Hubungi admin'))

    // field terlarang tetap ditolak (slug cannot be changed)
    for (const forbidden of ['customer_slug', 'status', 'edit_token_hash', 'published_at', 'purge_at']) {
      const p = createMockPayload({ invitations: [draftSetup.doc] })
      const r = await editorPatch.handler(
        makeReq({ path: '/invitations/editor/session', method: 'PATCH', headers: byHeaders(draftSetup.token), payload: p, body: { [forbidden]: 'x' } })
      )
      assert(`PATCH session menolak field "${forbidden}" -> 400`, r.status === 400 && !p.calls.some((c: any) => c.op === 'update'))
    }
  })

  // Slug tetap immutable setelah publish (hook koleksi)
  {
    const beforeChange = Invitations.hooks!.beforeChange![0] as any
    await expectRejects(
      () =>
        beforeChange({
          data: { customerSlug: 'slug-baru' },
          originalDoc: {
            id: 1,
            status: 'published',
            customerSlug: 'slug-lama',
            eventDate: '2099-01-01',
            editTokenHash: hashEditToken(generateEditToken(), TEST_PEPPER),
          },
          operation: 'update',
          req: { payload: createMockPayload(), context: {}, user: undefined },
        }),
      'slug tidak bisa diubah setelah publish (hook)',
      (err) => String(err?.message || '').includes('tidak dapat diubah setelah')
    )
  }

  // -------------------------------------------------------------------------
  // F. Integrasi DB (hanya jika PostgreSQL lokal tersedia)
  // -------------------------------------------------------------------------
  console.log('\n--- F. Integrasi Database (Kondisional) ---')
  const dbStatus = await checkLocalDatabase()
  if (!dbStatus.available) {
    skipped += 1
    console.log(`â­ï¸  SKIP: Test integrasi DB Fase 3 (upload/delete nyata + varian) dilewati â€” ${dbStatus.reason}`)
    console.log('    Jalankan ulang saat PostgreSQL lokal aktif; tidak ada hasil palsu.')
  } else {
    try {
      await runDbIntegration()
    } catch (err: any) {
      failed += 1
      console.error('âŒ GAGAL: Integrasi DB Fase 3 error:', err?.message || err)
    }
  }

  // -------------------------------------------------------------------------
  // Ringkasan
  // -------------------------------------------------------------------------
  console.log('\n========================================================================================')
  console.log(`Ringkasan: ${passed} lulus, ${failed} gagal, ${skipped} seksi dilewati (DB).`)
  if (failed > 0) {
    console.error('ðŸš¨ TEST FASE 3 GAGAL!')
    console.log('========================================================================================\n')
    process.exit(1)
  } else {
    console.log(
      'ðŸŽ‰ SEMUA TEST NON-DB FASE 3 LULUS.' +
        (skipped > 0 ? ' (Integrasi DB belum diverifikasi lokal.)' : '')
    )
    console.log('========================================================================================\n')
    process.exit(0)
  }
}

function parseDatabaseUri(): { host: string; port: number } | null {
  const uri = process.env.DATABASE_URI
  if (!uri) return null
  try {
    const parsed = new URL(uri)
    return { host: parsed.hostname, port: Number(parsed.port || 5432) }
  } catch {
    return null
  }
}

async function checkLocalDatabase(): Promise<{ available: boolean; reason: string }> {
  const cfg = parseDatabaseUri()
  if (!cfg) return { available: false, reason: 'DATABASE_URI tidak diset/tidak valid.' }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1'])
  if (!localHosts.has(cfg.host)) {
    return {
      available: false,
      reason: `DATABASE_URI mengarah ke host non-lokal (${cfg.host}); test DB sengaja tidak dijalankan untuk keamanan.`,
    }
  }
  return await new Promise((resolve) => {
    const socket = net.connect({ host: cfg.host, port: cfg.port })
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
    socket.once('connect', () => done(true, 'tersambung'))
    socket.once('timeout', () =>
      done(false, `PostgreSQL lokal tidak merespons di ${cfg.host}:${cfg.port} (timeout).`)
    )
    socket.once('error', (err: any) =>
      done(
        false,
        `PostgreSQL lokal tidak tersedia di ${cfg.host}:${cfg.port} (${err?.code || err?.message || 'error'}).`
      )
    )
  })
}

/**
 * Integrasi DB nyata (hanya saat PostgreSQL lokal aktif):
 * - buat undangan draft, upload gambar nyata lewat pipeline media + Payload Local API,
 *   verifikasi media doc + `thumbnail`/`hero` + EXIF hilang, lalu hapus + cek file varian.
 */
async function runDbIntegration(): Promise<void> {
  const payloadMod = await import('payload')
  const configMod = await import('../payload.config')
  const payload: any = await payloadMod.getPayload({ config: await configMod.default })
  const slug = `phase3-test-${Date.now().toString(36)}`.slice(0, 40)
  const token = generateEditToken()
  const hash = hashEditToken(token, TEST_PEPPER)
  let invitationId: string | number | null = null
  let mediaId: string | number | null = null
  try {
    const invitation = await payload.create({
      collection: 'invitations',
      data: {
        customerName: 'Test Phase 3',
        customerSlug: slug,
        status: 'draft',
        templateId: 'kala-01',
        editTokenHash: hash,
      } as any,
      overrideAccess: true,
    })
    invitationId = invitation.id

    const png = await sharp({
      create: { width: 180, height: 120, channels: 3, background: { r: 10, g: 120, b: 200 } },
    })
      .png()
      .toBuffer()
    const processed = await processInvitationImage(png)
    const media = await payload.create({
      collection: 'media',
      data: { alt: 'Foto test fase 3', invitation: invitation.id },
      file: {
        data: processed.buffer,
        mimetype: 'image/webp',
        name: `p3-${Date.now()}.webp`,
        size: processed.buffer.length,
      },
      overrideAccess: true,
    })
    mediaId = media.id
    assert(
      'DB: media tersimpan + varian thumbnail & hero',
      Boolean(media?.sizes?.thumbnail?.filename) && Boolean(media?.sizes?.hero?.filename)
    )
    const meta = await sharp(path.join(process.cwd(), 'public/media', media.filename)).metadata()
    assert('DB: file tersimpan WebP tanpa EXIF', meta.format === 'webp' && !meta.exif)

    await payload.update({
      collection: 'invitations',
      id: invitation.id,
      data: { photos: [media.id] } as any,
      overrideAccess: true,
    })
    const result = await deleteInvitationMedia({ payload, media })
    mediaId = null
    assert('DB: hapus media menghapus doc + varian disk', result.docDeleted === true && result.filesFailed === 0)
  } finally {
    if (mediaId) {
      try {
        await payload.delete({ collection: 'media', id: mediaId, overrideAccess: true })
      } catch {}
    }
    if (invitationId) {
      try {
        await payload.delete({ collection: 'invitations', id: invitationId, overrideAccess: true })
      } catch {}
    }
  }
}

run().catch((err) => {
  console.error('Fatal error test Fase 3:', err)
  process.exit(1)
})
