/**
 * Test helper UI/UX & registry 8 template undangan Kala:
 * - Perhitungan countdown WIB (murni, tanpa DOM).
 * - Proyeksi `eventStartIso` di view model.
 * - Pemeriksaan statis registry, komponen template bersama, 8 file template,
 *   CSS tema, script, layout, dan aset font (cover, countdown, galeri/lightbox,
 *   tanpa set:html/inline/tracker/audio/video/iframe).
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
import { TEMPLATE_DEFINITIONS, TEMPLATE_IDS, normalizeTemplateId } from './templates';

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
// 2. View model eventStartIso turunan + field baru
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
    tagline: 'Tagline singkat',
    quote_text: 'Kutipan',
    quote_source: 'Sumber',
    dress_code: 'Putih',
    photos: [{ alt: 'Foto utama', url: '/media/1.webp' }],
  });
  const view = buildInvitationViewModel({ dto, origin: 'https://kalababyspa.com', runtimeEnv: {} });
  assert(
    'view model: eventStartIso turunan WIB',
    view.eventStartIso === '2026-12-27T02:30:00.000Z',
    view.eventStartIso
  );
  assert(
    'view model: field opsional baru diteruskan',
    view.tagline === 'Tagline singkat' &&
      view.quoteText === 'Kutipan' &&
      view.quoteSource === 'Sumber' &&
      view.dressCode === 'Putih'
  );
  const noDate = buildInvitationViewModel({
    dto: normalizePublicInvitation({ ...dto, event_date: null }),
    origin: 'https://kalababyspa.com',
    runtimeEnv: {},
  });
  assert('view model: tanpa tanggal → eventStartIso kosong', noDate.eventStartIso === '');
  const unknownTpl = buildInvitationViewModel({
    dto: { ...dto, template_id: 'tidak-dikenal' },
    origin: 'https://kalababyspa.com',
    runtimeEnv: {},
  });
  assert('view model: template asing fallback kala-01', unknownTpl.templateId === 'kala-01');
}

// ---------------------------------------------------------------------------
// 3. Pemeriksaan statis registry, 8 template, CSS, script, layout, font
// ---------------------------------------------------------------------------
{
  const wrapperSrc = readRepo('apps/web-kala/src/components/invitations/InvitationTemplate.astro');
  const sectionsSrc = readRepo('apps/web-kala/src/components/invitations/templates/InvitationSections.astro');
  const cssSrc = readRepo('apps/web-kala/src/styles/invitation.css');
  const layoutSrc = readRepo('apps/web-kala/src/layouts/InvitationLayout.astro');
  const scriptSrc = readRepo('apps/web-kala/src/scripts/undangan-invitation.ts');
  const formSrc = readRepo('apps/web-kala/src/components/invitations/RsvpForm.astro');
  const statusSrc = readRepo('apps/web-kala/src/components/invitations/InvitationStatus.astro');

  // Registry & 8 file template
  assert('registry template: 8 ID & 8 nama Kala', TEMPLATE_IDS.length === 8 && TEMPLATE_DEFINITIONS.length === 8);
  const templateFiles: Array<[string, string]> = [
    ['kala-01', 'KalaLembut'],
    ['kala-02', 'KalaMalam'],
    ['kala-03', 'KalaKlasik'],
    ['kala-04', 'KalaEditorial'],
    ['kala-05', 'KalaBotanikal'],
    ['kala-06', 'KalaAtelier'],
    ['kala-07', 'KalaRomantis'],
    ['kala-08', 'KalaSinematik'],
  ];
  let allTemplateFilesOk = true;
  for (const [id, name] of templateFiles) {
    const rel = `apps/web-kala/src/components/invitations/templates/${name}.astro`;
    if (!fileExists(rel)) {
      allTemplateFilesOk = false;
      continue;
    }
    const src = readRepo(rel);
    const ok =
      src.includes(`templateId="${id}"`) &&
      src.includes("import InvitationSections from './InvitationSections.astro'") &&
      !src.includes('set:html') &&
      !src.includes('innerHTML') &&
      !/style=/.test(src) &&
      !/onclick=/.test(src) &&
      !/<audio/i.test(src) &&
      !/<video/i.test(src) &&
      !/<iframe/i.test(src) &&
      !/googletagmanager|google-analytics|clarity\.ms|tracker\.js|fonts\.googleapis/i.test(src);
    if (!ok) allTemplateFilesOk = false;
  }
  assert('8 file template ada & bersih (tanpa set:html/inline/tracker/media)', allTemplateFilesOk);
  assert(
    'registry memilih 8 template + fallback kala-01',
    wrapperSrc.includes("'kala-01': KalaLembut") &&
      wrapperSrc.includes("'kala-08': KalaSinematik") &&
      wrapperSrc.includes('normalizeTemplateId(view.templateId)') &&
      wrapperSrc.includes('|| KalaLembut')
  );
  assert(
    'semua template memakai komponen bersama (cover gate, countdown, galeri, RSVP, footer)',
    sectionsSrc.includes('data-cover') &&
      sectionsSrc.includes('Buka Undangan') &&
      sectionsSrc.includes('href="#konten-undangan"') &&
      sectionsSrc.includes('aria-label="Buka undangan"') &&
      sectionsSrc.includes('Kepada Yth.') &&
      sectionsSrc.includes('Mohon maaf bila ada kesalahan penulisan nama') &&
      sectionsSrc.includes('view.guestDisplay') &&
      sectionsSrc.includes('Yang Dirayakan') &&
      sectionsSrc.includes('data-countdown') &&
      sectionsSrc.includes('data-event-start={view.eventStartIso}') &&
      sectionsSrc.includes('Acara telah berlangsung') &&
      sectionsSrc.includes('id="galeri"') &&
      sectionsSrc.includes('data-lightbox-dialog') &&
      sectionsSrc.includes('data-lightbox-close') &&
      sectionsSrc.includes('data-lightbox') &&
      sectionsSrc.includes('Buka Lokasi') &&
      sectionsSrc.includes('rel="noopener noreferrer"') &&
      sectionsSrc.includes("import RsvpForm from '../RsvpForm.astro'") &&
      sectionsSrc.includes("import RsvpList from '../RsvpList.astro'") &&
      sectionsSrc.includes('<RsvpForm') &&
      sectionsSrc.includes('<RsvpList') &&
      sectionsSrc.includes('Undangan digital oleh Kala') &&
      sectionsSrc.includes('view.ctaClickPath') &&
      sectionsSrc.includes("import '../../../scripts/undangan-invitation'") &&
      !sectionsSrc.includes('is:inline')
  );
  assert(
    'shared sections: dukung field baru (tagline, kutipan, dress code) & fallback kosong',
    sectionsSrc.includes('view.tagline') &&
      sectionsSrc.includes('view.quoteText &&') &&
      sectionsSrc.includes('view.quoteSource') &&
      sectionsSrc.includes('view.dressCode &&') &&
      sectionsSrc.includes('inv-quote') &&
      sectionsSrc.includes('inv-dresscode')
  );
  assert(
    'shared sections: tanpa set:html/innerHTML/style=/onclick=/audio/video/iframe/BaseLayout',
    !sectionsSrc.includes('set:html') &&
      !sectionsSrc.includes('innerHTML') &&
      !/style=/.test(sectionsSrc) &&
      !/onclick=/.test(sectionsSrc) &&
      !/<audio/i.test(sectionsSrc) &&
      !/<video/i.test(sectionsSrc) &&
      !/<iframe/i.test(sectionsSrc) &&
      !sectionsSrc.includes('BaseLayout')
  );
  assert('shared sections: tanpa tracker/Google Fonts', !/googletagmanager|google-analytics|clarity\.ms|tracker\.js|fonts\.googleapis|fonts\.gstatic/i.test(sectionsSrc));

  // CSS
  assert(
    'CSS: cover fixed fullscreen viewport dengan z-index tinggi',
    /\.inv-cover\s*\{[^}]*position:\s*fixed/s.test(cssSrc) &&
      /\.inv-cover\s*\{[^}]*inset:\s*0/s.test(cssSrc) &&
      /\.inv-cover\s*\{[^}]*z-index:\s*\d+/s.test(cssSrc)
  );
  assert(
    'CSS: scroll dikunci via :has(.inv-cover) + overflow hidden (bukan global tanpa cover)',
    /html:has\(\.inv-cover[^{]*\{[^}]*overflow:\s*hidden/s.test(cssSrc) &&
      /body:has\(\.inv-cover[^{]*\{[^}]*overflow:\s*hidden/s.test(cssSrc) &&
      !/\.invitation-body\s*\{[^}]*overflow:\s*hidden/s.test(cssSrc)
  );
  assert(
    'CSS: gate unlock saat .is-opened/[hidden] dan fallback no-JS #konten-undangan:target',
    cssSrc.includes('.inv-cover:not(.is-opened):not([hidden])') &&
      /#konten-undangan:target\)[^{]*\{[^}]*overflow:\s*auto/s.test(cssSrc) &&
      /body:has\(#konten-undangan:target\)\s+\.inv-cover[^{]*\{[^}]*display:\s*none/s.test(cssSrc)
  );
  assert('status 404/410/503 tidak punya cover (tidak ikut terkunci)', !statusSrc.includes('inv-cover') && !statusSrc.includes('data-cover') && statusSrc.includes('bodyClass="invitation-body--status"'));
  assert(
    'CSS: 7 tema tambahan punya varian jelas (kala-02..kala-08)',
    ['kala-02', 'kala-03', 'kala-04', 'kala-05', 'kala-06', 'kala-07', 'kala-08'].every((id) =>
      cssSrc.includes(`.inv--${id}`)
    )
  );
  assert('CSS: @font-face Cormorant Garamond & Pinyon Script self-host + fallback', cssSrc.includes("font-family: 'Cormorant Garamond'") && cssSrc.includes('/fonts/cormorant-garamond-latin.woff2') && cssSrc.includes("font-family: 'Pinyon Script'") && cssSrc.includes('/fonts/pinyon-script-latin.woff2') && cssSrc.includes('Georgia'));
  assert('CSS: tanpa impor/font eksternal', !/@import/.test(cssSrc) && !/fonts\.googleapis|fonts\.gstatic|https?:\/\//i.test(cssSrc));
  assert('CSS: cover 100svh, countdown, lightbox, reduced-motion, hidden', cssSrc.includes('100svh') && cssSrc.includes('.inv-countdown') && cssSrc.includes('.inv-lightbox') && cssSrc.includes('prefers-reduced-motion') && cssSrc.includes('[hidden]'));
  assert('CSS: style monogram editorial, bab sinematik, kutipan romantis, dress code', cssSrc.includes('.inv-monogram') && cssSrc.includes('.inv-chapter-num') && cssSrc.includes('.inv-quote__block') && cssSrc.includes('.inv-dresscode__text'));

  assert('layout: preload font serif & script', layoutSrc.includes('/fonts/cormorant-garamond-latin.woff2') && layoutSrc.includes('/fonts/pinyon-script-latin.woff2') && layoutSrc.includes('rel="preload"'));
  assert('layout: tanpa script/tracker/BaseLayout', !/<script/i.test(layoutSrc) && !/googletagmanager|google-analytics|clarity|tracker\.js/i.test(layoutSrc) && !/<BaseLayout|from ['"][^'"]*BaseLayout/.test(layoutSrc));

  assert('script undangan: memakai helper countdown + textContent', scriptSrc.includes('computeCountdown') && scriptSrc.includes('parseEventStartIso') && scriptSrc.includes('textContent'));
  assert('script undangan: impor helper bersama agar bundle eksternal (tidak di-inline CSP)', scriptSrc.includes("from '../lib/invitations/format'") && scriptSrc.includes('collapseWhitespace('));
  assert('script undangan: tanpa innerHTML/set:html/console/storage/cookie/network', !scriptSrc.includes('innerHTML') && !scriptSrc.includes('set:html') && !scriptSrc.includes('insertAdjacentHTML') && !scriptSrc.includes('console.') && !scriptSrc.includes('localStorage') && !scriptSrc.includes('sessionStorage') && !scriptSrc.includes('document.cookie') && !scriptSrc.includes('fetch(') && !scriptSrc.includes('XMLHttpRequest'));
  assert('script undangan: defensif + lightbox dialog + reduced motion', scriptSrc.includes('if (!cover || !openButton) return') && scriptSrc.includes('showModal') && scriptSrc.includes('prefers-reduced-motion'));
  assert('script undangan: klik gate menandai is-opened, sembunyikan cover, fokus konten', scriptSrc.includes("cover.classList.add('is-opened')") && scriptSrc.includes('cover.hidden = true') && scriptSrc.includes('content.focus(') && scriptSrc.includes("document.querySelector<HTMLElement>('[data-cover-open]')"));

  assert('RsvpForm: kontrak consent/honeypot/privasi tetap', formSrc.includes('name="consent"') && formSrc.includes('type="checkbox"') && formSrc.includes('required') && formSrc.includes('name="website"') && formSrc.includes('href="/kebijakan-privasi"') && formSrc.includes('action="/undangan/api/rsvp"'));

  assert('font: file WOFF2 + lisensi OFL tersedia (termasuk Pinyon Script)', fileExists('apps/web-kala/public/fonts/cormorant-garamond-latin.woff2') && fileExists('apps/web-kala/public/fonts/OFL-CormorantGaramond.txt') && fileExists('apps/web-kala/public/fonts/pinyon-script-latin.woff2') && fileExists('apps/web-kala/public/fonts/OFL-PinyonScript.txt'));
  const fontReadme = readRepo('apps/web-kala/public/fonts/README.md');
  assert('font: README mencatat Cormorant Garamond, Pinyon Script & sumber', fontReadme.includes('Cormorant Garamond') && fontReadme.includes('cormorant-garamond-latin.woff2') && fontReadme.includes('Pinyon Script') && fontReadme.includes('OFL-PinyonScript.txt'));

  const csp = buildInvitationCsp({ runtimeEnv: {} });
  assert('CSP tetap ketat (self, tanpa unsafe-inline, tanpa fonts eksternal)', csp.includes("script-src 'self'") && csp.includes("style-src 'self'") && csp.includes("font-src 'self'") && !csp.includes('unsafe-inline') && !csp.includes('fonts.googleapis') && !csp.includes('fonts.gstatic'));
  assert('normalizeTemplateId fallback', normalizeTemplateId(undefined) === 'kala-01' && normalizeTemplateId('kala-05') === 'kala-05');

  // Pratinjau live editor (mode preview template & CSS cover relatif)
  const previewRoute = 'apps/web-kala/src/pages/undangan/edit/pratinjau.astro';
  assert('route pratinjau live ada & SSR', fileExists(previewRoute) && readRepo(previewRoute).includes('export const prerender = false'));
  assert(
    'template mendukung mode preview tanpa mengubah perilaku publik',
    sectionsSrc.includes('preview?: boolean') &&
      sectionsSrc.includes('inv-cover--preview') &&
      sectionsSrc.includes('inv-rsvp__preview-note') &&
      !sectionsSrc.includes('set:html') &&
      !sectionsSrc.includes('innerHTML')
  );
  assert(
    'CSS: cover pratinjau relatif & tidak mengunci scroll',
    cssSrc.includes('.inv-cover.inv-cover--preview') &&
      /\.inv-cover\.inv-cover--preview\s*\{[^}]*position:\s*relative/s.test(cssSrc) &&
      cssSrc.includes('not(.inv-cover--preview)') &&
      !/\.invitation-body\s*\{[^}]*overflow:\s*hidden/s.test(cssSrc)
  );
  assert(
    'semua 8 template meneruskan prop preview ke InvitationSections',
    templateFiles.every(([, name]) =>
      readRepo(`apps/web-kala/src/components/invitations/templates/${name}.astro`).includes('preview={preview}')
    )
  );
}

// ---------------------------------------------------------------------------
// 4. Upgrade editorial & sistem animasi lightweight (tanpa library)
// ---------------------------------------------------------------------------
{
  const motionPath = 'apps/web-kala/src/scripts/undangan-motion.ts';
  const motionSrc = fileExists(motionPath) ? readRepo(motionPath) : '';
  const sectionsSrc = readRepo('apps/web-kala/src/components/invitations/templates/InvitationSections.astro');
  const cssSrc = readRepo('apps/web-kala/src/styles/invitation.css');
  const scriptSrc = readRepo('apps/web-kala/src/scripts/undangan-invitation.ts');
  const previewSrc = readRepo('apps/web-kala/src/scripts/undangan-preview.ts');

  assert('motion: modul mandiri ada tanpa library animasi eksternal', fileExists(motionPath) && !/\b(gsap|lenis|lottie|jquery|scrolltrigger|anime\.js)\b/i.test(motionSrc));
  assert(
    'motion: reveal/stagger via IntersectionObserver + kelas is-visible',
    motionSrc.includes('IntersectionObserver') &&
      motionSrc.includes("'is-visible'") &&
      motionSrc.includes('data-reveal') &&
      motionSrc.includes('data-reveal-delay')
  );
  assert(
    'motion: hiding hanya lewat .has-motion (tanpa JS/reduced-motion konten terlihat)',
    cssSrc.includes('.has-motion [data-reveal]') &&
      !/(^|\n)\s*\[data-reveal\]\s*\{[^}]*opacity:\s*0/s.test(cssSrc)
  );
  assert(
    'motion: parallax rAF + scroll/resize pasif + cache layout + berhenti saat hidden',
    motionSrc.includes('requestAnimationFrame') &&
      motionSrc.includes('passive: true') &&
      motionSrc.includes('getBoundingClientRect') &&
      motionSrc.includes('document.hidden') &&
      motionSrc.includes('--inv-parallax') &&
      motionSrc.includes('visibilitychange')
  );
  assert(
    'motion: hormati prefers-reduced-motion di JS & CSS (parallax/ticker/ornamen)',
    motionSrc.includes('prefers-reduced-motion') &&
      cssSrc.includes('@media (prefers-reduced-motion: reduce)') &&
      cssSrc.includes('animation: none !important') &&
      cssSrc.includes('translate: none !important')
  );
  assert(
    'motion: tanpa innerHTML/set:html/eval/fetch/storage/iframe',
    !/innerHTML|set:html|insertAdjacentHTML|document\.write|eval\(|fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|<iframe/i.test(motionSrc)
  );
  assert(
    'sections: data-reveal/data-parallax, ticker aria-hidden, progress nav, tanpa inline style',
    sectionsSrc.includes('data-reveal') &&
      sectionsSrc.includes('data-reveal-delay') &&
      sectionsSrc.includes('data-parallax') &&
      sectionsSrc.includes('inv-ticker') &&
      sectionsSrc.includes('data-inv-ticker-item') &&
      sectionsSrc.includes('inv-nav__progress') &&
      !/style=/.test(sectionsSrc) &&
      !sectionsSrc.includes('is:inline') &&
      !/<audio|<video|<iframe/i.test(sectionsSrc)
  );
  assert(
    'CSS: tipografi editorial + ticker + reveal + lightbox + reduced-motion',
    cssSrc.includes('@keyframes inv-marquee') &&
      cssSrc.includes('@keyframes inv-lightbox-in') &&
      cssSrc.includes('.inv-ticker') &&
      cssSrc.includes('scaleX(var(--inv-progress') &&
      cssSrc.includes('translate3d') &&
      cssSrc.includes('will-change') &&
      cssSrc.includes('.inv--kala-04 .inv-section::before') &&
      cssSrc.includes('::first-letter')
  );
  assert(
    'script undangan: init motion + transisi countdown/lightbox tetap aman',
    scriptSrc.includes("from './undangan-motion'") &&
      scriptSrc.includes('initInvitationMotion') &&
      scriptSrc.includes('setCountdownText') &&
      scriptSrc.includes('el.animate(') &&
      scriptSrc.includes('is-closing') &&
      !scriptSrc.includes('innerHTML')
  );
  assert(
    'preview live: update ticker/kelas gerak galeri + refresh motion (tanpa merusak postMessage)',
    previewSrc.includes('refreshInvitationMotion') &&
      previewSrc.includes('data-inv-ticker-item') &&
      previewSrc.includes('setAllText') &&
      previewSrc.includes("setAttribute('data-reveal'") &&
      previewSrc.includes("setAttribute('data-parallax'") &&
      previewSrc.includes('event.origin !== window.location.origin')
  );
  assert(
    'layout & build: tanpa script inline; dependensi animasi hanya GSAP lazy (tanpa Lenis/Lottie/jQuery/ScrollSmoother)',
    !readRepo('apps/web-kala/src/layouts/InvitationLayout.astro').includes('<script') &&
      /"gsap"\s*:\s*"\^3\.15\.1"/.test(readRepo('apps/web-kala/package.json')) &&
      !/"lenis"|"lottie"|"jquery"|"scrollsmoother"/i.test(readRepo('apps/web-kala/package.json'))
  );
}

// ---------------------------------------------------------------------------
// 5. Enhancement GSAP + ScrollTrigger + SplitText (lazy, progressive)
// ---------------------------------------------------------------------------
{
  const proPath = 'apps/web-kala/src/scripts/undangan-motion-pro.ts';
  const proSrc = fileExists(proPath) ? readRepo(proPath) : '';
  const invitationSrc = readRepo('apps/web-kala/src/scripts/undangan-invitation.ts');
  const motionSrc = readRepo('apps/web-kala/src/scripts/undangan-motion.ts');
  const sectionsSrc = readRepo('apps/web-kala/src/components/invitations/templates/InvitationSections.astro');
  const cssSrc = readRepo('apps/web-kala/src/styles/invitation.css');
  const previewSrc = readRepo('apps/web-kala/src/scripts/undangan-preview.ts');
  const pkgSrc = readRepo('apps/web-kala/package.json');

  assert(
    'gsap: dependency workspace web-kala ^3.15.1 (lisensi standar no-charge)',
    /"gsap"\s*:\s*"\^3\.15\.1"/.test(pkgSrc)
  );
  assert(
    'pro module ada & memakai gsap/ScrollTrigger/SplitText + registerPlugin + API init/refresh',
    fileExists(proPath) &&
      /from ['"]gsap['"]/.test(proSrc) &&
      proSrc.includes("from 'gsap/ScrollTrigger'") &&
      proSrc.includes("from 'gsap/SplitText'") &&
      proSrc.includes('registerPlugin') &&
      proSrc.includes('export function initMotionPro') &&
      proSrc.includes('export function refreshMotionPro') &&
      proSrc.includes("aria: 'auto'")
  );
  assert(
    'entry baseline: tanpa static import gsap; hanya dynamic import modul pro setelah load/idle',
    !/from ['"]gsap|from ['"]\.\/undangan-motion-pro['"]/i.test(invitationSrc) &&
      invitationSrc.includes("import('./undangan-motion-pro')") &&
      invitationSrc.includes('initMotionPro') &&
      invitationSrc.includes('requestIdleCallback') &&
      invitationSrc.includes('prefersReducedMotion') &&
      invitationSrc.includes("addEventListener('load'")
  );
  assert(
    'loader menghormati reduced-motion + saveData/2G dan aman bila import gagal',
    invitationSrc.includes('connectionIsConstrained') &&
      invitationSrc.includes('saveData') &&
      invitationSrc.includes('effectiveType') &&
      invitationSrc.includes('2g$/i') &&
      invitationSrc.includes('if (prefersReducedMotion() || connectionIsConstrained() || motionProDisabled()) return') &&
      invitationSrc.includes("getAttribute('data-inv-motion') === 'off'") &&
      invitationSrc.includes('.catch(') &&
      !invitationSrc.includes("import('../scripts/undangan-motion-pro')")
  );
  assert(
    'pro: efek wajib tersedia (intro cover, split heading, pin galeri, layered parallax, mask, chapter scrub, tilt, ticker, ambient, exit cover)',
    proSrc.includes('setupCoverIntro') &&
      proSrc.includes('setupSplitHeadings') &&
      proSrc.includes('setupGalleryScene') &&
      proSrc.includes('window.innerHeight * 0.75') &&
      proSrc.includes('pin: true') &&
      proSrc.includes('pinSpacing: true') &&
      proSrc.includes('setupCoverParallax') &&
      proSrc.includes('setupMaskReveals') &&
      proSrc.includes('setupSectionScrub') &&
      proSrc.includes('setupPointerTilt') &&
      proSrc.includes('setupTicker') &&
      proSrc.includes('setupAmbient') &&
      proSrc.includes('animateCoverExit') &&
      proSrc.includes('quickTo') &&
      proSrc.includes("start: 'top 82%'") &&
      proSrc.includes('ScrollTrigger.batch') &&
      proSrc.includes('ignoreMobileResize: true')
  );
  assert(
    'pro: preview skip SplitText/pin/tilt + refresh aman tanpa duplikasi',
    proSrc.includes('previewMode') &&
      proSrc.includes('if (preview) {') &&
      proSrc.includes('!preview &&') &&
      proSrc.includes('if (previewMode) return;') &&
      proSrc.includes('revertSplits()') &&
      proSrc.includes('ScrollTrigger.refresh()') &&
      proSrc.includes('data-pro-mask') &&
      proSrc.includes('setupMaskReveals(activeRoot, previewMode, pinActive)')
  );
  assert(
    'pro: fallback & cleanup (has-gsap hanya setelah siap, teardown pulihkan visible, pagehide, reduced-motion change)',
    proSrc.includes("classList.add('has-gsap')") &&
      proSrc.includes("classList.remove('has-gsap')") &&
      proSrc.includes('teardownMotionPro') &&
      proSrc.includes("removeAttribute('style')") &&
      proSrc.includes("addEventListener('pagehide'") &&
      proSrc.includes("addEventListener('change'") &&
      proSrc.includes('if (prefersReducedMotion()) return') &&
      proSrc.includes('try {') &&
      proSrc.includes('} catch {') &&
      proSrc.includes('clearProps')
  );
  assert(
    'template: atribut data-* deklaratif efek ada (berlaku 8 template via komponen bersama)',
    sectionsSrc.includes('data-scene="cover"') &&
      sectionsSrc.includes('data-cover-intro') &&
      sectionsSrc.includes('data-intro-item="eyebrow"') &&
      sectionsSrc.includes('data-intro-item="title"') &&
      sectionsSrc.includes('data-intro-item="card"') &&
      sectionsSrc.includes('data-intro-item="cta"') &&
      sectionsSrc.includes('data-split-heading') &&
      sectionsSrc.includes('data-scene="gallery"') &&
      sectionsSrc.includes('data-gallery-card') &&
      sectionsSrc.includes('data-mask-reveal') &&
      sectionsSrc.includes('data-gsap-tilt') &&
      sectionsSrc.includes('data-chapter-num') &&
      sectionsSrc.includes('data-divider') &&
      sectionsSrc.includes('data-gsap-parallax') &&
      sectionsSrc.includes('data-gsap-ticker') &&
      sectionsSrc.includes('data-ambient-dot') &&
      sectionsSrc.includes('data-ambient')
  );
  assert(
    'pro: keamanan — tanpa innerHTML/set:html/eval/fetch/storage/CDN/audio/video/iframe/scroll-jacking',
    !/innerHTML|set:html|insertAdjacentHTML|document\.write|eval\(|fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|<iframe|<audio|<video|https?:\/\/|ScrollSmoother|Lenis/i.test(proSrc)
  );
  assert(
    'CSS: enhancement has-gsap, cover exit, ambient, fallback/reduced-motion tetap utuh',
    cssSrc.includes('.has-gsap') &&
      cssSrc.includes('.inv-cover.is-opened.is-gsap-opening') &&
      cssSrc.includes('.inv-ambient__dot') &&
      cssSrc.includes('.has-gsap .inv-cover__bg') &&
      cssSrc.includes('.has-gsap [data-split-heading]') &&
      cssSrc.includes('@media (prefers-reduced-motion: reduce)') &&
      cssSrc.includes('animation: none')
  );
  assert(
    'preview live: refresh pro hanya bila has-gsap aktif (tidak memaksa load saat reduced/saveData)',
    previewSrc.includes('refreshMotionProIfActive') &&
      previewSrc.includes("classList.contains('has-gsap')") &&
      previewSrc.includes("import('./undangan-motion-pro')") &&
      previewSrc.includes('refreshInvitationMotion')
  );
  assert(
    'cover exit bridge: tanpa listener ganda & fallback 360 ms tetap ada',
    motionSrc.includes('setCoverExitAnimator') &&
      motionSrc.includes('runCoverExit') &&
      invitationSrc.includes('if (!runCoverExit(cover, focusContent))') &&
      invitationSrc.includes('window.setTimeout(focusContent, 360)') &&
      (invitationSrc.match(/openButton\.addEventListener\('click'/g) || []).length === 1 &&
      !proSrc.includes("data-cover-open")
  );
}

console.log(`\nHasil UI undangan: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
