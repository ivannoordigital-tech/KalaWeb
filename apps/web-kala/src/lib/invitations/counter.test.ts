/**
 * Unit test Fase 5 - Counter batch & route klik footer Undangan Digital Kala.
 * Jalankan lewat: npm run test:invitations:web
 * Tanpa DB/CMS/Worker; fetch selalu di-mock (kecuali test tanpa fetch).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  COUNTER_FLUSH_BATCH_THRESHOLD,
  COUNTER_FLUSH_INTERVAL_MS,
  flushCounters,
  getCounterPendingTotal,
  recordClick,
  recordView,
  resetCounters,
} from './counter';
import { handleInvitationClick, CLICK_SECURITY_HEADERS } from './click-route';
import { fetchPublicInvitation } from './cms';
import { DEFAULT_CTA_URL, resolveCtaUrl } from './url';
import {
  isInvitationClickPath,
  isInvitationEditorOrApiPath,
  isInvitationPath,
} from './routing';
import { resolveInvitationHeaders, buildInvitationCsp } from './headers';
import { isValidCustomerSlug } from './format';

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

const TEST_ENV = {
  INVITATION_INTERNAL_SECRET: 'test-secret-counter-phase5-minimal-32-karakter',
  PAYLOAD_URL: 'https://admin.kala.test',
};

interface FetchCall {
  url: string;
  init: any;
}

function makeFetchMock(
  responder?: (url: string, init: any) => Response | Promise<Response>
): { fetchImpl: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: any, init: any = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (responder) return responder(url, init);
    return new Response(JSON.stringify({ status: 'ok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function makeCmsPublishedFetch() {
  return makeFetchMock(() =>
    new Response(
      JSON.stringify({
        status: 'ok',
        invitation: {
          customer_slug: 'bunda-ani',
          template_id: 'kala-01',
          event_title: 'Acara Test',
          celebrated_name: 'Aisyah',
          event_date: '2027-01-01',
          event_time: null,
          location_name: 'Surabaya',
          maps_url: null,
          opening_text: '',
          greeting_text: '',
          closing_text: '',
          photos: [],
          rsvps: [],
          published_at: '2026-12-27T00:00:00.000Z',
          purge_at: '2027-03-02T16:59:59.999Z',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );
}

async function run() {
  console.log('========================================================================');
  console.log('TEST FASE 5 - COUNTER BATCH & KLIK FOOTER UNDANGAN DIGITAL KALA (WEB)');
  console.log('========================================================================\n');

  // -------------------------------------------------------------------------
  // A. Buffer counter
  // -------------------------------------------------------------------------
  console.log('--- A. Buffer counter in-memory ---');
  {
    resetCounters();
    assert('slug invalid ditolak tanpa menambah buffer', recordView('Bunda Ani!', TEST_ENV) === false);
    assert('slug reserved (edit) ditolak', recordView('edit', TEST_ENV) === false);
    assert('slug reserved (klik) ditolak', recordView('klik', TEST_ENV) === false);
    assert('buffer tetap kosong setelah input invalid', getCounterPendingTotal() === 0);

    const { fetchImpl, calls } = makeFetchMock();
    let waited: Promise<unknown> | null = null;
    const okView = recordView('bunda-ani', TEST_ENV, (p) => { waited = p; }, 1_000);
    const okClick = recordClick('bunda-ani', TEST_ENV, (p) => { waited = p; }, 1_001);
    assert('recordView/recordClick valid diterima', okView === true && okClick === true);
    assert('event pertama tidak langsung flush', calls.length === 0 && waited === null);
    assert('buffer mencatat 2 event', getCounterPendingTotal() === 2);

    // Panggilan berikutnya >= 60 detik memicu flush (stub global fetch agar tidak
    // ada request jaringan nyata dari record*).
    const { fetchImpl: globalMock, calls: globalCalls } = makeFetchMock();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = globalMock;
    let waited2: Promise<unknown> | null = null;
    try {
      recordView('bunda-ani', TEST_ENV, (p) => { waited2 = p; }, 1_000 + COUNTER_FLUSH_INTERVAL_MS);
      assert('>=60 detik memicu flush pada panggilan berikutnya', waited2 !== null);
      if (waited2) await waited2;
      assert(
        'flush waktu mengirim 1 batch (3 event) ke CMS',
        globalCalls.length === 1 && getCounterPendingTotal() === 0
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    void waited;
    resetCounters();

    // Uji flush deterministik via flushCounters langsung.
    recordView('bunda-ani', TEST_ENV, undefined, 5_000);
    recordView('bunda-ani', TEST_ENV, undefined, 5_001);
    recordClick('bunda-ani', TEST_ENV, undefined, 5_002);
    assert('3 event tertampung', getCounterPendingTotal() === 3);
    const flushRes = await flushCounters(TEST_ENV, fetchImpl, 6_000);
    assert('flushCounters mengirim 1 batch', flushRes.ok === true && flushRes.sent === 1 && flushRes.failed === 0);
    assert('flush mengosongkan buffer', getCounterPendingTotal() === 0);
    assert('satu request POST ke endpoint counter CMS', calls.length === 1);
    const call = calls[0];
    assert(
      'URL counter benar',
      call.url === 'https://admin.kala.test/api/invitations/public/counter',
      call.url
    );
    assert('method POST', String(call.init.method).toUpperCase() === 'POST');
    assert(
      'header proxy key dari env runtime',
      call.init.headers['X-Kala-Proxy-Key'] === TEST_ENV.INVITATION_INTERNAL_SECRET
    );
    assert(
      'payload hanya slug/views/clicks (tanpa IP/cookie/UA)',
      call.init.body === JSON.stringify({ slug: 'bunda-ani', views: 2, clicks: 1 })
    );
    assert(
      'tidak ada header cookie/authorization/user-agent di payload',
      !('cookie' in call.init.headers) &&
        !('authorization' in call.init.headers) &&
        !('user-agent' in call.init.headers)
    );
    assert('cache no-store & redirect manual', call.init.cache === 'no-store' && call.init.redirect === 'manual');

    const second = await flushCounters(TEST_ENV, fetchImpl, 7_000);
    assert('flush buffer kosong tidak memanggil fetch', second.ok === true && second.sent === 0 && calls.length === 1);
  }

  // -------------------------------------------------------------------------
  // B. Ambang batch 10 & multi-slug
  // -------------------------------------------------------------------------
  console.log('\n--- B. Ambang batch & multi-slug ---');
  {
    resetCounters();
    const { fetchImpl, calls } = makeFetchMock();
    const { fetchImpl: globalMock, calls: globalCalls } = makeFetchMock();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = globalMock;
    let lastPromise: Promise<unknown> | null = null;
    try {
      for (let i = 0; i < COUNTER_FLUSH_BATCH_THRESHOLD - 1; i += 1) {
        recordView('bunda-ani', TEST_ENV, (p) => { lastPromise = p; }, 10_000 + i);
      }
      assert('9 event belum flush', lastPromise === null && globalCalls.length === 0);
      recordView('bunda-ani', TEST_ENV, (p) => { lastPromise = p; }, 10_010);
      assert(
        'event ke-10 memicu flush',
        lastPromise !== null && getCounterPendingTotal() === 0
      );
      if (lastPromise) await lastPromise;
      assert(
        'batch flush berisi 10 views',
        globalCalls.length === 1 &&
          JSON.parse(globalCalls[0].init.body).views === 10
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    // Bersihkan buffer & uji multi-slug via flush manual dengan mock (total < 10
    // agar tidak memicu flush otomatis).
    resetCounters();
    for (let i = 0; i < 3; i += 1) recordView('slug-satu', TEST_ENV, undefined, 20_000 + i);
    for (let i = 0; i < 3; i += 1) recordClick('slug-dua', TEST_ENV, undefined, 20_010 + i);
    const res = await flushCounters(TEST_ENV, fetchImpl, 21_000);
    assert('multi-slug flush sukses 2 request', res.ok === true && res.sent === 2 && calls.length === 2);
    const bodies = calls.map((c) => JSON.parse(c.init.body));
    const satu = bodies.find((b) => b.slug === 'slug-satu');
    const dua = bodies.find((b) => b.slug === 'slug-dua');
    assert(
      'batch per slug benar (views/clicks terpisah)',
      satu?.views === 3 && satu?.clicks === 0 && dua?.views === 0 && dua?.clicks === 3
    );
  }

  // -------------------------------------------------------------------------
  // C. Error jaringan / konfigurasi
  // -------------------------------------------------------------------------
  console.log('\n--- C. Error jaringan & konfigurasi ---');
  {
    resetCounters();
    const { fetchImpl } = makeFetchMock(() => {
      throw new Error('network down');
    });
    for (let i = 0; i < 4; i += 1) recordView('bunda-ani', TEST_ENV, undefined, 30_000 + i);
    const res = await flushCounters(TEST_ENV, fetchImpl, 31_000);
    assert('error jaringan di-swallow (tidak throw)', res.ok === false && res.failed === 1 && res.sent === 0);
    assert('buffer tetap dikosongkan setelah gagal (best-effort; batch gagal dibuang)', getCounterPendingTotal() === 0);

    resetCounters();
    const { fetchImpl: fetch500 } = makeFetchMock(
      () => new Response('err', { status: 500 })
    );
    recordView('bunda-ani', TEST_ENV, undefined, 32_000);
    const res500 = await flushCounters(TEST_ENV, fetch500, 33_000);
    assert('HTTP 500 dianggap gagal tanpa throw', res500.ok === false && res500.failed === 1);

    resetCounters();
    const { fetchImpl: fetchNoCfg, calls: callsNoCfg } = makeFetchMock();
    recordView('bunda-ani', { PAYLOAD_URL: 'https://admin.kala.test' }, undefined, 34_000);
    const resNoSecret = await flushCounters({ PAYLOAD_URL: 'https://admin.kala.test' }, fetchNoCfg, 35_000);
    assert('secret kosong -> tidak fetch', resNoSecret.ok === false && callsNoCfg.length === 0);
    resetCounters();

    const empty = await flushCounters(TEST_ENV, makeFetchMock().fetchImpl, 36_000);
    assert('flush kosong sukses tanpa fetch', empty.ok === true && empty.sent === 0);
  }

  // -------------------------------------------------------------------------
  // D. Route klik footer
  // -------------------------------------------------------------------------
  console.log('\n--- D. Route klik footer /undangan/klik/<slug> ---');
  {
    assert('isInvitationClickPath mengenali /undangan/klik/<slug>', isInvitationClickPath('/undangan/klik/bunda-ani'));
    assert('klik path bukan editor/API', isInvitationEditorOrApiPath('/undangan/klik/bunda-ani') === false);
    assert('klik path termasuk path undangan', isInvitationPath('/undangan/klik/bunda-ani'));
    assert('slug "klik" direservasi', isValidCustomerSlug('klik') === false);
    const clickHeaders = resolveInvitationHeaders({
      pathname: '/undangan/klik/bunda-ani',
      status: 302,
      runtimeEnv: TEST_ENV,
      isEditorOrApi: false,
    });
    assert('redirect 302 tidak di-cache (no-store)', clickHeaders['Cache-Control'] === 'no-store');
    assert(
      'CSP redirect tanpa domain tracker',
      !/googletagmanager|google-analytics|clarity|facebook|tiktok/i.test(clickHeaders['Content-Security-Policy'] || '')
    );

    // Valid -> 302 ke CTA tetap
    resetCounters();
    const envCta = { ...TEST_ENV, PUBLIC_UNDANGAN_CTA_URL: 'https://kala.id/promo' };
    const cmsOk = makeCmsPublishedFetch();
    let waitedClick: Promise<unknown> | null = null;
    const res = await handleInvitationClick({
      slugParam: 'bunda-ani',
      runtimeEnv: envCta,
      fetchImpl: cmsOk.fetchImpl,
      waitUntil: (p) => { waitedClick = p; },
      now: 40_000,
    });
    assert('published -> 302', res.status === 302);
    assert('Location = CTA dari env', res.headers.get('location') === 'https://kala.id/promo');
    assert(
      'header klik: no-store, no-referrer, noindex',
      res.headers.get('cache-control') === 'no-store' &&
        res.headers.get('referrer-policy') === 'no-referrer' &&
        res.headers.get('x-robots-tag') === 'noindex, nofollow'
    );
    assert('verifikasi publik memakai header proxy key', cmsOk.calls.length === 1 && cmsOk.calls[0].init.headers['X-Kala-Proxy-Key'] === TEST_ENV.INVITATION_INTERNAL_SECRET);
    assert('klik tercatat di buffer (1)', getCounterPendingTotal() === 1);
    assert('tidak flush pada 1 klik', waitedClick === null);
    resetCounters();

    // Fallback CTA saat env invalid (http)
    const cmsOk2 = makeCmsPublishedFetch();
    const resFallback = await handleInvitationClick({
      slugParam: 'bunda-ani',
      runtimeEnv: { ...TEST_ENV, PUBLIC_UNDANGAN_CTA_URL: 'http://evil.example/phish' },
      fetchImpl: cmsOk2.fetchImpl,
      now: 41_000,
    });
    assert('CTA http ditolak -> fallback default', resFallback.status === 302 && resFallback.headers.get('location') === DEFAULT_CTA_URL);
    resetCounters();

    // Query injection / open redirect tidak dipakai
    const cmsOk3 = makeCmsPublishedFetch();
    const resQuery = await handleInvitationClick({
      slugParam: 'bunda-ani?next=https://evil.example',
      runtimeEnv: TEST_ENV,
      fetchImpl: cmsOk3.fetchImpl,
    });
    assert('slug dengan query ditolak 404 (tanpa redirect)', resQuery.status === 404 && cmsOk3.calls.length === 0);
    assert(
      'CTA non-https/javascript dari env ditolak -> fallback',
      resolveCtaUrl({ ...TEST_ENV, PUBLIC_UNDANGAN_CTA_URL: 'javascript:alert(1)' }) === DEFAULT_CTA_URL &&
        resolveCtaUrl({ ...TEST_ENV, PUBLIC_UNDANGAN_CTA_URL: 'http://evil.example' }) === DEFAULT_CTA_URL
    );
    resetCounters();

    // 404 / 410 / 503
    const makeStatusFetch = (status: number, body: any) =>
      makeFetchMock(() => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

    const notFound = await handleInvitationClick({
      slugParam: 'tidak-ada',
      runtimeEnv: TEST_ENV,
      fetchImpl: makeStatusFetch(404, { status: 'not_found' }).fetchImpl,
    });
    assert('CMS 404 -> route 404 & tidak menghitung klik', notFound.status === 404 && getCounterPendingTotal() === 0);

    const gone = await handleInvitationClick({
      slugParam: 'bunda-ani',
      runtimeEnv: TEST_ENV,
      fetchImpl: makeStatusFetch(410, { status: 'gone' }).fetchImpl,
    });
    assert('CMS 410 (tombstone/expired) -> route 410', gone.status === 410 && getCounterPendingTotal() === 0);

    const unavailable = await handleInvitationClick({
      slugParam: 'bunda-ani',
      runtimeEnv: TEST_ENV,
      fetchImpl: makeStatusFetch(503, { error: 'x' }).fetchImpl,
    });
    assert('CMS 503 -> route 503', unavailable.status === 503);

    const network = await handleInvitationClick({
      slugParam: 'bunda-ani',
      runtimeEnv: TEST_ENV,
      fetchImpl: makeFetchMock(() => { throw new Error('down'); }).fetchImpl,
    });
    assert('network error -> route 503', network.status === 503);

    for (const badSlug of ['', '../x', 'Bunda Ani', 'edit', 'klik', 'a'.repeat(41)]) {
      const bad = await handleInvitationClick({
        slugParam: badSlug,
        runtimeEnv: TEST_ENV,
        fetchImpl: makeCmsPublishedFetch().fetchImpl,
      });
      assert(`slug invalid "${badSlug.slice(0, 12)}" -> 404 tanpa fetch`, bad.status === 404);
    }
    assert(
      'semua header keamanan klik ada di konstanta',
      CLICK_SECURITY_HEADERS['Cache-Control'] === 'no-store' &&
        CLICK_SECURITY_HEADERS['Referrer-Policy'] === 'no-referrer' &&
        CLICK_SECURITY_HEADERS['X-Robots-Tag'] === 'noindex, nofollow'
    );
  }

  // -------------------------------------------------------------------------
  // E. fetchPublicInvitation dengan fetchImpl injectable & CSP
  // -------------------------------------------------------------------------
  console.log('\n--- E. Integrasi fetchPublicInvitation & CSP ---');
  {
    const { fetchImpl, calls } = makeFetchMock(() => new Response(JSON.stringify({ status: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }));
    const r = await fetchPublicInvitation('bunda-ani', TEST_ENV, fetchImpl);
    assert('fetchPublicInvitation memakai fetchImpl & map 404', r.status === 'not_found' && calls.length === 1);
    const csp = buildInvitationCsp({ runtimeEnv: TEST_ENV, allowTurnstile: false });
    assert('CSP tanpa domain tracker', !/googletagmanager|google-analytics|clarity|facebook|tiktok/i.test(csp));
  }

  // -------------------------------------------------------------------------
  // F. Pemeriksaan statis (tanpa tracker, tanpa timer global, template klik)
  // -------------------------------------------------------------------------
  console.log('\n--- F. Pemeriksaan statis ---');
  {
    const counterSrc = readRepo('apps/web-kala/src/lib/invitations/counter.ts');
    const clickSrc = readRepo('apps/web-kala/src/lib/invitations/click-route.ts');
    const tplSrc = readRepo('apps/web-kala/src/components/invitations/templates/InvitationSections.astro');
    const slugRoute = readRepo('apps/web-kala/src/pages/undangan/[...slug].astro');
    const layoutSrc = readRepo('apps/web-kala/src/layouts/InvitationLayout.astro');

    assert('counter tidak memakai setInterval/setTimeout global', !counterSrc.includes('setInterval(') && !counterSrc.includes('setTimeout('));
    assert('counter tidak membaca/menyimpan cookie/IP/UA', !/document\.cookie|cf-connecting-ip|x-forwarded-for|navigator\.userAgent/i.test(counterSrc));
    assert('counter memakai waitUntil/injeksi (tanpa timer)', counterSrc.includes('waitUntil'));
    assert('click route tidak redirect ke input pengguna/query', !/searchParams|request\.url/.test(clickSrc));
    assert('template footer memakai route klik same-origin', tplSrc.includes('view.ctaClickPath') && !tplSrc.includes('href={view.ctaUrl}'));
    assert('template tetap rel noopener noreferrer', tplSrc.includes('rel="noopener noreferrer"'));
    assert('halaman publik memanggil recordView hanya untuk 200', slugRoute.includes('recordView(parsed.customerSlug, runtimeEnv, waitUntil)'));
    assert('layout undangan tanpa script analytics/tracker', !/googletagmanager|google-analytics|clarity|facebook|tiktok|tracker\.js|<script/i.test(layoutSrc));
    assert('tidak ada script tracker di template', !/googletagmanager|google-analytics|clarity|facebook|tiktok|tracker\.js/i.test(tplSrc));
  }

  console.log(`\nRingkasan: ${passed} lulus, ${failed} gagal.`);
  if (failed === 0) console.log('SEMUA TEST FASE 5 (WEB) LULUS.');
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Fatal error test Fase 5 web:', err);
  process.exit(1);
});
