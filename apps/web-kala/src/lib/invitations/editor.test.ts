/**
 * Unit test Fase 3 — editor pelanggan, klien API, proxy, kompres gambar & kepatuhan statis.
 * Jalankan: npm run test:invitations:web (menjalankan helpers.test.ts + editor.test.ts)
 * Tanpa DB/CMS; pemanggilan fetch selalu di-mock.
 */
import fs from 'node:fs'
import path from 'node:path';
import {
  buildBaseInvitationLink,
  buildEditorPatchBody,
  buildGuestLink,
  EDITOR_IMAGE_LIMITS,
  EDITOR_LIMITS,
  EDITOR_TEMPLATE_OPTIONS,
  extractTokenFromHash,
  formatDateTimeWib,
  formValuesFromSession,
  isPlausibleEditorToken,
  isValidDateOnly,
  isValidEventTime,
  mapEditorHttpError,
  normalizeEditorSession,
  resolveEditorPhotoUrl,
  validateEditorForm,
  type EditorFormValues,
  type EditorSession,
} from './editor-common';
import {
  editorApiRequest,
  editorDeleteMedia,
  editorGetSession,
  editorPatchPhotos,
  editorPatchSession,
  editorPublish,
  editorUploadMedia,
  isAllowedEditorApiPath,
} from './editor-client';
import {
  EDITOR_PROXY_MAX_BODY_BYTES,
  EditorProxyHttpError,
  buildEditorForwardHeaders,
  checkEditorProxyOrigin,
  handleEditorProxy,
  normalizeEditorProxyPath,
  readRequestBodyWithLimit,
  resolveEditorProxyRoute,
} from './editor-proxy';
import {
  bytesToBase64,
  blobToBase64,
  computeTargetDimensions,
  compressImageFile,
  ImageCompressError,
  normalizeImageMimeType,
  validateRawImageFile,
} from '../../scripts/undangan-image';
import {
  editorHeaders,
  previewHeaders,
  resolveInvitationHeaders,
} from './headers';
import { isInvitationEditorOrApiPath, isInvitationPreviewPath } from './routing';
import {
  DEFAULT_PREVIEW_PAYLOAD,
  PREVIEW_FRAME_PATH,
  PREVIEW_MESSAGE_TYPE,
  buildPreviewPayload,
  buildPreviewViewModel,
  derivePreviewDisplay,
  parsePreviewPayload,
  sanitizePreviewUrl,
  type PreviewPayload,
} from './preview';

let passed = 0;
let failed = 0;
const failureDetails: string[] = [];

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`LULUS: ${description}`);
    passed += 1;
  } else {
    failureDetails.push(`${description}${detail ? ` - ${detail}` : ''}`);
    console.error(`GAGAL: ${description}${detail ? ` - ${detail}` : ''}`);
    failed += 1;
  }
}

const VALID_TOKEN = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0UvW';
const TOKEN_43 = VALID_TOKEN.slice(0, 43);

// ---------------------------------------------------------------------------
// 1. Token fragmen
// ---------------------------------------------------------------------------
assert('token contoh 43 karakter valid', TOKEN_43.length === 43 && isPlausibleEditorToken(TOKEN_43));
assert('extractTokenFromHash membaca #<token>', extractTokenFromHash(`#${TOKEN_43}`) === TOKEN_43);
assert('extractTokenFromHash menerima tanpa #', extractTokenFromHash(TOKEN_43) === TOKEN_43);
assert('extractTokenFromHash menolak kosong', extractTokenFromHash('') === '' && extractTokenFromHash('#') === '');
assert('extractTokenFromHash menolak token pendek/panjang', extractTokenFromHash(`#${'a'.repeat(42)}`) === '' && extractTokenFromHash(`#${'a'.repeat(44)}`) === '');
assert('extractTokenFromHash menolak karakter tidak valid', extractTokenFromHash(`#${'a'.repeat(42)}+`) === '' && extractTokenFromHash(`#${'a'.repeat(42)} `) === '');
assert('extractTokenFromHash menolak segmen/query tambahan', extractTokenFromHash(`#${TOKEN_43}/x`) === '' && extractTokenFromHash(`#${TOKEN_43}?x=1`) === '' && extractTokenFromHash(`#${TOKEN_43}&x`) === '');
assert('extractTokenFromHash menolak non-string', extractTokenFromHash(undefined) === '' && extractTokenFromHash(12345) === '');
assert('isPlausibleEditorToken menolak non-base64url', isPlausibleEditorToken('a'.repeat(42) + '!') === false && isPlausibleEditorToken('') === false);

// ---------------------------------------------------------------------------
// 2. Validasi form & aturan tanggal
// ---------------------------------------------------------------------------
const TODAY = '2026-12-27';
const baseValues: EditorFormValues = {
  template_id: 'kala-01',
  event_title: 'Selamat Ulang Tahun Aisyah',
  celebrated_name: 'Aisyah Putri',
  event_date: TODAY,
  event_time: '09.30',
  location_name: 'Rumah Keluarga Surabaya',
  maps_url: 'https://maps.app.goo.gl/abc123',
  opening_text: 'Dengan penuh syukur',
  greeting_text: 'Semoga tumbuh sehat',
  closing_text: 'Salam hangat',
  tagline: 'Dengan penuh syukur',
  quote_text: 'Kutipan pembuka',
  quote_source: 'Sumber kutipan',
  dress_code: 'Warna netral',
};

{
  const draftSession = { status: 'draft' as const, event_date: null, today: TODAY };
  const okPublish = validateEditorForm(baseValues, { mode: 'publish', session: draftSession });
  assert('form lengkap tanggal hari ini valid untuk publish', okPublish.valid === true, JSON.stringify(okPublish.errors));

  const yesterday = validateEditorForm(
    { ...baseValues, event_date: '2026-12-26' },
    { mode: 'publish', session: draftSession }
  );
  assert('publish tanggal kemarin ditolak', yesterday.valid === false && String(yesterday.fieldErrors.event_date).includes('sudah lewat'));

  const draftNoDate = validateEditorForm(
    { ...baseValues, event_date: '' },
    { mode: 'save', session: draftSession }
  );
  assert('draft boleh tanpa tanggal (simpan)', draftNoDate.valid === true);
  const draftPastSave = validateEditorForm(
    { ...baseValues, event_date: '2026-12-26' },
    { mode: 'save', session: draftSession }
  );
  assert(
    'draft simpan dengan tanggal lampau ditolak (H-4)',
    draftPastSave.valid === false && String(draftPastSave.fieldErrors.event_date).includes('sudah lewat')
  );
  const draftTodaySave = validateEditorForm(
    { ...baseValues, event_date: TODAY },
    { mode: 'save', session: draftSession }
  );
  assert('draft simpan tanggal hari ini WIB diterima', draftTodaySave.valid === true);
  const draftFutureSave = validateEditorForm(
    { ...baseValues, event_date: '2027-01-05' },
    { mode: 'save', session: draftSession }
  );
  assert('draft simpan tanggal masa depan diterima', draftFutureSave.valid === true);
  const publishNoDate = validateEditorForm(
    { ...baseValues, event_date: '' },
    { mode: 'publish', session: draftSession }
  );
  assert('publish wajib tanggal', publishNoDate.valid === false && Boolean(publishNoDate.fieldErrors.event_date));

  const invalidDate = validateEditorForm(
    { ...baseValues, event_date: '2026-02-30' },
    { mode: 'save', session: draftSession }
  );
  assert('tanggal tidak valid ditolak', invalidDate.valid === false && Boolean(invalidDate.fieldErrors.event_date));

  const publishMissing = validateEditorForm(
    { ...baseValues, event_title: '', celebrated_name: '', location_name: '', maps_url: '' },
    { mode: 'publish', session: draftSession }
  );
  assert('publish menolak field wajib kosong', publishMissing.valid === false && publishMissing.errors.length >= 4);

  const longTitle = validateEditorForm(
    { ...baseValues, event_title: 'a'.repeat(121) },
    { mode: 'save', session: draftSession }
  );
  assert('judul > 120 karakter ditolak', longTitle.valid === false && Boolean(longTitle.fieldErrors.event_title));

  const badMaps = validateEditorForm(
    { ...baseValues, maps_url: 'https://evil.example/maps' },
    { mode: 'save', session: draftSession }
  );
  assert('maps_url host tidak diizinkan ditolak', badMaps.valid === false && Boolean(badMaps.fieldErrors.maps_url));

  const badTime = validateEditorForm(
    { ...baseValues, event_time: '25:00' },
    { mode: 'save', session: draftSession }
  );
  assert('jam acara tidak valid ditolak', badTime.valid === false && Boolean(badTime.fieldErrors.event_time));
}

{
  const publishedFuture = { status: 'published' as const, event_date: '2026-12-30', today: TODAY };
  const futureChange = validateEditorForm(
    { ...baseValues, event_date: '2027-01-05' },
    { mode: 'save', session: publishedFuture }
  );
  assert('published ubah tanggal ke depan diizinkan', futureChange.valid === true);

  const publishedPastChange = validateEditorForm(
    { ...baseValues, event_date: '2026-12-26' },
    { mode: 'save', session: publishedFuture }
  );
  assert('published ubah tanggal ke lampau ditolak', publishedPastChange.valid === false && Boolean(publishedPastChange.fieldErrors.event_date));

  const eventAlreadyPast = { status: 'published' as const, event_date: '2026-12-20', today: TODAY };
  const adminNeeded = validateEditorForm(
    { ...baseValues, event_date: '2027-01-05' },
    { mode: 'save', session: eventAlreadyPast }
  );
  assert('acara sudah lewat -> pesan hubungi admin', adminNeeded.valid === false && String(adminNeeded.fieldErrors.event_date).includes('Hubungi admin'));

  const pastUnchanged = validateEditorForm(
    { ...baseValues, event_date: '2026-12-20' },
    { mode: 'save', session: eventAlreadyPast }
  );
  assert('acara sudah lewat tapi tanggal tidak diubah -> boleh simpan', pastUnchanged.valid === true);
}

{
  const patchBody = buildEditorPatchBody({ ...baseValues, event_title: '  Judul  ' });
  assert(
    'buildEditorPatchBody hanya memuat field editor (snake_case)',
    Object.keys(patchBody).sort().join(',') ===
      [
        'celebrated_name',
        'closing_text',
        'dress_code',
        'event_date',
        'event_time',
        'event_title',
        'greeting_text',
        'location_name',
        'maps_url',
        'opening_text',
        'quote_source',
        'quote_text',
        'tagline',
        'template_id',
      ]
        .sort()
        .join(',')
  );
  assert('patch body trim teks', patchBody.event_title === 'Judul' && patchBody.tagline === 'Dengan penuh syukur');
  assert('patch body tidak memuat slug/status', !('customer_slug' in patchBody) && !('status' in patchBody));
}

// Template: 8 pilihan, validasi & switch via PATCH
{
  assert('EDITOR_TEMPLATE_OPTIONS 8 template', EDITOR_LIMITS.maxPhotos === 6 && EDITOR_TEMPLATE_OPTIONS.length === 8);
  assert('opsi template memuat nama Kala', EDITOR_TEMPLATE_OPTIONS[0].label === 'Kala Lembut' && EDITOR_TEMPLATE_OPTIONS[7].label === 'Kala Sinematik');
  const badTemplate = validateEditorForm({ ...baseValues, template_id: 'kala-99' }, { mode: 'save', session: { status: 'draft', event_date: null, today: TODAY } });
  assert('validasi menolak template asing', badTemplate.valid === false && Boolean(badTemplate.fieldErrors.template_id));
  assert('buildEditorPatchBody fallback template asing ke kala-01', buildEditorPatchBody({ ...baseValues, template_id: 'kala-99' }).template_id === 'kala-01');
  assert('buildEditorPatchBody meneruskan template valid', buildEditorPatchBody({ ...baseValues, template_id: 'kala-08' }).template_id === 'kala-08');
  const longTagline = validateEditorForm({ ...baseValues, tagline: 'a'.repeat(101) }, { mode: 'save', session: { status: 'draft', event_date: null, today: TODAY } });
  const longQuote = validateEditorForm({ ...baseValues, quote_text: 'a'.repeat(301) }, { mode: 'save', session: { status: 'draft', event_date: null, today: TODAY } });
  const longSource = validateEditorForm({ ...baseValues, quote_source: 'a'.repeat(81) }, { mode: 'save', session: { status: 'draft', event_date: null, today: TODAY } });
  const longDress = validateEditorForm({ ...baseValues, dress_code: 'a'.repeat(121) }, { mode: 'save', session: { status: 'draft', event_date: null, today: TODAY } });
  assert('validasi maxlength field baru (100/300/80/120)', longTagline.valid === false && longQuote.valid === false && longSource.valid === false && longDress.valid === false);
}

assert('isValidDateOnly valid/invalid', isValidDateOnly('2026-12-27') && !isValidDateOnly('2026-02-30'));
assert('isValidEventTime 09.30/09:30/25:00', isValidEventTime('09.30') && isValidEventTime('09:30') && !isValidEventTime('25:00'));

// ---------------------------------------------------------------------------
// 3. Link tamu & link dasar
// ---------------------------------------------------------------------------
assert(
  'buildGuestLink slugify nama tamu',
  buildGuestLink('https://kala.test', 'bunda-ani', 'Budi Santoso & Keluarga') ===
    'https://kala.test/undangan/bunda-ani/budi-santoso-keluarga'
);
assert('buildGuestLink nama kosong -> kosong', buildGuestLink('https://kala.test', 'bunda-ani', '   ') === '');
assert(
  'buildGuestLink menetralkan XSS jadi slug aman',
  buildGuestLink('https://kala.test', 'bunda-ani', '"><img src=x onerror=alert(1)>') ===
    'https://kala.test/undangan/bunda-ani/img-src-x-onerror-alert-1'
);
assert(
  'buildBaseInvitationLink tanpa segmen tamu',
  buildBaseInvitationLink('https://kala.test', 'bunda-ani') === 'https://kala.test/undangan/bunda-ani'
);
assert('resolveEditorPhotoUrl absolut & relatif media', resolveEditorPhotoUrl('/media/a.webp', 'https://media.kala.test') === 'https://media.kala.test/media/a.webp' && resolveEditorPhotoUrl('https://media.kala.test/media/a.webp', '') === 'https://media.kala.test/media/a.webp' && resolveEditorPhotoUrl('javascript:alert(1)', 'https://media.kala.test') === '');

// ---------------------------------------------------------------------------
// 4. Normalisasi DTO sesi
// ---------------------------------------------------------------------------
{
  const normalized = normalizeEditorSession({
    customer_name: 'Bunda Ani',
    customer_slug: 'bunda-ani',
    status: 'published',
    template_id: 'kala-01',
    event_title: 'Ulang Tahun',
    photos: [
      { id: 1, alt: 'A', url: '/media/a.webp', thumbnail_url: '/media/a-t.webp', hero_url: '/media/a-h.webp', width: 10, height: 20 },
      { id: 2, alt: 'B', url: '/media/b.webp' },
      { id: 3, alt: 'C', url: '/media/c.webp' },
      { id: 4, alt: 'D', url: '/media/d.webp' },
      { id: 5, alt: 'E', url: '/media/e.webp' },
      { id: 6, alt: 'F', url: '/media/f.webp' },
      { id: 7, alt: 'G', url: '/media/g.webp' },
      { alt: 'tanpa id' },
    ],
    tagline: 'Tagline',
    quote_text: 'Kutipan',
    quote_source: 'Sumber',
    dress_code: 'Putih',
    purge_at: '2027-02-25T16:59:59.999Z',
    draft_expires_at: null,
    rsvp_count: 2,
    today: TODAY,
    edit_token_hash: 'rahasia-jangan-bocor',
    editTokenHash: 'rahasia',
  });
  assert('normalizeEditorSession memotong photos maks 6', normalized.photos.length === 6);
  assert('normalizeEditorSession membuang foto tanpa id', normalized.photos.every((p) => p.id !== undefined));
  assert('normalizeEditorSession tidak membawa hash/token', !JSON.stringify(normalized).includes('rahasia') && !('edit_token_hash' in normalized));
  assert('normalizeEditorSession status & today', normalized.status === 'published' && normalized.today === TODAY && normalized.rsvp_count === 2);
  const values = formValuesFromSession(normalized);
  assert('formValuesFromSession memetakan field', values.event_title === 'Ulang Tahun' && values.event_date === '');
  assert(
    'normalizeEditorSession memuat field baru',
    normalized.tagline === 'Tagline' &&
      normalized.quote_text === 'Kutipan' &&
      normalized.quote_source === 'Sumber' &&
      normalized.dress_code === 'Putih' &&
      values.tagline === 'Tagline' &&
      values.quote_text === 'Kutipan' &&
      values.quote_source === 'Sumber' &&
      values.dress_code === 'Putih'
  );
  assert('normalizeEditorSession template asing fallback kala-01', normalizeEditorSession({ template_id: 'asing' }).template_id === 'kala-01');
  assert('normalizeEditorSession template valid dipertahankan', normalizeEditorSession({ template_id: 'kala-04' }).template_id === 'kala-04');
  assert('formatDateTimeWib memformat ISO', formatDateTimeWib('2027-02-25T16:59:59.999Z').includes('2027') && formatDateTimeWib('bukan-tanggal') === '');
}

// ---------------------------------------------------------------------------
// 5. Mapping error generik
// ---------------------------------------------------------------------------
assert('map 401 -> Link edit tidak berlaku', mapEditorHttpError(401) === 'Link edit tidak berlaku.');
assert('map 403 -> Akses ditolak', mapEditorHttpError(403) === 'Akses ditolak.');
assert('map 404 -> Data tidak ditemukan', mapEditorHttpError(404) === 'Data tidak ditemukan.');
assert('map 409 memakai pesan server terbatas', mapEditorHttpError(409, 'Maksimal 6 foto per undangan.') === 'Maksimal 6 foto per undangan.');
assert('map 413 -> pesan ukuran 5 MB', mapEditorHttpError(413).includes('5 MB'));
assert('map 429 -> pesan tunggu', mapEditorHttpError(429).includes('Terlalu banyak'));
assert('map 500 -> generik tanpa detail server', mapEditorHttpError(500, 'stack trace internal rahasia') === 'Terjadi kesalahan pada layanan. Silakan coba beberapa saat lagi.');
assert('map 0/network -> generik', mapEditorHttpError(0).includes('kesalahan'));

// ---------------------------------------------------------------------------
// 6. Klien API editor (mock fetch)
// ---------------------------------------------------------------------------
const originalConsole = { log: console.log, warn: console.warn, error: console.error };
const capturedLogs: string[] = [];
console.log = (...args: any[]) => capturedLogs.push(args.map(String).join(' '));
console.warn = (...args: any[]) => capturedLogs.push(args.map(String).join(' '));
console.error = (...args: any[]) => capturedLogs.push(args.map(String).join(' '));

interface CapturedCall { url: string; init: any; rawInit: any }

function stubFetchResponder(responder: (url: string, init: any) => Response, calls: CapturedCall[]): typeof fetch {
  return (async (input: any, init: any) => {
    const url = String(input);
    calls.push({ url, init, rawInit: init });
    return responder(url, init);
  }) as any;
}

async function testClient() {
  const calls: CapturedCall[] = [];
  const sessionPayload = {
    status: 'ok',
    invitation: {
      customer_name: 'Bunda Ani',
      customer_slug: 'bunda-ani',
      status: 'draft',
      template_id: 'kala-01',
      event_title: 'Ulang Tahun',
      celebrated_name: 'Aisyah',
      event_date: null,
      event_time: null,
      location_name: 'Rumah',
      maps_url: 'https://maps.app.goo.gl/abc',
      opening_text: '',
      greeting_text: '',
      closing_text: '',
      photos: [],
      published_at: null,
      purge_at: null,
      draft_expires_at: '2027-01-26T00:00:00.000Z',
      rsvp_count: 0,
      today: TODAY,
    },
  };
  const okFetch = stubFetchResponder(
    () => new Response(JSON.stringify(sessionPayload), { status: 200, headers: { 'content-type': 'application/json' } }),
    calls
  );

  const getRes = await editorGetSession(TOKEN_43, okFetch);
  const call = calls[0];
  assert('klien GET session -> ok + sesi ternormalisasi', getRes.ok === true && getRes.session.customer_slug === 'bunda-ani');
  assert('klien memanggil same-origin /undangan/api/editor/session', call.url === '/undangan/api/editor/session');
  assert('token HANYA di header Authorization', call.init.headers.Authorization === `Bearer ${TOKEN_43}` && !call.url.includes(TOKEN_43));
  assert('klien credentials omit + no-store + no-referrer', call.init.credentials === 'omit' && call.init.cache === 'no-store' && call.init.referrerPolicy === 'no-referrer');
  assert('klien tidak menaruh token di query/body', !String(call.init.body || '').includes(TOKEN_43));

  await editorPatchSession(TOKEN_43, { event_title: 'Judul Baru' }, okFetch);
  const patchCall = calls[1];
  assert('klien PATCH session method + body JSON', patchCall.init.method === 'PATCH' && patchCall.init.headers['Content-Type'] === 'application/json' && JSON.parse(patchCall.init.body).event_title === 'Judul Baru');

  const tplCalls: CapturedCall[] = [];
  const tplPatchRes = await editorPatchSession(
    TOKEN_43,
    { template_id: 'kala-08' },
    stubFetchResponder(
      () => new Response(JSON.stringify(sessionPayload), { status: 200, headers: { 'content-type': 'application/json' } }),
      tplCalls
    )
  );
  assert(
    'klien PATCH session ganti template_id (hanya field itu)',
    tplPatchRes.ok === true &&
      tplCalls[0].init.method === 'PATCH' &&
      tplCalls[0].url === '/undangan/api/editor/session' &&
      JSON.parse(tplCalls[0].init.body).template_id === 'kala-08' &&
      Object.keys(JSON.parse(tplCalls[0].init.body)).length === 1
  );

  await editorPublish(TOKEN_43, okFetch);
  assert('klien POST publish', calls[2].init.method === 'POST' && calls[2].url === '/undangan/api/editor/publish');

  const uploadCalls: CapturedCall[] = [];
  const uploadFetch = stubFetchResponder(
    () =>
      new Response(JSON.stringify({ ...sessionPayload, media: { id: 9, alt: 'Foto', url: '/media/x.webp' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    uploadCalls
  );
  const uploadRes = await editorUploadMedia(
    TOKEN_43,
    { filename: 'foto.webp', content_type: 'image/webp', data_base64: 'AAAA' },
    uploadFetch
  );
  assert('klien upload POST media -> 201 ok + media', uploadRes.ok === true && uploadRes.status === 201 && uploadRes.media?.id === 9);
  assert('klien upload tidak menyertakan token di URL/body', uploadCalls[0].url === '/undangan/api/editor/media' && !uploadCalls[0].init.body.includes(TOKEN_43));

  const deleteCalls: CapturedCall[] = [];
  const deleteFetch = stubFetchResponder(
    () => new Response(JSON.stringify(sessionPayload), { status: 200, headers: { 'content-type': 'application/json' } }),
    deleteCalls
  );
  await editorDeleteMedia(TOKEN_43, 77, deleteFetch);
  assert('klien DELETE media/<id>', deleteCalls[0].url === '/undangan/api/editor/media/77' && deleteCalls[0].init.method === 'DELETE');

  const badDeleteCalls: CapturedCall[] = [];
  const badDelete = await editorDeleteMedia(TOKEN_43, '../admin', stubFetchResponder(() => new Response('{}'), badDeleteCalls));
  assert('klien menolak id media tidak aman tanpa fetch', badDelete.ok === false && badDeleteCalls.length === 0);

  const photosCalls: CapturedCall[] = [];
  await editorPatchPhotos(TOKEN_43, [3, 1, 2], stubFetchResponder(() => new Response(JSON.stringify(sessionPayload), { status: 200 }), photosCalls));
  assert('klien PATCH photos body photo_ids', photosCalls[0].url === '/undangan/api/editor/photos' && JSON.stringify(JSON.parse(photosCalls[0].init.body).photo_ids) === JSON.stringify([3, 1, 2]));

  // Mapping error status dari proxy/CMS
  for (const [status, expectPart] of [
    [401, 'Link edit tidak berlaku.'],
    [403, 'Akses ditolak.'],
    [404, 'Data tidak ditemukan.'],
    [409, 'Maksimal 6 foto'],
    [413, '5 MB'],
    [429, 'Terlalu banyak'],
    [500, 'Terjadi kesalahan'],
  ] as const) {
    const res = await editorGetSession(
      TOKEN_43,
      stubFetchResponder(
        () =>
          new Response(JSON.stringify({ error: status === 409 ? 'Maksimal 6 foto per undangan.' : 'detail internal' }), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
        []
      )
    );
    assert(`klien memetakan status ${status} -> pesan generik`, res.ok === false && res.message.includes(expectPart), res.ok ? 'ok' : res.message);
  }

  // Network error & timeout
  const netRes = await editorGetSession(
    TOKEN_43,
    (async () => {
      throw new Error('network');
    }) as any
  );
  assert('klien network error -> pesan generik', netRes.ok === false && netRes.status === 0 && netRes.message.includes('Tidak dapat terhubung'));

  const timeoutRes = await editorApiRequest({
    token: TOKEN_43,
    path: 'session',
    timeoutMs: 15,
    fetchImpl: ((_input: any, init: any) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      })) as any,
  });
  assert('klien timeout -> pesan terlalu lama', timeoutRes.ok === false && timeoutRes.status === 0 && timeoutRes.message.includes('terlalu lama'));

  // Path whitelist
  const deniedCalls: CapturedCall[] = [];
  const denied = await editorApiRequest({ token: TOKEN_43, path: 'admin/delete', fetchImpl: stubFetchResponder(() => new Response('{}'), deniedCalls) });
  assert('klien menolak path di luar whitelist tanpa fetch', denied.ok === false && denied.status === 404 && deniedCalls.length === 0);
  assert('isAllowedEditorApiPath whitelist', isAllowedEditorApiPath('session') && isAllowedEditorApiPath('media/123') && !isAllowedEditorApiPath('admin/delete') && !isAllowedEditorApiPath('media/../x'));

  assert('klien tanpa token tidak memanggil fetch', (await editorGetSession('', okFetch)).ok === false);

  // Token tidak pernah dilog atau masuk storage (statis)
  const clientSource = readRepo('apps/web-kala/src/lib/invitations/editor-client.ts');
  assert('editor-client tidak console.log token', !clientSource.includes('console.'));
  assert('editor-client tanpa localStorage/sessionStorage/cookie', !clientSource.includes('localStorage') && !clientSource.includes('sessionStorage') && !clientSource.includes('document.cookie'));
}

function readRepo(rel: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
}

const staticFilesBeforeLogRestore = [
  'apps/web-kala/src/pages/undangan/edit.astro',
  'apps/web-kala/src/layouts/EditorLayout.astro',
  'apps/web-kala/src/scripts/undangan-editor.ts',
  'apps/web-kala/src/scripts/undangan-image.ts',
  'apps/web-kala/src/lib/invitations/editor-client.ts',
  'apps/web-kala/src/lib/invitations/editor-proxy.ts',
];
for (const file of staticFilesBeforeLogRestore) {
  const src = readRepo(file);
  assert(`${path.basename(file)} tanpa innerHTML/set:html`, !src.includes('innerHTML') && !src.includes('set:html') && !src.includes('insertAdjacentHTML') && !src.includes('document.write'));
  assert(`${path.basename(file)} tanpa tracker/Google Fonts/BaseLayout di HTML`, !src.includes('googletagmanager') && !src.includes('google-analytics') && !src.includes('clarity.ms') && !src.includes('tracker.js') && !src.includes('fonts.googleapis'));
  assert(`${path.basename(file)} tidak mencatat token ke storage/cookie`, !src.includes('localStorage') && !src.includes('sessionStorage') && !src.includes('document.cookie'));
}
{
  const editSrc = readRepo('apps/web-kala/src/pages/undangan/edit.astro');
  const layoutSrc = readRepo('apps/web-kala/src/layouts/EditorLayout.astro');
  const scriptSrc = readRepo('apps/web-kala/src/scripts/undangan-editor.ts');
  const clientSrc = readRepo('apps/web-kala/src/lib/invitations/editor-client.ts');
  const proxySrc = readRepo('apps/web-kala/src/lib/invitations/editor-proxy.ts');
  assert('edit.astro prerender = false', editSrc.includes('export const prerender = false'));
  assert('edit.astro memuat script editor terbundel (bukan is:inline)', editSrc.includes("import '../../scripts/undangan-editor'") && !editSrc.includes('is:inline'));
  assert('edit.astro tidak memakai BaseLayout', !editSrc.includes('BaseLayout'));
  assert('edit.astro/Layout tanpa inline style/onclick', !/style=/.test(editSrc) && !/onclick=/.test(editSrc) && !/style=/.test(layoutSrc) && !/onclick=/.test(layoutSrc));
  assert('EditorLayout meta noindex/no-referrer + editor.css', layoutSrc.includes('noindex, nofollow') && layoutSrc.includes('no-referrer') && layoutSrc.includes('../styles/editor.css'));
  assert('EditorLayout tanpa script/tracker/BaseLayout', !layoutSrc.includes('<script') && !layoutSrc.includes('BaseLayout'));
  assert('undangan-editor membaca location.hash & tanpa console', scriptSrc.includes('window.location.hash') && !scriptSrc.includes('console.'));
  assert('undangan-editor tidak memakai set:html/innerHTML/inline handler', !scriptSrc.includes('setAttribute(\'onclick\'') && !scriptSrc.includes('setAttribute("onclick"'));
  assert('editor-client hanya header Bearer + credentials omit', clientSrc.includes("Authorization: `Bearer ${token}`") && clientSrc.includes("credentials: 'omit'"));
  assert('proxy memakai X-Kala-Proxy-Key + no-store + no-referrer', proxySrc.includes("'X-Kala-Proxy-Key'") && proxySrc.includes("'Cache-Control': 'no-store'") && proxySrc.includes("'Referrer-Policy': 'no-referrer'"));

  // Pemilih template 8 kartu + field baru + batas foto 6 di halaman editor
  assert('edit.astro memakai radio card 8 template (bukan select satu opsi)', editSrc.includes('type="radio"') && editSrc.includes('name="template_id"') && editSrc.includes('TEMPLATE_DEFINITIONS') && !editSrc.includes('<select'));
  const templatesSrc = readRepo('apps/web-kala/src/lib/invitations/templates.ts');
  const templateNames = ['Kala Lembut', 'Kala Malam', 'Kala Klasik', 'Kala Editorial', 'Kala Botanikal', 'Kala Atelier', 'Kala Romantis', 'Kala Sinematik'];
  assert('registry template memuat 8 nama Kala', templateNames.every((name) => templatesSrc.includes(name)));
  assert('edit.astro memuat field baru (tagline/quote_text/quote_source/dress_code) + maxlength', editSrc.includes('name="tagline"') && editSrc.includes('maxlength="100"') && editSrc.includes('name="quote_text"') && editSrc.includes('maxlength="300"') && editSrc.includes('name="quote_source"') && editSrc.includes('maxlength="80"') && editSrc.includes('name="dress_code"') && editSrc.includes('maxlength="120"') && editSrc.includes('data-error-for="tagline"') && editSrc.includes('data-error-for="quote_text"'));
  assert('edit.astro label foto maksimal 6', editSrc.includes('Maksimal 6 foto') && !editSrc.includes('Maksimal 3 foto'));
  assert('undangan-editor: ganti template otomatis PATCH session tanpa reload form', scriptSrc.includes('handleTemplateChange') && scriptSrc.includes("editorPatchSession(state.token, { template_id: next })") && scriptSrc.includes('syncForm: false') && scriptSrc.includes("'template_id'"));
  assert('undangan-editor: status simpan template + error', (readRepo('apps/web-kala/src/pages/undangan/edit.astro').includes('template-save-status')) && scriptSrc.includes('Template tersimpan.') && scriptSrc.includes('Template undangan tidak dikenal.'));
}

// ---------------------------------------------------------------------------
// 7. Proxy Worker (unit)
// ---------------------------------------------------------------------------
{
  assert('route GET session diizinkan', JSON.stringify(resolveEditorProxyRoute('GET', ['session'])) === JSON.stringify({ ok: true, cmsPath: 'session' }));
  assert('route PATCH session diizinkan', resolveEditorProxyRoute('PATCH', ['session']).ok === true);
  assert('route POST publish diizinkan', JSON.stringify(resolveEditorProxyRoute('POST', ['publish'])) === JSON.stringify({ ok: true, cmsPath: 'publish' }));
  assert('route POST media diizinkan', resolveEditorProxyRoute('POST', ['media']).ok === true);
  assert('route PATCH photos diizinkan', resolveEditorProxyRoute('PATCH', ['photos']).ok === true);
  assert('route DELETE media/:id diizinkan', JSON.stringify(resolveEditorProxyRoute('DELETE', ['media', '123'])) === JSON.stringify({ ok: true, cmsPath: 'media/123' }));
  for (const [method, segs] of [
    ['POST', ['session']],
    ['DELETE', ['session']],
    ['GET', ['publish']],
    ['GET', ['media']],
    ['POST', ['photos']],
    ['DELETE', ['media']],
    ['PUT', ['media', '1']],
  ] as const) {
    const route = resolveEditorProxyRoute(method, [...segs]);
    assert(`route ${method} /${segs.join('/')} ditolak 405`, route.ok === false && route.status === 405);
  }
  for (const segs of [['admin'], ['media', '1', 'extra'], ['media', '../x'], []] as const) {
    const route = resolveEditorProxyRoute('POST', segs.length ? [...segs] : null);
    assert(`route tidak dikenal ${segs.join('/') || '(kosong)'} -> 404`, route.ok === false && route.status === 404);
  }

  assert('normalize path string', JSON.stringify(normalizeEditorProxyPath('media/123')) === JSON.stringify(['media', '123']));
  assert('normalize path array', JSON.stringify(normalizeEditorProxyPath(['media', '123'])) === JSON.stringify(['media', '123']));
  assert('normalize path dari pathname', JSON.stringify(normalizeEditorProxyPath(undefined, '/undangan/api/editor/publish')) === JSON.stringify(['publish']));
  assert('normalize menolak traversal/%/backslash/segmen kosong', normalizeEditorProxyPath('media/../x') === null && normalizeEditorProxyPath('media%2Fx') === null && normalizeEditorProxyPath('media\\x') === null && normalizeEditorProxyPath('media//x') === null && normalizeEditorProxyPath('') === null);
  assert('normalize menolak prefix pathname asing', normalizeEditorProxyPath(undefined, '/undangan/edit') === null);

  const sameOriginHeaders = new Headers({ origin: 'https://kala.test', 'sec-fetch-site': 'same-origin' });
  assert('Origin sama + sec-fetch same-origin diizinkan', checkEditorProxyOrigin('https://kala.test', sameOriginHeaders).ok === true);
  assert('tanpa Origin diizinkan (non-browser)', checkEditorProxyOrigin('https://kala.test', new Headers()).ok === true);
  const evilOrigin = checkEditorProxyOrigin('https://kala.test', new Headers({ origin: 'https://evil.test' }));
  assert('Origin cross-origin ditolak 403', evilOrigin.ok === false && evilOrigin.status === 403);
  const malformedOrigin = checkEditorProxyOrigin('https://kala.test', new Headers({ origin: 'null' }));
  assert('Origin "null"/rusak ditolak 403', malformedOrigin.ok === false && malformedOrigin.status === 403);
  const crossSite = checkEditorProxyOrigin('https://kala.test', new Headers({ 'sec-fetch-site': 'cross-site' }));
  assert('Sec-Fetch-Site cross-site ditolak 403', crossSite.ok === false && crossSite.status === 403);
  const sameSite = checkEditorProxyOrigin('https://kala.test', new Headers({ 'sec-fetch-site': 'same-site' }));
  assert('Sec-Fetch-Site same-site ditolak 403', sameSite.ok === false && sameSite.status === 403);
  const noneSite = checkEditorProxyOrigin('https://kala.test', new Headers({ 'sec-fetch-site': 'none' }));
  assert('Sec-Fetch-Site none ditolak 403', noneSite.ok === false && noneSite.status === 403);

  // Header forwarding: proxy key ditimpa, cookie hilang, Authorization dipertahankan
  const forwarded = buildEditorForwardHeaders(
    new Headers({
      authorization: `Bearer ${TOKEN_43}`,
      cookie: 'payload-token=admin-secret',
      'x-kala-proxy-key': 'evil-client-key',
      'x-forwarded-for': '1.2.3.4',
    }),
    'srv-secret-key',
    true
  );
  assert('X-Kala-Proxy-Key ditimpa dari env Worker', forwarded['X-Kala-Proxy-Key'] === 'srv-secret-key');
  assert('header klien proxy key/cookie tidak diteruskan', !Object.values(forwarded).includes('evil-client-key') && !('Cookie' in forwarded) && !('cookie' in forwarded));
  assert('Authorization token diteruskan', forwarded.Authorization === `Bearer ${TOKEN_43}`);
  assert('Content-Type JSON saat body ada', forwarded['Content-Type'] === 'application/json');
  const noAuthForward = buildEditorForwardHeaders(new Headers({ authorization: 'Basic admin:pass' }), 'k', false);
  assert('Authorization non-Bearer tidak diteruskan', !('Authorization' in noAuthForward));

  // Batas body
  const small = await readRequestBodyWithLimit(new Request('https://kala.test/x', { method: 'POST', body: '1234' }), 8);
  assert('baca body kecil berhasil', new TextDecoder().decode(small) === '1234');
  let oversizeErr: any = null;
  try {
    await readRequestBodyWithLimit(new Request('https://kala.test/x', { method: 'POST', body: '12345678' }), 4);
  } catch (err) {
    oversizeErr = err;
  }
  assert('body melebihi batas aktual -> 413', oversizeErr instanceof EditorProxyHttpError && oversizeErr.status === 413);
  let clErr: any = null;
  try {
    await readRequestBodyWithLimit(
      new Request('https://kala.test/x', { method: 'POST', headers: { 'content-length': '999999999' }, body: '1' }),
      100
    );
  } catch (err) {
    clErr = err;
  }
  assert('Content-Length melebihi batas -> 413', clErr instanceof EditorProxyHttpError && clErr.status === 413);
}

async function testProxyRequests() {
  const env = { INVITATION_INTERNAL_SECRET: 'srv-secret-key', PAYLOAD_URL: 'https://admin.kala.test' };

  // Sukses: PATCH session
  {
    const calls: Array<{ url: string; init: any }> = [];
    const request = new Request('https://kala.test/undangan/api/editor/session', {
      method: 'PATCH',
      headers: {
        origin: 'https://kala.test',
        'sec-fetch-site': 'same-origin',
        authorization: `Bearer ${TOKEN_43}`,
        'x-kala-proxy-key': 'evil-client-key',
        cookie: 'payload-token=admin',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ event_title: 'Judul' }),
    });
    const res = await handleEditorProxy({
      request,
      url: new URL(request.url),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async (url: any, init: any) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ status: 'ok', invitation: { customer_slug: 'bunda-ani' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as any,
    });
    const body = await res.json();
    const call = calls[0];
    assert('proxy meneruskan ke CMS internal URL benar', call.url === 'https://admin.kala.test/api/invitations/editor/session');
    assert('proxy meneruskan method & body', call.init.method === 'PATCH' && new TextDecoder().decode(call.init.body) === JSON.stringify({ event_title: 'Judul' }));
    assert('proxy menimpa X-Kala-Proxy-Key dengan secret env', call.init.headers['X-Kala-Proxy-Key'] === 'srv-secret-key' && !JSON.stringify(call.init.headers).includes('evil-client-key'));
    assert('proxy menghapus cookie & header IP', !('Cookie' in call.init.headers) && !('cookie' in call.init.headers) && !('x-forwarded-for' in call.init.headers));
    assert('proxy meneruskan Authorization Bearer', call.init.headers.Authorization === `Bearer ${TOKEN_43}`);
    assert('URL request ke CMS tidak memuat token', !call.url.includes(TOKEN_43));
    assert('respons sukses mempertahankan JSON & status', res.status === 200 && body.status === 'ok');
    assert('respons proxy selalu no-store/no-referrer/noindex', res.headers.get('cache-control') === 'no-store' && res.headers.get('referrer-policy') === 'no-referrer' && res.headers.get('x-robots-tag') === 'noindex, nofollow');
  }

  // Origin salah -> 403 tanpa fetch
  {
    let called = 0;
    const request = new Request('https://kala.test/undangan/api/editor/session', {
      method: 'GET',
      headers: { origin: 'https://evil.test', authorization: `Bearer ${TOKEN_43}` },
    });
    const res = await handleEditorProxy({
      request,
      url: new URL(request.url),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () => {
        called += 1;
        return new Response('{}', { status: 200 });
      }) as any,
    });
    const body = await res.json();
    assert('proxy Origin salah -> 403 tanpa memanggil CMS', res.status === 403 && called === 0 && body.error === 'Akses ditolak.');
    assert('respons error proxy tetap no-store', res.headers.get('cache-control') === 'no-store');
  }

  // Sec-Fetch-Site cross-site -> 403
  {
    let called = 0;
    const request = new Request('https://kala.test/undangan/api/editor/session', {
      method: 'GET',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    const res = await handleEditorProxy({
      request,
      url: new URL(request.url),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () => {
        called += 1;
        return new Response('{}', { status: 200 });
      }) as any,
    });
    assert('proxy Sec-Fetch-Site cross-site -> 403 tanpa fetch', res.status === 403 && called === 0);
  }

  // Path/method tidak diizinkan
  {
    let called = 0;
    const r404 = await handleEditorProxy({
      request: new Request('https://kala.test/undangan/api/editor/admin/delete', { method: 'POST' }),
      url: new URL('https://kala.test/undangan/api/editor/admin/delete'),
      pathParam: 'admin/delete',
      runtimeEnv: env,
      fetchImpl: (async () => {
        called += 1;
        return new Response('{}');
      }) as any,
    });
    const r405 = await handleEditorProxy({
      request: new Request('https://kala.test/undangan/api/editor/session', { method: 'POST', body: '{}' }),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () => {
        called += 1;
        return new Response('{}');
      }) as any,
    });
    assert('proxy path di luar whitelist -> 404', r404.status === 404);
    assert('proxy method tidak diizinkan -> 405', r405.status === 405);
    assert('proxy tidak memanggil CMS untuk 404/405', called === 0);
  }

  // Body > 8 MB -> 413 tanpa fetch
  {
    let called = 0;
    const bigBody = 'x'.repeat(EDITOR_PROXY_MAX_BODY_BYTES + 16);
    const request = new Request('https://kala.test/undangan/api/editor/media', {
      method: 'POST',
      headers: { origin: 'https://kala.test', authorization: `Bearer ${TOKEN_43}`, 'content-type': 'application/json' },
      body: bigBody,
    });
    const res = await handleEditorProxy({
      request,
      url: new URL(request.url),
      pathParam: 'media',
      runtimeEnv: env,
      fetchImpl: (async () => {
        called += 1;
        return new Response('{}');
      }) as any,
    });
    assert('proxy body > 8 MB -> 413 tanpa fetch', res.status === 413 && called === 0);
  }

  // Env secret kosong -> 503 tanpa fetch
  {
    let called = 0;
    const res = await handleEditorProxy({
      request: new Request('https://kala.test/undangan/api/editor/session', { method: 'GET' }),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: {},
      fetchImpl: (async () => {
        called += 1;
        return new Response('{}');
      }) as any,
    });
    assert('proxy tanpa INVITATION_INTERNAL_SECRET -> 503', res.status === 503 && called === 0);
  }

  // CMS non-JSON -> 502; CMS 401 diteruskan; network error -> 503 generik
  {
    const baseReq = () =>
      new Request('https://kala.test/undangan/api/editor/session', {
        method: 'GET',
        headers: { authorization: `Bearer ${TOKEN_43}` },
      });
    const htmlRes = await handleEditorProxy({
      request: baseReq(),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () => new Response('<html>error</html>', { status: 200, headers: { 'content-type': 'text/html' } })) as any,
    });
    assert('proxy CMS non-JSON -> 502 generik', htmlRes.status === 502 && (await htmlRes.json()).error === 'Respons layanan tidak valid.');

    const badJsonRes = await handleEditorProxy({
      request: baseReq(),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () => new Response('{rusak', { status: 200, headers: { 'content-type': 'application/json' } })) as any,
    });
    assert('proxy CMS JSON rusak -> 502', badJsonRes.status === 502);

    const upstream401 = await handleEditorProxy({
      request: baseReq(),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: 'Link edit tidak berlaku.' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })) as any,
    });
    assert('proxy meneruskan status & JSON CMS (401)', upstream401.status === 401 && (await upstream401.json()).error === 'Link edit tidak berlaku.');

    const netRes = await handleEditorProxy({
      request: baseReq(),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () => {
        throw new Error('ECONNREFUSED https://admin.kala.test srv-secret-key');
      }) as any,
    });
    const netBody = await netRes.json();
    const netText = JSON.stringify(netBody);
    assert('proxy network error -> 503 generik', netRes.status === 503);
    assert('proxy error tidak membocorkan URL CMS/secret', !netText.includes('admin.kala.test') && !netText.includes('srv-secret-key') && !netText.includes('ECONNREFUSED'));

    const redirectRes = await handleEditorProxy({
      request: baseReq(),
      url: new URL('https://kala.test/undangan/api/editor/session'),
      pathParam: 'session',
      runtimeEnv: env,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ status: 'ok' }), {
          status: 302,
          headers: { 'content-type': 'application/json', location: 'https://admin.kala.test/login' },
        })) as any,
    });
    assert('proxy tidak meneruskan redirect CMS (-> 502)', redirectRes.status === 502);
  }

  // Upload media memakai method POST & path media/<id> DELETE
  {
    const calls: Array<{ url: string; init: any }> = [];
    const req = new Request('https://kala.test/undangan/api/editor/media', {
      method: 'POST',
      headers: { origin: 'https://kala.test', authorization: `Bearer ${TOKEN_43}`, 'content-type': 'application/json' },
      body: JSON.stringify({ filename: 'a.webp', content_type: 'image/webp', data_base64: 'AAAA' }),
    });
    const res = await handleEditorProxy({
      request: req,
      url: new URL(req.url),
      pathParam: 'media',
      runtimeEnv: env,
      fetchImpl: (async (url: any, init: any) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ status: 'ok', invitation: {} }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }) as any,
    });
    assert('proxy upload media -> URL & status 201', res.status === 201 && calls[0].url === 'https://admin.kala.test/api/invitations/editor/media' && calls[0].init.method === 'POST');
  }
  {
    const calls: Array<{ url: string; init: any }> = [];
    const req = new Request('https://kala.test/undangan/api/editor/media/77', {
      method: 'DELETE',
      headers: { origin: 'https://kala.test', authorization: `Bearer ${TOKEN_43}` },
    });
    const res = await handleEditorProxy({
      request: req,
      url: new URL(req.url),
      pathParam: ['media', '77'],
      runtimeEnv: env,
      fetchImpl: (async (url: any, init: any) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ status: 'ok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as any,
    });
    assert('proxy DELETE media/:id -> CMS path benar', res.status === 200 && calls[0].url === 'https://admin.kala.test/api/invitations/editor/media/77' && calls[0].init.method === 'DELETE');
  }
}

// ---------------------------------------------------------------------------
// 8. Helper kompres gambar (bagian non-DOM)
// ---------------------------------------------------------------------------
async function testImageHelpers() {
  assert('computeTargetDimensions 3000x2000 -> 1600x1067', JSON.stringify(computeTargetDimensions(3000, 2000)) === JSON.stringify({ width: 1600, height: 1067 }));
  assert('computeTargetDimensions tidak memperbesar', JSON.stringify(computeTargetDimensions(800, 600)) === JSON.stringify({ width: 800, height: 600 }));
  assert('computeTargetDimensions persegi 2000 -> 1600x1600', JSON.stringify(computeTargetDimensions(2000, 2000)) === JSON.stringify({ width: 1600, height: 1600 }));
  assert('computeTargetDimensions nilai 0 -> 0', computeTargetDimensions(0, 100).width === 0);

  assert('normalizeImageMimeType image/jpg -> image/jpeg', normalizeImageMimeType('IMAGE/JPG') === 'image/jpeg');
  for (const [label, file] of [
    ['JPEG', { type: 'image/jpeg', size: 1000 }],
    ['PNG', { type: 'image/png', size: 1000 }],
    ['WebP', { type: 'image/webp', size: 1000 }],
  ] as const) {
    let ok = true;
    try {
      validateRawImageFile(file);
    } catch {
      ok = false;
    }
    assert(`validateRawImageFile menerima ${label}`, ok);
  }
  for (const [label, file] of [
    ['PDF', { type: 'application/pdf', size: 1000 }],
    ['SVG', { type: 'image/svg+xml', size: 1000 }],
    ['GIF', { type: 'image/gif', size: 1000 }],
    ['kosong', { type: 'image/jpeg', size: 0 }],
    ['>15MB', { type: 'image/jpeg', size: EDITOR_IMAGE_LIMITS.maxRawBytes + 1 }],
  ] as const) {
    let error: any = null;
    try {
      validateRawImageFile(file);
    } catch (err) {
      error = err;
    }
    assert(`validateRawImageFile menolak ${label}`, error instanceof ImageCompressError);
  }

  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert('bytesToBase64 sama dengan Buffer base64', bytesToBase64(bytes) === Buffer.from(bytes).toString('base64'));
  const blobB64 = await blobToBase64(new Blob([bytes]));
  assert('blobToBase64 sama dengan Buffer base64', blobB64 === Buffer.from(bytes).toString('base64'));

  let errMime: any = null;
  try {
    await compressImageFile(new Blob(['x'], { type: 'application/pdf' }));
  } catch (err) {
    errMime = err;
  }
  assert('compressImageFile menolak MIME tidak didukung', errMime instanceof ImageCompressError);

  let errCorrupt: any = null;
  try {
    await compressImageFile(new Blob(['x'], { type: 'image/jpeg' }), {
      loadSource: async () => {
        throw new Error('decode gagal');
      },
    });
  } catch (err) {
    errCorrupt = err;
  }
  assert('compressImageFile: gambar rusak -> ImageCompressError', errCorrupt instanceof ImageCompressError);

  assert(
    'batas kompres klien sesuai keputusan produk (5MB/15MB/1600px/0.85)',
    EDITOR_IMAGE_LIMITS.maxOutputBytes === 5 * 1024 * 1024 &&
      EDITOR_IMAGE_LIMITS.maxRawBytes === 15 * 1024 * 1024 &&
      EDITOR_IMAGE_LIMITS.maxDimension === 1600 &&
      EDITOR_IMAGE_LIMITS.quality === 0.85
  );
  assert(
    'batas form editor konsisten (foto 6, field baru 100/300/80/120)',
    EDITOR_LIMITS.eventTitle === 120 &&
      EDITOR_LIMITS.maxPhotos === 6 &&
      EDITOR_LIMITS.guestName === 60 &&
      EDITOR_LIMITS.tagline === 100 &&
      EDITOR_LIMITS.quoteText === 300 &&
      EDITOR_LIMITS.quoteSource === 80 &&
      EDITOR_LIMITS.dressCode === 120
  );
  // Catatan jujur: jalur Canvas/toBlob tidak dapat dijalankan di Node (butuh DOM);
  // pipeline server `sharp` diuji di test CMS Fase 3.
}

// ---------------------------------------------------------------------------
// 9. Header editor via middleware policy
// ---------------------------------------------------------------------------
{
  assert('routing mengenali /undangan/edit sebagai editor', isInvitationEditorOrApiPath('/undangan/edit') && isInvitationEditorOrApiPath('/undangan/edit/'));
  assert('routing mengenali /undangan/api/editor/* sebagai API editor', isInvitationEditorOrApiPath('/undangan/api/editor/session') && isInvitationEditorOrApiPath('/undangan/api/editor/media/1'));
  const headers = resolveInvitationHeaders({
    pathname: '/undangan/edit',
    status: 200,
    runtimeEnv: { MEDIA_CDN_URL: 'https://media.kalababyspa.com', PUBLIC_TURNSTILE_SITE_KEY: 'site-key' },
    isEditorOrApi: true,
  });
  assert('editor headers no-store + no-referrer + noindex', headers['Cache-Control'] === 'no-store' && headers['Referrer-Policy'] === 'no-referrer' && headers['X-Robots-Tag'] === 'noindex, nofollow');
  assert('CSP editor ketat tanpa unsafe-inline & tanpa Turnstile', !headers['Content-Security-Policy'].includes('unsafe-inline') && !headers['Content-Security-Policy'].includes('challenges.cloudflare.com') && headers['Content-Security-Policy'].includes("script-src 'self'") && headers['Content-Security-Policy'].includes("style-src 'self'"));
  assert('editorHeaders memuat HSTS', String(editorHeaders()['Strict-Transport-Security'] || '').includes('max-age=31536000'));
}

// ---------------------------------------------------------------------------
// 10. Pratinjau live visual (live preview) — payload, validasi, header, statis
// ---------------------------------------------------------------------------
{
  const previewValues: EditorFormValues = {
    ...baseValues,
    template_id: 'kala-02',
    event_title: '  Ulang Tahun Aisyah  ',
    event_date: '2027-01-05',
    event_time: '10:15',
    maps_url: 'https://maps.app.goo.gl/abc123',
  };
  const photos = [
    {
      id: 11,
      alt: '  Foto   utama ',
      url: '/media/a.webp',
      thumbnail_url: '/media/a-t.webp',
      hero_url: '/media/a-h.webp',
      width: 10,
      height: 20,
    },
    {
      id: 12,
      alt: '',
      url: 'https://media.kalababyspa.com/media/b.webp',
      thumbnail_url: null,
      hero_url: null,
      width: null,
      height: null,
    },
  ];
  const payload = buildPreviewPayload({
    values: previewValues,
    photos,
    guestName: 'budi santoso',
    mediaBase: 'https://media.kalababyspa.com',
  });
  assert(
    'preview payload: hanya field tampilan yang diizinkan (tanpa token/customer/hash)',
    Object.keys(payload).sort().join(',') ===
      [
        'celebrated_name',
        'closing_text',
        'dress_code',
        'event_date',
        'event_time',
        'event_title',
        'greeting_text',
        'guest_display',
        'location_name',
        'maps_url',
        'opening_text',
        'photos',
        'quote_source',
        'quote_text',
        'tagline',
        'template_id',
      ]
        .sort()
        .join(',') &&
      !JSON.stringify(payload).includes('token') &&
      !JSON.stringify(payload).includes('Bunda Ani') &&
      !JSON.stringify(payload).includes('hash')
  );
  assert(
    'preview payload: template valid, teks trim, guest Title Case',
    payload.template_id === 'kala-02' &&
      payload.event_title === 'Ulang Tahun Aisyah' &&
      payload.guest_display === 'Budi Santoso' &&
      payload.event_time === '10:15'
  );
  assert(
    'preview payload: foto diresolusi ke mediaBase + alt dirapikan + maks 6',
    payload.photos.length === 2 &&
      payload.photos[0].hero_url === 'https://media.kalababyspa.com/media/a-h.webp' &&
      payload.photos[0].url === 'https://media.kalababyspa.com/media/a.webp' &&
      payload.photos[0].alt === 'Foto utama' &&
      payload.photos[1].url === 'https://media.kalababyspa.com/media/b.webp'
  );
  const manyPhotos = Array.from({ length: 8 }, (_, i) => ({
    id: i + 1,
    alt: `F${i}`,
    url: `/media/${i}.webp`,
    thumbnail_url: null,
    hero_url: null,
    width: null,
    height: null,
  }));
  assert(
    'preview payload: template asing fallback kala-01, foto dipotong maks 6, guest kosong',
    buildPreviewPayload({
      values: { ...baseValues, template_id: 'kala-99' },
      photos: manyPhotos,
      guestName: '   ',
      mediaBase: '',
    }).template_id === 'kala-01' &&
      buildPreviewPayload({ values: baseValues, photos: manyPhotos }).photos.length === 6 &&
      buildPreviewPayload({ values: baseValues, guestName: '' }).guest_display === ''
  );

  assert(
    'preview payload: parse menolak bentuk tidak dikenal',
    parsePreviewPayload(null) === null &&
      parsePreviewPayload('teks') === null &&
      parsePreviewPayload([]) === null &&
      parsePreviewPayload({}) === null &&
      parsePreviewPayload({ template_id: 123 }) === null &&
      parsePreviewPayload({ template_id: 'kala-01', payload: 'x' }) !== null
  );
  const malicious = {
    template_id: 'kala-99',
    event_title: 'x'.repeat(500),
    event_date: '2027-01-05',
    event_time: '10:15',
    maps_url: 'javascript:alert(1)',
    guest_display: '"><img src=x onerror=alert(1)>',
    token: 'RAHASIA_TOKEN',
    customer_name: 'Bunda Ani',
    edit_token_hash: 'hash',
    photos: [
      { id: 1, alt: 'A', url: 'javascript:alert(1)', hero_url: 'https://media.kalababyspa.com/a.webp' },
      { id: 2, alt: 'B', url: '//evil.example/x.png' },
      { id: 3, alt: 'C', url: '/media/c.webp' },
      ...Array.from({ length: 6 }, (_, i) => ({ id: 10 + i, url: `/media/x${i}.webp` })),
    ],
  };
  const parsed = parsePreviewPayload(malicious);
  assert(
    'preview parse: whitelist template, batas panjang teks, buang field internal',
    parsed !== null &&
      parsed.template_id === 'kala-01' &&
      parsed.event_title.length === 120 &&
      !JSON.stringify(parsed).includes('RAHASIA_TOKEN') &&
      !JSON.stringify(parsed).includes('Bunda Ani') &&
      !JSON.stringify(parsed).includes('hash') &&
      !('token' in parsed)
  );
  assert(
    'preview parse: URL foto tidak aman dibuang, path internal diterima, maks 6',
    parsed !== null &&
      parsed.photos.length === 5 &&
      parsed.photos[0].url === '' &&
      parsed.photos[0].hero_url === 'https://media.kalababyspa.com/a.webp' &&
      parsed.photos.every((p) => !p.url.startsWith('//') && !p.url.startsWith('javascript:')) &&
      parsed.photos.some((p) => p.url === '/media/c.webp') &&
      sanitizePreviewUrl('https://media.kalababyspa.com/a.webp') === 'https://media.kalababyspa.com/a.webp' &&
      sanitizePreviewUrl('data:image/png;base64,AAAA') === '' &&
      sanitizePreviewUrl('/../secret') === ''
  );

  const display = derivePreviewDisplay({ ...DEFAULT_PREVIEW_PAYLOAD, photos: payload.photos });
  assert(
    'preview display: format tanggal/jam WIB, eventStartIso, initials, foto',
    display.dateText.includes('2027') &&
      display.timeText === '10.00 WIB' &&
      display.eventStartIso === '2027-12-31T03:00:00.000Z' &&
      display.initials === 'ND' &&
      display.photos.length === 2 &&
      display.photos[0].src === 'https://media.kalababyspa.com/media/a-h.webp' &&
      display.tagline === 'Undangan Digital'
  );
  const vm = buildPreviewViewModel(
    { ...DEFAULT_PREVIEW_PAYLOAD, template_id: 'kala-06', maps_url: 'javascript:x' },
    { origin: 'https://kalababyspa.test' }
  );
  assert(
    'preview view model: template, maps invalid kosong, tanpa RSVP/CTA publik',
    vm.templateId === 'kala-06' &&
      vm.mapsUrl === '' &&
      vm.customerSlug === '' &&
      vm.rsvps.length === 0 &&
      vm.fallbackPhoto.src === 'https://kalababyspa.test/images/og-kala-homecare.png'
  );
  assert(
    'preview: konstanta pesan & path iframe same-origin',
    PREVIEW_MESSAGE_TYPE === 'kala-preview:update' &&
      PREVIEW_FRAME_PATH === '/undangan/edit/pratinjau/' &&
      PREVIEW_MESSAGE_TYPE === 'kala-preview:update'
  );
}

{
  assert(
    'routing: preview path dikenali (dengan/tanpa trailing slash)',
    isInvitationPreviewPath('/undangan/edit/pratinjau') &&
      isInvitationPreviewPath('/undangan/edit/pratinjau/') &&
      isInvitationEditorOrApiPath('/undangan/edit/pratinjau/') &&
      !isInvitationPreviewPath('/undangan/edit') &&
      !isInvitationPreviewPath('/undangan/edit/pratinjau-xyz')
  );
  const previewH = resolveInvitationHeaders({
    pathname: '/undangan/edit/pratinjau/',
    status: 200,
    runtimeEnv: { MEDIA_CDN_URL: 'https://media.kalababyspa.com' },
    isEditorOrApi: true,
  });
  const previewCsp = previewH['Content-Security-Policy'] || '';
  assert(
    'header preview: no-store, no-referrer, noindex, boleh di-iframe same-origin',
    previewH['Cache-Control'] === 'no-store' &&
      previewH['Referrer-Policy'] === 'no-referrer' &&
      previewH['X-Robots-Tag'] === 'noindex, nofollow' &&
      previewH['X-Frame-Options'] === 'SAMEORIGIN' &&
      previewCsp.includes("frame-ancestors 'self'") &&
      previewCsp.includes("script-src 'self'") &&
      previewCsp.includes("style-src 'self'") &&
      !previewCsp.includes('unsafe-inline') &&
      !previewCsp.includes('challenges.cloudflare.com')
  );
  const editorH = editorHeaders({ MEDIA_CDN_URL: 'https://media.kalababyspa.com' });
  assert(
    'header editor tetap DENY + frame-ancestors none (tidak dilonggarkan)',
    editorH['X-Frame-Options'] === 'DENY' &&
      String(editorH['Content-Security-Policy']).includes("frame-ancestors 'none'") &&
      previewHeaders({})['X-Frame-Options'] === 'SAMEORIGIN'
  );
}

{
  const editSrc = readRepo('apps/web-kala/src/pages/undangan/edit.astro');
  const previewRouteSrc = readRepo('apps/web-kala/src/pages/undangan/edit/pratinjau.astro');
  const editorSrc = readRepo('apps/web-kala/src/scripts/undangan-editor.ts');
  const previewScriptSrc = readRepo('apps/web-kala/src/scripts/undangan-preview.ts');
  const previewLibSrc = readRepo('apps/web-kala/src/lib/invitations/preview.ts');
  const sectionsSrc = readRepo('apps/web-kala/src/components/invitations/templates/InvitationSections.astro');
  const editorCss = readRepo('apps/web-kala/src/styles/editor.css');
  const inviteCss = readRepo('apps/web-kala/src/styles/invitation.css');

  assert(
    'edit.astro: iframe pratinjau live + tombol mobile + tombol tutup',
    editSrc.includes('id="live-preview-frame"') &&
      editSrc.includes(`src="${PREVIEW_FRAME_PATH}"`) &&
      editSrc.includes('title="Pratinjau undangan"') &&
      editSrc.includes('sandbox="allow-scripts allow-same-origin"') &&
      editSrc.includes('id="live-preview-panel"') &&
      editSrc.includes('id="btn-preview-close"') &&
      editSrc.includes('aria-controls="live-preview-panel"') &&
      editSrc.includes('Pratinjau Langsung') &&
      editSrc.includes('id="live-preview-template"') &&
      !editSrc.includes('id="preview-content"') &&
      !editSrc.includes('id="preview-panel"')
  );
  assert(
    'edit.astro: tanpa inline style/script & tanpa iframe asing',
    !editSrc.includes('<style') &&
      !/style=/.test(editSrc) &&
      !editSrc.includes('is:inline') &&
      !/onclick=/.test(editSrc) &&
      editSrc.includes("import '../../scripts/undangan-editor'")
  );
  assert(
    'undangan-editor: kirim postMessage ke origin sendiri lewat helper payload',
    editorSrc.includes('PREVIEW_MESSAGE_TYPE') &&
      editorSrc.includes('buildPreviewPayload') &&
      editorSrc.includes('postMessage(message, window.location.origin)') &&
      editorSrc.includes('schedulePreviewUpdate') &&
      editorSrc.includes('initPreviewFrame') &&
      editorSrc.includes('sendPreviewNow') &&
      editorSrc.includes('classList.add(\'is-open\')') &&
      editorSrc.includes('editor-preview-open') &&
      editorSrc.includes("event.key === 'Escape'") &&
      !editorSrc.includes('innerHTML') &&
      !editorSrc.includes('set:html') &&
      !editorSrc.includes('preview-content')
  );
  assert(
    'preview lib: payload builder tanpa token/customer/hash & tanpa storage/fetch',
    !previewLibSrc.includes('Authorization') &&
      !previewLibSrc.includes('Bearer') &&
      !previewLibSrc.includes('localStorage') &&
      !previewLibSrc.includes('sessionStorage') &&
      !previewLibSrc.includes('document.cookie') &&
      !previewLibSrc.includes('fetch(') &&
      !previewLibSrc.includes('innerHTML') &&
      !previewLibSrc.includes('set:html')
  );
  assert(
    'undangan-preview: validasi origin+type, teks via textContent, tanpa innerHTML/storage/network',
    previewScriptSrc.includes('event.origin !== window.location.origin') &&
      previewScriptSrc.includes('parsePreviewPayload') &&
      previewScriptSrc.includes('PREVIEW_MESSAGE_TYPE') &&
      previewScriptSrc.includes('textContent') &&
      previewScriptSrc.includes('setAttribute') &&
      previewScriptSrc.includes('replaceChildren') &&
      previewScriptSrc.includes('initCountdown') &&
      previewScriptSrc.includes('initLightbox') &&
      !previewScriptSrc.includes('innerHTML') &&
      !previewScriptSrc.includes('set:html') &&
      !previewScriptSrc.includes('insertAdjacentHTML') &&
      !previewScriptSrc.includes('document.write') &&
      !previewScriptSrc.includes('localStorage') &&
      !previewScriptSrc.includes('sessionStorage') &&
      !previewScriptSrc.includes('document.cookie') &&
      !previewScriptSrc.includes('fetch(') &&
      !previewScriptSrc.includes('XMLHttpRequest') &&
      !previewScriptSrc.includes('console.')
  );
  assert(
    'route pratinjau: SSR, pakai template asli mode preview, script terbundel, tanpa data CMS',
    previewRouteSrc.includes('export const prerender = false') &&
      previewRouteSrc.includes('InvitationTemplate') &&
      previewRouteSrc.includes('preview={true}') &&
      previewRouteSrc.includes("import '../../../scripts/undangan-preview'") &&
      previewRouteSrc.includes('buildPreviewViewModel') &&
      !previewRouteSrc.includes('fetchPublicInvitation') &&
      !previewRouteSrc.includes('/api/invitations') &&
      !previewRouteSrc.includes('location.hash') &&
      !previewRouteSrc.includes('edit_token') &&
      !previewRouteSrc.includes('set:html') &&
      !previewRouteSrc.includes('innerHTML') &&
      !previewRouteSrc.includes('is:inline') &&
      !/<style/i.test(previewRouteSrc) &&
      !/style=/.test(previewRouteSrc) &&
      !/onclick=/.test(previewRouteSrc)
  );
  assert(
    'template: mode preview (cover relatif, RSVP placeholder, elemen tema lengkap)',
    sectionsSrc.includes('inv--preview') &&
      sectionsSrc.includes('inv-cover--preview') &&
      sectionsSrc.includes('inv-rsvp__preview-note') &&
      sectionsSrc.includes('preview ?') &&
      sectionsSrc.includes('data-inv-title') &&
      sectionsSrc.includes('data-inv-gallery-grid') &&
      sectionsSrc.includes('data-inv-maps') &&
      !sectionsSrc.includes('set:html') &&
      !sectionsSrc.includes('innerHTML')
  );
  assert(
    'CSS: panel pratinjau desktop sticky + overlay mobile + reduced motion',
    editorCss.includes('.editor-preview-panel') &&
      editorCss.includes('position: sticky') &&
      editorCss.includes('@media (min-width: 1024px)') &&
      editorCss.includes('.editor-preview-panel.is-open') &&
      editorCss.includes('.editor-body.editor-preview-open') &&
      editorCss.includes('.editor-preview-frame') &&
      editorCss.includes('prefers-reduced-motion') &&
      inviteCss.includes('.inv-cover--preview') &&
      inviteCss.includes('.inv-cover__badge') &&
      inviteCss.includes('not(.inv-cover--preview)') &&
      !/^\s*@import/m.test(editorCss + '\n' + inviteCss)
  );
}

async function main() {
  await testClient();
  await testImageHelpers();
  await testProxyRequests();

  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
  const tokenLogged = capturedLogs.some((line) => line.includes(TOKEN_43));
  assert('token edit tidak pernah muncul di log selama test klien/proxy', !tokenLogged);

  console.log(`\nHasil: ${passed} lulus, ${failed} gagal`);
  if (failed > 0) {
    for (const detail of failureDetails) console.error(`GAGAL: ${detail}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.log = originalConsole.log;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
  console.error('Fatal error test editor:', err);
  process.exit(1);
});
