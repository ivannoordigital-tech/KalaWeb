/**
 * Unit test Fase 2 — util halaman publik Undangan Digital Kala.
 * Jalankan: npm run test:invitations:web
 * (tanpa DB, tanpa CMS; SSR nyata diuji terpisah dengan mock CMS)
 */
import {
  formatEventTime,
  formatTanggalIndonesia,
  isValidCustomerSlug,
  limitGuestInput,
  normalizeCustomerSlug,
  sanitizeMapsUrl,
  slugifyGuest,
  titleCaseGuest,
  truncateText,
} from './format';
import {
  applyInvitationHeaders,
  baseSecurityHeaders,
  buildInvitationCsp,
  editorHeaders,
  errorHeaders,
  goneHeaders,
  guestHeaders,
  notFoundHeaders,
  publicHeaders,
  resolveInvitationHeaders,
  INVITATION_PUBLIC_CACHE_CONTROL,
} from './headers';
import { buildInvitationDescription, buildInvitationMeta } from './meta';
import { buildInvitationViewModel, GENERAL_GREETING } from './view';
import {
  isInvitationEditorOrApiPath,
  isInvitationGuestPath,
  isInvitationPath,
  isMainSite,
  parseInvitationPath,
  parseInvitationSegments,
  resolveSiteSlug,
} from './routing';
import {
  buildInvitationCanonicalUrl,
  buildPublicUrl,
  normalizeOrigin,
  resolveAbsoluteUrl,
  resolveCtaUrl,
  resolveMediaOrigin,
  resolveMediaUrl,
  DEFAULT_CTA_URL,
} from './url';
import { normalizePublicInvitation, type PublicInvitationDto } from './cms';
import {
  TEMPLATE_DEFINITIONS,
  TEMPLATE_IDS,
  buildInitials,
  isTemplateId,
  normalizeTemplateId,
} from './templates';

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

const MEDIA_ENV = {
  MEDIA_CDN_URL: 'https://media.kalababyspa.com',
  INVITATION_INTERNAL_SECRET: 'x'.repeat(32),
};

// ---------------------------------------------------------------------------
// 1. Nama tamu: slugifyGuest / titleCaseGuest / batas panjang
// ---------------------------------------------------------------------------
assert('slugifyGuest lowercase + strip', slugifyGuest('Budi Santoso') === 'budi-santoso');
assert('slugifyGuest buang diakritik unicode', slugifyGuest('  José  María  ') === 'jose-maria');
assert('slugifyGuest unicode Ñoño', slugifyGuest('Ñoño') === 'nono');
assert(
  'slugifyGuest karakter aneh jadi strip aman',
  slugifyGuest('"><img src=x onerror=alert(1)>') === 'img-src-x-onerror-alert-1'
);
assert('slugifyGuest hanya simbol → kosong', slugifyGuest('!!!@@@###') === '');
assert(
  'slugifyGuest tag script tidak menyisakan < >',
  !/[<>"'`]/.test(slugifyGuest('<script>alert(1)</script>'))
);
assert('titleCaseGuest', titleCaseGuest('budi-santoso') === 'Budi Santoso');
assert('titleCaseGuest kosong', titleCaseGuest('') === '');
assert(
  'titleCaseGuest payload XSS aman (tanpa tag)',
  titleCaseGuest('<script>alert(1)</script>') === 'Script Alert 1 Script'
);
assert('limitGuestInput memotong 60 code point', Array.from(limitGuestInput('é'.repeat(100))).length === 60);
assert(
  'slugifyGuest panjang dibatasi ≤60',
  slugifyGuest('a '.repeat(200)).length <= 60,
  String(slugifyGuest('a '.repeat(200)).length)
);
assert(
  'titleCaseGuest panjang dibatasi',
  titleCaseGuest('abcdefghij '.repeat(50)).length <= 60
);

// ---------------------------------------------------------------------------
// 2. Tanggal & jam WIB
// ---------------------------------------------------------------------------
assert(
  'formatTanggalIndonesia 2026-12-27 = Minggu, 27 Desember 2026',
  formatTanggalIndonesia('2026-12-27') === 'Minggu, 27 Desember 2026',
  formatTanggalIndonesia('2026-12-27')
);
assert(
  'formatTanggalIndonesia 2027-01-01 = Jumat, 1 Januari 2027',
  formatTanggalIndonesia('2027-01-01') === 'Jumat, 1 Januari 2027',
  formatTanggalIndonesia('2027-01-01')
);
assert('formatTanggalIndonesia tanggal invalid → kosong', formatTanggalIndonesia('2026-02-30') === '');
assert('formatTanggalIndonesia format salah → kosong', formatTanggalIndonesia('27-12-2026') === '');
assert('formatTanggalIndonesia null → kosong', formatTanggalIndonesia(null) === '');
assert('formatEventTime 09.30 → 09.30 WIB', formatEventTime('09.30') === '09.30 WIB');
assert('formatEventTime 09:30 → 09.30 WIB', formatEventTime('09:30') === '09.30 WIB');
assert('formatEventTime invalid → kosong', formatEventTime('25.00') === '');
assert('formatEventTime kosong → kosong', formatEventTime('') === '');

// ---------------------------------------------------------------------------
// 3. Slug pelanggan & URL publik
// ---------------------------------------------------------------------------
assert('isValidCustomerSlug valid', isValidCustomerSlug('budi-santoso'));
assert('isValidCustomerSlug tolak pendek', !isValidCustomerSlug('ab'));
assert('isValidCustomerSlug tolak underscore', !isValidCustomerSlug('budi_santoso'));
assert('isValidCustomerSlug tolak reserved edit', !isValidCustomerSlug('edit'));
assert('isValidCustomerSlug tolak reserved undangan', !isValidCustomerSlug('undangan'));
assert('normalizeCustomerSlug lowercase+trim', normalizeCustomerSlug('  Budi-Santoso ') === 'budi-santoso');

assert(
  'buildPublicUrl tanpa tamu',
  buildPublicUrl('https://kalababyspa.com', 'budi-santoso') ===
    'https://kalababyspa.com/undangan/budi-santoso'
);
assert(
  'buildPublicUrl dengan tamu (opsional, UI)',
  buildPublicUrl('https://kalababyspa.com/', 'budi-santoso', 'andi-wijaya') ===
    'https://kalababyspa.com/undangan/budi-santoso/andi-wijaya'
);
assert(
  'canonical tidak memuat nama tamu',
  buildInvitationCanonicalUrl('https://kalababyspa.com', 'budi-santoso') ===
    'https://kalababyspa.com/undangan/budi-santoso'
);
assert('normalizeOrigin https', normalizeOrigin('https://kalababyspa.com/x') === 'https://kalababyspa.com');
assert('normalizeOrigin localhost http (dev)', normalizeOrigin('http://localhost:4321') === 'http://localhost:4321');
assert('normalizeOrigin javascript ditolak', normalizeOrigin('javascript:alert(1)') === '');
assert('normalizeOrigin kosong', normalizeOrigin('') === '');

// ---------------------------------------------------------------------------
// 4. URL Maps & media & CTA
// ---------------------------------------------------------------------------
assert('sanitizeMapsUrl short link valid', sanitizeMapsUrl('https://maps.app.goo.gl/abc123') !== '');
assert(
  'sanitizeMapsUrl maps.google.com valid',
  sanitizeMapsUrl('https://maps.google.com/maps?q=Surabaya') !== ''
);
assert(
  'sanitizeMapsUrl www.google.co.id/maps valid',
  sanitizeMapsUrl('https://www.google.co.id/maps/place/Kala') !== ''
);
assert('sanitizeMapsUrl http ditolak', sanitizeMapsUrl('http://maps.app.goo.gl/abc') === '');
assert('sanitizeMapsUrl javascript ditolak', sanitizeMapsUrl('javascript:alert(1)') === '');
assert('sanitizeMapsUrl data ditolak', sanitizeMapsUrl('data:text/html,<script>') === '');
assert(
  'sanitizeMapsUrl host mirip (evil) ditolak',
  sanitizeMapsUrl('https://google.com.evil.com/maps') === ''
);
assert('sanitizeMapsUrl google tanpa /maps ditolak', sanitizeMapsUrl('https://google.com/search?q=x') === '');
assert(
  'sanitizeMapsUrl kredensial ditolak',
  sanitizeMapsUrl('https://user:pass@maps.app.goo.gl/abc') === ''
);
assert(
  'sanitizeMapsUrl port ditolak',
  sanitizeMapsUrl('https://maps.app.goo.gl:8443/abc') === ''
);
assert(
  'sanitizeMapsUrl terlalu panjang ditolak',
  sanitizeMapsUrl(`https://maps.app.goo.gl/${'a'.repeat(1100)}`) === ''
);
assert('truncateText ≤ 200', truncateText('kata '.repeat(100), 200).length <= 200);

assert(
  'resolveMediaUrl path CMS → origin media',
  resolveMediaUrl('/media/foto.webp', MEDIA_ENV) === 'https://media.kalababyspa.com/media/foto.webp'
);
assert(
  'resolveMediaUrl URL absolut dipertahankan',
  resolveMediaUrl('https://cdn.kalababyspa.com/a.webp', MEDIA_ENV) === 'https://cdn.kalababyspa.com/a.webp'
);
assert('resolveMediaUrl aset lokal dipertahankan', resolveMediaUrl('/images/logo-kala.png', MEDIA_ENV) === '/images/logo-kala.png');
assert('resolveMediaUrl javascript ditolak', resolveMediaUrl('javascript:alert(1)', MEDIA_ENV) === '');
assert('resolveMediaUrl protocol-relative ditolak', resolveMediaUrl('//evil.com/a.png', MEDIA_ENV) === '');
assert('resolveMediaOrigin dari MEDIA_CDN_URL', resolveMediaOrigin(MEDIA_ENV) === 'https://media.kalababyspa.com');
assert(
  'resolveMediaOrigin fallback admin',
  resolveMediaOrigin({ MEDIA_CDN_URL: '', PUBLIC_MEDIA_URL: '', PAYLOAD_URL: '' }) ===
    'https://admin.kalababyspa.com' ||
    resolveMediaOrigin({ MEDIA_CDN_URL: 'javascript:x' }) === 'https://admin.kalababyspa.com'
);
assert(
  'resolveAbsoluteUrl aset lokal → origin request',
  resolveAbsoluteUrl('/images/og-kala-homecare.png', 'https://kalababyspa.com') ===
    'https://kalababyspa.com/images/og-kala-homecare.png'
);
assert(
  'resolveAbsoluteUrl media relatif → origin media',
  resolveAbsoluteUrl('/media/a.webp', 'https://kalababyspa.com', MEDIA_ENV) ===
    'https://media.kalababyspa.com/media/a.webp'
);
assert('resolveCtaUrl env valid', resolveCtaUrl({ PUBLIC_UNDANGAN_CTA_URL: 'https://kala.id/promo' }) === 'https://kala.id/promo');
assert('resolveCtaUrl fallback default', resolveCtaUrl({ PUBLIC_UNDANGAN_CTA_URL: '' }) === DEFAULT_CTA_URL);
assert('resolveCtaUrl javascript ditolak', resolveCtaUrl({ PUBLIC_UNDANGAN_CTA_URL: 'javascript:alert(1)' }) === DEFAULT_CTA_URL);
assert('DEFAULT_CTA_URL', DEFAULT_CTA_URL === 'https://kalababyspa.com/');

// ---------------------------------------------------------------------------
// 5. Parsing segmen URL
// ---------------------------------------------------------------------------
const one = parseInvitationPath('/undangan/budi-santoso');
assert(
  'parse 1 segmen → sapaan umum',
  one.ok && one.customerSlug === 'budi-santoso' && one.guestSlug === '' && one.guestDisplay === ''
);
const two = parseInvitationPath('/undangan/budi-santoso/andi-wijaya');
assert(
  'parse 2 segmen → nama tamu Title Case',
  two.ok &&
    two.customerSlug === 'budi-santoso' &&
    two.guestSlug === 'andi-wijaya' &&
    two.guestDisplay === 'Andi Wijaya'
);
const trailing = parseInvitationPath('/undangan/budi-santoso/');
assert('parse trailing slash', trailing.ok && trailing.customerSlug === 'budi-santoso');
const upper = parseInvitationPath('/undangan/Budi-Santoso/ANDI');
assert('parse slug dinormalisasi lowercase', upper.ok && upper.customerSlug === 'budi-santoso' && upper.guestSlug === 'andi');
const tooMany = parseInvitationPath('/undangan/budi-santoso/andi/extra');
assert('parse >2 segmen → 404', !tooMany.ok && tooMany.reason === 'too_many_segments');
const emptySlug = parseInvitationPath('/undangan');
assert('parse 0 segmen → 404', !emptySlug.ok && emptySlug.reason === 'missing_slug');
assert('parse /undangan/ → 404', !parseInvitationPath('/undangan/').ok);
const encSlash = parseInvitationPath('/undangan/budi-santoso/andi%2Fwijaya');
assert('parse %2F ditolak', !encSlash.ok && encSlash.reason === 'invalid_segment');
const encSlashLower = parseInvitationPath('/undangan/budi-santoso/andi%2fwijaya');
assert('parse %2f ditolak', !encSlashLower.ok && encSlashLower.reason === 'invalid_segment');
const dotdot = parseInvitationPath('/undangan/budi-santoso/..');
assert('parse .. ditolak', !dotdot.ok && dotdot.reason === 'invalid_segment');
const dot = parseInvitationPath('/undangan/./budi');
assert('parse . ditolak', !dot.ok && dot.reason === 'invalid_segment');
const editSlug = parseInvitationPath('/undangan/edit');
assert('parse slug edit ditolak', !editSlug.ok && editSlug.reason === 'invalid_slug');
const editSlugUpper = parseInvitationPath('/undangan/EDIT');
assert('parse slug EDIT ditolak (setelah lowercase)', !editSlugUpper.ok && editSlugUpper.reason === 'invalid_slug');
const undanganSlug = parseInvitationPath('/undangan/undangan');
assert('parse slug undangan ditolak', !undanganSlug.ok && undanganSlug.reason === 'invalid_slug');
const shortSlug = parseInvitationPath('/undangan/ab');
assert('parse slug <3 ditolak', !shortSlug.ok && shortSlug.reason === 'invalid_slug');
const badChars = parseInvitationPath('/undangan/budi_santoso');
assert('parse slug underscore ditolak', !badChars.ok && badChars.reason === 'invalid_slug');
const malformed = parseInvitationPath('/undangan/budi-santoso/%E0%A4%A');
assert('parse encoding malformed ditolak', !malformed.ok && malformed.reason === 'invalid_segment');
const doubleSlash = parseInvitationPath('/undangan/budi-santoso//andi');
assert('parse segmen kosong ditolak', !doubleSlash.ok && doubleSlash.reason === 'invalid_segment');
const xssGuest = parseInvitationPath('/undangan/budi-santoso/%3Cscript%3Ealert(1)');
assert(
  'parse tamu XSS → slug aman tanpa tag',
  xssGuest.ok && xssGuest.guestSlug === 'script-alert-1' && !/[<>]/.test(xssGuest.guestDisplay)
);
const slashInGuest = parseInvitationPath('/undangan/budi-santoso/%3Cscript%3Ealert(1)%3C%2Fscript%3E');
assert('parse tamu berisi %2F ditolak 404', !slashInGuest.ok && slashInGuest.reason === 'invalid_segment');
const rawXssGuest = parseInvitationPath('/undangan/budi-santoso/"><img src=x onerror=alert(1)>');
assert(
  'parse tamu mentah "><img> → aman tanpa karakter tag',
  rawXssGuest.ok && !/[<>"]/.test(rawXssGuest.guestDisplay)
);
const weirdGuest = parseInvitationPath('/undangan/budi-santoso/%21%21%21');
assert('parse tamu simbol saja → tampilan kosong (sapaan umum)', weirdGuest.ok && weirdGuest.guestDisplay === '');
const longGuest = parseInvitationPath(`/undangan/budi-santoso/${'a'.repeat(200)}`);
assert('parse tamu sangat panjang dibatasi ≤60', longGuest.ok && longGuest.guestSlug.length <= 60);

assert('parseInvitationSegments array', parseInvitationSegments(['budi-santoso', 'andi']).ok);
assert('parseInvitationSegments string', parseInvitationSegments('budi-santoso/andi').ok);
assert('parseInvitationSegments >2', !parseInvitationSegments(['a', 'b', 'c']).ok);
assert('parseInvitationSegments %2F', !parseInvitationSegments('budi-santoso/andi%2Fx').ok);
assert('parseInvitationSegments slash dalam item', !parseInvitationSegments(['budi-santoso', 'a/b']).ok);
assert('parseInvitationSegments kosong', !parseInvitationSegments(undefined).ok);
assert('isInvitationPath /undangan', isInvitationPath('/undangan'));
assert('isInvitationPath /undangan/x', isInvitationPath('/undangan/budi'));
assert('isInvitationPath /undanganx false', !isInvitationPath('/undanganx'));
assert('isInvitationPath / false', !isInvitationPath('/'));
assert('isInvitationEditorOrApiPath edit', isInvitationEditorOrApiPath('/undangan/edit'));
assert('isInvitationEditorOrApiPath api', isInvitationEditorOrApiPath('/undangan/api/editor/session'));
assert('isInvitationEditorOrApiPath slug edit-abc false', !isInvitationEditorOrApiPath('/undangan/edit-abc'));
assert('resolveSiteSlug default main', resolveSiteSlug({}) === 'main');
assert('resolveSiteSlug ads', resolveSiteSlug({ SITE_SLUG: 'ads' }) === 'ads');
assert('isMainSite ads false', !isMainSite({ SITE_SLUG: 'ads' }));
assert('isMainSite main true', isMainSite({ SITE_SLUG: 'main' }));

// ---------------------------------------------------------------------------
// 6. Header keamanan & CSP
// ---------------------------------------------------------------------------
const base = baseSecurityHeaders();
assert(
  'header HSTS',
  base['Strict-Transport-Security'] === 'max-age=31536000; includeSubDomains; preload'
);
assert('header nosniff', base['X-Content-Type-Options'] === 'nosniff');
assert('header referrer no-referrer', base['Referrer-Policy'] === 'no-referrer');
assert('header robots noindex,nofollow', base['X-Robots-Tag'] === 'noindex, nofollow');
assert('header permissions-policy', base['Permissions-Policy'] === 'geolocation=(), camera=(), microphone=()');
assert('header frame options DENY', base['X-Frame-Options'] === 'DENY');

const cspExpected = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://media.kalababyspa.com",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');
const csp = buildInvitationCsp({ runtimeEnv: MEDIA_ENV });
assert('CSP publik sesuai kontrak §3.5', csp === cspExpected, csp);
assert('CSP tanpa unsafe-inline', !csp.includes('unsafe-inline'));
assert("CSP tanpa 'unsafe-eval'", !csp.includes('unsafe-eval'));

const forbiddenDomains = [
  'googletagmanager',
  'google-analytics',
  'clarity.ms',
  'facebook',
  'tiktok',
  'fonts.googleapis',
  'fonts.gstatic',
  'app.kalababyspa.online',
  'static.cloudflareinsights',
  'doubleclick',
  'bing.com',
];
for (const domain of forbiddenDomains) {
  assert(`CSP tanpa domain tracker ${domain}`, !csp.toLowerCase().includes(domain.toLowerCase()));
}

const cspTurnstile = buildInvitationCsp({
  runtimeEnv: { ...MEDIA_ENV, PUBLIC_TURNSTILE_SITE_KEY: 'site-key-123' },
});
assert(
  'CSP Turnstile aktif menambah challenges.cloudflare.com',
  cspTurnstile.includes("script-src 'self' https://challenges.cloudflare.com") &&
    cspTurnstile.includes("connect-src 'self' https://challenges.cloudflare.com") &&
    cspTurnstile.includes('frame-src https://challenges.cloudflare.com')
);
assert(
  'CSP editor tanpa Turnstile meski site key diset',
  !buildInvitationCsp({
    runtimeEnv: { ...MEDIA_ENV, PUBLIC_TURNSTILE_SITE_KEY: 'site-key-123' },
    allowTurnstile: false,
  }).includes('challenges.cloudflare.com')
);

const pub = publicHeaders(MEDIA_ENV);
assert('publicHeaders CSP', pub['Content-Security-Policy'] === cspExpected);
assert('publicHeaders Cache-Control publik', pub['Cache-Control'] === INVITATION_PUBLIC_CACHE_CONTROL);
assert('publicHeaders punya Referrer-Policy', pub['Referrer-Policy'] === 'no-referrer');
assert('publicHeaders punya X-Robots-Tag', pub['X-Robots-Tag'] === 'noindex, nofollow');
assert(
  'publicHeaders Cache-Control = public, max-age=0, s-maxage=60, stale-while-revalidate=300',
  INVITATION_PUBLIC_CACHE_CONTROL === 'public, max-age=0, s-maxage=60, stale-while-revalidate=300'
);

for (const [label, fn] of [
  ['editorHeaders', editorHeaders],
  ['goneHeaders', goneHeaders],
  ['notFoundHeaders', notFoundHeaders],
  ['errorHeaders', errorHeaders],
] as const) {
  const h = fn(MEDIA_ENV);
  assert(`${label} Cache-Control no-store`, h['Cache-Control'] === 'no-store');
  assert(`${label} CSP ketat sama`, h['Content-Security-Policy'] === cspExpected);
  assert(`${label} X-Robots-Tag noindex, nofollow`, h['X-Robots-Tag'] === 'noindex, nofollow');
  assert(`${label} Referrer-Policy no-referrer`, h['Referrer-Policy'] === 'no-referrer');
}

assert(
  'resolveInvitationHeaders publik 200 → cache publik',
  resolveInvitationHeaders({ pathname: '/undangan/budi', status: 200, runtimeEnv: MEDIA_ENV })['Cache-Control'] ===
    INVITATION_PUBLIC_CACHE_CONTROL
);
assert(
  'resolveInvitationHeaders publik 404 → no-store',
  resolveInvitationHeaders({ pathname: '/undangan/budi', status: 404, runtimeEnv: MEDIA_ENV })['Cache-Control'] ===
    'no-store'
);
assert(
  'resolveInvitationHeaders publik 410 → no-store',
  resolveInvitationHeaders({ pathname: '/undangan/budi', status: 410, runtimeEnv: MEDIA_ENV })['Cache-Control'] ===
    'no-store'
);
assert(
  'resolveInvitationHeaders editor → no-store',
  resolveInvitationHeaders({
    pathname: '/undangan/edit',
    status: 200,
    runtimeEnv: MEDIA_ENV,
    isEditorOrApi: true,
  })['Cache-Control'] === 'no-store'
);
const filled = applyInvitationHeaders(new Headers(), publicHeaders(MEDIA_ENV));
assert('applyInvitationHeaders menimpa nilai', filled.get('X-Robots-Tag') === 'noindex, nofollow');

// Cache URL tamu (review C-3): guest -> no-store, base -> cache publik + purge.
assert('isInvitationGuestPath guest 2 segmen = true', isInvitationGuestPath('/undangan/budi-santoso/andi-wijaya'));
assert('isInvitationGuestPath guest trailing slash = true', isInvitationGuestPath('/undangan/budi-santoso/andi-wijaya/'));
assert('isInvitationGuestPath base 1 segmen = false', !isInvitationGuestPath('/undangan/budi-santoso'));
assert('isInvitationGuestPath base trailing slash = false', !isInvitationGuestPath('/undangan/budi-santoso/'));
assert('isInvitationGuestPath editor = false', !isInvitationGuestPath('/undangan/edit') && !isInvitationGuestPath('/undangan/edit/abc'));
assert('isInvitationGuestPath api = false', !isInvitationGuestPath('/undangan/api/editor/session'));
assert('isInvitationGuestPath klik = false', !isInvitationGuestPath('/undangan/klik/budi-santoso'));
assert('isInvitationGuestPath non-undangan = false', !isInvitationGuestPath('/blog/x/y'));

const guestH = guestHeaders(MEDIA_ENV);
assert('guestHeaders Cache-Control no-store', guestH['Cache-Control'] === 'no-store');
assert('guestHeaders CSP sama dengan publik (tanpa tracker)', guestH['Content-Security-Policy'] === cspExpected);
assert('guestHeaders tanpa unsafe-inline', !guestH['Content-Security-Policy'].includes('unsafe-inline'));
assert(
  'guestHeaders header keamanan tetap sama',
  guestH['Strict-Transport-Security'] === base['Strict-Transport-Security'] &&
    guestH['X-Content-Type-Options'] === 'nosniff' &&
    guestH['Referrer-Policy'] === 'no-referrer' &&
    guestH['X-Robots-Tag'] === 'noindex, nofollow' &&
    guestH['X-Frame-Options'] === 'DENY'
);
assert(
  'resolveInvitationHeaders guest 200 -> no-store (CSP sama)',
  resolveInvitationHeaders({
    pathname: '/undangan/budi-santoso/andi-wijaya',
    status: 200,
    runtimeEnv: MEDIA_ENV,
  })['Cache-Control'] === 'no-store' &&
    resolveInvitationHeaders({
      pathname: '/undangan/budi-santoso/andi-wijaya',
      status: 200,
      runtimeEnv: MEDIA_ENV,
    })['Content-Security-Policy'] === cspExpected
);
assert(
  'resolveInvitationHeaders base 200 -> cache publik',
  resolveInvitationHeaders({
    pathname: '/undangan/budi-santoso',
    status: 200,
    runtimeEnv: MEDIA_ENV,
  })['Cache-Control'] === INVITATION_PUBLIC_CACHE_CONTROL
);
assert(
  'resolveInvitationHeaders guest 404/410 -> no-store',
  resolveInvitationHeaders({
    pathname: '/undangan/budi-santoso/andi-wijaya',
    status: 404,
    runtimeEnv: MEDIA_ENV,
  })['Cache-Control'] === 'no-store'
);
const guestTurnstile = guestHeaders({ ...MEDIA_ENV, PUBLIC_TURNSTILE_SITE_KEY: 'site-key-123' });
assert(
  'guestHeaders Turnstile aktif tetap mengizinkan challenges.cloudflare.com',
  guestTurnstile['Content-Security-Policy'].includes('https://challenges.cloudflare.com') &&
    !guestTurnstile['Content-Security-Policy'].includes('unsafe-inline')
);

// ---------------------------------------------------------------------------
// 7. Meta OG / canonical tanpa nama tamu
// ---------------------------------------------------------------------------
const dto: PublicInvitationDto = normalizePublicInvitation({
  customer_slug: 'budi-santoso',
  template_id: 'kala-01',
  event_title: 'Pernikahan Budi & Sari',
  celebrated_name: 'Budi & Sari',
  event_date: '2026-12-27',
  event_time: '09.30',
  location_name: 'Surabaya, Jawa Timur',
  maps_url: 'https://maps.app.goo.gl/abc123',
  opening_text: 'Dengan memohon rahmat dan ridho Allah SWT, kami bermaksud mengundang Bapak/Ibu/Saudara/i.',
  greeting_text: 'Terima kasih atas doa dan restu yang diberikan.',
  closing_text: 'Kami yang berbahagia, Budi & Sari',
  photos: [],
  published_at: '2026-12-27T01:00:00.000Z',
  purge_at: '2027-02-25T16:59:59.000Z',
  edit_token_hash: 'HARUS_TIDAK_ADA',
  status: 'published',
});

const meta = buildInvitationMeta({
  origin: 'https://kalababyspa.com',
  dto,
  runtimeEnv: MEDIA_ENV,
});
assert('meta title', meta.title === 'Pernikahan Budi & Sari');
assert('meta canonical absolut tanpa tamu', meta.canonical === 'https://kalababyspa.com/undangan/budi-santoso');
assert('meta og:url == canonical', meta.canonical === buildInvitationCanonicalUrl('https://kalababyspa.com', 'budi-santoso'));
assert('meta og:type website', meta.ogType === 'website');
assert('meta og:image fallback default absolut', meta.ogImage === 'https://kalababyspa.com/images/og-kala-homecare.png');
assert('meta description ≤ 200 char', meta.description.length <= 200, String(meta.description.length));
assert(
  'meta description berisi detail acara',
  meta.description.includes('Minggu, 27 Desember 2026') && meta.description.includes('Surabaya')
);
assert('meta description/semua field tanpa nama tamu', !JSON.stringify(meta).includes('andi-wijaya'));
assert('meta tidak membawa hash/status internal', !JSON.stringify(meta).includes('HARUS_TIDAK_ADA'));

const metaNoTitle = buildInvitationMeta({
  origin: 'https://kalababyspa.com',
  dto: normalizePublicInvitation({ customer_slug: 'budi-santoso' }),
  runtimeEnv: MEDIA_ENV,
});
assert('meta fallback judul', metaNoTitle.title === 'Undangan Digital Kala');
assert('meta description fallback', metaNoTitle.description === 'Undangan Digital Kala.');

const longDesc = buildInvitationDescription(
  normalizePublicInvitation({
    event_title: 'Judul '.repeat(80),
    celebrated_name: 'Nama '.repeat(80),
    location_name: 'Lokasi '.repeat(80),
  })
);
assert('description sangat panjang dipotong ≤ 200', longDesc.length <= 200);

const metaPhoto = buildInvitationMeta({
  origin: 'https://kalababyspa.com',
  dto: normalizePublicInvitation({
    ...dto,
    photos: [{ alt: 'Foto utama', url: '/media/utama.webp', hero_url: '/media/hero.webp' }],
  }),
  runtimeEnv: MEDIA_ENV,
});
assert(
  'meta og:image dari hero media pertama absolut',
  metaPhoto.ogImage === 'https://media.kalababyspa.com/media/hero.webp',
  metaPhoto.ogImage
);
const metaPhotoEvil = buildInvitationMeta({
  origin: 'https://kalababyspa.com',
  dto: normalizePublicInvitation({
    ...dto,
    photos: [{ alt: 'x', url: 'javascript:alert(1)', hero_url: 'javascript:alert(1)' }],
  }),
  runtimeEnv: MEDIA_ENV,
});
assert(
  'meta og:image menolak skema berbahaya → fallback',
  metaPhotoEvil.ogImage === 'https://kalababyspa.com/images/og-kala-homecare.png'
);

// normalizePublicInvitation hanya membawa field yang dikenal
assert('DTO normalisasi membuang field internal', !('edit_token_hash' in dto) && !('status' in dto));
assert('DTO photos maksimal 6', normalizePublicInvitation({ photos: [1, 2, 3, 4, 5] }).photos.length <= 6);
const photos8 = Array.from({ length: 8 }, (_, i) => ({ alt: `F${i + 1}`, url: `/media/${i + 1}.webp` }));
assert('DTO photos memotong ke 6 saat ada 8', normalizePublicInvitation({ photos: photos8 }).photos.length === 6);
const dtoNewFields = normalizePublicInvitation({
  ...dto,
  tagline: 'Dengan penuh syukur',
  quote_text: 'Kutipan indah',
  quote_source: 'Sumber',
  dress_code: 'Serba putih',
});
assert(
  'DTO memuat tagline/quote_text/quote_source/dress_code',
  dtoNewFields.tagline === 'Dengan penuh syukur' &&
    dtoNewFields.quote_text === 'Kutipan indah' &&
    dtoNewFields.quote_source === 'Sumber' &&
    dtoNewFields.dress_code === 'Serba putih'
);

// ---------------------------------------------------------------------------
// 7b. Registry 8 template & fallback aman
// ---------------------------------------------------------------------------
assert('8 template ID Kala', TEMPLATE_IDS.length === 8 && TEMPLATE_IDS.every((id) => isTemplateId(id)));
assert(
  '8 nama template Kala sesuai',
  TEMPLATE_DEFINITIONS.map((t) => t.name).join(',') ===
    'Kala Lembut,Kala Malam,Kala Klasik,Kala Editorial,Kala Botanikal,Kala Atelier,Kala Romantis,Kala Sinematik'
);
assert('template asing ditolak isTemplateId', !isTemplateId('kala-99') && !isTemplateId('groove-public') && !isTemplateId(''));
assert('normalizeTemplateId fallback kala-01', normalizeTemplateId('kala-99') === 'kala-01' && normalizeTemplateId('kala-08') === 'kala-08');
assert('DTO template_id asing fallback kala-01', normalizePublicInvitation({ template_id: 'asing' }).template_id === 'kala-01');
assert('DTO template_id valid dipertahankan', normalizePublicInvitation({ template_id: 'kala-06' }).template_id === 'kala-06');
assert('buildInitials monogram 2 huruf aman', buildInitials('Budi & Sari') === 'BS' && buildInitials('<script>x</script>') === 'SS' && !/[<>]/.test(buildInitials('<img src=x>')) && buildInitials('') === '');

// ---------------------------------------------------------------------------
// 8. View model & sapaan tamu (ter-escape aman)
// ---------------------------------------------------------------------------
const viewNoGuest = buildInvitationViewModel({
  dto,
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
  guestDisplay: '',
});
assert('sapaan umum tanpa segmen tamu', viewNoGuest.greetingLine === GENERAL_GREETING);
assert('view title', viewNoGuest.title === 'Pernikahan Budi & Sari');
assert('view tanggal terformat', viewNoGuest.dateText === 'Minggu, 27 Desember 2026');
assert('view waktu WIB', viewNoGuest.timeText === '09.30 WIB');
assert('view maps valid', viewNoGuest.mapsUrl === 'https://maps.app.goo.gl/abc123');
assert('view hero fallback bila tanpa foto', viewNoGuest.heroPhoto === null && viewNoGuest.fallbackPhoto.src.endsWith('/images/og-kala-homecare.png'));
assert('view CTA fallback', viewNoGuest.ctaUrl === DEFAULT_CTA_URL);

const viewBadMaps = buildInvitationViewModel({
  dto: { ...dto, maps_url: 'javascript:alert(1)' },
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
});
assert('view maps tidak aman dikosongkan (tombol tidak dirender)', viewBadMaps.mapsUrl === '');

const viewGuest = buildInvitationViewModel({
  dto,
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
  guestDisplay: 'Andi Wijaya',
});
assert('sapaan personal', viewGuest.greetingLine === 'Kepada Yth. Andi Wijaya');
const viewXssGuest = buildInvitationViewModel({
  dto,
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
  guestDisplay: `<script>alert("x")</script>`,
});
assert(
  'sapaan tamu XSS dinetralkan oleh view builder (tanpa < > " \')',
  viewXssGuest.greetingLine === 'Kepada Yth. Script Alert X Script',
  viewXssGuest.greetingLine
);
assert('sapaan tamu XSS tanpa karakter tag', !/[<>"']/.test(viewXssGuest.greetingLine));

const viewPhotos = buildInvitationViewModel({
  dto: normalizePublicInvitation({
    ...dto,
    photos: [
      { alt: '<b>foto1</b>', url: '/media/1.webp', hero_url: '/media/hero1.webp' },
      { alt: '', url: '/media/2.webp' },
      { alt: 'foto3', url: 'javascript:alert(1)' },
      { alt: 'foto4', url: '/media/4.webp' },
      { alt: 'foto5', url: '/media/5.webp' },
      { alt: 'foto6', url: '/media/6.webp' },
      { alt: 'foto7', url: '/media/7.webp' },
    ],
  }),
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
});
// Dari 7 foto: normalisasi DTO memotong ke 6 pertama, lalu view membuang foto berbahaya → 5 valid.
assert('view photo valid membuang yang berbahaya & dibatasi ≤6', viewPhotos.photos.length === 5);
assert(
  'view photo hero absolut',
  viewPhotos.heroPhoto?.src === 'https://media.kalababyspa.com/media/hero1.webp'
);
assert('view photo alt kosong diberi fallback', viewPhotos.photos[1].alt === 'Foto 2');
assert('view peringkat title/teks dipertahankan plain (escape oleh Astro)', viewPhotos.title === dto.event_title);

const viewTemplate = buildInvitationViewModel({
  dto: normalizePublicInvitation({
    ...dto,
    template_id: 'kala-99',
    tagline: '  Tagline  ',
    quote_text: '  Kutipan  ',
    quote_source: '  Sumber  ',
    dress_code: '  Putih  ',
  }),
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
});
assert('view template asing fallback kala-01', viewTemplate.templateId === 'kala-01');
assert(
  'view memuat tagline/quote/dressCode ter-trim',
  viewTemplate.tagline === 'Tagline' &&
    viewTemplate.quoteText === 'Kutipan' &&
    viewTemplate.quoteSource === 'Sumber' &&
    viewTemplate.dressCode === 'Putih'
);
const viewKalaMalam = buildInvitationViewModel({
  dto: normalizePublicInvitation({ ...dto, template_id: 'kala-02' }),
  origin: 'https://kalababyspa.com',
  runtimeEnv: MEDIA_ENV,
});
assert('view template valid diteruskan (kala-02)', viewKalaMalam.templateId === 'kala-02');

console.log(`\nHasil: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
