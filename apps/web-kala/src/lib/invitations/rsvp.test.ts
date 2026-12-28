/**
 * Unit test Fase 4 — RSVP publik (helper murni, rate limiter, proxy Worker,
 * editor RSVP, template static checks).
 * Jalankan: npm run test:invitations:web
 * Tanpa DB/CMS/Worker; fetch selalu di-mock.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  RSVP_MAX_MESSAGE,
  RSVP_MAX_NAME,
  RSVP_PROXY_MAX_BODY_BYTES,
  attendanceLabel,
  containsRsvpLink,
  createRsvpRateLimiter,
  formatRsvpPurgeDeadline,
  RSVP_LINK_ERROR,
  hashRsvpClientIp,
  isRsvpHoneypotFilled,
  mapRsvpHttpError,
  normalizeEditorRsvpList,
  normalizePublicRsvp,
  normalizePublicRsvps,
  normalizeRsvpCounts,
  rsvpPurgeDeadlineText,
  validateRsvpClientInput,
  validateRsvpProxyBody,
} from './rsvp';
import { handleRsvpProxy } from './rsvp-proxy';
import { normalizePublicInvitation } from './cms';
import { resolveEditorProxyRoute } from './editor-proxy';
import { editorDeleteRsvp, editorGetRsvps, isAllowedEditorApiPath } from './editor-client';
import { isInvitationEditorOrApiPath } from './routing';
import { buildInvitationViewModel } from './view';

let passed = 0;
let failed = 0;

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`LULUS: ${description}`);
    passed += 1;
  } else {
    console.error(`GAGAL: ${description}${detail ? ` - ${detail}` : ''}`);
    failed += 1;
  }
}

function readRepo(rel: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
}

if (typeof (globalThis as any).crypto === 'undefined') {
  // Node 18+ memiliki Web Crypto global; test ini membutuhkan SHA-256.
  console.error('Web Crypto tidak tersedia di runtime test.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. Validasi klien
// ---------------------------------------------------------------------------
{
  const ok = validateRsvpClientInput({
    guest_name: '  Budi Santoso  ',
    attendance: 'hadir',
    message: 'Semoga sehat',
    consent: true,
  });
  assert('klien: input valid lolos', ok.valid === true && ok.normalized.guest_name === 'Budi Santoso' && ok.normalized.attendance === 'hadir');

  const noName = validateRsvpClientInput({ guest_name: '  ', attendance: 'hadir', consent: true });
  assert('klien: nama kosong ditolak', noName.valid === false && Boolean(noName.fieldErrors.guest_name));
  const longName = validateRsvpClientInput({ guest_name: 'a'.repeat(RSVP_MAX_NAME + 1), attendance: 'hadir', consent: true });
  assert('klien: nama > 80 ditolak', longName.valid === false && Boolean(longName.fieldErrors.guest_name));
  const maxName = validateRsvpClientInput({ guest_name: 'a'.repeat(RSVP_MAX_NAME), attendance: 'hadir', consent: true });
  assert('klien: nama 80 diterima', maxName.valid === true);

  const noAtt = validateRsvpClientInput({ guest_name: 'Budi', attendance: '', consent: true });
  assert('klien: kehadiran kosong ditolak', noAtt.valid === false && Boolean(noAtt.fieldErrors.attendance));
  const badAtt = validateRsvpClientInput({ guest_name: 'Budi', attendance: 'ragu', consent: true });
  assert('klien: kehadiran tidak dikenal ditolak', badAtt.valid === false);

  const longMsg = validateRsvpClientInput({ guest_name: 'Budi', attendance: 'tidak_hadir', message: 'a'.repeat(RSVP_MAX_MESSAGE + 1), consent: true });
  assert('klien: ucapan > 500 ditolak', longMsg.valid === false && Boolean(longMsg.fieldErrors.message));
  const okNoMsg = validateRsvpClientInput({ guest_name: 'Budi', attendance: 'tidak_hadir', consent: true });
  assert('klien: ucapan opsional', okNoMsg.valid === true && okNoMsg.normalized.message === '');

  const noConsent = validateRsvpClientInput({ guest_name: 'Budi', attendance: 'hadir', consent: false });
  assert('klien: consent false ditolak', noConsent.valid === false && Boolean(noConsent.fieldErrors.consent));
  const stringConsent = validateRsvpClientInput({ guest_name: 'Budi', attendance: 'hadir', consent: 'true' });
  assert('klien: consent string ditolak', stringConsent.valid === false);

  const control = validateRsvpClientInput({ guest_name: 'Bu\u0000di', attendance: 'hadir', message: 'Ha\u0007i', consent: true });
  assert('klien: karakter kontrol dibuang', control.normalized.guest_name === 'Budi' && control.normalized.message === 'Hai');

  // L-1: ucapan berisi tautan ditolak di klien; teks biasa bertitik tetap diterima.
  for (const link of ['https://spam.example', 'www.spam.example', 'wa.me/62812', 'bit.ly/abc', 'spam.com']) {
    const res = validateRsvpClientInput({ guest_name: 'Budi', attendance: 'hadir', message: `Cek ${link}`, consent: true });
    assert(`klien: ucapan berisi tautan ditolak (${link})`, res.valid === false && res.fieldErrors.message === RSVP_LINK_ERROR);
  }
  const plainDots = validateRsvpClientInput({
    guest_name: 'Budi',
    attendance: 'hadir',
    message: 'Semoga sehat selalu. Sampai jumpa di acara.',
    consent: true,
  });
  assert('klien: ucapan teks biasa bertitik diterima', plainDots.valid === true && plainDots.fieldErrors.message === undefined);
  assert('containsRsvpLink: protokol/www/domain true, teks biasa false', containsRsvpLink('http://x') && containsRsvpLink('www.x') && containsRsvpLink('a.co.id') && !containsRsvpLink('Semoga sehat selalu.'));
}

// ---------------------------------------------------------------------------
// 2. Validasi body proxy
// ---------------------------------------------------------------------------
{
  const base = {
    slug: 'bunda-ani',
    guest_name: 'Budi Santoso',
    attendance: 'hadir',
    message: 'Semoga sehat',
    consent: true,
    website: '',
  };
  const ok = validateRsvpProxyBody(base);
  assert('proxy body valid diterima', ok.ok === true && ok.data.consent === true && ok.data.slug === 'bunda-ani');
  if (ok.ok) {
    assert('proxy body tanpa turnstile_token -> null', ok.data.turnstile_token === null);
  }
  const okToken = validateRsvpProxyBody({ ...base, turnstile_token: 'tok' });
  assert('proxy body turnstile_token string diterima', okToken.ok === true && okToken.data.turnstile_token === 'tok');
  const badTokenType = validateRsvpProxyBody({ ...base, turnstile_token: 123 });
  assert('proxy body turnstile_token non-string ditolak 400', badTokenType.ok === false && badTokenType.status === 400);
  const longToken = validateRsvpProxyBody({ ...base, turnstile_token: 'a'.repeat(2049) });
  assert('proxy body turnstile_token > 2048 ditolak', longToken.ok === false);

  const unknown = validateRsvpProxyBody({ ...base, email: 'a@b.c' });
  assert('proxy body field asing ditolak 400', unknown.ok === false && unknown.status === 400);
  const badSlug = validateRsvpProxyBody({ ...base, slug: 'Bunda Ani!' });
  assert('proxy body slug invalid ditolak 404', badSlug.ok === false && badSlug.status === 404);
  const upperSlug = validateRsvpProxyBody({ ...base, slug: ' Bunda-Ani ' });
  assert('proxy body slug dinormalisasi lowercase', upperSlug.ok === true && upperSlug.data.slug === 'bunda-ani');
  const reservedSlug = validateRsvpProxyBody({ ...base, slug: 'edit' });
  assert('proxy body slug reserved ditolak 404', reservedSlug.ok === false && reservedSlug.status === 404);
  const emptyName = validateRsvpProxyBody({ ...base, guest_name: '  ' });
  assert('proxy body nama kosong ditolak 400', emptyName.ok === false && emptyName.status === 400);
  const longName = validateRsvpProxyBody({ ...base, guest_name: 'a'.repeat(81) });
  assert('proxy body nama > 80 ditolak 400', longName.ok === false);
  const badAtt = validateRsvpProxyBody({ ...base, attendance: 'mungkin' });
  assert('proxy body kehadiran invalid ditolak 400', badAtt.ok === false);
  const noAtt = validateRsvpProxyBody({ ...base, attendance: undefined });
  assert('proxy body kehadiran kosong ditolak 400', noAtt.ok === false);
  const longMsg = validateRsvpProxyBody({ ...base, message: 'a'.repeat(501) });
  assert('proxy body ucapan > 500 ditolak 400', longMsg.ok === false);
  const badMsg = validateRsvpProxyBody({ ...base, message: 9 });
  assert('proxy body ucapan non-string ditolak 400', badMsg.ok === false);
  const noMsg = validateRsvpProxyBody({ ...base, message: undefined });
  assert('proxy body ucapan opsional', noMsg.ok === true && noMsg.data.message === '');
  const linkMsg = validateRsvpProxyBody({ ...base, message: 'Kunjungi www.spam.example' });
  assert('proxy body ucapan berisi tautan ditolak 400', linkMsg.ok === false && linkMsg.status === 400 && linkMsg.error === RSVP_LINK_ERROR);
  const plainDotsMsg = validateRsvpProxyBody({ ...base, message: 'Semoga sehat selalu. Sampai jumpa.' });
  assert('proxy body ucapan teks biasa bertitik diterima', plainDotsMsg.ok === true);
  const noConsent = validateRsvpProxyBody({ ...base, consent: false });
  assert('proxy body consent false ditolak 400', noConsent.ok === false && noConsent.status === 400);
  const missingConsent = validateRsvpProxyBody({ ...base, consent: undefined });
  assert('proxy body consent kosong ditolak 400', missingConsent.ok === false);
  const arrayBody = validateRsvpProxyBody([]);
  assert('proxy body array ditolak 400', arrayBody.ok === false);

  assert('honeypot terisi terdeteksi', isRsvpHoneypotFilled({ website: 'http://spam' }) === true && isRsvpHoneypotFilled({ website: 123 }) === true);
  assert('honeypot kosong/absen tidak terdeteksi', isRsvpHoneypotFilled({ website: '' }) === false && isRsvpHoneypotFilled({}) === false && isRsvpHoneypotFilled(null) === false);
}

// ---------------------------------------------------------------------------
// 3. Normalisasi DTO publik / invitation
// ---------------------------------------------------------------------------
{
  const raw = {
    guest_name: '  Budi\u0000  ',
    attendance: 'hadir',
    message: 'Semoga <b>sehat</b>',
    created_at: '2026-12-27T01:00:00.000Z',
    id: 55,
    consent_at: '2026-12-27T00:59:00.000Z',
    ip: '1.2.3.4',
    email: 'x@y.z',
  };
  const dto = normalizePublicRsvp(raw);
  assert(
    'DTO publik hanya 4 field aman (tanpa id/consent_at/ip/email)',
    Boolean(dto) &&
      JSON.stringify(Object.keys(dto as any).sort()) ===
        JSON.stringify(['attendance', 'created_at', 'guest_name', 'message']) &&
      !('id' in (dto as any)) &&
      !('ip' in (dto as any))
  );
  assert('DTO publik membersihkan karakter kontrol', dto?.guest_name === 'Budi');
  assert('DTO publik menolak attendance invalid', normalizePublicRsvp({ ...raw, attendance: 'x' }) === null);
  assert('DTO publik membatasi nama 80', (normalizePublicRsvp({ ...raw, guest_name: 'a'.repeat(200) })?.guest_name.length || 0) === 80);
  assert('DTO publik membatasi ucapan 500', (normalizePublicRsvp({ ...raw, message: 'a'.repeat(900) })?.message.length || 0) === 500);

  const many = Array.from({ length: 250 }, (_, i) => ({
    guest_name: `Tamu ${i}`,
    attendance: i % 2 === 0 ? 'hadir' : 'tidak_hadir',
    message: '',
    created_at: '2026-12-27T01:00:00.000Z',
  }));
  const normalizedMany = normalizePublicRsvps([...many, { guest_name: 'x', attendance: 'invalid' }]);
  assert('normalizePublicRsvps maks 200 & buang invalid', normalizedMany.length === 200);

  const inv = normalizePublicInvitation({
    customer_slug: 'bunda-ani',
    rsvps: [
      { guest_name: 'Budi', attendance: 'hadir', message: 'Hai', created_at: '2026-12-27T01:00:00.000Z', id: 1, consent_at: 'x' },
      { guest_name: 'Rusak', attendance: 'invalid' },
    ],
    rsvptest: 'abaikan',
  });
  assert(
    'normalizePublicInvitation menyertakan rsvps aman maks 200',
    Array.isArray(inv.rsvps) && inv.rsvps.length === 1 && inv.rsvps[0].guest_name === 'Budi' && !('id' in inv.rsvps[0])
  );
  const invMany = normalizePublicInvitation({ customer_slug: 'bunda-ani', rsvps: many });
  assert('normalizePublicInvitation membatasi rsvps 200', invMany.rsvps.length === 200);
  const invNoRsvp = normalizePublicInvitation({ customer_slug: 'bunda-ani' });
  assert('normalizePublicInvitation tanpa rsvps -> array kosong', Array.isArray(invNoRsvp.rsvps) && invNoRsvp.rsvps.length === 0);

  const editorList = normalizeEditorRsvpList([
    { id: 1, guest_name: 'Budi', attendance: 'hadir', message: '', consent_at: '2026-12-27T00:00:00.000Z', created_at: '2026-12-27T01:00:00.000Z' },
    { id: 2, guest_name: 'Rusak', attendance: 'x' },
    { guest_name: 'Tanpa id', attendance: 'hadir' },
  ]);
  assert('normalizeEditorRsvpList menyimpan id & buang invalid', editorList.length === 1 && editorList[0].id === 1 && editorList[0].consent_at !== null);
  const counts = normalizeRsvpCounts({ hadir: 2, tidak_hadir: 1, total: 0 });
  assert('normalizeRsvpCounts fallback total = hadir + tidak_hadir', counts.total === 3);
  assert('normalizeRsvpCounts nilai invalid -> 0', normalizeRsvpCounts({ hadir: -1, tidak_hadir: 'x', total: NaN }).hadir === 0);

  assert('attendanceLabel hadir/tidak', attendanceLabel('hadir') === 'Hadir' && attendanceLabel('tidak_hadir') === 'Tidak Hadir' && attendanceLabel('x') === '');

  const deadline = formatRsvpPurgeDeadline('2027-02-25T16:59:59.999Z');
  assert('formatRsvpPurgeDeadline format Indonesia WIB', deadline.includes('2027') && deadline.toLowerCase().includes('februari'), deadline);
  assert('rsvpPurgeDeadlineText fallback bila invalid', rsvpPurgeDeadlineText('bukan-tanggal') === 'tanggal yang ditentukan');
}

// ---------------------------------------------------------------------------
// 4. Rate limiter (hash IP + salt + tanggal, tanpa IP mentah)
// ---------------------------------------------------------------------------
async function testRateLimiter() {
  const now = Date.UTC(2026, 11, 27, 1, 0, 10); // 10 detik di dalam window
  const ip = '203.0.113.7';

  const hashA = await hashRsvpClientIp(ip, 'salt-a', '2026-12-27');
  const hashA2 = await hashRsvpClientIp(ip, 'salt-a', '2026-12-27');
  const hashB = await hashRsvpClientIp(ip, 'salt-b', '2026-12-27');
  const hashDate = await hashRsvpClientIp(ip, 'salt-a', '2026-12-28');
  const hashOtherIp = await hashRsvpClientIp('203.0.113.8', 'salt-a', '2026-12-27');
  assert('hash IP deterministik (salt+tanggal sama)', hashA === hashA2 && /^[0-9a-f]{64}$/.test(hashA));
  assert('hash IP berbeda untuk salt/tanggal/IP berbeda', hashA !== hashB && hashA !== hashDate && hashA !== hashOtherIp);
  assert('hash IP tidak sama dengan IP mentah', hashA !== ip && !hashA.includes(ip));

  const limiter = createRsvpRateLimiter();
  let last: any = null;
  for (let i = 0; i < 5; i += 1) {
    last = await limiter.check({ clientIp: ip, slug: 'bunda-ani', salt: 'salt-a', now });
    assert(`rate limit IP: kiriman ke-${i + 1} diizinkan`, last.allowed === true);
  }
  const blocked = await limiter.check({ clientIp: ip, slug: 'bunda-ani', salt: 'salt-a', now });
  assert(
    'rate limit IP: kiriman ke-6 ditolak (reason ip) + Retry-After sisa window',
    blocked.allowed === false && blocked.reason === 'ip' && blocked.retryAfterSeconds === 50,
    JSON.stringify(blocked)
  );
  assert(
    'snapshot bucket tidak memuat IP mentah',
    limiter.snapshotKeys().length > 0 && !limiter.snapshotKeys().some((key) => key.includes(ip))
  );
  const otherIp = await limiter.check({ clientIp: '203.0.113.8', slug: 'bunda-ani', salt: 'salt-a', now });
  assert('IP lain tetap diizinkan', otherIp.allowed === true);
  const nextWindow = await limiter.check({ clientIp: ip, slug: 'bunda-ani', salt: 'salt-a', now: now + 60_000 });
  assert('TTL window: menit berikutnya IP diizinkan lagi', nextWindow.allowed === true);

  // Batas per slug (30/menit) dengan banyak IP berbeda
  const slugLimiter = createRsvpRateLimiter({ perIpPerMinute: 100, perSlugPerMinute: 30 });
  let slugOk = 0;
  for (let i = 0; i < 30; i += 1) {
    const res = await slugLimiter.check({ clientIp: `198.51.100.${i}`, slug: 'keluarga-budi', salt: 'salt-a', now });
    if (res.allowed) slugOk += 1;
  }
  const slugBlocked = await slugLimiter.check({ clientIp: '198.51.100.200', slug: 'keluarga-budi', salt: 'salt-a', now });
  assert(
    'rate limit slug: 30 lolos lalu ke-31 ditolak (reason slug)',
    slugOk === 30 && slugBlocked.allowed === false && slugBlocked.reason === 'slug' && slugBlocked.retryAfterSeconds === 50
  );
  const otherSlug = await slugLimiter.check({ clientIp: '198.51.100.201', slug: 'slug-lain', salt: 'salt-a', now });
  assert('slug lain tidak terpengaruh rate limit slug', otherSlug.allowed === true);

  // Map dibatasi (maxBuckets) agar tidak tumbuh tanpa batas
  const capped = createRsvpRateLimiter({ maxBuckets: 3, perIpPerMinute: 100, perSlugPerMinute: 100 });
  for (let i = 0; i < 10; i += 1) {
    await capped.check({ clientIp: `192.0.2.${i}`, slug: '', salt: 's', now });
  }
  assert('bucket map dibatasi maxBuckets', capped.snapshotKeys().length <= 6);
}

// ---------------------------------------------------------------------------
// 5. Proxy Worker /undangan/api/rsvp
// ---------------------------------------------------------------------------
const PROXY_ENV = {
  INVITATION_INTERNAL_SECRET: 'srv-secret-phase4',
  PAYLOAD_URL: 'https://admin.kala.test',
  RSVP_RATE_SALT: 'test-salt',
};

const VALID_BODY = {
  slug: 'bunda-ani',
  guest_name: 'Budi Santoso',
  attendance: 'hadir',
  message: 'Semoga sehat',
  consent: true,
  website: '',
};

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  });
}

async function testRsvpProxy() {
  const fixedNow = Date.UTC(2026, 11, 27, 1, 0, 10);

  // Method tidak diizinkan
  {
    const res = await handleRsvpProxy({
      request: new Request('https://kala.test/undangan/api/rsvp', { method: 'PUT' }),
      url: new URL('https://kala.test/undangan/api/rsvp'),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        throw new Error('tidak boleh dipanggil');
      }) as any,
    });
    assert('proxy RSVP method PUT -> 405', res.status === 405 && res.headers.get('allow') === 'GET, POST');
  }

  // Config belum siap -> 503
  {
    const res = await handleRsvpProxy({
      request: new Request('https://kala.test/undangan/api/rsvp?slug=bunda-ani', { method: 'GET' }),
      url: new URL('https://kala.test/undangan/api/rsvp?slug=bunda-ani'),
      runtimeEnv: {},
      fetchImpl: (async () => {
        throw new Error('tidak boleh dipanggil');
      }) as any,
    });
    assert('proxy RSVP tanpa secret -> 503', res.status === 503);
  }

  // POST: Origin cross-origin -> 403 tanpa fetch
  {
    let called = 0;
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://evil.test', 'content-type': 'application/json' },
      body: JSON.stringify(VALID_BODY),
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
    });
    assert('proxy RSVP Origin salah -> 403 tanpa memanggil CMS', res.status === 403 && called === 0);
    assert('proxy RSVP error tetap no-store/no-referrer/noindex', res.headers.get('cache-control') === 'no-store' && res.headers.get('referrer-policy') === 'no-referrer' && res.headers.get('x-robots-tag') === 'noindex, nofollow');
  }

  // POST: Sec-Fetch-Site cross-site -> 403
  {
    let called = 0;
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: JSON.stringify(VALID_BODY),
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
    });
    assert('proxy RSVP Sec-Fetch-Site cross-site -> 403', res.status === 403 && called === 0);
  }

  // POST: body > 32KB -> 413
  {
    let called = 0;
    const big = JSON.stringify({ ...VALID_BODY, message: 'a'.repeat(RSVP_PROXY_MAX_BODY_BYTES) });
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://kala.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: big,
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
    });
    assert('proxy RSVP body > 32KB -> 413 tanpa memanggil CMS', res.status === 413 && called === 0);
  }

  // POST: JSON rusak -> 400
  {
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://kala.test', 'content-type': 'application/json' },
      body: '{rusak',
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => jsonResponse({ status: 'ok' })) as any,
    });
    assert('proxy RSVP JSON rusak -> 400', res.status === 400);
  }

  // POST: consent false -> 400 tanpa fetch
  {
    let called = 0;
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://kala.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_BODY, consent: false }),
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
      limiter: createRsvpRateLimiter(),
      now: fixedNow,
    });
    assert('proxy RSVP consent false -> 400 tanpa memanggil CMS', res.status === 400 && called === 0);
  }

  // POST: field asing -> 400; slug invalid -> 404
  {
    let called = 0;
    const unknownReq = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://kala.test', 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_BODY, email: 'x@y.z' }),
    });
    const resUnknown = await handleRsvpProxy({
      request: unknownReq,
      url: new URL(unknownReq.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
      limiter: createRsvpRateLimiter(),
      now: fixedNow,
    });
    assert('proxy RSVP field asing -> 400', resUnknown.status === 400 && called === 0);

    const badSlugReq = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://kala.test', 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_BODY, slug: 'Bunda Ani!' }),
    });
    const resBadSlug = await handleRsvpProxy({
      request: badSlugReq,
      url: new URL(badSlugReq.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
      limiter: createRsvpRateLimiter(),
      now: fixedNow,
    });
    assert('proxy RSVP slug invalid -> 404', resBadSlug.status === 404 && called === 0);
  }

  // POST: honeypot -> 200 palsu tanpa fetch
  {
    let called = 0;
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: { origin: 'https://kala.test', 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_BODY, website: 'http://spam.example' }),
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok' });
      }) as any,
      limiter: createRsvpRateLimiter(),
      now: fixedNow,
    });
    const json = await res.json();
    assert('proxy RSVP honeypot -> 200 palsu tanpa memanggil CMS', res.status === 200 && json.status === 'ok' && called === 0);
  }

  // POST: sukses diteruskan ke CMS dengan header/body aman
  {
    const calls: Array<{ url: string; init: any }> = [];
    const request = new Request('https://kala.test/undangan/api/rsvp', {
      method: 'POST',
      headers: {
        origin: 'https://kala.test',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        'cf-connecting-ip': '203.0.113.7',
        'x-forwarded-for': '10.0.0.1',
        cookie: 'payload-token=admin-secret',
        authorization: 'Bearer admin-secret',
        'x-kala-proxy-key': 'evil-client-key',
      },
      body: JSON.stringify({ ...VALID_BODY, turnstile_token: 'tok-ok' }),
    });
    const res = await handleRsvpProxy({
      request,
      url: new URL(request.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async (url: any, init: any) => {
        calls.push({ url: String(url), init });
        return jsonResponse(
          {
            status: 'ok',
            rsvp: { guest_name: 'Budi Santoso', attendance: 'hadir', message: 'Semoga sehat', created_at: '2026-12-27T01:00:00.000Z', id: 999, consent_at: 'x' },
          },
          201
        );
      }) as any,
      limiter: createRsvpRateLimiter(),
      now: fixedNow,
    });
    const json = await res.json();
    const call = calls[0];
    assert('proxy RSVP meneruskan ke endpoint CMS internal benar', Boolean(call) && call.url === 'https://admin.kala.test/api/invitations/public/rsvp' && call.init.method === 'POST');
    assert('proxy RSVP menimpa X-Kala-Proxy-Key dari env Worker', call.init.headers['X-Kala-Proxy-Key'] === 'srv-secret-phase4' && !JSON.stringify(call.init.headers).includes('evil-client-key'));
    assert('proxy RSVP tidak meneruskan cookie/Authorization/IP klien', !('Cookie' in call.init.headers) && !('Authorization' in call.init.headers) && !('cf-connecting-ip' in call.init.headers) && !('x-forwarded-for' in call.init.headers));
    const sent = JSON.parse(String(call.init.body));
    assert('proxy RSVP body diteruskan tanpa field mentah & consent true', sent.slug === 'bunda-ani' && sent.consent === true && sent.turnstile_token === 'tok-ok' && !('ip' in sent));
    assert('proxy RSVP sukses mempertahankan status & DTO aman (tanpa id/consent_at)', res.status === 201 && json.status === 'ok' && json.rsvp?.guest_name === 'Budi Santoso' && !('id' in json.rsvp) && !('consent_at' in json.rsvp));
    assert('proxy RSVP respons tidak membocorkan secret/URL CMS', !JSON.stringify(json).includes('srv-secret-phase4') && !JSON.stringify(json).includes('admin.kala.test'));
    assert('proxy RSVP respons no-store/no-referrer/noindex/nosniff', res.headers.get('cache-control') === 'no-store' && res.headers.get('referrer-policy') === 'no-referrer' && res.headers.get('x-robots-tag') === 'noindex, nofollow' && res.headers.get('x-content-type-options') === 'nosniff');
  }

  // POST: rate limit per IP -> 429 + Retry-After (tanpa fetch kedua)
  {
    let called = 0;
    const limiter = createRsvpRateLimiter({ perIpPerMinute: 1, perSlugPerMinute: 100 });
    const makePost = () =>
      new Request('https://kala.test/undangan/api/rsvp', {
        method: 'POST',
        headers: {
          origin: 'https://kala.test',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.9',
        },
        body: JSON.stringify(VALID_BODY),
      });
    const fetchStub = (async () => {
      called += 1;
      return jsonResponse({ status: 'ok', rsvp: { guest_name: 'Budi', attendance: 'hadir', message: '', created_at: '2026-12-27T01:00:00.000Z' } }, 201);
    }) as any;
    const first = await handleRsvpProxy({
      request: makePost(),
      url: new URL('https://kala.test/undangan/api/rsvp'),
      runtimeEnv: PROXY_ENV,
      fetchImpl: fetchStub,
      limiter,
      now: fixedNow,
    });
    const second = await handleRsvpProxy({
      request: makePost(),
      url: new URL('https://kala.test/undangan/api/rsvp'),
      runtimeEnv: PROXY_ENV,
      fetchImpl: fetchStub,
      limiter,
      now: fixedNow,
    });
    assert(
      'proxy RSVP rate limit IP -> kiriman kedua 429 + Retry-After tanpa fetch',
      first.status === 201 && second.status === 429 && second.headers.get('retry-after') === '50' && called === 1,
      `first=${first.status} second=${second.status} called=${called}`
    );
  }

  // POST: mapping status CMS (410/404/429/500/non-JSON/network)
  {
    const runWithUpstream = async (upstream: () => Response | Promise<Response>) => {
      const request = new Request('https://kala.test/undangan/api/rsvp', {
        method: 'POST',
        headers: { origin: 'https://kala.test', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
        body: JSON.stringify(VALID_BODY),
      });
      return handleRsvpProxy({
        request,
        url: new URL(request.url),
        runtimeEnv: PROXY_ENV,
        fetchImpl: (async () => upstream()) as any,
        limiter: createRsvpRateLimiter(),
        now: fixedNow,
      });
    };
    const gone = await runWithUpstream(() => jsonResponse({ status: 'gone' }, 410));
    assert('proxy RSVP upstream 410 -> 410 gone', gone.status === 410 && (await gone.json()).status === 'gone');
    const notFound = await runWithUpstream(() => jsonResponse({ status: 'not_found' }, 404));
    assert('proxy RSVP upstream 404 -> 404 not_found', notFound.status === 404 && (await notFound.json()).status === 'not_found');
    const throttled = await runWithUpstream(() => jsonResponse({ error: 'Terlalu banyak' }, 429, { 'retry-after': '42' }));
    assert('proxy RSVP upstream 429 meneruskan Retry-After', throttled.status === 429 && throttled.headers.get('retry-after') === '42');
    const serverErr = await runWithUpstream(() => jsonResponse({ error: 'boom rahasia' }, 500));
    const serverJson = await serverErr.json();
    assert('proxy RSVP upstream 500 -> 502 generik tanpa bocor detail', serverErr.status === 502 && !JSON.stringify(serverJson).includes('boom rahasia'));
    const nonJson = await runWithUpstream(() => new Response('<html>err</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    assert('proxy RSVP upstream non-JSON -> 502', nonJson.status === 502);
    const netErr = await runWithUpstream(() => {
      throw new Error('network down');
    });
    assert('proxy RSVP network error -> 503 generik', netErr.status === 503);
  }

  // GET: validasi slug + daftar aman
  {
    let called = 0;
    const badReq = new Request('https://kala.test/undangan/api/rsvp?slug=Bunda%20Ani', { method: 'GET' });
    const badRes = await handleRsvpProxy({
      request: badReq,
      url: new URL(badReq.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        called += 1;
        return jsonResponse({ status: 'ok', rsvps: [] });
      }) as any,
    });
    assert('proxy GET rsvps slug invalid -> 404 tanpa fetch', badRes.status === 404 && called === 0);
  }
  {
    const calls: Array<{ url: string; init: any }> = [];
    const req = new Request('https://kala.test/undangan/api/rsvp?slug=Bunda-Ani', {
      method: 'GET',
      headers: { cookie: 'x=1', 'cf-connecting-ip': '203.0.113.7' },
    });
    const res = await handleRsvpProxy({
      request: req,
      url: new URL(req.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async (url: any, init: any) => {
        calls.push({ url: String(url), init });
        return jsonResponse({
          status: 'ok',
          rsvps: [
            { guest_name: 'Budi', attendance: 'hadir', message: 'Hai', created_at: '2026-12-27T01:00:00.000Z', id: 1, consent_at: 'x', ip: '1.1.1.1' },
            { guest_name: 'Invalid', attendance: 'x' },
          ],
        });
      }) as any,
    });
    const json = await res.json();
    const call = calls[0];
    assert('proxy GET rsvps memanggil CMS dengan slug ternormalisasi & proxy key', Boolean(call) && call.url === 'https://admin.kala.test/api/invitations/public/rsvps?slug=bunda-ani' && call.init.headers['X-Kala-Proxy-Key'] === 'srv-secret-phase4' && !('Cookie' in call.init.headers));
    assert('proxy GET rsvps hanya mengembalikan DTO aman', res.status === 200 && json.status === 'ok' && json.rsvps.length === 1 && !('id' in json.rsvps[0]) && !('ip' in json.rsvps[0]) && !('consent_at' in json.rsvps[0]));
    assert('proxy GET rsvps no-store', res.headers.get('cache-control') === 'no-store');
  }
  {
    const req404 = new Request('https://kala.test/undangan/api/rsvp?slug=tidak-ada', { method: 'GET' });
    const res404 = await handleRsvpProxy({
      request: req404,
      url: new URL(req404.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => jsonResponse({ status: 'not_found' }, 404)) as any,
    });
    assert('proxy GET rsvps upstream 404 -> 404 not_found', res404.status === 404 && (await res404.json()).status === 'not_found');
    const req410 = new Request('https://kala.test/undangan/api/rsvp?slug=bunda-ani', { method: 'GET' });
    const res410 = await handleRsvpProxy({
      request: req410,
      url: new URL(req410.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => jsonResponse({ status: 'gone' }, 410)) as any,
    });
    assert('proxy GET rsvps upstream 410 -> 410 gone', res410.status === 410 && (await res410.json()).status === 'gone');
    const netReq = new Request('https://kala.test/undangan/api/rsvp?slug=bunda-ani', { method: 'GET' });
    const netRes = await handleRsvpProxy({
      request: netReq,
      url: new URL(netReq.url),
      runtimeEnv: PROXY_ENV,
      fetchImpl: (async () => {
        throw new Error('network');
      }) as any,
    });
    assert('proxy GET rsvps network error -> 503', netRes.status === 503);
  }
}

// ---------------------------------------------------------------------------
// 6. Editor: whitelist, klien, routing
// ---------------------------------------------------------------------------
async function testEditorRsvp() {
  assert('editor-proxy: GET rsvps diizinkan', JSON.stringify(resolveEditorProxyRoute('GET', ['rsvps'])) === JSON.stringify({ ok: true, cmsPath: 'rsvps' }));
  assert('editor-proxy: DELETE rsvps/:id diizinkan', JSON.stringify(resolveEditorProxyRoute('DELETE', ['rsvps', '501'])) === JSON.stringify({ ok: true, cmsPath: 'rsvps/501' }));
  for (const [method, segs] of [
    ['POST', ['rsvps']],
    ['DELETE', ['rsvps']],
    ['GET', ['rsvps', '501']],
    ['PUT', ['rsvps', '501']],
    ['DELETE', ['rsvps', '..']],
    ['DELETE', ['rsvps', '1', 'extra']],
  ] as const) {
    const route = resolveEditorProxyRoute(method, [...segs]);
    assert(`editor-proxy: ${method} ${segs.join('/')} ditolak`, route.ok === false && (route.status === 405 || route.status === 404));
  }
  assert('editor-client whitelist rsvps & rsvps/:id', isAllowedEditorApiPath('rsvps') && isAllowedEditorApiPath('rsvps/501') && !isAllowedEditorApiPath('rsvps/../x') && !isAllowedEditorApiPath('rsvps/1/2'));

  const calls: Array<{ url: string; init: any }> = [];
  const fetchStub = (async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    if (init.method === 'GET') {
      return jsonResponse({
        status: 'ok',
        rsvps: [
          { id: 501, guest_name: 'Budi', attendance: 'hadir', message: 'Hai', consent_at: '2026-12-27T00:00:00.000Z', created_at: '2026-12-27T01:00:00.000Z' },
        ],
        counts: { hadir: 1, tidak_hadir: 0, total: 1 },
      });
    }
    return jsonResponse({ status: 'ok', deleted: true });
  }) as any;

  const listRes = await editorGetRsvps('A'.repeat(43), fetchStub);
  assert('editorGetRsvps mengambil /undangan/api/editor/rsvps dengan Bearer token', listRes.ok === true && calls[0].url === '/undangan/api/editor/rsvps' && calls[0].init.method === 'GET' && calls[0].init.headers.Authorization === `Bearer ${'A'.repeat(43)}`);
  assert(
    'editorGetRsvps menormalisasi daftar & counts',
    listRes.ok === true && listRes.rsvps.length === 1 && listRes.rsvps[0].id === 501 && listRes.counts.hadir === 1 && listRes.counts.total === 1
  );

  const delRes = await editorDeleteRsvp('A'.repeat(43), 501, fetchStub);
  assert(
    'editorDeleteRsvp memanggil DELETE /undangan/api/editor/rsvps/501',
    delRes.ok === true && calls[1].url === '/undangan/api/editor/rsvps/501' && calls[1].init.method === 'DELETE' && calls[1].init.credentials === 'omit'
  );

  const badId = await editorDeleteRsvp('A'.repeat(43), '../x', fetchStub);
  assert('editorDeleteRsvp id tidak aman ditolak tanpa fetch', badId.ok === false && badId.status === 404 && calls.length === 2);

  assert('routing: /undangan/api/rsvp dikenali sebagai editor/API', isInvitationEditorOrApiPath('/undangan/api/rsvp') === true && isInvitationEditorOrApiPath('/undangan/api/editor/session') === true && isInvitationEditorOrApiPath('/undangan/bunda-ani') === false);
}

// ---------------------------------------------------------------------------
// 7. View model & map error
// ---------------------------------------------------------------------------
{
  const dto = normalizePublicInvitation({
    customer_slug: 'bunda-ani',
    event_title: 'Acara',
    purge_at: '2027-02-25T16:59:59.999Z',
    rsvps: [
      { guest_name: 'Budi', attendance: 'hadir', message: 'Hai', created_at: '2026-12-27T01:00:00.000Z' },
      { guest_name: 'Sari', attendance: 'tidak_hadir', message: '', created_at: '2026-12-27T00:00:00.000Z' },
    ],
  });
  const view = buildInvitationViewModel({ dto, origin: 'https://kala.test', runtimeEnv: {} });
  assert('view model memuat customerSlug & purgeDateText', view.customerSlug === 'bunda-ani' && view.purgeDateText.includes('2027') && view.purgeDateText.toLowerCase().includes('februari'));
  assert('view model memetakan rsvps + label kehadiran', view.rsvps.length === 2 && view.rsvps[0].name === 'Budi' && view.rsvps[0].attendanceLabel === 'Hadir' && view.rsvps[1].attendanceLabel === 'Tidak Hadir');

  assert('mapRsvpHttpError 429 pesan tunggu', mapRsvpHttpError(429).toLowerCase().includes('tunggu'));
  assert('mapRsvpHttpError 400/403/404/410/413/503 generik Indonesia', mapRsvpHttpError(400).length > 0 && mapRsvpHttpError(403) === 'Akses ditolak.' && mapRsvpHttpError(404).length > 0 && mapRsvpHttpError(410).includes('berakhir') && mapRsvpHttpError(413).length > 0 && mapRsvpHttpError(503).length > 0);
}

// ---------------------------------------------------------------------------
// 8. Pemeriksaan statis template & script
// ---------------------------------------------------------------------------
{
  const formSrc = readRepo('apps/web-kala/src/components/invitations/RsvpForm.astro');
  const listSrc = readRepo('apps/web-kala/src/components/invitations/RsvpList.astro');
  const tplSrc = readRepo('apps/web-kala/src/components/invitations/templates/InvitationSections.astro');
  const rsvpScript = readRepo('apps/web-kala/src/scripts/undangan-rsvp.ts');
  const editSrc = readRepo('apps/web-kala/src/pages/undangan/edit.astro');
  const editorScript = readRepo('apps/web-kala/src/scripts/undangan-editor.ts');
  const slugPage = readRepo('apps/web-kala/src/pages/undangan/[...slug].astro');
  const apiRoute = readRepo('apps/web-kala/src/pages/undangan/api/rsvp.ts');
  const proxySrc = readRepo('apps/web-kala/src/lib/invitations/rsvp-proxy.ts');

  assert('RsvpForm: checkbox consent required + kalimat persetujuan', formSrc.includes('name="consent"') && formSrc.includes('type="checkbox"') && formSrc.includes('required') && formSrc.includes('Saya setuju nama, status kehadiran, dan ucapan saya ditampilkan publik di halaman ini dan dihapus otomatis paling lambat'));
  assert('RsvpForm: tautan /kebijakan-privasi', formSrc.includes('href="/kebijakan-privasi"'));
  assert('RsvpForm: batas nama 80 & ucapan 500 + field wajib', formSrc.includes('maxlength="80"') && formSrc.includes('maxlength="500"') && formSrc.includes('value="hadir"') && formSrc.includes('value="tidak_hadir"'));
  assert('RsvpForm: honeypot tersembunyi name="website" tabindex=-1 aria-hidden', formSrc.includes('name="website"') && formSrc.includes('tabindex="-1"') && formSrc.includes('aria-hidden="true"') && formSrc.includes('rsvp-hp'));
  assert('RsvpForm: status role=status aria-live + tombol Kirim RSVP', formSrc.includes('role="status"') && formSrc.includes('aria-live="polite"') && formSrc.includes('Kirim RSVP'));
  assert('RsvpForm: Turnstile kondisional + script eksternal Cloudflare', formSrc.includes('safeSiteKey &&') && formSrc.includes('src="https://challenges.cloudflare.com/turnstile/v0/api.js"') && formSrc.includes('cf-turnstile'));
  assert('RsvpForm: form action /undangan/api/rsvp & import script terbundel', formSrc.includes('action="/undangan/api/rsvp"') && formSrc.includes("import '../../scripts/undangan-rsvp'"));
  assert('RsvpForm tanpa set:html/innerHTML/inline style/inline onclick/tracker/BaseLayout', !formSrc.includes('set:html') && !formSrc.includes('innerHTML') && !formSrc.includes('style=') && !formSrc.includes('onclick=') && !formSrc.includes('googletagmanager') && !formSrc.includes('fonts.googleapis') && !formSrc.includes('BaseLayout'));
  assert('RsvpList: empty state "Belum ada RSVP." & tanpa set:html/innerHTML', listSrc.includes('Belum ada RSVP.') && !listSrc.includes('set:html') && !listSrc.includes('innerHTML'));
  assert('InvitationSections (semua template) memakai RsvpForm & RsvpList tanpa set:html', tplSrc.includes("import RsvpForm from '../RsvpForm.astro'") && tplSrc.includes("import RsvpList from '../RsvpList.astro'") && tplSrc.includes('<RsvpForm') && tplSrc.includes('<RsvpList') && !tplSrc.includes('set:html'));
  assert('undangan-rsvp: POST /undangan/api/rsvp + credentials omit + no-store', rsvpScript.includes("fetch('/undangan/api/rsvp'") && rsvpScript.includes("credentials: 'omit'") && rsvpScript.includes("cache: 'no-store'"));
  assert('undangan-rsvp tanpa innerHTML/set:html/console/storage/cookie', !rsvpScript.includes('innerHTML') && !rsvpScript.includes('set:html') && !rsvpScript.includes('console.') && !rsvpScript.includes('localStorage') && !rsvpScript.includes('sessionStorage') && !rsvpScript.includes('document.cookie'));
  assert('edit.astro memuat Rekap RSVP', editSrc.includes('Rekap RSVP') && editSrc.includes('rsvp-count-hadir') && editSrc.includes('rsvp-recap-list') && !editSrc.includes('set:html'));
  assert('undangan-editor memakai editorGetRsvps/editorDeleteRsvp tanpa innerHTML/console', editorScript.includes('editorGetRsvps') && editorScript.includes('editorDeleteRsvp') && !editorScript.includes('innerHTML') && !editorScript.includes('set:html') && !editorScript.includes('console.'));
  assert('halaman publik membaca PUBLIC_TURNSTILE_SITE_KEY & meneruskan ke template', slugPage.includes("readInvitationEnv(runtimeEnv, 'PUBLIC_TURNSTILE_SITE_KEY')") && slugPage.includes('turnstileSiteKey={turnstileSiteKey}'));
  assert('route /undangan/api/rsvp prerender=false + handleRsvpProxy', apiRoute.includes('export const prerender = false') && apiRoute.includes('handleRsvpProxy'));
  assert('rsvp-proxy tanpa console.log (body RSVP tidak dilog)', !proxySrc.includes('console.log'));
}

async function run() {
  await testRateLimiter();
  await testRsvpProxy();
  await testEditorRsvp();
  console.log(`\nHasil RSVP: ${passed} lulus, ${failed} gagal`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal error test RSVP web:', err);
  process.exit(1);
});
