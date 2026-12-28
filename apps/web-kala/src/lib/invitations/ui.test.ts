/**
 * Test helper UI/UX template undangan kala-01:
 * - Perhitungan countdown WIB (murni, tanpa DOM).
 * - Proyeksi `eventStartIso` di view model.
 * - Pemeriksaan statis template, CSS, script, layout, dan aset font
 *   (cover, countdown, galeri/lightbox, tanpa set:html/inline/tracker/media).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  computeCountdown,
  padCountdownUnit,
  parseEventStartIso,
  parseEventStartWibMs,
} from './countdown';
import { normalizePublicInvitation } from './cms';
import { buildInvitationViewModel } from './view';
import { buildInvitationCsp } from './headers';

let passed = 0;
let failed = 0;

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`LULUS: ${description}`);
  } else {
    failed += 1;
    console.error(`GAGAL: ${description}${detail ? ` - ${detail}` : ''}`);
  }
}

function readRepo(rel: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
}

function fileExists(rel: string): boolean {
  return fs.existsSync(path.resolve(process.cwd(), rel));
}

// ---------------------------------------------------------------------------
// 1. Countdown WIB
// ---------------------------------------------------------------------------
{
  const start = parseEventStartWibMs('2026-12-27', '09.30');
  assert(
    'parseEventStartWibMs: tanggal+jam WIB → UTC absolut (02:30Z)',
    start === Date.UTC(2026, 11, 27, 2, 30, 0),
    String(start)
  );
  assert(
    'parseEventStartWibMs: jam kosong dianggap 00.00 WIB',
    parseEventStartWibMs('2026-12-27', '') === Date.UTC(2026, 11, 26, 17, 0, 0)
  );
  assert(
    'parseEventStartWibMs: format titik dua diterima',
    parseEventStartWibMs('2026-12-27', '09:30') === start
  );
  assert('parseEventStartWibMs: tanggal invalid → null', parseEventStartWibMs('2026-02-30', '09.30') === null);
  assert('parseEventStartWibMs: bulan invalid → null', parseEventStartWibMs('2026-13-01', '09.30') === null);
  assert('parseEventStartWibMs: jam invalid → null', parseEventStartWibMs('2026-12-27', '25.00') === null);
  assert('parseEventStartWibMs: tanggal kosong → null', parseEventStartWibMs('', '09.30') === null);

  const target = Date.UTC(2026, 11, 27, 2, 30, 0);
  const now = target - (1 * 86400 + 2 * 3600 + 3 * 60 + 4) * 1000;
  const upcoming = computeCountdown(target, now);
  assert(
    'computeCountdown: hari/jam/menit/detik tepat',
    upcoming.status === 'upcoming' &&
      upcoming.value.days === 1 &&
      upcoming.value.hours === 2 &&
      upcoming.value.minutes === 3 &&
      upcoming.value.seconds === 4,
    JSON.stringify(upcoming)
  );
  const atTarget = computeCountdown(target, target);
  assert(
    'computeCountdown: tepat di waktu acara → past (tanpa negatif)',
    atTarget.status === 'past' && atTarget.remainingMs === 0 && atTarget.value === null
  );
  const past = computeCountdown(target, target + 60_000);
  assert('computeCountdown: setelah acara → past', past.status === 'past' && past.value === null);
  const invalid = computeCountdown(Number.NaN, 0);
  assert('computeCountdown: target invalid → invalid', invalid.status === 'invalid');

  assert('padCountdownUnit: 2 digit & aman untuk negatif', padCountdownUnit(7) === '07' && padCountdownUnit(-3) === '00' && padCountdownUnit(12) === '12');
  assert('parseEventStartIso: ISO valid', parseEventStartIso('2026-12-27T02:30:00.000Z') === target);
  assert('parseEventStartIso: kosong/invalid → null', parseEventStartIso('') === null && parseEventStartIso('bukan-tanggal') === null);
}

// ---------------------------------------------------------------------------
// 2. View model eventStartIso turunan
// ---------------------------------------------------------------------------
{
  const dto = normalizePublicInvitation({
    customer_slug: 'bunda-ani',
    template_id: 'kala-01',
    event_title: 'Ulang Tahun Kala',
    celebrated_name: 'Alya',
    event_date: '2026-12-27',
    event_time: '09.30',
    location_name: 'Surabaya',
    maps_url: 'https://maps.app.goo.gl/abc123',
    opening_text: 'Dengan penuh syukur',
    greeting_text: 'Doa terbaik',
    closing_text: 'Sampai jumpa',
    photos: [{ alt: 'Foto utama', url: '/media/1.webp' }],
  });
  const view = buildInvitationViewModel({ dto, origin: 'https://kalababyspa.com', runtimeEnv: {} });
  assert(
    'view model: eventStartIso turunan WIB',
    view.eventStartIso === '2026-12-27T02:30:00.000Z',
    view.eventStartIso
  );
  const noDate = buildInvitationViewModel({
    dto: normalizePublicInvitation({ ...dto, event_date: null }),
    origin: 'https://kalababyspa.com',
    runtimeEnv: {},
  });
  assert('view model: tanpa tanggal → eventStartIso kosong', noDate.eventStartIso === '');
}

// ---------------------------------------------------------------------------
// 3. Pemeriksaan statis template, CSS, script, layout, font
// ---------------------------------------------------------------------------
{
  const tplSrc = readRepo('apps/web-kala/src/components/invitations/InvitationTemplate.astro');
  const cssSrc = readRepo('apps/web-kala/src/styles/invitation.css');
  const layoutSrc = readRepo('apps/web-kala/src/layouts/InvitationLayout.astro');
  const scriptSrc = readRepo('apps/web-kala/src/scripts/undangan-invitation.ts');
  const formSrc = readRepo('apps/web-kala/src/components/invitations/RsvpForm.astro');
  const statusSrc = readRepo('apps/web-kala/src/components/invitations/InvitationStatus.astro');

  assert('template: cover gate dengan Buka Undangan & anchor konten', tplSrc.includes('data-cover') && tplSrc.includes('Buka Undangan') && tplSrc.includes('href="#konten-undangan"') && tplSrc.includes('aria-label="Buka undangan"'));
  assert('template: cover menampilkan sapaan tamu + catatan nama', tplSrc.includes('Kepada Yth.') && tplSrc.includes('Mohon maaf bila ada kesalahan penulisan nama') && tplSrc.includes('view.guestDisplay'));
  assert('CSS: cover fixed fullscreen viewport dengan z-index tinggi', /\.inv-cover\s*\{[^}]*position:\s*fixed/s.test(cssSrc) && /\.inv-cover\s*\{[^}]*inset:\s*0/s.test(cssSrc) && /\.inv-cover\s*\{[^}]*z-index:\s*\d+/s.test(cssSrc));
  assert('CSS: scroll dikunci via :has(.inv-cover) + overflow hidden (bukan global tanpa cover)', /html:has\(\.inv-cover[^{]*\{[^}]*overflow:\s*hidden/s.test(cssSrc) && /body:has\(\.inv-cover[^{]*\{[^}]*overflow:\s*hidden/s.test(cssSrc) && !/\.invitation-body\s*\{[^}]*overflow:\s*hidden/s.test(cssSrc));
  assert('CSS: gate unlock saat .is-opened/[hidden] dan fallback no-JS #konten-undangan:target', cssSrc.includes('.inv-cover:not(.is-opened):not([hidden])') && /#konten-undangan:target\)[^{]*\{[^}]*overflow:\s*auto/s.test(cssSrc) && /body:has\(#konten-undangan:target\)\s+\.inv-cover[^{]*\{[^}]*display:\s*none/s.test(cssSrc));
  assert('status 404/410/503 tidak punya cover (tidak ikut terkunci)', !statusSrc.includes('inv-cover') && !statusSrc.includes('data-cover') && statusSrc.includes('bodyClass="invitation-body--status"'));
  assert('template: label & section profil Yang Dirayakan', tplSrc.includes('Yang Dirayakan') && tplSrc.includes('inv-profile'));
  assert('template: countdown pakai data-* tanpa inline script', tplSrc.includes('data-countdown') && tplSrc.includes('data-event-start={view.eventStartIso}') && tplSrc.includes('Acara telah berlangsung') && tplSrc.includes('Hari') && tplSrc.includes('Detik'));
  assert('template: galeri + lightbox <dialog> + fallback link tab baru', tplSrc.includes('id="galeri"') && tplSrc.includes('data-lightbox-dialog') && tplSrc.includes('data-lightbox-close') && tplSrc.includes('target="_blank"') && tplSrc.includes('data-lightbox'));
  assert('template: tombol Buka Lokasi hanya dari mapsUrl dengan rel aman', tplSrc.includes('view.mapsUrl &&') && tplSrc.includes('Buka Lokasi') && tplSrc.includes('rel="noopener noreferrer"'));
  assert('template: RSVP memakai RsvpForm & RsvpList', tplSrc.includes("import RsvpForm from './RsvpForm.astro'") && tplSrc.includes("import RsvpList from './RsvpList.astro'") && tplSrc.includes('<RsvpForm') && tplSrc.includes('<RsvpList'));
  assert('template: footer Kala & ctaClickPath', tplSrc.includes('Undangan digital oleh Kala') && tplSrc.includes('view.ctaClickPath'));
  assert('template: script dibundel via import (bukan is:inline)', tplSrc.includes("import '../../scripts/undangan-invitation'") && !tplSrc.includes('is:inline'));
  assert('template: tanpa set:html/innerHTML/style=/onclick=/audio/video/iframe/BaseLayout', !tplSrc.includes('set:html') && !tplSrc.includes('innerHTML') && !/style=/.test(tplSrc) && !/onclick=/.test(tplSrc) && !/<audio/i.test(tplSrc) && !/<video/i.test(tplSrc) && !/<iframe/i.test(tplSrc) && !tplSrc.includes('BaseLayout'));
  assert('template: tanpa tracker/Google Fonts', !/googletagmanager|google-analytics|clarity\.ms|tracker\.js|fonts\.googleapis|fonts\.gstatic/i.test(tplSrc));

  assert('CSS: @font-face Cormorant Garamond self-host + fallback Georgia', cssSrc.includes("font-family: 'Cormorant Garamond'") && cssSrc.includes("/fonts/cormorant-garamond-latin.woff2") && cssSrc.includes('Georgia'));
  assert('CSS: tanpa impor/font eksternal', !/@import/.test(cssSrc) && !/fonts\.googleapis|fonts\.gstatic|https?:\/\//i.test(cssSrc));
  assert('CSS: cover 100svh, countdown, lightbox, reduced-motion, hidden', cssSrc.includes('100svh') && cssSrc.includes('.inv-countdown') && cssSrc.includes('.inv-lightbox') && cssSrc.includes('prefers-reduced-motion') && cssSrc.includes('[hidden]'));

  assert('layout: preload font serif baru', layoutSrc.includes('/fonts/cormorant-garamond-latin.woff2') && layoutSrc.includes('rel="preload"'));
  assert('layout: tanpa script/tracker/BaseLayout', !/<script/i.test(layoutSrc) && !/googletagmanager|google-analytics|clarity|tracker\.js/i.test(layoutSrc) && !/<BaseLayout|from ['"][^'"]*BaseLayout/.test(layoutSrc));

  assert('script undangan: memakai helper countdown + textContent', scriptSrc.includes('computeCountdown') && scriptSrc.includes('parseEventStartIso') && scriptSrc.includes('textContent'));
  assert('script undangan: impor helper bersama agar bundle eksternal (tidak di-inline CSP)', scriptSrc.includes("from '../lib/invitations/format'") && scriptSrc.includes('collapseWhitespace('));
  assert('script undangan: tanpa innerHTML/set:html/console/storage/cookie/network', !scriptSrc.includes('innerHTML') && !scriptSrc.includes('set:html') && !scriptSrc.includes('insertAdjacentHTML') && !scriptSrc.includes('console.') && !scriptSrc.includes('localStorage') && !scriptSrc.includes('sessionStorage') && !scriptSrc.includes('document.cookie') && !scriptSrc.includes('fetch(') && !scriptSrc.includes('XMLHttpRequest'));
  assert('script undangan: defensif + lightbox dialog + reduced motion', scriptSrc.includes('if (!cover || !openButton) return') && scriptSrc.includes('showModal') && scriptSrc.includes('prefers-reduced-motion'));
  assert('script undangan: klik gate menandai is-opened, sembunyikan cover, fokus konten', scriptSrc.includes("cover.classList.add('is-opened')") && scriptSrc.includes('cover.hidden = true') && scriptSrc.includes('content.focus(') && scriptSrc.includes("document.querySelector<HTMLElement>('[data-cover-open]')"));

  assert('RsvpForm: kontrak consent/honeypot/privasi tetap', formSrc.includes('name="consent"') && formSrc.includes('type="checkbox"') && formSrc.includes('required') && formSrc.includes('name="website"') && formSrc.includes('href="/kebijakan-privasi"') && formSrc.includes('action="/undangan/api/rsvp"'));

  assert('font: file WOFF2 + lisensi OFL tersedia', fileExists('apps/web-kala/public/fonts/cormorant-garamond-latin.woff2') && fileExists('apps/web-kala/public/fonts/OFL-CormorantGaramond.txt'));
  const fontReadme = readRepo('apps/web-kala/public/fonts/README.md');
  assert('font: README mencatat Cormorant Garamond & sumber', fontReadme.includes('Cormorant Garamond') && fontReadme.includes('cormorant-garamond-latin.woff2'));

  const csp = buildInvitationCsp({ runtimeEnv: {} });
  assert('CSP tetap ketat (self, tanpa unsafe-inline, tanpa fonts eksternal)', csp.includes("script-src 'self'") && csp.includes("style-src 'self'") && csp.includes("font-src 'self'") && !csp.includes('unsafe-inline') && !csp.includes('fonts.googleapis') && !csp.includes('fonts.gstatic'));
}

console.log(`\nHasil UI undangan: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
