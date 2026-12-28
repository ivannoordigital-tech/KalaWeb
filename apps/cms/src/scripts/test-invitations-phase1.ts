/**
 * Test Suite Fase 1 — Undangan Digital Kala (fondasi data, akses, token & admin).
 *
 * Bagian A–I berjalan tanpa database (util murni, access control, hook dengan mock,
 * endpoint admin/internal dengan mock payload).
 * Bagian J (integrasi DB: create/regenerate/delete/migrasi) hanya dijalankan bila
 * PostgreSQL lokal tersedia dan DATABASE_URI mengarah ke localhost; selain itu
 * dilewati dengan pesan jelas (tidak ada hasil palsu).
 *
 * Jalankan: npm run test:invitations:phase1 --workspace=cms-kala
 */
import net from 'node:net'
import { APIError } from 'payload'
import { canManageInvitations, isInvitationManager } from '../access/roles'
import { Invitations } from '../collections/Invitations'
import { InvitationRsvps } from '../collections/InvitationRsvps'
import { InvitationTombstones } from '../collections/InvitationTombstones'
import { InvitationAuditLogs } from '../collections/InvitationAuditLogs'
import { Media } from '../collections/Media'
import {
  DEFAULT_TEMPLATE_ID,
  INVITATION_LIMITS,
  MAX_INVITATION_PHOTOS,
  TEMPLATE_IDS,
  TEMPLATE_OPTIONS,
} from '../lib/invitations/constants'
import {
  addDaysWib,
  computeDraftExpiresAt,
  computePurgeAt,
  endOfDayWib,
  isBeforeTodayWib,
  isValidDateOnly,
  todayWib,
} from '../lib/invitations/wib'
import {
  RESERVED_SLUGS,
  generateSlug,
  isValidSlug,
  normalizeSlug,
  validateSlug,
} from '../lib/invitations/slug'
import {
  generateEditToken,
  hashEditToken,
  isEditTokenHashFormat,
  isPlausibleEditToken,
  resolveTokenPepper,
  safeStringEqual,
  verifyEditTokenHash,
} from '../lib/invitations/token'
import {
  isAllowedMapsUrl,
  isValidEventTime,
  normalizeEventTime,
  sanitizeText,
  validateCelebratedName,
  validateClosingText,
  validateCustomerName,
  validateEventDateField,
  validateEventTime,
  validateEventTitle,
  validateGreetingText,
  validateGuestName,
  validateLocationName,
  validateMapsUrl,
  validateOpeningText,
  validateRsvpMessage,
  validateTagline,
  validateQuoteText,
  validateQuoteSource,
  validateDressCode,
  validateTextLength,
} from '../lib/invitations/validators'
import {
  assertSlugMutable,
  assertStatusChangeAllowed,
  checkCustomerEventDateChange,
  deriveInvitationSchedule,
  validatePublishReadiness,
} from '../lib/invitations/rules'
import { buildEditUrl, getInvitationPublicBaseUrl } from '../lib/invitations/url'
import {
  invitationsAdminEndpoints,
} from '../endpoints/invitationsAdmin'
import {
  invitationsInternalEndpoints,
  verifyProxyKey,
} from '../endpoints/invitationsInternal'
import { toEditorSessionDto, toPublicInvitationDto } from '../lib/invitations/session'
import { purgeInvitation } from '../lib/invitations/purge'

// ---------------------------------------------------------------------------
// Konfigurasi test (nilai khusus test, bukan secret produksi)
// ---------------------------------------------------------------------------
const TEST_PEPPER = 'test-pepper-undangan-phase1-minimal-32-karakter-2026'
const TEST_PROXY_KEY = 'test-proxy-key-undangan-phase1-minimal-32-karakter-2026'
process.env.INVITATION_TOKEN_PEPPER = TEST_PEPPER
process.env.INVITATION_INTERNAL_SECRET = TEST_PROXY_KEY
process.env.INVITATION_PUBLIC_BASE_URL = 'https://kala.test'

let passed = 0
let failed = 0
let skipped = 0

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`✅ LULUS: ${description}`)
    passed += 1
  } else {
    console.error(`❌ GAGAL: ${description}${detail ? ` — ${detail}` : ''}`)
    failed += 1
  }
}

async function expectThrow(
  fn: () => any,
  description: string,
  match?: string
): Promise<void> {
  let threw = false
  let message = ''
  try {
    await fn()
  } catch (err: any) {
    threw = true
    message = err?.message || String(err)
  }
  const ok = threw && (!match || message.includes(match))
  assert(description, ok, threw ? `pesan: ${message}` : 'tidak melempar error')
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
  query?: string
  headers?: Record<string, string>
  body?: any
  user?: any
  payload?: any
}) {
  const url = `http://localhost/api${opts.path || '/'}${opts.query ? `?${opts.query}` : ''}`
  return {
    url,
    headers: makeHeaders(opts.headers || {}),
    user: opts.user,
    payload: opts.payload,
    json: async () => opts.body ?? {},
  }
}

function endpoint(list: any[], method: string, path: string) {
  return list.find(
    (e) => String(e.method).toLowerCase() === method.toLowerCase() && e.path === path
  )
}

interface MockPayloadConfig {
  collections?: Record<string, any[]>
  findByIdMap?: Record<string, any>
  updateResult?: (args: any) => any
}

function createMockPayload(config: MockPayloadConfig = {}) {
  const calls: Array<{ op: string; args: any }> = []
  const auditLogs: any[] = []
  const createdDocs: Array<{ collection: string; data: any }> = []
  const deletedDocs: Array<{ collection: string; id: any }> = []
  const collections: Record<string, any[]> = { ...(config.collections || {}) }
  const findByIdMap = config.findByIdMap || {}

  const payload: any = {
    calls,
    auditLogs,
    createdDocs,
    deletedDocs,
    async find(args: any) {
      calls.push({ op: 'find', args })
      let docs = [...(collections[args.collection] || [])]
      const where = args.where
      if (where && typeof where === 'object') {
        if (where.customerSlug?.equals !== undefined) {
          docs = docs.filter((d) => d.customerSlug === where.customerSlug.equals)
        }
        if (where.editTokenHash?.equals !== undefined) {
          docs = docs.filter((d) => d.editTokenHash === where.editTokenHash.equals)
        }
        if (where.invitation?.equals !== undefined) {
          docs = docs.filter(
            (d) =>
              String(d.invitation) === String(where.invitation.equals) ||
              d.invitation?.id === where.invitation.equals
          )
        }
      }
      const limited = args.limit !== undefined ? docs.slice(0, args.limit) : docs
      return { docs: limited, totalDocs: docs.length }
    },
    async count(args: any) {
      calls.push({ op: 'count', args })
      return { totalDocs: (collections[args.collection] || []).length }
    },
    async findByID(args: any) {
      calls.push({ op: 'findByID', args })
      return findByIdMap[`${args.collection}:${args.id}`] ?? null
    },
    async create(args: any) {
      calls.push({ op: 'create', args })
      if (args.collection === 'invitation-audit-logs') {
        auditLogs.push(args.data)
        return { id: auditLogs.length, ...args.data }
      }
      createdDocs.push({ collection: args.collection, data: args.data })
      const doc = { id: 101, ...args.data }
      if (args.collection === 'invitation-tombstones') {
        collections['invitation-tombstones'] = [
          ...(collections['invitation-tombstones'] || []),
          doc,
        ]
      }
      return doc
    },
    async update(args: any) {
      calls.push({ op: 'update', args })
      if (config.updateResult) return config.updateResult(args)
      const base = findByIdMap[`${args.collection}:${args.id}`] || {}
      return { ...base, id: args.id, ...args.data }
    },
    async delete(args: any) {
      calls.push({ op: 'delete', args })
      deletedDocs.push({ collection: args.collection, id: args.id })
      return { id: args.id }
    },
    async auth() {
      return { user: null }
    },
  }
  return payload
}

const ROLES: Array<{ label: string; role?: string; user?: any }> = [
  { label: 'Anonymous', role: undefined, user: undefined },
  { label: 'superadmin', role: 'superadmin', user: { id: 1, email: 'sa@kala.test', role: 'superadmin' } },
  { label: 'operator', role: 'operator', user: { id: 2, email: 'op@kala.test', role: 'operator' } },
  { label: 'author', role: 'author', user: { id: 3, email: 'au@kala.test', role: 'author' } },
  { label: 'seo', role: 'seo', user: { id: 4, email: 'seo@kala.test', role: 'seo' } },
  { label: 'midwife_coordinator', role: 'midwife_coordinator', user: { id: 5, email: 'mw@kala.test', role: 'midwife_coordinator' } },
  { label: 'marketing', role: 'marketing', user: { id: 6, email: 'mk@kala.test', role: 'marketing' } },
  { label: 'automation', role: 'automation', user: { id: 7, email: 'bot@kala.test', role: 'automation' } },
]

async function run() {
  console.log('========================================================================================')
  console.log('🧪 TEST FASE 1 — UNDANGAN DIGITAL KALA (FONDASI DATA, AKSES, TOKEN & ADMIN)')
  console.log('========================================================================================\n')

  // -------------------------------------------------------------------------
  // A. Util WIB
  // -------------------------------------------------------------------------
  console.log('--- A. Util Waktu WIB ---')
  const t2359 = new Date('2026-12-27T16:59:59.999Z') // 23:59:59.999 WIB
  const t0000 = new Date('2026-12-27T17:00:00.000Z') // 00:00:00.000 WIB tgl 28
  assert('todayWib 23:59:59 WIB tanggal 27', todayWib(t2359) === '2026-12-27', todayWib(t2359))
  assert('todayWib 00:00:00 WIB sudah tanggal 28', todayWib(t0000) === '2026-12-28', todayWib(t0000))
  assert('addDaysWib +60 dari 2026-12-27 = 2027-02-25', addDaysWib('2026-12-27', 60) === '2027-02-25', addDaysWib('2026-12-27', 60))
  assert('addDaysWib -1 dari 2027-03-01 = 2027-02-28 (bukan kabisat)', addDaysWib('2027-03-01', -1) === '2027-02-28')
  await expectThrow(() => addDaysWib('2026-02-30', 1), 'addDaysWib menolak tanggal tidak valid')
  assert('endOfDayWib 2026-12-27 = 16:59:59.999Z', endOfDayWib('2026-12-27').toISOString() === '2026-12-27T16:59:59.999Z', endOfDayWib('2026-12-27').toISOString())
  const purge = computePurgeAt('2026-12-27')
  assert('computePurgeAt = event_date + 60 hari 23:59:59.999 WIB', purge.toISOString() === '2027-02-25T16:59:59.999Z', purge.toISOString())
  assert('batas purge: 1ms sebelum akhir hari masih < purge_at', new Date('2027-02-25T16:59:59.998Z').getTime() < purge.getTime())
  assert('batas purge: tepat di purge_at dianggap berakhir (<=)', !(new Date('2027-02-25T16:59:59.999Z').getTime() > purge.getTime()))
  assert('batas purge: 1ms setelah purge_at sudah > purge_at', new Date('2027-02-25T17:00:00.000Z').getTime() > purge.getTime())
  assert('computeDraftExpiresAt = +30 hari exact', computeDraftExpiresAt(new Date('2026-12-27T00:00:00.000Z')).toISOString() === '2027-01-26T00:00:00.000Z')
  assert('isValidDateOnly valid', isValidDateOnly('2026-12-31') === true)
  assert('isValidDateOnly menolak 2026-02-30', isValidDateOnly('2026-02-30') === false)
  assert('isValidDateOnly menolak format 2026-1-1', isValidDateOnly('2026-1-1') === false)
  assert('isBeforeTodayWib: kemarin WIB = true', isBeforeTodayWib('2026-12-26', t2359) === true)
  assert('isBeforeTodayWib: hari ini WIB di 23:59 = false', isBeforeTodayWib('2026-12-27', t2359) === false)
  assert('isBeforeTodayWib: hari ini (27) sudah lewat saat 00:00 WIB tgl 28', isBeforeTodayWib('2026-12-27', t0000) === true)

  // -------------------------------------------------------------------------
  // B. Slug
  // -------------------------------------------------------------------------
  console.log('\n--- B. Slug Pelanggan ---')
  assert('slug valid: bunda-ani', isValidSlug('bunda-ani') === true)
  assert('slug valid: abc123', isValidSlug('abc123') === true)
  assert('slug terlalu pendek ditolak', isValidSlug('ab') === false)
  assert('slug 41 karakter ditolak', isValidSlug('a'.repeat(41)) === false)
  assert('slug huruf besar ditolak', isValidSlug('Bunda-Ani') === false)
  assert('slug spasi ditolak', isValidSlug('bunda ani') === false)
  assert('slug underscore ditolak', isValidSlug('bunda_ani') === false)
  assert('slug awalan strip ditolak', isValidSlug('-bunda') === false)
  assert('slug akhiran strip ditolak', isValidSlug('bunda-') === false)
  assert('slug strip ganda ditolak', isValidSlug('bunda--ani') === false)
  const reservedMust = [
    'edit', 'undangan', 'index', 'home', 'admin', 'api', 'assets', '_astro', '_blocks',
    'login', 'logout', 'katalog', 'layanan', 'pricelist', 'loyalty', 'promo', 'reservasi',
    'booking', 'artikel', 'blog', 'tentang', 'tentang-kami', 'kontak', 'privacy',
    'kebijakan-privasi', 'terms', 'syarat-ketentuan', 'sitemap', 'robots', 'favicon',
    'static', 'media', 'cdn', 'app', 'www', 'area', 'bidan', 'preview', 'editor-view',
    'sales', 'lp', 'segera-hadir', 'tim-bidan', 'rss', '404',
  ]
  assert('RESERVED_SLUGS memuat semua slug wajib', reservedMust.every((s) => RESERVED_SLUGS.has(s)))
  assert('slug reserved "edit" ditolak', isValidSlug('edit') === false)
  assert('slug reserved "layanan" ditolak', isValidSlug('layanan') === false)
  assert('slug reserved "404" ditolak', isValidSlug('404') === false)
  assert('normalizeSlug "  Bunda Ani & Keluarga "', normalizeSlug('  Bunda Ani & Keluarga ') === 'bunda-ani-keluarga', normalizeSlug('  Bunda Ani & Keluarga '))
  assert('normalizeSlug diakritik/aptosrof', normalizeSlug("Siti Nur'aini") === 'siti-nur-aini', normalizeSlug("Siti Nur'aini"))
  assert('normalizeSlug simbol saja = kosong', normalizeSlug('---') === '')
  const longName = 'Nama Yang Sangat Panjang Sekali Untuk Undangan Ulang Tahun Anak Tercinta'
  const generated = generateSlug(longName)
  assert('generateSlug <= 40 tanpa strip di akhir', generated.length <= 40 && !generated.endsWith('-'), generated)
  assert('validateSlug mengembalikan pesan untuk reserved', typeof validateSlug('edit') === 'string')

  // -------------------------------------------------------------------------
  // C. Token edit
  // -------------------------------------------------------------------------
  console.log('\n--- C. Token Edit ---')
  const tokenA = generateEditToken()
  const tokenB = generateEditToken()
  assert('token 43 karakter base64url', tokenA.length === 43 && /^[A-Za-z0-9_-]+$/.test(tokenA))
  assert('dua token berbeda', tokenA !== tokenB)
  const hashA = hashEditToken(tokenA, TEST_PEPPER)
  assert('hash hex 64 karakter & != token', /^[a-f0-9]{64}$/.test(hashA) && hashA !== tokenA)
  assert('hash deterministik', hashEditToken(tokenA, TEST_PEPPER) === hashA)
  assert('hash berbeda dengan pepper berbeda', hashEditToken(tokenA, 'pepper-lain-minimal-32-karakter-abcdef') !== hashA)
  assert('verify token benar = true', verifyEditTokenHash(tokenA, hashA, TEST_PEPPER) === true)
  assert('verify token salah = false', verifyEditTokenHash(tokenB, hashA, TEST_PEPPER) === false)
  assert('verify hash terpotong = false', verifyEditTokenHash(tokenA, hashA.slice(0, 10), TEST_PEPPER) === false)
  assert('verify token kosong = false', verifyEditTokenHash('', hashA, TEST_PEPPER) === false)
  const hashB = hashEditToken(tokenB, TEST_PEPPER)
  assert('regenerate: hash lama != hash baru', hashA !== hashB)
  assert('regenerate: token lama tidak cocok dengan hash baru', verifyEditTokenHash(tokenA, hashB, TEST_PEPPER) === false)
  assert('regenerate: token baru cocok dengan hash baru', verifyEditTokenHash(tokenB, hashB, TEST_PEPPER) === true)
  assert('isEditTokenHashFormat valid/invalid', isEditTokenHashFormat(hashA) === true && isEditTokenHashFormat('abc') === false)
  assert('isPlausibleEditToken valid/invalid', isPlausibleEditToken(tokenA) === true && isPlausibleEditToken('pendek') === false)
  assert('safeStringEqual benar/salah', safeStringEqual('abc', 'abc') === true && safeStringEqual('abc', 'abd') === false)

  // Uji aturan pepper produksi
  const savedNodeEnv = process.env.NODE_ENV
  const savedPepper = process.env.INVITATION_TOKEN_PEPPER
  try {
    (process.env as any).NODE_ENV = 'production'
    delete process.env.INVITATION_TOKEN_PEPPER
    await expectThrow(() => resolveTokenPepper(), 'produksi tanpa INVITATION_TOKEN_PEPPER ditolak')
    process.env.INVITATION_TOKEN_PEPPER = 'terlalu-pendek'
    await expectThrow(() => resolveTokenPepper(), 'produksi dengan pepper < 32 karakter ditolak')
    process.env.INVITATION_TOKEN_PEPPER = 'x'.repeat(32)
    assert('produksi dengan pepper >= 32 karakter diterima', resolveTokenPepper().length === 32)
  } finally {
    (process.env as any).NODE_ENV = savedNodeEnv
    process.env.INVITATION_TOKEN_PEPPER = savedPepper || TEST_PEPPER
  }
  process.env.INVITATION_TOKEN_PEPPER = TEST_PEPPER

  // -------------------------------------------------------------------------
  // D. Validators & sanitasi
  // -------------------------------------------------------------------------
  console.log('\n--- D. Validator Field & URL Maps ---')
  assert('sanitizeText buang script & tag HTML', sanitizeText('<script>alert(1)</script>Halo <b>Dunia</b>') === 'Halo Dunia', sanitizeText('<script>alert(1)</script>Halo <b>Dunia</b>'))
  assert('sanitizeText buang img onerror', sanitizeText('<img src=x onerror=alert(1)>Aman') === 'Aman')
  assert('sanitizeText buang karakter kontrol', sanitizeText('Halo\u0000\u0007 Dunia') === 'Halo Dunia')
  assert('sanitizeText trim', sanitizeText('   Halo   ') === 'Halo')

  assert('judul 120 diterima', validateEventTitle('a'.repeat(120)) === true)
  assert('judul 121 ditolak', typeof validateEventTitle('a'.repeat(121)) === 'string')
  assert('nama 80 diterima', validateCelebratedName('a'.repeat(80)) === true)
  assert('nama 81 ditolak', typeof validateCelebratedName('a'.repeat(81)) === 'string')
  assert('lokasi 120 diterima', validateLocationName('a'.repeat(120)) === true)
  assert('lokasi 121 ditolak', typeof validateLocationName('a'.repeat(121)) === 'string')
  assert('teks pembuka/ucapan/penutup 1000 diterima', [validateOpeningText, validateGreetingText, validateClosingText].every((f) => f('a'.repeat(1000)) === true))
  assert('teks pembuka 1001 ditolak', typeof validateOpeningText('a'.repeat(1001)) === 'string')
  assert('nama tamu 80 diterima & 81 ditolak', validateGuestName('a'.repeat(80)) === true && typeof validateGuestName('a'.repeat(81)) === 'string')
  assert('nama tamu kosong ditolak', typeof validateGuestName('   ') === 'string')
  assert('ucapan RSVP 500 diterima & 501 ditolak', validateRsvpMessage('a'.repeat(500)) === true && typeof validateRsvpMessage('a'.repeat(501)) === 'string')
  assert('validateTextLength non-string ditolak', typeof validateTextLength(123, 10, 'X') === 'string')
  assert('customer_name kosong ditolak', typeof validateCustomerName('') === 'string')
  assert('batas konstanta sesuai (foto maks 6, field baru 100/300/80/120)', INVITATION_LIMITS.eventTitle === 120 && MAX_INVITATION_PHOTOS === 6 && INVITATION_LIMITS.tagline === 100 && INVITATION_LIMITS.quoteText === 300 && INVITATION_LIMITS.quoteSource === 80 && INVITATION_LIMITS.dressCode === 120)
  assert('8 template ID Kala', TEMPLATE_IDS.length === 8 && TEMPLATE_IDS.every((id) => /^kala-0[1-8]$/.test(id)) && DEFAULT_TEMPLATE_ID === 'kala-01')
  assert(
    'label 8 template Kala',
    TEMPLATE_OPTIONS.length === 8 &&
      TEMPLATE_OPTIONS.map((o) => o.label).join(',') ===
        'Kala Lembut,Kala Malam,Kala Klasik,Kala Editorial,Kala Botanikal,Kala Atelier,Kala Romantis,Kala Sinematik'
  )
  assert('validasi tagline 100 diterima / 101 ditolak', validateTagline('a'.repeat(100)) === true && typeof validateTagline('a'.repeat(101)) === 'string')
  assert('validasi kutipan 300 diterima / 301 ditolak', validateQuoteText('a'.repeat(300)) === true && typeof validateQuoteText('a'.repeat(301)) === 'string')
  assert('validasi sumber kutipan 80 diterima / 81 ditolak', validateQuoteSource('a'.repeat(80)) === true && typeof validateQuoteSource('a'.repeat(81)) === 'string')
  assert('validasi dress code 120 diterima / 121 ditolak', validateDressCode('a'.repeat(120)) === true && typeof validateDressCode('a'.repeat(121)) === 'string')
  assert('field opsional baru boleh kosong', validateTagline('') === true && validateQuoteText('') === true && validateQuoteSource('') === true && validateDressCode('') === true)

  const allowedMaps = [
    'https://maps.app.goo.gl/abc123',
    'https://goo.gl/maps/xyz',
    'https://maps.google.com/?q=-7.2,112.7',
    'https://maps.google.co.id/place/abc',
    'https://www.google.com/maps/place/Kala',
    'https://google.com/maps/search/?api=1&query=x',
    'https://google.co.id/maps/place/y',
  ]
  for (const url of allowedMaps) {
    assert(`Maps URL diterima: ${url}`, isAllowedMapsUrl(url) === true && validateMapsUrl(url) === true)
  }
  const rejectedMaps = [
    'http://maps.google.com/?q=x',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.com/maps',
    'https://maps.google.com.evil.com/?q=1',
    'https://google.evil/maps',
    'https://www.google.com/search?q=x',
    'https://user:pass@maps.google.com/x',
    'https://maps.google.com:8443/x',
    'https://maps.app.goo.gl.evil.com/x',
  ]
  for (const url of rejectedMaps) {
    assert(`Maps URL ditolak: ${url}`, isAllowedMapsUrl(url) === false && typeof validateMapsUrl(url) === 'string')
  }
  assert('Maps URL kosong opsional valid di field', validateMapsUrl('') === true && isAllowedMapsUrl('') === false)

  assert('event_time normalisasi 09.30', normalizeEventTime('09.30') === '09.30')
  assert('event_time normalisasi 9:30 -> 09.30', normalizeEventTime('9:30') === '09.30')
  assert('event_time normalisasi 09:30 -> 09.30', normalizeEventTime('09:30') === '09.30')
  assert('event_time 23.59 valid', isValidEventTime('23.59') === true && normalizeEventTime('23.59') === '23.59')
  assert('event_time kosong valid', isValidEventTime('') === true && normalizeEventTime('') === null)
  assert('event_time 24.00 ditolak', isValidEventTime('24.00') === false && normalizeEventTime('24.00') === null)
  assert('event_time 09.60 ditolak', isValidEventTime('09.60') === false)
  assert('event_time abc ditolak', validateEventTime('abc') !== true)
  assert('event_date field valid/kosong/invalid', validateEventDateField('') === true && validateEventDateField('2027-01-15') === true && validateEventDateField('2027-02-30') !== true)

  // -------------------------------------------------------------------------
  // E. Access control role
  // -------------------------------------------------------------------------
  console.log('\n--- E. Access Control Role ---')
  for (const { label, user } of ROLES) {
    const expectedManager = label === 'superadmin' || label === 'operator'
    const accessAllowed = Boolean(canManageInvitations({ req: { user } } as any))
    assert(`canManageInvitations(${label}) = ${expectedManager}`, accessAllowed === expectedManager)
    assert(`isInvitationManager(${label}) = ${expectedManager}`, isInvitationManager(user) === expectedManager)

    for (const action of ['read', 'create', 'update', 'delete'] as const) {
      const fn = (Invitations.access as any)?.[action]
      const allowed = fn ? Boolean(await fn({ req: { user } } as any)) : Boolean(user)
      assert(`Invitations.${action} ${label} = ${expectedManager}`, allowed === expectedManager)
    }

    const rsvpRead = Boolean(await (InvitationRsvps.access as any).read({ req: { user } } as any))
    const rsvpDelete = Boolean(await (InvitationRsvps.access as any).delete({ req: { user } } as any))
    const rsvpCreate = Boolean(await (InvitationRsvps.access as any).create({ req: { user } } as any))
    const rsvpUpdate = Boolean(await (InvitationRsvps.access as any).update({ req: { user } } as any))
    assert(`InvitationRsvps read/delete ${label} = ${expectedManager}`, rsvpRead === expectedManager && rsvpDelete === expectedManager)
    assert(`InvitationRsvps create/update ${label} selalu false`, rsvpCreate === false && rsvpUpdate === false)

    const tombRead = Boolean(await (InvitationTombstones.access as any).read({ req: { user } } as any))
    const tombCreate = Boolean(await (InvitationTombstones.access as any).create({ req: { user } } as any))
    const tombUpdate = Boolean(await (InvitationTombstones.access as any).update({ req: { user } } as any))
    const tombDelete = Boolean(await (InvitationTombstones.access as any).delete({ req: { user } } as any))
    assert(`InvitationTombstones read ${label} = ${expectedManager}`, tombRead === expectedManager)
    assert(`InvitationTombstones create/update/delete ${label} selalu false`, !tombCreate && !tombUpdate && !tombDelete)

    const auditRead = Boolean(await (InvitationAuditLogs.access as any).read({ req: { user } } as any))
    const auditCreate = Boolean(await (InvitationAuditLogs.access as any).create({ req: { user } } as any))
    const auditUpdate = Boolean(await (InvitationAuditLogs.access as any).update({ req: { user } } as any))
    const auditDelete = Boolean(await (InvitationAuditLogs.access as any).delete({ req: { user } } as any))
    assert(`InvitationAuditLogs read ${label} = ${expectedManager}`, auditRead === expectedManager)
    assert(`InvitationAuditLogs create/update/delete ${label} selalu false`, !auditCreate && !auditUpdate && !auditDelete)
  }

  const hashField = (Invitations.fields as any[]).find((f) => f.name === 'editTokenHash')
  assert('field editTokenHash ada', Boolean(hashField))
  assert('editTokenHash hidden true', hashField?.hidden === true)
  assert('editTokenHash access read/create/update false', Boolean(
    hashField &&
    hashField.access?.read &&
    hashField.access?.create &&
    hashField.access?.update &&
    hashField.access.read({}) === false &&
    hashField.access.create({}) === false &&
    hashField.access.update({}) === false
  ))
  assert('admin menu hidden untuk author', Boolean((Invitations.admin as any).hidden({ user: ROLES[3].user })) === true)
  assert('admin menu tampil untuk operator', Boolean((Invitations.admin as any).hidden({ user: ROLES[2].user })) === false)

  const templateField = (Invitations.fields as any[]).find((f) => f.name === 'templateId')
  assert('field templateId select 8 opsi & bisa diubah admin', templateField?.type === 'select' && templateField?.options?.length === 8 && templateField?.admin?.readOnly !== true && templateField?.validate?.('kala-08') === true && templateField?.validate?.('kala-99') !== true)
  for (const fieldName of ['tagline', 'quoteText', 'quoteSource', 'dressCode']) {
    assert(`field opsional ${fieldName} ada di koleksi`, Boolean((Invitations.fields as any[]).find((f) => f.name === fieldName)))
  }

  const mediaInvitationField = (Media.fields as any[]).find((f) => f.name === 'invitation')
  assert('field media.invitation ada + indexed', Boolean(mediaInvitationField) && mediaInvitationField.index === true)
  assert('media.invitation read butuh user login', Boolean(mediaInvitationField.access.read({ req: { user: undefined } })) === false && Boolean(mediaInvitationField.access.read({ req: { user: ROLES[3].user } })) === true)
  assert('media.invitation create/update hanya manager', Boolean(mediaInvitationField.access.create({ req: { user: ROLES[3].user } })) === false && Boolean(mediaInvitationField.access.create({ req: { user: ROLES[2].user } })) === true)
  const mediaCreate = await (Media.access as any).create({ req: { user: ROLES[3].user } } as any)
  const mediaDeleteAuthor = await (Media.access as any).delete({ req: { user: ROLES[3].user } } as any)
  const mediaDeleteOperator = await (Media.access as any).delete({ req: { user: ROLES[2].user } } as any)
  assert('Media access create global tidak diubah (user login author = true)', Boolean(mediaCreate) === true)
  assert('Media access delete tetap superadmin/operator', Boolean(mediaDeleteAuthor) === false && Boolean(mediaDeleteOperator) === true)

  // -------------------------------------------------------------------------
  // F. Rules logika tanggal & slug immutable
  // -------------------------------------------------------------------------
  console.log('\n--- F. Aturan Tanggal, Publish & Slug Immutable ---')
  await expectThrow(
    () => assertSlugMutable({ status: 'published', customerSlug: 'lama' }, 'baru'),
    'slug tidak bisa diubah setelah publish'
  )
  await expectThrow(
    () => assertSlugMutable({ status: 'published', customerSlug: 'lama' }, 'baru'),
    'pesan slug immutable sesuai',
    'tidak dapat diubah setelah undangan dipublikasikan'
  )
  assert('slug sama setelah publish diizinkan', (() => {
    try { assertSlugMutable({ status: 'published', customerSlug: 'lama' }, 'lama'); return true } catch { return false }
  })())
  assert('slug boleh diubah saat draft', (() => {
    try { assertSlugMutable({ status: 'draft', customerSlug: 'lama' }, 'baru'); return true } catch { return false }
  })())
  await expectThrow(
    () => assertStatusChangeAllowed('draft', 'published', false),
    'ubah status tanpa system context ditolak',
    'hanya dapat diubah melalui alur publish/purge'
  )
  const statusOk = (() => {
    try { assertStatusChangeAllowed('draft', 'published', true); return true } catch { return false }
  })()
  assert('ubah draft->published dengan system context diizinkan', statusOk)
  await expectThrow(
    () => assertStatusChangeAllowed('published', 'draft', true),
    'published->draft ditolak walau system context'
  )
  assert('status sama diizinkan', (() => {
    try { assertStatusChangeAllowed('draft', 'draft', false); return true } catch { return false }
  })())

  const fixedNow = new Date('2026-12-27T10:00:00.000Z')
  const draftSchedule = deriveInvitationSchedule({ status: 'draft', eventDate: null, original: null, now: fixedNow })
  assert('schedule draft: purgeAt null', draftSchedule.purgeAt === null)
  assert('schedule draft: draftExpiresAt = now + 30 hari', draftSchedule.draftExpiresAt === computeDraftExpiresAt(fixedNow).toISOString(), String(draftSchedule.draftExpiresAt))
  assert('schedule draft: publishedAt null', draftSchedule.publishedAt === null)
  const pubSchedule = deriveInvitationSchedule({
    status: 'published',
    eventDate: '2026-12-27',
    original: { status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' } as any,
    now: fixedNow,
  })
  assert('schedule published: purgeAt = event+60 23:59:59 WIB', pubSchedule.purgeAt === '2027-02-25T16:59:59.999Z', String(pubSchedule.purgeAt))
  assert('schedule published: draftExpiresAt null', pubSchedule.draftExpiresAt === null)
  assert('schedule published: publishedAt sekali (dipertahankan)', pubSchedule.publishedAt === '2026-12-20T00:00:00.000Z')
  const pubScheduleNew = deriveInvitationSchedule({ status: 'published', eventDate: '2026-12-27', original: null, now: fixedNow })
  assert('schedule published baru: publishedAt = now', pubScheduleNew.publishedAt === fixedNow.toISOString())
  await expectThrow(
    () => deriveInvitationSchedule({ status: 'published', eventDate: null, original: null, now: fixedNow }),
    'schedule published tanpa event_date ditolak'
  )

  const completeDoc = {
    eventTitle: 'Ulang Tahun',
    celebratedName: 'Aisyah',
    eventDate: '2026-12-28',
    locationName: 'Rumah',
    mapsUrl: 'https://maps.app.goo.gl/abc',
  }
  assert('publish readiness valid (besok WIB)', validatePublishReadiness(completeDoc, fixedNow).valid === true)
  assert('publish readiness valid (hari ini WIB)', validatePublishReadiness({ ...completeDoc, eventDate: '2026-12-27' }, fixedNow).valid === true)
  const pubPast = validatePublishReadiness({ ...completeDoc, eventDate: '2026-12-26' }, fixedNow)
  assert('publish readiness menolak tanggal lampau', pubPast.valid === false && pubPast.errors.some((e) => e.includes('sudah lewat')))
  const pubMissing = validatePublishReadiness({ eventTitle: '', celebratedName: '', eventDate: '', locationName: '', mapsUrl: 'javascript:alert(1)' }, fixedNow)
  assert('publish readiness menolak field wajib kosong & maps invalid', pubMissing.valid === false && pubMissing.errors.length >= 5)

  assert('ubah tanggal draft kosong diizinkan', checkCustomerEventDateChange({ status: 'draft', currentEventDate: null, newEventDate: '', now: fixedNow }).allowed === true)
  assert('ubah tanggal draft format invalid ditolak', checkCustomerEventDateChange({ status: 'draft', currentEventDate: null, newEventDate: '2026-13-40', now: fixedNow }).allowed === false)
  const draftPastCheck = checkCustomerEventDateChange({ status: 'draft', currentEventDate: null, newEventDate: '2026-12-26', now: fixedNow })
  assert('draft: pelanggan tidak boleh isi tanggal lampau (H-4)', draftPastCheck.allowed === false && Boolean(draftPastCheck.error?.includes('sudah lewat')))
  assert('draft: tanggal hari ini WIB diizinkan', checkCustomerEventDateChange({ status: 'draft', currentEventDate: null, newEventDate: '2026-12-27', now: fixedNow }).allowed === true)
  assert('draft: tanggal masa depan diizinkan', checkCustomerEventDateChange({ status: 'draft', currentEventDate: null, newEventDate: '2027-01-10', now: fixedNow }).allowed === true)
  assert('published ubah tanggal ke masa depan diizinkan', checkCustomerEventDateChange({ status: 'published', currentEventDate: '2026-12-28', newEventDate: '2027-01-10', now: fixedNow }).allowed === true)
  assert('published ubah tanggal ke lampau ditolak', checkCustomerEventDateChange({ status: 'published', currentEventDate: '2026-12-28', newEventDate: '2026-12-26', now: fixedNow }).allowed === false)
  const pastCurrent = checkCustomerEventDateChange({ status: 'published', currentEventDate: '2026-12-20', newEventDate: '2027-01-10', now: fixedNow })
  assert('published: tanggal acara sudah lewat -> pelanggan tidak bisa ubah (hubungi admin)', pastCurrent.allowed === false && Boolean(pastCurrent.error?.includes('Hubungi admin')))
  assert('published: tanggal sama dengan tanggal lampau tidak dianggap perubahan', checkCustomerEventDateChange({ status: 'published', currentEventDate: '2026-12-20', newEventDate: '2026-12-20', now: fixedNow }).allowed === true)
  assert('published: mengosongkan tanggal ditolak', checkCustomerEventDateChange({ status: 'published', currentEventDate: '2026-12-28', newEventDate: '', now: fixedNow }).allowed === false)

  assert('URL edit memakai fragmen #token', buildEditUrl('abcDEF123', 'https://kala.test') === 'https://kala.test/undangan/edit#abcDEF123')
  assert('base URL fallback default', getInvitationPublicBaseUrl({} as any) === 'https://kalababyspa.com')
  assert('base URL prioritas INVITATION_PUBLIC_BASE_URL', getInvitationPublicBaseUrl({ INVITATION_PUBLIC_BASE_URL: 'https://x.test/', FRONTEND_URL: 'https://y.test' } as any) === 'https://x.test')

  // -------------------------------------------------------------------------
  // G. Hook koleksi Invitations (mock payload)
  // -------------------------------------------------------------------------
  console.log('\n--- G. Hook Invitations (Tanpa DB) ---')
  const beforeValidate = Invitations.hooks!.beforeValidate![0] as any
  const beforeChange = Invitations.hooks!.beforeChange![0] as any
  const afterChange = Invitations.hooks!.afterChange![0] as any
  const beforeDelete = Invitations.hooks!.beforeDelete![0] as any
  const afterDelete = Invitations.hooks!.afterDelete![0] as any

  // beforeValidate: sanitize, trim, default template, draft_expires_at
  const payloadClean = createMockPayload()
  const vData = await beforeValidate({
    data: {
      customerName: '  <b>Bunda</b> Ani  ',
      customerSlug: ' bunda-ani ',
      eventTitle: '<script>x</script>Ulang Tahun',
      eventDate: ' 2027-01-15 ',
      eventTime: '9:30',
      mapsUrl: ' https://maps.app.goo.gl/abc ',
    },
    originalDoc: null,
    operation: 'create',
    req: { payload: payloadClean, context: {} },
  })
  assert('beforeValidate trim & sanitasi nama', vData.customerName === 'Bunda Ani', vData.customerName)
  assert('beforeValidate trim slug', vData.customerSlug === 'bunda-ani')
  assert('beforeValidate sanitasi script judul', vData.eventTitle === 'Ulang Tahun')
  assert('beforeValidate trim tanggal', vData.eventDate === '2027-01-15')
  assert('beforeValidate normalisasi jam 9:30 -> 09.30', vData.eventTime === '09.30')
  assert('beforeValidate template default kala-01', vData.templateId === 'kala-01')
  assert('beforeValidate set draft_expires_at saat draft', typeof vData.draftExpiresAt === 'string' && !Number.isNaN(Date.parse(vData.draftExpiresAt)))

  // beforeValidate: reserved slug, duplicate active, tombstone
  await expectThrow(
    () => beforeValidate({ data: { customerName: 'X', customerSlug: 'edit' }, originalDoc: null, operation: 'create', req: { payload: createMockPayload(), context: {} } }),
    'beforeValidate menolak slug reserved',
    'tidak boleh dipakai'
  )
  await expectThrow(
    () => beforeValidate({
      data: { customerName: 'X', customerSlug: 'bunda-ani' },
      originalDoc: null,
      operation: 'create',
      req: { payload: createMockPayload({ collections: { invitations: [{ id: 1, customerSlug: 'bunda-ani' }] } }), context: {} },
    }),
    'beforeValidate menolak slug duplikat undangan aktif',
    'sudah dipakai'
  )
  await expectThrow(
    () => beforeValidate({
      data: { customerName: 'X', customerSlug: 'bunda-ani' },
      originalDoc: null,
      operation: 'create',
      req: { payload: createMockPayload({ collections: { 'invitation-tombstones': [{ id: 1, customerSlug: 'bunda-ani' }] } }), context: {} },
    }),
    'beforeValidate menolak slug tombstone',
    'sudah dikunci'
  )
  await expectThrow(
    () => beforeValidate({
      data: { photos: [1, 2, 3, 4, 5, 6, 7] },
      originalDoc: null,
      operation: 'update',
      req: { payload: createMockPayload(), context: {} },
    }),
    'beforeValidate menolak lebih dari 6 foto',
    'Maksimal 6 foto'
  )
  const sixPhotosData = await beforeValidate({
    data: { photos: [1, 2, 3, 4, 5, 6] },
    originalDoc: null,
    operation: 'update',
    req: { payload: createMockPayload(), context: {} },
  })
  assert('beforeValidate menerima 6 foto', Array.isArray(sixPhotosData.photos) && sixPhotosData.photos.length === 6)
  await expectThrow(
    () => beforeValidate({
      data: { customerName: 'X', customerSlug: 'bunda-ani', templateId: 'kala-99' },
      originalDoc: null,
      operation: 'create',
      req: { payload: createMockPayload(), context: {} },
    }),
    'beforeValidate menolak template ID asing',
    'Template undangan tidak dikenal.'
  )
  const validTemplateData = await beforeValidate({
    data: { customerName: 'X', customerSlug: 'bunda-ani', templateId: 'kala-05' },
    originalDoc: null,
    operation: 'create',
    req: { payload: createMockPayload(), context: {} },
  })
  assert('beforeValidate menerima template kala-05', validTemplateData.templateId === 'kala-05')
  const sanitizedNewFields = await beforeValidate({
    data: {
      customerName: 'X',
      customerSlug: 'bunda-ani',
      tagline: '  <b>Tagline</b>  ',
      quoteText: ' <script>x</script>Kutipan ',
      quoteSource: ' <i>Sumber</i> ',
      dressCode: ' <b>Putih</b> ',
    },
    originalDoc: null,
    operation: 'create',
    req: { payload: createMockPayload(), context: {} },
  })
  assert(
    'beforeValidate sanitasi field baru',
    sanitizedNewFields.tagline === 'Tagline' &&
      sanitizedNewFields.quoteText === 'Kutipan' &&
      sanitizedNewFields.quoteSource === 'Sumber' &&
      sanitizedNewFields.dressCode === 'Putih'
  )

  // beforeChange: create tanpa hash ditolak
  await expectThrow(
    () => beforeChange({
      data: { customerName: 'Bunda Ani', customerSlug: 'bunda-ani', status: 'draft' },
      originalDoc: null,
      operation: 'create',
      req: { payload: createMockPayload(), context: {}, user: ROLES[2].user },
    }),
    'create standar tanpa token/hash ditolak',
    'Buat undangan'
  )

  const draftHash = hashEditToken('token-draft-uji', TEST_PEPPER)
  const createResult = await beforeChange({
    data: {
      customerName: 'Bunda Ani',
      customerSlug: 'bunda-ani',
      status: 'draft',
      editTokenHash: draftHash,
      eventDate: '2027-01-15',
    },
    originalDoc: null,
    operation: 'create',
    req: { payload: createMockPayload(), context: {}, user: ROLES[2].user },
  })
  assert('beforeChange create: status draft', createResult.status === 'draft')
  assert('beforeChange create: purgeAt null saat draft', createResult.purgeAt === null)
  assert('beforeChange create: draftExpiresAt terisi', typeof createResult.draftExpiresAt === 'string')
  assert('beforeChange create: publishedAt null', createResult.publishedAt === null)
  assert('beforeChange create: createdBy dari req.user', createResult.createdBy === 2)

  await expectThrow(
    () => beforeChange({
      data: { customerName: 'Bunda Ani', customerSlug: 'bunda-ani', status: 'published', editTokenHash: draftHash },
      originalDoc: null,
      operation: 'create',
      req: { payload: createMockPayload(), context: {}, user: ROLES[2].user },
    }),
    'create dengan status published tanpa system context ditolak'
  )

  // slug immutable di beforeChange
  await expectThrow(
    () => beforeChange({
      data: { customerSlug: 'slug-baru', eventDate: '2027-01-15' },
      originalDoc: { id: 1, status: 'published', customerSlug: 'slug-lama', eventDate: '2027-01-15', editTokenHash: draftHash, publishedAt: '2026-12-20T00:00:00.000Z' },
      operation: 'update',
      req: { payload: createMockPayload(), context: {}, user: ROLES[2].user },
    }),
    'beforeChange menolak perubahan slug saat published',
    'tidak dapat diubah setelah undangan dipublikasikan'
  )

  // status change guard di beforeChange
  await expectThrow(
    () => beforeChange({
      data: { status: 'published' },
      originalDoc: { id: 1, status: 'draft', customerSlug: 'bunda-ani', editTokenHash: draftHash, eventDate: '2027-01-15' },
      operation: 'update',
      req: { payload: createMockPayload(), context: {}, user: ROLES[2].user },
    }),
    'beforeChange menolak ubah status tanpa system context',
    'hanya dapat diubah melalui alur publish/purge'
  )

  const publishedChange = await beforeChange({
    data: { status: 'published' },
    originalDoc: { id: 1, status: 'draft', customerSlug: 'bunda-ani', editTokenHash: draftHash, eventDate: '2026-12-27', publishedAt: null },
    operation: 'update',
    req: { payload: createMockPayload(), context: { invitationsAllowStatusChange: true }, user: undefined },
  })
  assert('beforeChange publish: status published', publishedChange.status === 'published')
  assert('beforeChange publish: purge_at dihitung', publishedChange.purgeAt === '2027-02-25T16:59:59.999Z', String(publishedChange.purgeAt))
  assert('beforeChange publish: draft_expires_at null', publishedChange.draftExpiresAt === null)
  assert('beforeChange publish: published_at terisi sekali', typeof publishedChange.publishedAt === 'string')

  const dateChangedPublished = await beforeChange({
    data: { eventDate: '2027-01-01' },
    originalDoc: { id: 1, status: 'published', customerSlug: 'bunda-ani', editTokenHash: draftHash, eventDate: '2026-12-27', publishedAt: '2026-12-20T00:00:00.000Z', purgeAt: '2027-02-25T16:59:59.999Z' },
    operation: 'update',
    req: { payload: createMockPayload(), context: {}, user: ROLES[2].user },
  })
  assert('beforeChange ubah tanggal published menghitung ulang purge_at', dateChangedPublished.purgeAt === '2027-03-02T16:59:59.999Z', String(dateChangedPublished.purgeAt))
  assert('beforeChange ubah tanggal published mempertahankan published_at', dateChangedPublished.publishedAt === '2026-12-20T00:00:00.000Z')

  // H-1: kepemilikan media lewat invitation.photos
  {
    const makeMediaPayload = () => {
      const media = [
        { id: 801, invitation: null },
        { id: 802, invitation: { id: 999 } },
        { id: 803, invitation: 900 },
      ]
      const updates: any[] = []
      const payload: any = {
        media,
        updates,
        async find(args: any) {
          if (args.collection !== 'media') return { docs: [], totalDocs: 0 }
          const ids: any[] = args.where?.id?.in || []
          const docs = media.filter((m) => ids.map(String).includes(String(m.id)))
          return { docs, totalDocs: docs.length }
        },
        async update(args: any) {
          updates.push(args)
          if (args.collection === 'media') {
            const m = media.find((x) => String(x.id) === String(args.id))
            if (m) m.invitation = args.data.invitation
          }
          return {}
        },
      }
      return payload
    }

    const ownedDraft = {
      id: 900,
      status: 'draft',
      customerSlug: 'bunda-ani',
      editTokenHash: draftHash,
      eventDate: '2027-01-15',
    }
    const allowPayload = makeMediaPayload()
    const allowedPhotos = await beforeChange({
      data: { photos: [801] },
      originalDoc: ownedDraft,
      operation: 'update',
      req: { payload: allowPayload, context: {}, user: ROLES[2].user },
    })
    assert('beforeChange menerima media pustaka tanpa pemilik di photos', Array.isArray(allowedPhotos.photos) && allowedPhotos.photos[0] === 801)
    assert('beforeChange tidak mengubah media milik undangan lain', allowPayload.updates.length === 0)

    await expectThrow(
      () =>
        beforeChange({
          data: { photos: [802] },
          originalDoc: ownedDraft,
          operation: 'update',
          req: { payload: makeMediaPayload(), context: {}, user: ROLES[2].user },
        }),
      'beforeChange menolak media milik undangan lain',
      'undangan lain'
    )
    await expectThrow(
      () =>
        beforeChange({
          data: { photos: [804] },
          originalDoc: ownedDraft,
          operation: 'update',
          req: { payload: makeMediaPayload(), context: {}, user: ROLES[2].user },
        }),
      'beforeChange menolak media yang tidak ditemukan',
      'tidak ditemukan'
    )

    const claimPayload = makeMediaPayload()
    await afterChange({
      doc: { id: 900, customerSlug: 'bunda-ani', status: 'draft', editTokenHash: draftHash, photos: [801, 802] },
      previousDoc: { id: 900, customerSlug: 'bunda-ani', status: 'draft', photos: [] },
      operation: 'update',
      req: { payload: claimPayload, context: {}, user: ROLES[2].user },
    })
    const claim = claimPayload.updates.find((u: any) => u.collection === 'media' && String(u.id) === '801')
    assert('afterChange mengambil kepemilikan media pustaka (invitation = id undangan)', claim?.data?.invitation === 900 && claim?.overrideAccess === true)
    assert('afterChange tidak mengubah media milik undangan lain', !claimPayload.updates.some((u: any) => String(u.id) === '802' || String(u.id) === '803'))
  }

  // afterChange audit
  const auditPayload1 = createMockPayload()
  await afterChange({
    doc: { id: 10, customerSlug: 'bunda-ani', status: 'draft', editTokenHash: draftHash },
    previousDoc: null,
    operation: 'create',
    req: { payload: auditPayload1, user: ROLES[2].user, context: {} },
  })
  assert('afterChange create menulis audit create', auditPayload1.auditLogs.length === 1 && auditPayload1.auditLogs[0].action === 'create' && auditPayload1.auditLogs[0].actorType === 'admin')
  assert('audit create tanpa token/hash', !JSON.stringify(auditPayload1.auditLogs[0]).includes(draftHash))

  const auditPayload2 = createMockPayload()
  await afterChange({
    doc: { id: 10, customerSlug: 'bunda-ani', status: 'published', eventDate: '2027-01-01', purgeAt: '2027-03-02T16:59:59.999Z', publishedAt: '2026-12-20T00:00:00.000Z' },
    previousDoc: { id: 10, customerSlug: 'bunda-ani', status: 'published', eventDate: '2026-12-27', publishedAt: '2026-12-20T00:00:00.000Z' },
    operation: 'update',
    req: { payload: auditPayload2, user: ROLES[2].user, context: {} },
  })
  assert('afterChange ubah tanggal menulis audit date_changed', auditPayload2.auditLogs.some((l: any) => l.action === 'date_changed' && l.meta?.old_event_date === '2026-12-27' && l.meta?.new_event_date === '2027-01-01'))

  const auditPayload3 = createMockPayload()
  const newHash = hashEditToken('token-baru-uji', TEST_PEPPER)
  await afterChange({
    doc: { id: 10, customerSlug: 'bunda-ani', status: 'draft', editTokenHash: newHash },
    previousDoc: { id: 10, customerSlug: 'bunda-ani', status: 'draft', editTokenHash: draftHash },
    operation: 'update',
    req: { payload: auditPayload3, user: ROLES[2].user, context: {} },
  })
  assert('afterChange regenerate hash menulis audit regenerate_token', auditPayload3.auditLogs.some((l: any) => l.action === 'regenerate_token'))
  assert('audit regenerate tidak memuat hash/token', !JSON.stringify(auditPayload3.auditLogs).includes(newHash) && !JSON.stringify(auditPayload3.auditLogs).includes('token-baru-uji'))

  const auditPayload4 = createMockPayload()
  await afterChange({
    doc: { id: 10, customerSlug: 'bunda-ani', status: 'published', eventDate: '2026-12-27', purgeAt: '2027-02-25T16:59:59.999Z', publishedAt: '2026-12-27T00:00:00.000Z' },
    previousDoc: { id: 10, customerSlug: 'bunda-ani', status: 'draft', eventDate: '2026-12-27' },
    operation: 'update',
    req: { payload: auditPayload4, context: { invitationActor: { type: 'customer', id: null } } },
  })
  assert('afterChange publish menulis audit publish oleh customer', auditPayload4.auditLogs.some((l: any) => l.action === 'publish' && l.actorType === 'customer'))

  const auditSkipPayload = createMockPayload()
  await afterChange({
    doc: { id: 10, customerSlug: 'bunda-ani', status: 'draft' },
    previousDoc: null,
    operation: 'create',
    req: { payload: auditSkipPayload, context: { skipInvitationAudit: true } },
  })
  assert('afterChange skip audit bila context skipInvitationAudit', auditSkipPayload.auditLogs.length === 0)

  // afterDelete audit + beforeDelete cleanup fallback
  const deleteAuditPayload = createMockPayload()
  await afterDelete({
    doc: { id: 11, customerSlug: 'bunda-ani', status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' },
    req: { payload: deleteAuditPayload, user: ROLES[2].user, context: { invitationTombstoneCreated: true, invitationMediaDeleted: 1 } },
  })
  assert('afterDelete menulis audit delete dengan meta aman', deleteAuditPayload.auditLogs.length === 1 && deleteAuditPayload.auditLogs[0].action === 'delete' && deleteAuditPayload.auditLogs[0].meta?.tombstone_created === true)

  // beforeDelete fallback untuk undangan published: buat tombstone; draft: tidak
  const fallbackPublished = createMockPayload({
    findByIdMap: { 'invitations:20': { id: 20, customerSlug: 'pernah-publish', status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' } },
  })
  const reqFallback1: any = { payload: fallbackPublished, context: {} }
  await beforeDelete({ id: 20, req: reqFallback1, context: reqFallback1.context })
  assert('beforeDelete fallback published membuat tombstone', fallbackPublished.createdDocs.some((c: any) => c.collection === 'invitation-tombstones' && c.data.customerSlug === 'pernah-publish' && c.data.reason === 'deleted_admin'))

  const fallbackDraft = createMockPayload({
    findByIdMap: { 'invitations:21': { id: 21, customerSlug: 'masih-draft', status: 'draft', publishedAt: null } },
  })
  const reqFallback2: any = { payload: fallbackDraft, context: {} }
  await beforeDelete({ id: 21, req: reqFallback2, context: reqFallback2.context })
  assert('beforeDelete fallback draft tidak membuat tombstone', !fallbackDraft.createdDocs.some((c: any) => c.collection === 'invitation-tombstones'))

  // -------------------------------------------------------------------------
  // H. Endpoint admin & internal (mock)
  // -------------------------------------------------------------------------
  console.log('\n--- H. Endpoint Admin & Internal (Mock) ---')
  const adminCreate = endpoint(invitationsAdminEndpoints as any[], 'post', '/invitations/admin/create')!
  const adminRegenerate = endpoint(invitationsAdminEndpoints as any[], 'post', '/invitations/admin/regenerate-token')!
  const adminDelete = endpoint(invitationsAdminEndpoints as any[], 'post', '/invitations/admin/delete')!
  const publicBySlug = endpoint(invitationsInternalEndpoints as any[], 'get', '/invitations/public/by-slug')!
  const editorGet = endpoint(invitationsInternalEndpoints as any[], 'get', '/invitations/editor/session')!
  const editorPatch = endpoint(invitationsInternalEndpoints as any[], 'patch', '/invitations/editor/session')!
  const editorPublish = endpoint(invitationsInternalEndpoints as any[], 'post', '/invitations/editor/publish')!

  assert('semua endpoint terdaftar', Boolean(adminCreate && adminRegenerate && adminDelete && publicBySlug && editorGet && editorPatch && editorPublish))

  // Role check admin endpoints
  for (const [label, fn] of [['create', adminCreate], ['regenerate', adminRegenerate], ['delete', adminDelete]] as const) {
    const anonRes = await fn.handler(makeReq({ path: '', payload: createMockPayload() }) as any)
    assert(`admin ${label}: anonim ditolak 401`, anonRes.status === 401, `status ${anonRes.status}`)
    const authorRes = await fn.handler(makeReq({ path: '', user: ROLES[3].user, payload: createMockPayload(), body: { id: 1 } }) as any)
    assert(`admin ${label}: author ditolak 403`, authorRes.status === 403, `status ${authorRes.status}`)
  }

  // Admin create sukses (operator)
  {
    const payload = createMockPayload()
    const res = await adminCreate.handler(makeReq({
      path: '/invitations/admin/create',
      user: ROLES[2].user,
      payload,
      body: { customer_name: '<b>Bunda</b> Ani', customer_slug: 'bunda-ani', event_title: 'Ulang Tahun', maps_url: 'https://maps.app.goo.gl/abc' },
    }) as any)
    const json = await res.json()
    const text = JSON.stringify(json)
    assert('admin create operator sukses (201)', res.status === 201, `status ${res.status} body ${text}`)
    assert('admin create mengembalikan id & edit_url', json.id !== undefined && typeof json.edit_url === 'string')
    assert('edit_url format https://kala.test/undangan/edit#<token>', json.edit_url.startsWith('https://kala.test/undangan/edit#'))
    const token = json.edit_url.split('#')[1]
    assert('token di fragmen valid 43 karakter', isPlausibleEditToken(token))
    assert('respons create tidak memuat hash/edit_token_hash', !text.includes('edit_token_hash') && !text.includes('editTokenHash') && !text.includes(hashEditToken(token, TEST_PEPPER)))
    const createArgs = payload.calls.find((c: any) => c.op === 'create' && c.args.collection === 'invitations')?.args
    assert('create memakai overrideAccess true', createArgs?.overrideAccess === true)
    assert('DB menerima hash HMAC token, bukan token asli', createArgs?.data?.editTokenHash === hashEditToken(token, TEST_PEPPER) && createArgs?.data?.editTokenHash !== token)
    assert('create menyimpan customerName tersanitasi', createArgs?.data?.customerName === 'Bunda Ani')
    assert('create status draft, template kala-01, createdBy operator', createArgs?.data?.status === 'draft' && createArgs?.data?.templateId === 'kala-01' && createArgs?.data?.createdBy === 2)
    assert('create menulis audit log create', payload.auditLogs.some((l: any) => l.action === 'create' && l.actorType === 'admin'))
    assert('header Cache-Control no-store pada create', (res.headers.get('cache-control') || '').includes('no-store'))
  }

  // Admin create validasi slug/duplikat/tombstone/maps
  {
    const dupPayload = createMockPayload({ collections: { invitations: [{ id: 1, customerSlug: 'bunda-ani' }] } })
    const dupRes = await adminCreate.handler(makeReq({ path: '/invitations/admin/create', user: ROLES[1].user, payload: dupPayload, body: { customer_name: 'Ani', customer_slug: 'bunda-ani' } }) as any)
    assert('admin create menolak slug duplikat (400)', dupRes.status === 400 && dupPayload.createdDocs.length === 0)

    const tombPayload = createMockPayload({ collections: { 'invitation-tombstones': [{ id: 1, customerSlug: 'bunda-ani' }] } })
    const tombRes = await adminCreate.handler(makeReq({ path: '/invitations/admin/create', user: ROLES[1].user, payload: tombPayload, body: { customer_name: 'Ani', customer_slug: 'bunda-ani' } }) as any)
    assert('admin create menolak slug tombstone (400)', tombRes.status === 400 && tombPayload.createdDocs.length === 0)

    for (const badSlug of ['Bunda-Ani', 'edit', 'ab', 'bunda ani']) {
      const p = createMockPayload()
      const r = await adminCreate.handler(makeReq({ path: '/invitations/admin/create', user: ROLES[1].user, payload: p, body: { customer_name: 'Ani', customer_slug: badSlug } }) as any)
      assert(`admin create menolak slug tidak valid "${badSlug}"`, r.status === 400 && p.createdDocs.length === 0)
    }

    const badMapsPayload = createMockPayload()
    const badMapsRes = await adminCreate.handler(makeReq({ path: '/invitations/admin/create', user: ROLES[1].user, payload: badMapsPayload, body: { customer_name: 'Ani', customer_slug: 'bunda-ani', maps_url: 'javascript:alert(1)' } }) as any)
    assert('admin create menolak maps_url javascript:', badMapsRes.status === 400 && badMapsPayload.createdDocs.length === 0)
  }

  // Admin regenerate-token
  {
    const oldToken = generateEditToken()
    const oldHash = hashEditToken(oldToken, TEST_PEPPER)
    const payload = createMockPayload({
      findByIdMap: { 'invitations:5': { id: 5, customerSlug: 'bunda-ani', status: 'draft', editTokenHash: oldHash } },
    })
    const res = await adminRegenerate.handler(makeReq({ path: '/invitations/admin/regenerate-token', user: ROLES[2].user, payload, body: { id: 5 } }) as any)
    const json = await res.json()
    const text = JSON.stringify(json)
    const newToken = String(json.edit_url || '').split('#')[1] || ''
    const newHash = hashEditToken(newToken, TEST_PEPPER)
    assert('regenerate-token sukses 200 + edit_url baru', res.status === 200 && json.id === 5 && newToken.length === 43)
    assert('regenerate: respons tanpa hash', !text.includes(oldHash) && !text.includes(newHash) && !text.includes('edit_token_hash'))
    assert('regenerate: token lama tidak cocok dengan hash baru', verifyEditTokenHash(oldToken, newHash, TEST_PEPPER) === false)
    const updateArgs = payload.calls.find((c: any) => c.op === 'update')?.args
    assert('regenerate: update menyimpan hash baru (bukan hash lama)', updateArgs?.data?.editTokenHash === newHash && updateArgs?.data?.editTokenHash !== oldHash)
    assert('regenerate: audit regenerate_token tercatat', payload.auditLogs.some((l: any) => l.action === 'regenerate_token' && String(l.invitationId) === '5'))

    const missingPayload = createMockPayload({ findByIdMap: {} })
    const missingRes = await adminRegenerate.handler(makeReq({ path: '/invitations/admin/regenerate-token', user: ROLES[1].user, payload: missingPayload, body: { id: 999 } }) as any)
    assert('regenerate-token undangan tidak ada -> 404', missingRes.status === 404)
  }

  // Admin delete (published -> tombstone; draft -> tanpa tombstone)
  {
    const pubPayload = createMockPayload({
      findByIdMap: { 'invitations:7': { id: 7, customerSlug: 'bunda-ani', status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' } },
    })
    const res = await adminDelete.handler(makeReq({ path: '/invitations/admin/delete', user: ROLES[2].user, payload: pubPayload, body: { id: 7 } }) as any)
    const json = await res.json()
    assert('delete undangan published sukses 200 + tombstone_created true', res.status === 200 && json.ok === true && json.tombstone_created === true)
    assert('delete memanggil hard delete invitations overrideAccess', pubPayload.deletedDocs.some((d: any) => d.collection === 'invitations' && d.id === 7))
    const tombDoc = pubPayload.createdDocs.find((c: any) => c.collection === 'invitation-tombstones')
    assert('tombstone ditulis dengan slug + reason deleted_admin', tombDoc?.data?.customerSlug === 'bunda-ani' && tombDoc?.data?.reason === 'deleted_admin' && Boolean(tombDoc?.data?.purgedAt))
    assert('delete menulis audit delete', pubPayload.auditLogs.some((l: any) => l.action === 'delete' && l.meta?.tombstone_created === true))

    const draftPayload = createMockPayload({
      findByIdMap: { 'invitations:8': { id: 8, customerSlug: 'draft-aja', status: 'draft', publishedAt: null } },
    })
    const draftRes = await adminDelete.handler(makeReq({ path: '/invitations/admin/delete', user: ROLES[2].user, payload: draftPayload, body: { id: 8 } }) as any)
    const draftJson = await draftRes.json()
    assert('delete draft tidak membuat tombstone', draftRes.status === 200 && draftJson.tombstone_created === false && !draftPayload.createdDocs.some((c: any) => c.collection === 'invitation-tombstones'))
  }

  // Proxy key helper
  assert('verifyProxyKey tanpa header -> 401', (() => { const r = verifyProxyKey(makeReq({ headers: {} })); return !r.ok && r.response.status === 401 })())
  assert('verifyProxyKey key salah -> 401', (() => { const r = verifyProxyKey(makeReq({ headers: { 'x-kala-proxy-key': 'salah' } })); return !r.ok && r.response.status === 401 })())
  assert('verifyProxyKey key benar -> ok', (() => { const r = verifyProxyKey(makeReq({ headers: { 'x-kala-proxy-key': TEST_PROXY_KEY } })); return r.ok === true })())
  {
    const savedSecret = process.env.INVITATION_INTERNAL_SECRET
    delete process.env.INVITATION_INTERNAL_SECRET
    const r = verifyProxyKey(makeReq({ headers: { 'x-kala-proxy-key': TEST_PROXY_KEY } }))
    assert('verifyProxyKey env belum diset -> 503 (akses tidak dibuka)', !r.ok && r.response.status === 503)
    process.env.INVITATION_INTERNAL_SECRET = savedSecret
  }

  const proxyHeaders = { 'x-kala-proxy-key': TEST_PROXY_KEY }

  // Internal by-slug
  {
    const wrongKeyRes = await publicBySlug.handler(makeReq({ path: '/invitations/public/by-slug', query: 'slug=bunda-ani', headers: { 'x-kala-proxy-key': 'salah' }, payload: createMockPayload() }) as any)
    assert('public/by-slug key salah -> 401', wrongKeyRes.status === 401)

    const tombRes = await publicBySlug.handler(makeReq({
      path: '/invitations/public/by-slug',
      query: 'slug=bunda-ani',
      headers: proxyHeaders,
      payload: createMockPayload({ collections: { 'invitation-tombstones': [{ customerSlug: 'bunda-ani' }] } }),
    }) as any)
    const tombJson = await tombRes.json()
    assert('public/by-slug tombstone -> 410 gone', tombRes.status === 410 && tombJson.status === 'gone')

    const draftRes = await publicBySlug.handler(makeReq({
      path: '/invitations/public/by-slug',
      query: 'slug=bunda-ani',
      headers: proxyHeaders,
      payload: createMockPayload({ collections: { invitations: [{ id: 1, customerSlug: 'bunda-ani', status: 'draft' }] } }),
    }) as any)
    const draftJson = await draftRes.json()
    assert('public/by-slug draft -> 404 not_found', draftRes.status === 404 && draftJson.status === 'not_found')

    const futureIso = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
    const publishedDoc = {
      id: 1,
      customerSlug: 'bunda-ani',
      status: 'published',
      templateId: 'kala-01',
      eventTitle: 'Ulang Tahun',
      celebratedName: 'Aisyah',
      eventDate: '2027-01-15',
      eventTime: '09.30',
      locationName: 'Rumah',
      mapsUrl: 'https://maps.app.goo.gl/abc',
      openingText: 'Halo',
      greetingText: 'Terima kasih',
      closingText: 'Salam',
      tagline: 'Tagline publik',
      quoteText: 'Kutipan publik',
      quoteSource: 'Sumber publik',
      dressCode: 'Putih',
      editTokenHash: hashEditToken('rahasia-token', TEST_PEPPER),
      photos: [{ id: 9, alt: 'Foto', url: '/media/a.webp', sizes: { thumbnail: { url: '/media/a-thumb.webp' }, hero: { url: '/media/a-hero.webp' } }, width: 1200, height: 800 }],
      publishedAt: '2026-12-27T00:00:00.000Z',
      purgeAt: futureIso,
      createdBy: { id: 2, email: 'admin@kala.test' },
    }
    const okRes = await publicBySlug.handler(makeReq({
      path: '/invitations/public/by-slug',
      query: 'slug=bunda-ani',
      headers: proxyHeaders,
      payload: createMockPayload({ collections: { invitations: [publishedDoc] } }),
    }) as any)
    const okJson = await okRes.json()
    const okText = JSON.stringify(okJson)
    assert('public/by-slug published -> 200 ok', okRes.status === 200 && okJson.status === 'ok')
    assert('DTO publik memuat field aman & foto', okJson.invitation?.event_title === 'Ulang Tahun' && okJson.invitation?.photos?.[0]?.hero_url === '/media/a-hero.webp' && okJson.invitation?.photos?.[0]?.thumbnail_url === '/media/a-thumb.webp')
    assert('DTO publik tidak memuat hash/token/data internal', !okText.includes('edit_token_hash') && !okText.includes('editTokenHash') && !okText.includes(publishedDoc.editTokenHash) && !okText.includes('createdBy') && !okText.includes('created_by'))
    assert('DTO publik tidak memuat id foto (minimal)', okJson.invitation?.photos?.[0]?.id === undefined)
    assert(
      'DTO publik memuat tagline/quote_text/quote_source/dress_code',
      okJson.invitation?.tagline === 'Tagline publik' &&
        okJson.invitation?.quote_text === 'Kutipan publik' &&
        okJson.invitation?.quote_source === 'Sumber publik' &&
        okJson.invitation?.dress_code === 'Putih'
    )
    const manyPhotosDto = toPublicInvitationDto({
      customerSlug: 'bunda-ani',
      photos: Array.from({ length: 8 }, (_, i) => ({ alt: `F${i}`, url: `/media/${i}.webp` })),
    })
    assert('DTO publik memotong foto ke 6', manyPhotosDto.photos.length === 6)

    const expiredRes = await publicBySlug.handler(makeReq({
      path: '/invitations/public/by-slug',
      query: 'slug=bunda-ani',
      headers: proxyHeaders,
      payload: createMockPayload({ collections: { invitations: [{ ...publishedDoc, purgeAt: new Date(Date.now() - 1000).toISOString() }] } }),
    }) as any)
    const expiredJson = await expiredRes.json()
    assert('public/by-slug lewat purge_at -> 410 gone', expiredRes.status === 410 && expiredJson.status === 'gone')

    const notFoundRes = await publicBySlug.handler(makeReq({ path: '/invitations/public/by-slug', query: 'slug=tidak-ada', headers: proxyHeaders, payload: createMockPayload() }) as any)
    const notFoundJson = await notFoundRes.json()
    assert('public/by-slug tidak ada -> 404 not_found', notFoundRes.status === 404 && notFoundJson.status === 'not_found')

    const invalidSlugRes = await publicBySlug.handler(makeReq({ path: '/invitations/public/by-slug', query: 'slug=Bunda%20Ani', headers: proxyHeaders, payload: createMockPayload() }) as any)
    assert('public/by-slug slug invalid -> 404 not_found', invalidSlugRes.status === 404)
  }

  // Internal editor session GET
  {
    const token = generateEditToken()
    const hash = hashEditToken(token, TEST_PEPPER)
    const doc = {
      id: 30,
      customerName: 'Bunda Ani',
      customerSlug: 'bunda-ani',
      status: 'draft',
      templateId: 'kala-01',
      eventTitle: 'Ulang Tahun',
      celebratedName: 'Aisyah',
      eventDate: '',
      eventTime: null,
      locationName: '',
      mapsUrl: null,
      openingText: '',
      greetingText: '',
      closingText: '',
      tagline: 'Tagline editor',
      quoteText: 'Kutipan editor',
      quoteSource: 'Sumber editor',
      dressCode: 'Serba putih',
      editTokenHash: hash,
      photos: [],
      publishedAt: null,
      purgeAt: null,
      draftExpiresAt: '2027-01-26T00:00:00.000Z',
    }
    const payload = createMockPayload({ collections: { invitations: [doc] } })

    const noAuthRes = await editorGet.handler(makeReq({ path: '/invitations/editor/session', headers: proxyHeaders, payload }) as any)
    assert('editor session tanpa token -> 401', noAuthRes.status === 401)

    const badTokenRes = await editorGet.handler(makeReq({ path: '/invitations/editor/session', headers: { ...proxyHeaders, authorization: 'Bearer token-salah-panjang-sekali-1234567890-abcdefghij' }, payload }) as any)
    assert('editor session token salah -> 401 generik', badTokenRes.status === 401 && (await badTokenRes.json()).error === 'Link edit tidak berlaku.')

    const res = await editorGet.handler(makeReq({ path: '/invitations/editor/session', headers: { ...proxyHeaders, authorization: `Bearer ${token}` }, payload }) as any)
    const json = await res.json()
    const text = JSON.stringify(json)
    assert('editor session token valid -> 200 ok', res.status === 200 && json.status === 'ok')
    assert('sesi editor memuat today WIB', json.invitation?.today === todayWib())
    assert('sesi editor memuat purge_at/draft_expires_at/status/photos/rsvp_count', json.invitation?.draft_expires_at === doc.draftExpiresAt && json.invitation?.status === 'draft' && Array.isArray(json.invitation?.photos) && json.invitation?.rsvp_count === 0)
    assert(
      'sesi editor memuat field baru',
      json.invitation?.tagline === 'Tagline editor' &&
        json.invitation?.quote_text === 'Kutipan editor' &&
        json.invitation?.quote_source === 'Sumber editor' &&
        json.invitation?.dress_code === 'Serba putih'
    )
    assert('sesi editor tidak membocorkan hash/token', !text.includes(hash) && !text.includes(token) && !text.includes('edit_token_hash') && !text.includes('editTokenHash'))
    assert('header no-store pada sesi editor', (res.headers.get('cache-control') || '').includes('no-store'))
  }

  // Internal editor PATCH
  {
    const token = generateEditToken()
    const hash = hashEditToken(token, TEST_PEPPER)
    const baseDoc = {
      id: 31,
      customerName: 'Bunda Ani',
      customerSlug: 'bunda-ani',
      status: 'draft',
      templateId: 'kala-01',
      eventTitle: 'Judul Lama',
      celebratedName: 'Aisyah',
      eventDate: null,
      eventTime: null,
      locationName: 'Rumah',
      mapsUrl: '',
      openingText: '',
      greetingText: '',
      closingText: '',
      editTokenHash: hash,
      photos: [],
      publishedAt: null,
      purgeAt: null,
      draftExpiresAt: '2027-01-26T00:00:00.000Z',
    }
    const headers = { ...proxyHeaders, authorization: `Bearer ${token}` }

    for (const forbidden of ['customer_slug', 'customer_name', 'status', 'edit_token_hash', 'published_at', 'purge_at', 'draft_expires_at', 'created_by', 'photos']) {
      const p = createMockPayload({ collections: { invitations: [baseDoc] } })
      const r = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: p, body: { [forbidden]: 'hack' } }) as any)
      assert(`editor PATCH menolak field terlarang "${forbidden}" -> 400`, r.status === 400 && !p.calls.some((c: any) => c.op === 'update'))
    }

    const unknownPayload = createMockPayload({ collections: { invitations: [baseDoc] } })
    const unknownRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: unknownPayload, body: { foo: 'bar' } }) as any)
    assert('editor PATCH menolak field tidak dikenal -> 400', unknownRes.status === 400)

    const badMapsPayload = createMockPayload({ collections: { invitations: [baseDoc] } })
    const badMapsRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: badMapsPayload, body: { maps_url: 'http://evil.com' } }) as any)
    assert('editor PATCH menolak maps_url non-https/domain aneh -> 400', badMapsRes.status === 400 && !badMapsPayload.calls.some((c: any) => c.op === 'update'))

    const longTitlePayload = createMockPayload({ collections: { invitations: [baseDoc] } })
    const longTitleRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: longTitlePayload, body: { event_title: 'a'.repeat(121) } }) as any)
    assert('editor PATCH menolak judul > 120 -> 400', longTitleRes.status === 400)

    // Field opsional baru: batas panjang ditolak 400
    for (const [key, max] of [
      ['tagline', 100],
      ['quote_text', 300],
      ['quote_source', 80],
      ['dress_code', 120],
    ] as const) {
      const p = createMockPayload({ collections: { invitations: [baseDoc] } })
      const r = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: p, body: { [key]: 'a'.repeat(max + 1) } }) as any)
      assert(`editor PATCH menolak ${key} > ${max} -> 400`, r.status === 400 && !p.calls.some((c: any) => c.op === 'update'))
    }

    // Template switch via PATCH: 8 ID valid, ID asing ditolak
    for (const templateId of TEMPLATE_IDS) {
      const p = createMockPayload({
        collections: { invitations: [baseDoc] },
        updateResult: (args: any) => ({ ...baseDoc, ...args.data, id: baseDoc.id }),
      })
      const r = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: p, body: { template_id: templateId } }) as any)
      const updateArgs = p.calls.find((c: any) => c.op === 'update')?.args
      assert(`editor PATCH ganti template ${templateId} -> 200`, r.status === 200 && updateArgs?.data?.templateId === templateId)
    }
    const badTemplatePayload = createMockPayload({ collections: { invitations: [baseDoc] } })
    const badTemplateRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: badTemplatePayload, body: { template_id: 'kala-99' } }) as any)
    assert('editor PATCH menolak template ID asing -> 400', badTemplateRes.status === 400 && !badTemplatePayload.calls.some((c: any) => c.op === 'update'))

    // Draft update sukses
    const draftPayload = createMockPayload({
      collections: { invitations: [baseDoc] },
      updateResult: (args: any) => ({ ...baseDoc, ...args.data, id: baseDoc.id }),
    })
    const draftRes = await editorPatch.handler(makeReq({
      path: '/invitations/editor/session',
      headers,
      payload: draftPayload,
      body: {
        event_title: ' <b>Ulang Tahun</b> Aisyah ',
        event_date: '',
        event_time: '9:30',
        maps_url: 'https://maps.app.goo.gl/abc',
        opening_text: '<script>x</script>Halo',
        tagline: ' <b>Tagline</b> ',
        quote_text: '<script>y</script>Kutipan',
        quote_source: ' <i>Sumber</i> ',
        dress_code: ' <b>Putih</b> ',
        template_id: 'kala-07',
      },
    }) as any)
    const draftJson = await draftRes.json()
    const updateArgs = draftPayload.calls.find((c: any) => c.op === 'update')?.args
    assert('editor PATCH draft sukses 200', draftRes.status === 200 && draftJson.status === 'ok')
    assert('editor PATCH menyimpan field tersanitasi & dinormalisasi', updateArgs?.data?.eventTitle === 'Ulang Tahun Aisyah' && updateArgs?.data?.eventDate === null && updateArgs?.data?.eventTime === '09.30' && updateArgs?.data?.mapsUrl === 'https://maps.app.goo.gl/abc' && updateArgs?.data?.openingText === 'Halo', JSON.stringify(updateArgs?.data))
    assert(
      'editor PATCH menyimpan field baru tersanitasi + template_id',
      updateArgs?.data?.tagline === 'Tagline' &&
        updateArgs?.data?.quoteText === 'Kutipan' &&
        updateArgs?.data?.quoteSource === 'Sumber' &&
        updateArgs?.data?.dressCode === 'Putih' &&
        updateArgs?.data?.templateId === 'kala-07'
    )
    assert('editor PATCH tidak menyertakan field sistem', !('status' in (updateArgs?.data || {})) && !('customerSlug' in (updateArgs?.data || {})) && !('editTokenHash' in (updateArgs?.data || {})))
    assert('editor PATCH menandai aktor customer', updateArgs?.context?.invitationActor?.type === 'customer')
    assert('respons PATCH tanpa hash/token', !JSON.stringify(draftJson).includes(hash) && !JSON.stringify(draftJson).includes('edit_token_hash'))

    // Published: tanggal lampau ditolak
    const publishedDoc = { ...baseDoc, status: 'published', eventDate: '2099-01-01', publishedAt: '2026-12-27T00:00:00.000Z', purgeAt: '2099-03-02T16:59:59.999Z' }
    const pubPayload = createMockPayload({ collections: { invitations: [publishedDoc] } })
    const pastRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: pubPayload, body: { event_date: '2000-01-01' } }) as any)
    assert('editor PATCH published ke tanggal lampau ditolak -> 400', pastRes.status === 400 && !pubPayload.calls.some((c: any) => c.op === 'update'))

    // Published: tanggal acara saat ini sudah lewat -> pelanggan tidak boleh ubah
    const alreadyPastDoc = { ...baseDoc, status: 'published', eventDate: '2020-01-01', publishedAt: '2019-12-01T00:00:00.000Z', purgeAt: '2020-03-01T16:59:59.999Z' }
    const alreadyPastPayload = createMockPayload({ collections: { invitations: [alreadyPastDoc] } })
    const alreadyPastRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: alreadyPastPayload, body: { event_date: '2099-01-01' } }) as any)
    assert('editor PATCH tanggal acara sudah lewat ditolak (hubungi admin)', alreadyPastRes.status === 400 && !alreadyPastPayload.calls.some((c: any) => c.op === 'update'))

    // Published: perubahan tanggal ke depan diizinkan, purge_at dihitung hook
    const futurePayload = createMockPayload({
      collections: { invitations: [publishedDoc] },
      updateResult: (args: any) => ({ ...publishedDoc, ...args.data, purgeAt: computePurgeAt(args.data.eventDate).toISOString() }),
    })
    const futureRes = await editorPatch.handler(makeReq({ path: '/invitations/editor/session', headers, payload: futurePayload, body: { event_date: '2099-06-01' } }) as any)
    const futureJson = await futureRes.json()
    assert('editor PATCH published ubah tanggal ke depan sukses + purge_at baru', futureRes.status === 200 && futureJson.invitation?.purge_at === computePurgeAt('2099-06-01').toISOString())
  }

  // Internal editor publish
  {
    const token = generateEditToken()
    const hash = hashEditToken(token, TEST_PEPPER)
    const headers = { ...proxyHeaders, authorization: `Bearer ${token}` }
    const completeBase = {
      id: 40,
      customerName: 'Bunda Ani',
      customerSlug: 'bunda-ani',
      status: 'draft',
      templateId: 'kala-01',
      eventTitle: 'Ulang Tahun',
      celebratedName: 'Aisyah',
      eventDate: '2099-01-01',
      eventTime: '09.30',
      locationName: 'Rumah',
      mapsUrl: 'https://maps.app.goo.gl/abc',
      openingText: '',
      greetingText: '',
      closingText: '',
      editTokenHash: hash,
      photos: [],
      publishedAt: null,
      purgeAt: null,
      draftExpiresAt: '2027-01-26T00:00:00.000Z',
    }

    // tanggal lampau ditolak
    const pastPayload = createMockPayload({ collections: { invitations: [{ ...completeBase, eventDate: '2020-01-01' }] } })
    const pastRes = await editorPublish.handler(makeReq({ path: '/invitations/editor/publish', headers, payload: pastPayload, body: {} }) as any)
    const pastJson = await pastRes.json()
    assert('publish tanggal lampau ditolak 400', pastRes.status === 400 && pastJson.error.includes('sudah lewat') && !pastPayload.calls.some((c: any) => c.op === 'update'))

    // field wajib kosong ditolak
    const incompletePayload = createMockPayload({ collections: { invitations: [{ ...completeBase, locationName: '', mapsUrl: '' }] } })
    const incompleteRes = await editorPublish.handler(makeReq({ path: '/invitations/editor/publish', headers, payload: incompletePayload, body: {} }) as any)
    assert('publish field wajib kurang ditolak 400', incompleteRes.status === 400 && !incompletePayload.calls.some((c: any) => c.op === 'update'))

    // publish sukses
    const publishPayload = createMockPayload({
      collections: { invitations: [completeBase] },
      updateResult: (args: any) => ({
        ...completeBase,
        status: 'published',
        publishedAt: '2026-12-27T00:00:00.000Z',
        purgeAt: computePurgeAt(completeBase.eventDate).toISOString(),
        draftExpiresAt: null,
      }),
    })
    const pubRes = await editorPublish.handler(makeReq({ path: '/invitations/editor/publish', headers, payload: publishPayload, body: {} }) as any)
    const pubJson = await pubRes.json()
    const updateArgs = publishPayload.calls.find((c: any) => c.op === 'update')?.args
    assert('publish valid sukses 200', pubRes.status === 200 && pubJson.status === 'ok' && pubJson.invitation?.status === 'published')
    assert('publish memanggil update {status: published} dengan izin sistem', updateArgs?.data?.status === 'published' && updateArgs?.context?.invitationsAllowStatusChange === true && updateArgs?.context?.invitationActor?.type === 'customer')
    assert('respons publish memuat purge_at & tanpa hash', pubJson.invitation?.purge_at === computePurgeAt(completeBase.eventDate).toISOString() && !JSON.stringify(pubJson).includes(hash))

    // sudah published -> idempotent tanpa update
    const alreadyPayload = createMockPayload({ collections: { invitations: [{ ...completeBase, status: 'published', publishedAt: '2026-12-27T00:00:00.000Z', purgeAt: computePurgeAt(completeBase.eventDate).toISOString() }] } })
    const alreadyRes = await editorPublish.handler(makeReq({ path: '/invitations/editor/publish', headers, payload: alreadyPayload, body: {} }) as any)
    assert('publish undangan yang sudah published -> 200 tanpa update ulang', alreadyRes.status === 200 && !alreadyPayload.calls.some((c: any) => c.op === 'update'))
  }

  // DTO helpers sanity
  assert('toPublicInvitationDto tanpa hash', !JSON.stringify(toPublicInvitationDto({ customerSlug: 'a', editTokenHash: 'rahasia' })).includes('rahasia'))
  assert('toEditorSessionDto tanpa hash', !JSON.stringify(toEditorSessionDto({ customerSlug: 'a', editTokenHash: 'rahasia' }, { today: '2026-12-27' })).includes('rahasia'))

  // purgeInvitation service langsung (mock) untuk memastikan media & tombstone
  {
    const payload = createMockPayload({
      findByIdMap: {},
      collections: { media: [{ id: 55, invitation: 60 }] },
    })
    const result = await purgeInvitation({
      payload,
      invitation: { id: 60, customerSlug: 'bunda-ani', status: 'published', publishedAt: '2026-12-20T00:00:00.000Z' },
      reason: 'deleted_admin',
      actor: { type: 'admin', id: '2' },
      action: 'delete',
    })
    assert('purgeInvitation menghapus media doc terkait', payload.deletedDocs.some((d: any) => d.collection === 'media' && d.id === 55) && result.mediaDeleted === 1)
    assert('purgeInvitation menghapus undangan dengan context purge handled', payload.deletedDocs.some((d: any) => d.collection === 'invitations' && d.id === 60) && payload.calls.some((c: any) => c.op === 'delete' && c.args.collection === 'invitations' && c.args.context?.invitationsPurgeHandled === true))
    assert('purgeInvitation menulis tombstone', result.tombstoneCreated === true && payload.createdDocs.some((c: any) => c.collection === 'invitation-tombstones' && c.data.customerSlug === 'bunda-ani'))
    assert('purgeInvitation menulis audit delete', payload.auditLogs.some((l: any) => l.action === 'delete' && l.meta?.media_deleted === 1))
  }

  // -------------------------------------------------------------------------
  // J. Integrasi DB (hanya jika PostgreSQL lokal tersedia)
  // -------------------------------------------------------------------------
  console.log('\n--- J. Integrasi Database (Kondisional) ---')
  const dbStatus = await checkLocalDatabase()
  if (!dbStatus.available) {
    skipped += 1
    console.log(`⏭️  SKIP: Test integrasi DB (create/regenerate/delete/migrasi) dilewati — ${dbStatus.reason}`)
    console.log('    Script integrasi tetap ada; jalankan ulang saat PostgreSQL lokal aktif.')
  } else {
    try {
      await runDbIntegration()
    } catch (err: any) {
      failed += 1
      console.error('❌ GAGAL: Integrasi DB error:', err?.message || err)
    }
  }

  // -------------------------------------------------------------------------
  // Ringkasan
  // -------------------------------------------------------------------------
  console.log('\n========================================================================================')
  console.log(`Ringkasan: ${passed} lulus, ${failed} gagal, ${skipped} seksi dilewati (DB).`)
  if (failed > 0) {
    console.error('🚨 TEST FASE 1 GAGAL!')
    console.log('========================================================================================\n')
    process.exit(1)
  } else {
    console.log('🎉 SEMUA TEST NON-DB FASE 1 LULUS.' + (skipped > 0 ? ' (Integrasi DB belum diverifikasi lokal.)' : ''))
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
      try { socket.destroy() } catch {}
      resolve({ available, reason })
    }
    socket.setTimeout(1500)
    socket.once('connect', () => done(true, 'tersambung'))
    socket.once('timeout', () => done(false, `PostgreSQL lokal tidak merespons di ${cfg.host}:${cfg.port} (timeout).`))
    socket.once('error', (err: any) => done(false, `PostgreSQL lokal tidak tersedia di ${cfg.host}:${cfg.port} (${err?.code || err?.message || 'error'}).`))
  })
}

/**
 * Integrasi DB nyata (hanya saat PostgreSQL lokal aktif):
 * - create via Local API (hook + hash), cek unique slug.
 * - regenerate hash -> token lama invalid.
 * - hapus via purgeInvitation -> tombstone + audit.
 * Data uji dibersihkan setelah selesai.
 *
 * Catatan migrasi up/down diuji lewat `npx payload migrate` di DB lokal/staging
 * (lihat docs/runbook-undangan.md), bukan di script ini.
 */
async function runDbIntegration(): Promise<void> {
  const payloadMod = await import('payload')
  const configMod = await import('../payload.config')
  const payload = await payloadMod.getPayload({ config: await configMod.default })
  const slug = `phase1-test-${Date.now().toString(36)}`.slice(0, 40)
  const token = generateEditToken()
  const hash = hashEditToken(token, TEST_PEPPER)

  let createdId: string | number | null = null
  try {
    const doc = await payload.create({
      collection: 'invitations',
      data: {
        customerName: 'Test Phase 1',
        customerSlug: slug,
        status: 'draft',
        templateId: 'kala-01',
        editTokenHash: hash,
      } as any,
      overrideAccess: true,
    })
    createdId = doc.id
    assert('DB: create undangan draft + draftExpiresAt terisi', Boolean(createdId) && Boolean((doc as any).draftExpiresAt))
    assert('DB: token tersimpan sebagai hash (bukan token asli)', (doc as any).editTokenHash === hash && (doc as any).editTokenHash !== token)

    await expectThrow(
      () => payload.create({
        collection: 'invitations',
        data: { customerName: 'Duplikat', customerSlug: slug, status: 'draft', editTokenHash: hashEditToken(generateEditToken(), TEST_PEPPER) } as any,
        overrideAccess: true,
      }),
      'DB: slug unik menolak duplikat (1 slug = 1 undangan)'
    )

    const newToken = generateEditToken()
    const newHash = hashEditToken(newToken, TEST_PEPPER)
    await payload.update({
      collection: 'invitations',
      id: createdId,
      data: { editTokenHash: newHash } as any,
      overrideAccess: true,
    })
    const found = await payload.find({
      collection: 'invitations',
      where: { editTokenHash: { equals: newHash } } as any,
      limit: 1,
      overrideAccess: true,
    })
    assert('DB: regenerate hash tersimpan & bisa dicari', found.docs.length === 1)
    assert('DB: token lama invalid setelah regenerate', verifyEditTokenHash(token, newHash, TEST_PEPPER) === false)

    const foundDoc = found.docs[0] as any
    const purgeResult = await purgeInvitation({
      payload: payload as any,
      invitation: foundDoc,
      reason: 'deleted_admin',
      actor: { type: 'admin', id: 'test' },
      action: 'delete',
    })
    createdId = null
    assert('DB: purge/hapus undangan draft tidak membuat tombstone', purgeResult.wasPublished === false && purgeResult.tombstoneCreated === false)

    const tombstones = await payload.find({
      collection: 'invitation-tombstones',
      where: { customerSlug: { equals: slug } } as any,
      overrideAccess: true,
    })
    assert('DB: draft terhapus tanpa tombstone', tombstones.docs.length === 0)
  } finally {
    if (createdId) {
      try {
        await payload.delete({ collection: 'invitations', id: createdId, overrideAccess: true })
      } catch {}
    }
  }
}

run().catch((err) => {
  console.error('Fatal error test Fase 1:', err)
  process.exit(1)
})
