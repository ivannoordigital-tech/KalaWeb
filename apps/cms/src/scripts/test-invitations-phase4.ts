/**
 * Test Suite Fase 4 — Undangan Digital Kala (RSVP publik, persetujuan privasi,
 * rekap & hard delete, anti-spam).
 *
 * Semua bagian berjalan TANPA database:
 * - Validasi ketat & sanitasi body RSVP, honeypot, DTO publik/editor.
 * - Verifikasi Turnstile (mock fetch; secret kosong -> skip).
 * - Endpoint CMS dengan mock Payload (auth, 404/410, consent, honeypot, create
 *   overrideAccess, rate limit slug 429, GET publik/editor, DELETE IDOR -> 404,
 *   hard delete + audit tanpa PII + purge cache).
 * - by-slug menyertakan rsvps publik aman.
 * - Pemeriksaan skema koleksi `invitation-rsvps` (tanpa deleted_at/IP).
 *
 * Integrasi DB nyata (jika ada) di-skip jujur bila PostgreSQL lokal tidak aktif.
 * Jalankan: npm run test:invitations:phase4 --workspace=cms-kala
 */
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { InvitationRsvps } from '../collections/InvitationRsvps'
import { INVITATION_RSVPS_COLLECTION } from '../lib/invitations/constants'
import {
  RSVP_PUBLIC_LIST_LIMIT,
  checkSlugRsvpRateLimit,
  computeRsvpCounts,
  isHoneypotFilled,
  mapPublicRsvps,
  resetSlugRsvpRateLimit,
  toPublicRsvpDto,
  validateRsvpSubmission,
} from '../lib/invitations/rsvp'
import { containsRsvpLink } from '../lib/invitations/validators'
import {
  TURNSTILE_VERIFY_URL,
  isTurnstileConfigured,
  verifyTurnstileToken,
} from '../lib/invitations/turnstile'
import { invitationsRsvpEndpoints } from '../endpoints/invitationsRsvp'
import { invitationsInternalEndpoints } from '../endpoints/invitationsInternal'
import { generateEditToken, hashEditToken } from '../lib/invitations/token'
import { computePurgeAt } from '../lib/invitations/wib'

// ---------------------------------------------------------------------------
// Lingkungan test (nilai khusus test; bukan secret produksi)
// ---------------------------------------------------------------------------
const TEST_PEPPER = 'test-pepper-undangan-phase4-minimal-32-karakter-2026'
const TEST_PROXY_KEY = 'test-proxy-key-undangan-phase4-minimal-32-karakter-2026'
process.env.INVITATION_TOKEN_PEPPER = TEST_PEPPER
process.env.INVITATION_INTERNAL_SECRET = TEST_PROXY_KEY
process.env.INVITATION_PUBLIC_BASE_URL = 'https://kala.test'
delete process.env.TURNSTILE_SECRET_KEY
delete process.env.CLOUDFLARE_API_TOKEN
delete process.env.CLOUDFLARE_ZONE_ID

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

const PROXY_HEADERS = { 'x-kala-proxy-key': TEST_PROXY_KEY }
const OTHER_TOKEN = generateEditToken()
const OWNER_TOKEN = generateEditToken()
const OWNER_HASH = hashEditToken(OWNER_TOKEN, TEST_PEPPER)
const OTHER_HASH = hashEditToken(OTHER_TOKEN, TEST_PEPPER)

const FUTURE_PURGE = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString()
const PAST_PURGE = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()

const OWNER_INVITATION = {
  id: 11,
  customerSlug: 'bunda-ani',
  status: 'published',
  editTokenHash: OWNER_HASH,
  purgeAt: FUTURE_PURGE,
  publishedAt: new Date().toISOString(),
  templateId: 'kala-01',
  eventTitle: 'Selamat Ulang Tahun Aisyah',
  celebratedName: 'Aisyah',
  eventDate: '2027-01-15',
  locationName: 'Surabaya',
  mapsUrl: 'https://maps.app.goo.gl/abc',
  photos: [],
}
const OTHER_INVITATION = {
  id: 22,
  customerSlug: 'keluarga-budi',
  status: 'published',
  editTokenHash: OTHER_HASH,
  purgeAt: FUTURE_PURGE,
  publishedAt: new Date().toISOString(),
  templateId: 'kala-01',
  eventTitle: 'Acara Budi',
  eventDate: '2027-02-01',
}

// ---------------------------------------------------------------------------
// Mock Payload & request
// ---------------------------------------------------------------------------
interface MockConfig {
  invitations?: any[]
  tombstones?: any[]
  rsvps?: any[]
}

function createMockPayload(config: MockConfig = {}) {
  const calls: Array<{ op: string; args: any }> = []
  const stores: Record<string, any[]> = {
    invitations: [...(config.invitations || [])],
    'invitation-rsvps': [...(config.rsvps || [])],
    'invitation-tombstones': [...(config.tombstones || [])],
    'invitation-audit-logs': [],
  }
  let nextId = 900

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
        (d) =>
          String(d.invitation) === String(target) ||
          String(d.invitation?.id) === String(target)
      )
    }
    return out
  }

  const payload: any = {
    calls,
    stores,
    deletes: () => calls.filter((c: any) => c.op === 'delete'),
    creates: () => calls.filter((c: any) => c.op === 'create'),
    async find(args: any) {
      calls.push({ op: 'find', args })
      let docs = filterWhere(stores[args.collection] || [], args.where)
      if (args.sort === '-createdAt') {
        docs = [...docs].sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        )
      }
      const limited = args.limit !== undefined ? docs.slice(0, args.limit) : docs
      return { docs: limited, totalDocs: docs.length }
    },
    async count(args: any) {
      calls.push({ op: 'count', args })
      return { totalDocs: filterWhere(stores[args.collection] || [], args.where).length }
    },
    async findByID(args: any) {
      calls.push({ op: 'findByID', args })
      const found = (stores[args.collection] || []).find(
        (d) => String(d.id) === String(args.id)
      )
      return found || null
    },
    async create(args: any) {
      calls.push({ op: 'create', args })
      const doc = {
        id: nextId++,
        createdAt: new Date().toISOString(),
        ...args.data,
      }
      stores[args.collection] = [...(stores[args.collection] || []), doc]
      return doc
    },
    async delete(args: any) {
      calls.push({ op: 'delete', args })
      const store = stores[args.collection] || []
      const index = store.findIndex((d) => String(d.id) === String(args.id))
      if (index < 0) {
        const err: any = new Error('Dokumen tidak ditemukan')
        err.status = 404
        throw err
      }
      const [removed] = store.splice(index, 1)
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
  routeParams?: Record<string, any>
}): any {
  return {
    url: `http://localhost/api${opts.path}`,
    method: (opts.method || 'POST').toUpperCase(),
    headers: makeHeaders(opts.headers || {}),
    payload: opts.payload,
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

const postRsvp = findEndpoint(invitationsRsvpEndpoints as any[], 'post', '/invitations/public/rsvp')
const getPublicRsvps = findEndpoint(invitationsRsvpEndpoints as any[], 'get', '/invitations/public/rsvps')
const getEditorRsvps = findEndpoint(invitationsRsvpEndpoints as any[], 'get', '/invitations/editor/rsvps')
const deleteEditorRsvp = findEndpoint(invitationsRsvpEndpoints as any[], 'delete', '/invitations/editor/rsvps/:id')
const getBySlug = findEndpoint(invitationsInternalEndpoints as any[], 'get', '/invitations/public/by-slug')

const validBody = (overrides: Record<string, unknown> = {}) => ({
  slug: 'bunda-ani',
  guest_name: 'Budi Santoso',
  attendance: 'hadir',
  message: 'Semoga sehat selalu',
  consent: true,
  website: '',
  ...overrides,
})

async function run() {
  console.log('========================================================================')
  console.log('TEST FASE 4 - UNDANGAN DIGITAL KALA (RSVP PUBLIK, REKAP & HARD DELETE)')
  console.log('========================================================================\n')

  // -------------------------------------------------------------------------
  // A. Validasi & sanitasi
  // -------------------------------------------------------------------------
  console.log('--- A. Validasi & sanitasi body RSVP ---')
  {
    const ok = validateRsvpSubmission(validBody(), new Date('2026-12-27T05:00:00.000Z'))
    assert('body valid diterima', ok.ok === true)
    if (ok.ok) {
      assert('guestName di-trim', ok.data.guestName === 'Budi Santoso')
      assert('consentAt diisi server dari now', ok.data.consentAt === '2026-12-27T05:00:00.000Z')
      assert('attendance enum tersimpan', ok.data.attendance === 'hadir')
    }

    const noConsent = validateRsvpSubmission(validBody({ consent: false }))
    assert('consent false ditolak 400', noConsent.ok === false && noConsent.status === 400)
    const missingConsent = validateRsvpSubmission(validBody({ consent: undefined }))
    assert('consent kosong ditolak 400', missingConsent.ok === false && missingConsent.status === 400)
    const truthyConsent = validateRsvpSubmission(validBody({ consent: 'true' }))
    assert('consent string "true" ditolak (harus boolean true)', truthyConsent.ok === false)

    const emptyName = validateRsvpSubmission(validBody({ guest_name: '   ' }))
    assert('nama kosong ditolak 400', emptyName.ok === false && emptyName.status === 400)
    const longName = validateRsvpSubmission(validBody({ guest_name: 'a'.repeat(81) }))
    assert('nama > 80 ditolak 400', longName.ok === false && longName.status === 400)
    const maxName = validateRsvpSubmission(validBody({ guest_name: 'a'.repeat(80) }))
    assert('nama 80 diterima', maxName.ok === true)
    const numberName = validateRsvpSubmission(validBody({ guest_name: 123 }))
    assert('nama bukan string ditolak 400', numberName.ok === false && numberName.status === 400)

    const badAttendance = validateRsvpSubmission(validBody({ attendance: 'mungkin' }))
    assert('attendance tidak dikenal ditolak 400', badAttendance.ok === false && badAttendance.status === 400)
    const tidakHadir = validateRsvpSubmission(validBody({ attendance: 'tidak_hadir' }))
    assert('attendance tidak_hadir diterima', tidakHadir.ok === true)
    const missingAttendance = validateRsvpSubmission(validBody({ attendance: undefined }))
    assert('attendance kosong ditolak 400', missingAttendance.ok === false)

    const longMessage = validateRsvpSubmission(validBody({ message: 'a'.repeat(501) }))
    assert('ucapan > 500 ditolak 400', longMessage.ok === false && longMessage.status === 400)
    const maxMessage = validateRsvpSubmission(validBody({ message: 'a'.repeat(500) }))
    assert('ucapan 500 diterima', maxMessage.ok === true)
    const omittedMessage = validateRsvpSubmission(validBody({ message: undefined }))
    assert('ucapan opsional (undefined) -> string kosong', omittedMessage.ok === true && omittedMessage.data.message === '')
    const numberMessage = validateRsvpSubmission(validBody({ message: 42 }))
    assert('ucapan bukan string ditolak 400', numberMessage.ok === false)

    // L-1 (FR-R2): ucapan tidak boleh berisi link/URL jelas.
    const linkMessages = [
      'Lihat https://spam.example',
      'Kunjungi www.spam.example',
      'Hubungi wa.me/628123456789',
      'Info t.me/grupku',
      'Promo bit.ly/abc123',
      'Buka spam.com sekarang',
    ]
    for (const message of linkMessages) {
      const res = validateRsvpSubmission(validBody({ message }))
      assert(
        `ucapan berisi tautan ditolak 400: ${message.slice(0, 24)}`,
        res.ok === false && res.status === 400 && res.error === 'Ucapan tidak boleh berisi tautan.'
      )
    }
    const plainWithDots = validateRsvpSubmission(
      validBody({ message: 'Semoga sehat selalu. Sampai jumpa di acara. Doa terbaik, Bunda Ani.' })
    )
    assert('ucapan teks biasa bertitik tetap diterima', plainWithDots.ok === true)
    const plainNumbers = validateRsvpSubmission(
      validBody({ message: 'Anak kami umur 1 th. 2 bln, terima kasih doanya.' })
    )
    assert('ucapan dengan angka bertitik tetap diterima', plainNumbers.ok === true)
    assert('containsRsvpLink mendeteksi protokol/www/domain, bukan teks biasa', containsRsvpLink('http://x') && containsRsvpLink('www.x') && containsRsvpLink('a.co.id') && !containsRsvpLink('Semoga sehat selalu.'))

    const unknownField = validateRsvpSubmission(validBody({ email: 'a@b.c' }))
    assert('field asing (email) ditolak 400', unknownField.ok === false && unknownField.status === 400)
    const ipField = validateRsvpSubmission(validBody({ ip: '1.2.3.4', phone: '0812' }))
    assert('field asing (ip/phone) ditolak 400', ipField.ok === false)

    const invalidSlug = validateRsvpSubmission(validBody({ slug: 'Bunda Ani!' }))
    assert('slug invalid ditolak 404', invalidSlug.ok === false && invalidSlug.status === 404)
    const reservedSlug = validateRsvpSubmission(validBody({ slug: 'edit' }))
    assert('slug reserved ditolak 404', reservedSlug.ok === false && reservedSlug.status === 404)
    const arrayBody = validateRsvpSubmission([])
    assert('body array ditolak 400', arrayBody.ok === false && arrayBody.status === 400)

    const sanitized = validateRsvpSubmission(
      validBody({
        guest_name: '  Budi<svg onload=alert(1)> Santoso\u0000  ',
        message: 'Semoga <b>sehat</b> selalu\u0007',
      })
    )
    assert(
      'HTML & karakter kontrol dibuang dari nama/ucapan',
      sanitized.ok === true &&
        sanitized.data.guestName === 'Budi Santoso' &&
        sanitized.data.message === 'Semoga sehat selalu',
      sanitized.ok ? `${sanitized.data.guestName}|${sanitized.data.message}` : 'tidak ok'
    )
    const scriptName = validateRsvpSubmission(
      validBody({ guest_name: '<script>alert(1)</script>', message: '' })
    )
    assert('nama hanya berisi <script> ditolak (kosong setelah sanitasi)', scriptName.ok === false)
  }
  assert('isHoneypotFilled: terisi = true', isHoneypotFilled({ website: 'spam' }) === true)
  assert('isHoneypotFilled: kosong = false', isHoneypotFilled({ website: '' }) === false && isHoneypotFilled({}) === false)

  // -------------------------------------------------------------------------
  // B. Turnstile
  // -------------------------------------------------------------------------
  console.log('\n--- B. Verifikasi Turnstile (mock) ---')
  {
    let fetchCalls = 0
    const mockFetch = (async () => {
      fetchCalls += 1
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any
    const skip = await verifyTurnstileToken('token-apa-saja', {
      env: {},
      fetchImpl: mockFetch,
    })
    assert('secret kosong -> verifikasi dilewati tanpa fetch', skip.ok === true && skip.skipped === true && fetchCalls === 0)
    assert('isTurnstileConfigured false tanpa secret', isTurnstileConfigured({}) === false)

    const noToken = await verifyTurnstileToken('', {
      env: { TURNSTILE_SECRET_KEY: 'test-secret' },
      fetchImpl: mockFetch,
    })
    assert('secret diset + token kosong -> gagal tanpa fetch', noToken.ok === false && fetchCalls === 0)

    const calls: Array<{ url: string; init: any }> = []
    const okFetch = (async (url: any, init: any) => {
      calls.push({ url: String(url), init })
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any
    const valid = await verifyTurnstileToken('tok-valid', {
      env: { TURNSTILE_SECRET_KEY: 'test-secret' },
      fetchImpl: okFetch,
    })
    assert('token valid -> ok', valid.ok === true && valid.skipped === false)
    assert('POST ke endpoint siteverify Cloudflare', calls[0]?.url === TURNSTILE_VERIFY_URL && calls[0]?.init?.method === 'POST')
    const sentBody = String(calls[0]?.init?.body || '')
    assert(
      'body verifikasi memuat secret & response (form-urlencoded)',
      sentBody.includes('secret=test-secret') && sentBody.includes('response=tok-valid')
    )

    const invalid = await verifyTurnstileToken('tok-salah', {
      env: { TURNSTILE_SECRET_KEY: 'test-secret' },
      fetchImpl: (async () =>
        new Response(JSON.stringify({ success: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as any,
    })
    assert('token tidak valid (success:false) -> gagal', invalid.ok === false)

    const httpErr = await verifyTurnstileToken('tok', {
      env: { TURNSTILE_SECRET_KEY: 'test-secret' },
      fetchImpl: (async () => new Response('err', { status: 500 })) as any,
    })
    assert('siteverify non-2xx -> gagal (fail closed)', httpErr.ok === false)

    const netErr = await verifyTurnstileToken('tok', {
      env: { TURNSTILE_SECRET_KEY: 'test-secret' },
      fetchImpl: (async () => {
        throw new Error('network')
      }) as any,
    })
    assert('siteverify error jaringan -> gagal (fail closed)', netErr.ok === false)
  }

  // -------------------------------------------------------------------------
  // C. POST /api/invitations/public/rsvp
  // -------------------------------------------------------------------------
  console.log('\n--- C. Endpoint POST /api/invitations/public/rsvp ---')
  {
    const wrongKey = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: { 'x-kala-proxy-key': 'salah' },
        body: validBody(),
        payload: createMockPayload({ invitations: [OWNER_INVITATION] }),
      })
    )
    assert('proxy key salah -> 401', wrongKey.status === 401)

    const noConsentPayload = createMockPayload({ invitations: [OWNER_INVITATION] })
    const noConsentRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody({ consent: false }),
        payload: noConsentPayload,
      })
    )
    assert(
      'submit tanpa consent ditolak 400 & tidak create',
      noConsentRes.status === 400 && noConsentPayload.creates().length === 0
    )

    const linkPayload = createMockPayload({ invitations: [OWNER_INVITATION] })
    const linkRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody({ message: 'Kunjungi https://spam.example ya' }),
        payload: linkPayload,
      })
    )
    const linkJson = await linkRes.json()
    assert(
      'submit ucapan berisi tautan ditolak 400 & tidak create',
      linkRes.status === 400 && linkJson.error === 'Ucapan tidak boleh berisi tautan.' && linkPayload.creates().length === 0
    )

    const honeypotPayload = createMockPayload({ invitations: [OWNER_INVITATION] })
    const honeypotRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody({ website: 'http://spam.example' }),
        payload: honeypotPayload,
      })
    )
    const honeypotJson = await honeypotRes.json()
    assert(
      'honeypot terisi -> sukses palsu 200 tanpa payload.create',
      honeypotRes.status === 200 && honeypotJson.status === 'ok' && honeypotPayload.creates().length === 0
    )

    const draftPayload = createMockPayload({
      invitations: [{ ...OWNER_INVITATION, status: 'draft' }],
    })
    const draftRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody(),
        payload: draftPayload,
      })
    )
    assert('submit ke undangan draft -> 404 & tidak create', draftRes.status === 404 && draftPayload.creates().length === 0)

    const tombPayload = createMockPayload({
      invitations: [],
      tombstones: [{ customerSlug: 'bunda-ani', purgedAt: new Date().toISOString() }],
    })
    const tombRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody(),
        payload: tombPayload,
      })
    )
    assert('submit ke tombstone -> 410 & tidak create', tombRes.status === 410 && tombPayload.creates().length === 0)

    const expiredPayload = createMockPayload({
      invitations: [{ ...OWNER_INVITATION, purgeAt: PAST_PURGE }],
    })
    const expiredRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody(),
        payload: expiredPayload,
      })
    )
    assert('submit ke undangan lewat purge_at -> 410 & tidak create', expiredRes.status === 410 && expiredPayload.creates().length === 0)

    const unknownSlugPayload = createMockPayload({ invitations: [OWNER_INVITATION] })
    const unknownRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody({ slug: 'tidak-ada' }),
        payload: unknownSlugPayload,
      })
    )
    assert('submit slug tidak ada -> 404 & tidak create', unknownRes.status === 404 && unknownSlugPayload.creates().length === 0)

    // Valid submit + create overrideAccess + consentAt + DTO aman
    resetSlugRsvpRateLimit()
    const okPayload = createMockPayload({ invitations: [OWNER_INVITATION] })
    const okRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody({
          guest_name: '  Budi<b> Santoso  ',
          message: 'Semoga <i>sehat</i> selalu',
        }),
        payload: okPayload,
      })
    )
    const okJson = await okRes.json()
    const createCall = okPayload.creates().find((c: any) => c.args.collection === INVITATION_RSVPS_COLLECTION)
    assert('submit valid -> 201 status ok + rsvp', okRes.status === 201 && okJson.status === 'ok' && Boolean(okJson.rsvp))
    assert(
      'payload.create dipanggil untuk invitation-rsvps dengan overrideAccess:true',
      Boolean(createCall) && createCall.args.overrideAccess === true
    )
    assert(
      'data create memuat invitation id, nama & ucapan tersanitasi, attendance, consentAt ISO',
      Boolean(createCall) &&
        createCall.args.data.invitation === OWNER_INVITATION.id &&
        createCall.args.data.guestName === 'Budi Santoso' &&
        createCall.args.data.message === 'Semoga sehat selalu' &&
        createCall.args.data.attendance === 'hadir' &&
        typeof createCall.args.data.consentAt === 'string' &&
        !Number.isNaN(new Date(createCall.args.data.consentAt).getTime())
    )
    assert(
      'tidak ada field IP/email/telepon di data create',
      Boolean(createCall) &&
        !('ip' in createCall.args.data) &&
        !('email' in createCall.args.data) &&
        !('phone' in createCall.args.data)
    )
    assert(
      'respons DTO hanya guest_name/attendance/message/created_at',
      okJson.rsvp &&
        JSON.stringify(Object.keys(okJson.rsvp).sort()) ===
          JSON.stringify(['attendance', 'created_at', 'guest_name', 'message']) &&
        !('id' in okJson.rsvp) &&
        !('consent_at' in okJson.rsvp) &&
        !JSON.stringify(okJson).includes('consentAt')
    )
    assert(
      'respons no-store/no-referrer/noindex',
      okRes.headers.get('cache-control') === 'no-store' &&
        okRes.headers.get('referrer-policy') === 'no-referrer' &&
        okRes.headers.get('x-robots-tag') === 'noindex, nofollow'
    )
  }

  // Purge cache dipanggil setelah RSVP tersimpan
  {
    resetSlugRsvpRateLimit()
    const prevToken = process.env.CLOUDFLARE_API_TOKEN
    const prevZone = process.env.CLOUDFLARE_ZONE_ID
    const prevFetch = globalThis.fetch
    process.env.CLOUDFLARE_API_TOKEN = 'test-cf-token'
    process.env.CLOUDFLARE_ZONE_ID = 'test-zone'
    const purgeCalls: Array<{ url: string; body: string }> = []
    ;(globalThis as any).fetch = (async (url: any, init: any) => {
      purgeCalls.push({ url: String(url), body: String(init?.body || '') })
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any
    try {
      const p = createMockPayload({ invitations: [OWNER_INVITATION] })
      const res = await postRsvp.handler(
        makeReq({
          path: '/invitations/public/rsvp',
          headers: PROXY_HEADERS,
          body: validBody(),
          payload: p,
        })
      )
      assert('submit valid tetap 201 saat purge aktif', res.status === 201)
      assert(
        'purgeInvitationCache dipanggil untuk URL halaman publik',
        purgeCalls.length === 1 &&
          purgeCalls[0].url.includes('/purge_cache') &&
          purgeCalls[0].body.includes('https://kala.test/undangan/bunda-ani')
      )
    } finally {
      ;(globalThis as any).fetch = prevFetch
      if (prevToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN
      else process.env.CLOUDFLARE_API_TOKEN = prevToken
      if (prevZone === undefined) delete process.env.CLOUDFLARE_ZONE_ID
      else process.env.CLOUDFLARE_ZONE_ID = prevZone
    }
  }

  // Turnstile aktif di endpoint
  {
    resetSlugRsvpRateLimit()
    const prevSecret = process.env.TURNSTILE_SECRET_KEY
    const prevFetch = globalThis.fetch
    process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-secret'
    ;(globalThis as any).fetch = (async (url: any, init: any) => {
      const body = String(init?.body || '')
      const success = body.includes('response=tok-ok')
      return new Response(JSON.stringify({ success }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any
    try {
      const p1 = createMockPayload({ invitations: [OWNER_INVITATION] })
      const resMissing = await postRsvp.handler(
        makeReq({
          path: '/invitations/public/rsvp',
          headers: PROXY_HEADERS,
          body: validBody(),
          payload: p1,
        })
      )
      assert('Turnstile aktif + token kosong -> 400 tanpa create', resMissing.status === 400 && p1.creates().length === 0)

      const p2 = createMockPayload({ invitations: [OWNER_INVITATION] })
      const resOk = await postRsvp.handler(
        makeReq({
          path: '/invitations/public/rsvp',
          headers: PROXY_HEADERS,
          body: validBody({ turnstile_token: 'tok-ok' }),
          payload: p2,
        })
      )
      assert('Turnstile aktif + token valid -> 201', resOk.status === 201)

      const p3 = createMockPayload({ invitations: [OWNER_INVITATION] })
      const resBad = await postRsvp.handler(
        makeReq({
          path: '/invitations/public/rsvp',
          headers: PROXY_HEADERS,
          body: validBody({ turnstile_token: 'tok-bad' }),
          payload: p3,
        })
      )
      assert('Turnstile aktif + token invalid -> 400 tanpa create', resBad.status === 400 && p3.creates().length === 0)
    } finally {
      ;(globalThis as any).fetch = prevFetch
      if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY
      else process.env.TURNSTILE_SECRET_KEY = prevSecret
    }
  }

  // Rate limit slug (CMS double-check)
  {
    resetSlugRsvpRateLimit()
    let allowedCount = 0
    for (let i = 0; i < 30; i += 1) {
      if (checkSlugRsvpRateLimit('bunda-ani', 1_000_000).allowed) allowedCount += 1
    }
    const blocked = checkSlugRsvpRateLimit('bunda-ani', 1_000_000)
    assert(
      'rate limit slug: 30 lolos lalu ke-31 ditolak + Retry-After > 0',
      allowedCount === 30 && blocked.allowed === false && blocked.retryAfterSeconds > 0
    )
    const nextMinute = checkSlugRsvpRateLimit('bunda-ani', 1_000_000 + 60_000)
    assert('rate limit slug reset di menit berikutnya', nextMinute.allowed === true)

    resetSlugRsvpRateLimit()
    for (let i = 0; i < 30; i += 1) checkSlugRsvpRateLimit('bunda-ani')
    const p = createMockPayload({ invitations: [OWNER_INVITATION] })
    const res = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody(),
        payload: p,
      })
    )
    assert(
      'endpoint mengembalikan 429 + Retry-After saat rate limit slug habis',
      res.status === 429 && /^\d+$/.test(res.headers.get('retry-after') || '') && p.creates().length === 0
    )
    resetSlugRsvpRateLimit()
  }

  // -------------------------------------------------------------------------
  // D. GET publik & by-slug memuat rsvps aman
  // -------------------------------------------------------------------------
  console.log('\n--- D. Daftar RSVP publik & DTO by-slug ---')
  const rsvpDocs = [
    {
      id: 501,
      invitation: OWNER_INVITATION.id,
      guestName: 'Budi',
      attendance: 'hadir',
      message: 'Selamat ya',
      consentAt: '2026-12-27T01:00:00.000Z',
      createdAt: '2026-12-27T01:00:00.000Z',
      ip: '1.2.3.4',
      email: 'budi@example.com',
    },
    {
      id: 502,
      invitation: OWNER_INVITATION.id,
      guestName: 'Sari',
      attendance: 'tidak_hadir',
      message: 'Maaf tidak bisa hadir',
      consentAt: '2026-12-27T02:00:00.000Z',
      createdAt: '2026-12-27T02:00:00.000Z',
    },
    {
      id: 503,
      invitation: OWNER_INVITATION.id,
      guestName: 'Andi',
      attendance: 'hadir',
      message: '',
      consentAt: '2026-12-27T03:00:00.000Z',
      createdAt: '2026-12-27T03:00:00.000Z',
    },
    {
      id: 601,
      invitation: OTHER_INVITATION.id,
      guestName: 'Tamu Lain',
      attendance: 'hadir',
      message: 'Bukan milik undangan ini',
      consentAt: '2026-12-27T04:00:00.000Z',
      createdAt: '2026-12-27T04:00:00.000Z',
    },
  ]
  {
    const wrongKey = await getPublicRsvps.handler(
      makeReq({
        path: '/invitations/public/rsvps?slug=bunda-ani',
        method: 'GET',
        headers: { 'x-kala-proxy-key': 'salah' },
        payload: createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs }),
      })
    )
    assert('GET publik rsvps key salah -> 401', wrongKey.status === 401)

    const invalidSlug = await getPublicRsvps.handler(
      makeReq({
        path: '/invitations/public/rsvps?slug=Bunda%20Ani',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: createMockPayload({ invitations: [OWNER_INVITATION] }),
      })
    )
    assert('GET publik rsvps slug invalid -> 404', invalidSlug.status === 404)

    const draftP = createMockPayload({ invitations: [{ ...OWNER_INVITATION, status: 'draft' }] })
    const draftRes = await getPublicRsvps.handler(
      makeReq({
        path: '/invitations/public/rsvps?slug=bunda-ani',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: draftP,
      })
    )
    assert('GET publik rsvps draft -> 404', draftRes.status === 404)

    const tombP = createMockPayload({
      invitations: [],
      tombstones: [{ customerSlug: 'bunda-ani' }],
      rsvps: rsvpDocs,
    })
    const tombRes = await getPublicRsvps.handler(
      makeReq({
        path: '/invitations/public/rsvps?slug=bunda-ani',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: tombP,
      })
    )
    assert('GET publik rsvps tombstone -> 410', tombRes.status === 410)

    const expP = createMockPayload({
      invitations: [{ ...OWNER_INVITATION, purgeAt: PAST_PURGE }],
      rsvps: rsvpDocs,
    })
    const expRes = await getPublicRsvps.handler(
      makeReq({
        path: '/invitations/public/rsvps?slug=bunda-ani',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: expP,
      })
    )
    assert('GET publik rsvps lewat purge_at -> 410', expRes.status === 410)

    const okP = createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs })
    const okRes = await getPublicRsvps.handler(
      makeReq({
        path: '/invitations/public/rsvps?slug=bunda-ani',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: okP,
      })
    )
    const okJson = await okRes.json()
    assert('GET publik rsvps published -> 200 status ok', okRes.status === 200 && okJson.status === 'ok')
    assert('daftar publik hanya milik undangan ini (3 entri)', Array.isArray(okJson.rsvps) && okJson.rsvps.length === 3)
    assert(
      'daftar publik terbaru dulu (Andi, Sari, Budi)',
      okJson.rsvps.map((r: any) => r.guest_name).join(',') === 'Andi,Sari,Budi'
    )
    assert(
      'DTO publik tanpa id/consent_at/ip/email',
      okJson.rsvps.every(
        (r: any) =>
          !('id' in r) &&
          !('consent_at' in r) &&
          !('consentAt' in r) &&
          !('ip' in r) &&
          !('email' in r) &&
          Object.keys(r).sort().join(',') === 'attendance,created_at,guest_name,message'
      )
    )
    const findCall = okP.calls.find((c: any) => c.op === 'find' && c.args.collection === INVITATION_RSVPS_COLLECTION)
    assert(
      'query fetch publik memakai limit 200 & sort -createdAt & depth 0',
      Boolean(findCall) &&
        findCall.args.limit === RSVP_PUBLIC_LIST_LIMIT &&
        findCall.args.sort === '-createdAt' &&
        findCall.args.depth === 0
    )
    assert('GET publik rsvps no-store', okRes.headers.get('cache-control') === 'no-store')

    // by-slug menyertakan rsvps public-safe
    const bySlugP = createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs })
    const bySlugRes = await getBySlug.handler(
      makeReq({
        path: '/invitations/public/by-slug?slug=bunda-ani',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: bySlugP,
      })
    )
    const bySlugJson = await bySlugRes.json()
    assert('by-slug 200 ok', bySlugRes.status === 200 && bySlugJson.status === 'ok')
    assert(
      'by-slug menyertakan rsvps publik aman (3, terbaru dulu, tanpa id/consent_at/IP)',
      Array.isArray(bySlugJson.invitation?.rsvps) &&
        bySlugJson.invitation.rsvps.length === 3 &&
        bySlugJson.invitation.rsvps[0].guest_name === 'Andi' &&
        bySlugJson.invitation.rsvps.every(
          (r: any) =>
            !('id' in r) && !('consent_at' in r) && !('ip' in r) && !('email' in r)
        )
    )
    assert(
      'by-slug tidak membocorkan hash token / IP mentah',
      !JSON.stringify(bySlugJson).includes(OWNER_HASH) &&
        !JSON.stringify(bySlugJson).includes('1.2.3.4')
    )
    const bySlugFind = bySlugP.calls.find(
      (c: any) => c.op === 'find' && c.args.collection === INVITATION_RSVPS_COLLECTION
    )
    assert(
      'by-slug query rsvps limit 200, sort -createdAt, depth 0',
      Boolean(bySlugFind) &&
        bySlugFind.args.limit === RSVP_PUBLIC_LIST_LIMIT &&
        bySlugFind.args.sort === '-createdAt' &&
        bySlugFind.args.depth === 0
    )
  }

  // -------------------------------------------------------------------------
  // E. GET editor/rsvps (rekap)
  // -------------------------------------------------------------------------
  console.log('\n--- E. Rekap RSVP editor ---')
  {
    const noAuth = await getEditorRsvps.handler(
      makeReq({
        path: '/invitations/editor/rsvps',
        method: 'GET',
        headers: PROXY_HEADERS,
        payload: createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs }),
      })
    )
    assert('GET editor/rsvps tanpa token -> 401', noAuth.status === 401)

    const p = createMockPayload({
      invitations: [OWNER_INVITATION, OTHER_INVITATION],
      rsvps: rsvpDocs,
    })
    const res = await getEditorRsvps.handler(
      makeReq({
        path: '/invitations/editor/rsvps',
        method: 'GET',
        headers: { ...PROXY_HEADERS, authorization: `Bearer ${OWNER_TOKEN}` },
        payload: p,
      })
    )
    const json = await res.json()
    assert('GET editor/rsvps dengan token -> 200 status ok', res.status === 200 && json.status === 'ok')
    assert(
      'Hanya RSVP milik undangan token (3 entri, tanpa tamu undangan lain)',
      Array.isArray(json.rsvps) &&
        json.rsvps.length === 3 &&
        !json.rsvps.some((r: any) => r.guest_name === 'Tamu Lain')
    )
    assert(
      'rekap memuat id, guest_name, attendance, message, consent_at, created_at',
      json.rsvps.every(
        (r: any) =>
          r.id !== undefined &&
          typeof r.guest_name === 'string' &&
          typeof r.attendance === 'string' &&
          typeof r.message === 'string' &&
          'consent_at' in r &&
          'created_at' in r &&
          !('ip' in r)
      )
    )
    assert(
      'counts hadir=2, tidak_hadir=1, total=3',
      json.counts?.hadir === 2 &&
        json.counts?.tidak_hadir === 1 &&
        json.counts?.total === 3
    )
    assert('rekap editor no-store', res.headers.get('cache-control') === 'no-store')

    const otherRes = await getEditorRsvps.handler(
      makeReq({
        path: '/invitations/editor/rsvps',
        method: 'GET',
        headers: { ...PROXY_HEADERS, authorization: `Bearer ${OTHER_TOKEN}` },
        payload: createMockPayload({
          invitations: [OWNER_INVITATION, OTHER_INVITATION],
          rsvps: rsvpDocs,
        }),
      })
    )
    const otherJson = await otherRes.json()
    assert(
      'token undangan lain hanya melihat 1 entri miliknya',
      otherRes.status === 200 &&
        otherJson.rsvps.length === 1 &&
        otherJson.rsvps[0].guest_name === 'Tamu Lain'
    )
  }

  // -------------------------------------------------------------------------
  // F. DELETE editor/rsvps/:id (hard delete + IDOR + audit + purge)
  // -------------------------------------------------------------------------
  console.log('\n--- F. Hapus RSVP (hard delete, IDOR, audit, cache) ---')
  {
    const noAuth = await deleteEditorRsvp.handler(
      makeReq({
        path: '/invitations/editor/rsvps/501',
        method: 'DELETE',
        headers: PROXY_HEADERS,
        routeParams: { id: '501' },
        payload: createMockPayload({
          invitations: [OWNER_INVITATION],
          rsvps: rsvpDocs,
        }),
      })
    )
    assert('DELETE tanpa token -> 401', noAuth.status === 401)

    const badId = await deleteEditorRsvp.handler(
      makeReq({
        path: '/invitations/editor/rsvps/..%2Fx',
        method: 'DELETE',
        headers: { ...PROXY_HEADERS, authorization: `Bearer ${OWNER_TOKEN}` },
        routeParams: { id: '../x' },
        payload: createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs }),
      })
    )
    assert('DELETE id tidak aman -> 404', badId.status === 404)

    const missingP = createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs })
    const missing = await deleteEditorRsvp.handler(
      makeReq({
        path: '/invitations/editor/rsvps/99999',
        method: 'DELETE',
        headers: { ...PROXY_HEADERS, authorization: `Bearer ${OWNER_TOKEN}` },
        routeParams: { id: '99999' },
        payload: missingP,
      })
    )
    assert(
      'DELETE rsvp tidak ada -> 404 & tidak memanggil payload.delete',
      missing.status === 404 && missingP.deletes().length === 0
    )

    // IDOR: token undangan OWNER mencoba menghapus RSVP milik OTHER (id 601)
    const idorP = createMockPayload({ invitations: [OWNER_INVITATION, OTHER_INVITATION], rsvps: rsvpDocs })
    const idor = await deleteEditorRsvp.handler(
      makeReq({
        path: '/invitations/editor/rsvps/601',
        method: 'DELETE',
        headers: { ...PROXY_HEADERS, authorization: `Bearer ${OWNER_TOKEN}` },
        routeParams: { id: '601' },
        payload: idorP,
      })
    )
    assert(
      'IDOR: token undangan lain tidak bisa menghapus RSVP undangan ini -> 404 tanpa delete',
      idor.status === 404 &&
        idorP.deletes().length === 0 &&
        idorP.stores['invitation-rsvps'].some((r: any) => r.id === 601)
    )

    // Hapus milik sendiri + purge cache + audit tanpa PII
    const prevToken = process.env.CLOUDFLARE_API_TOKEN
    const prevZone = process.env.CLOUDFLARE_ZONE_ID
    const prevFetch = globalThis.fetch
    process.env.CLOUDFLARE_API_TOKEN = 'test-cf-token'
    process.env.CLOUDFLARE_ZONE_ID = 'test-zone'
    const purgeCalls: Array<{ url: string; body: string }> = []
    ;(globalThis as any).fetch = (async (url: any, init: any) => {
      purgeCalls.push({ url: String(url), body: String(init?.body || '') })
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as any
    try {
      const p = createMockPayload({ invitations: [OWNER_INVITATION], rsvps: rsvpDocs })
      const res = await deleteEditorRsvp.handler(
        makeReq({
          path: '/invitations/editor/rsvps/501',
          method: 'DELETE',
          headers: { ...PROXY_HEADERS, authorization: `Bearer ${OWNER_TOKEN}` },
          routeParams: { id: '501' },
          payload: p,
        })
      )
      const json = await res.json()
      assert(
        'DELETE milik sendiri -> 200 { status:ok, deleted:true } no-store',
        res.status === 200 &&
          json.status === 'ok' &&
          json.deleted === true &&
          res.headers.get('cache-control') === 'no-store'
      )
      const delCall = p.deletes().find((c: any) => c.args.collection === INVITATION_RSVPS_COLLECTION)
      assert(
        'hard delete via payload.delete({ collection: invitation-rsvps, id, overrideAccess:true })',
        Boolean(delCall) &&
          String(delCall.args.id) === '501' &&
          delCall.args.overrideAccess === true
      )
      assert(
        'baris benar-benar hilang dari store (bukan soft delete)',
        !p.stores['invitation-rsvps'].some((r: any) => r.id === 501)
      )
      const audit = p.stores['invitation-audit-logs'] || []
      assert(
        'audit log rsvp_deleted tercatat (tanpa nama/ucapan/PII)',
        audit.length === 1 &&
          audit[0].action === 'rsvp_deleted' &&
          audit[0].invitationId === String(OWNER_INVITATION.id) &&
          !JSON.stringify(audit).includes('Budi') &&
          !JSON.stringify(audit).includes('Selamat ya') &&
          !JSON.stringify(audit).includes('budi@example.com') &&
          !JSON.stringify(audit).includes('1.2.3.4')
      )
      assert(
        'audit meta hanya rsvp_deleted + source',
        JSON.stringify(audit[0]?.meta || {}) ===
          JSON.stringify({ rsvp_deleted: 1, source: 'editor_rsvp_delete' })
      )
      assert(
        'purge cache halaman dipanggil setelah hapus RSVP',
        purgeCalls.length === 1 &&
          purgeCalls[0].url.includes('/purge_cache') &&
          purgeCalls[0].body.includes('https://kala.test/undangan/bunda-ani')
      )
      // Setelah hapus, daftar publik & editor tidak memuat entri tsb lagi.
      const publicRes = await getPublicRsvps.handler(
        makeReq({
          path: '/invitations/public/rsvps?slug=bunda-ani',
          method: 'GET',
          headers: PROXY_HEADERS,
          payload: p,
        })
      )
      const publicJson = await publicRes.json()
      assert(
        'entri terhapus hilang dari daftar publik',
        !publicJson.rsvps.some((r: any) => r.guest_name === 'Budi')
      )
      const editorRes = await getEditorRsvps.handler(
        makeReq({
          path: '/invitations/editor/rsvps',
          method: 'GET',
          headers: { ...PROXY_HEADERS, authorization: `Bearer ${OWNER_TOKEN}` },
          payload: p,
        })
      )
      const editorJson = await editorRes.json()
      assert(
        'entri terhapus hilang dari rekap editor & counts berkurang',
        !editorJson.rsvps.some((r: any) => r.id === 501) &&
          editorJson.counts.total === 2 &&
          editorJson.counts.hadir === 1
      )
    } finally {
      ;(globalThis as any).fetch = prevFetch
      if (prevToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN
      else process.env.CLOUDFLARE_API_TOKEN = prevToken
      if (prevZone === undefined) delete process.env.CLOUDFLARE_ZONE_ID
      else process.env.CLOUDFLARE_ZONE_ID = prevZone
    }
  }

  // -------------------------------------------------------------------------
  // G. Skema & kontrol statis
  // -------------------------------------------------------------------------
  console.log('\n--- G. Skema koleksi & kontrol statis ---')
  {
    const fieldNames = (InvitationRsvps.fields as any[])
      .map((f) => f?.name)
      .filter((n): n is string => typeof n === 'string')
    assert(
      'skema invitation-rsvps: field sesuai (invitation, guestName, attendance, message, consentAt)',
      JSON.stringify(fieldNames) ===
        JSON.stringify(['invitation', 'guestName', 'attendance', 'message', 'consentAt'])
    )
    assert(
      'skema tanpa deleted_at/soft delete, tanpa IP/email/telepon',
      !fieldNames.includes('deletedAt') &&
        !fieldNames.includes('deleted_at') &&
        !fieldNames.includes('ip') &&
        !fieldNames.includes('email') &&
        !fieldNames.includes('phone')
    )

    const repoRoot = process.cwd().endsWith(`${path.sep}apps${path.sep}cms`)
      ? path.resolve(process.cwd(), '..', '..')
      : process.cwd()
    const readRepo = (rel: string) => fs.readFileSync(path.resolve(repoRoot, rel), 'utf8')
    const endpointSrc = readRepo('apps/cms/src/endpoints/invitationsRsvp.ts')
    const rsvpLibSrc = readRepo('apps/cms/src/lib/invitations/rsvp.ts')
    assert(
      'CMS RSVP tidak membaca/menyimpan header IP (cf-connecting-ip/x-forwarded-for)',
      !endpointSrc.includes('cf-connecting-ip') &&
        !endpointSrc.includes('x-forwarded-for') &&
        !rsvpLibSrc.includes('cf-connecting-ip') &&
        !rsvpLibSrc.includes('x-forwarded-for')
    )
    assert('CMS RSVP tidak memakai console.log', !endpointSrc.includes('console.log') && !rsvpLibSrc.includes('console.log'))
    assert(
      'endpoint RSVP memakai hard delete (payload.delete), bukan field deletedAt',
      endpointSrc.includes('payload.delete(') && !endpointSrc.includes('deletedAt')
    )
    const rsvpCounts = computeRsvpCounts(rsvpDocs)
    assert(
      'computeRsvpCounts menghasilkan hadir/tidak_hadir/total',
      rsvpCounts.hadir === 3 && rsvpCounts.tidak_hadir === 1 && rsvpCounts.total === 4
    )
    assert('mapPublicRsvps mengabaikan dokumen invalid', mapPublicRsvps([{ attendance: 'x' }]).length === 0)
    const single = toPublicRsvpDto(rsvpDocs[0])
    assert(
      'toPublicRsvpDto hanya field publik',
      Boolean(single) &&
        JSON.stringify(Object.keys(single as any).sort()) ===
          JSON.stringify(['attendance', 'created_at', 'guest_name', 'message'])
    )
  }

  // -------------------------------------------------------------------------
  // H. Integrasi DB (hanya bila PostgreSQL lokal tersedia)
  // -------------------------------------------------------------------------
  console.log('\n--- H. Integrasi Database (Kondisional) ---')
  const dbStatus = await checkLocalDb()
  if (!dbStatus.available) {
    skipped += 1
    console.log(`SKIP: Test integrasi DB Fase 4 dilewati - ${dbStatus.reason}`)
    console.log('      Jalankan ulang saat PostgreSQL lokal aktif; tidak ada hasil palsu.')
  } else {
    try {
      await runDbIntegration()
    } catch (err: any) {
      console.error('GAGAL: Integrasi DB Fase 4 error:', err?.message || err)
      failed += 1
    }
  }

  console.log(`\nRingkasan: ${passed} lulus, ${failed} gagal, ${skipped} seksi dilewati (DB).`)
  if (failed === 0) {
    console.log(
      'SEMUA TEST NON-DB FASE 4 LULUS.' +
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
 * buat undangan published, submit RSVP lewat endpoint (consentAt tersimpan),
 * GET publik memuat RSVP, hard delete lewat endpoint (baris hilang dari DB).
 */
async function runDbIntegration(): Promise<void> {
  const payloadMod = await import('payload')
  const configMod = await import('../payload.config')
  const payload: any = await payloadMod.getPayload({ config: await configMod.default })
  const slug = `phase4-test-${Date.now().toString(36)}`.slice(0, 40)
  const token = generateEditToken()
  const hash = hashEditToken(token, TEST_PEPPER)
  let invitationId: string | number | null = null
  let rsvpId: string | number | null = null
  try {
    const today = new Date().toISOString().slice(0, 10)
    const draft = await payload.create({
      collection: 'invitations',
      data: {
        customerName: 'Test Phase 4',
        customerSlug: slug,
        status: 'draft',
        templateId: 'kala-01',
        editTokenHash: hash,
        eventTitle: 'Acara Test',
        celebratedName: 'Test',
        eventDate: today,
        locationName: 'Surabaya',
        mapsUrl: 'https://maps.app.goo.gl/abc123',
      } as any,
      overrideAccess: true,
    })
    invitationId = draft.id
    const published = await payload.update({
      collection: 'invitations',
      id: draft.id,
      data: { status: 'published' } as any,
      overrideAccess: true,
      context: { invitationsAllowStatusChange: true },
    })
    assert('DB: undangan published dengan purge_at', published.status === 'published' && Boolean(published.purgeAt))

    resetSlugRsvpRateLimit()
    const submitRes = await postRsvp.handler(
      makeReq({
        path: '/invitations/public/rsvp',
        headers: PROXY_HEADERS,
        body: validBody({ slug, guest_name: 'Budi Phase 4', message: 'Ucapan test' }),
        payload,
      }) as any
    )
    const submitJson = await submitRes.json()
    assert('DB: POST RSVP -> 201', submitRes.status === 201 && submitJson.status === 'ok')

    const list = await payload.find({
      collection: INVITATION_RSVPS_COLLECTION,
      where: { invitation: { equals: draft.id } },
      limit: 10,
      overrideAccess: true,
    })
    rsvpId = list.docs?.[0]?.id ?? null
    assert(
      'DB: RSVP tersimpan dengan consent_at',
      list.docs?.length === 1 && Boolean(list.docs[0].consentAt) && list.docs[0].guestName === 'Budi Phase 4'
    )
    assert(
      'DB: baris RSVP tidak memuat kolom deleted_at/ip',
      Boolean(list.docs?.[0]) &&
        !('deletedAt' in list.docs[0]) &&
        !('deleted_at' in list.docs[0]) &&
        !('ip' in list.docs[0])
    )

    const publicList = await getPublicRsvps.handler(
      makeReq({
        path: `/invitations/public/rsvps?slug=${slug}`,
        method: 'GET',
        headers: PROXY_HEADERS,
        payload,
      }) as any
    )
    const publicJson = await publicList.json()
    assert('DB: daftar publik memuat RSVP', publicJson.rsvps?.length === 1)

    const delRes = await deleteEditorRsvp.handler(
      makeReq({
        path: `/invitations/editor/rsvps/${rsvpId}`,
        method: 'DELETE',
        headers: { ...PROXY_HEADERS, authorization: `Bearer ${token}` },
        routeParams: { id: String(rsvpId) },
        payload,
      }) as any
    )
    assert('DB: DELETE RSVP milik sendiri -> 200', delRes.status === 200)
    rsvpId = null
    const remaining = await payload.find({
      collection: INVITATION_RSVPS_COLLECTION,
      where: { invitation: { equals: draft.id } },
      limit: 10,
      overrideAccess: true,
    })
    assert('DB: baris RSVP benar-benar terhapus (hard delete)', remaining.docs?.length === 0)
  } finally {
    if (rsvpId) {
      try {
        await payload.delete({ collection: INVITATION_RSVPS_COLLECTION, id: rsvpId, overrideAccess: true })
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
  console.error('Fatal error test Fase 4:', err)
  process.exit(1)
})
