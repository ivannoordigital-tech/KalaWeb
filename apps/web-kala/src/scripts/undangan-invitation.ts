/**
 * Interaksi ringan template undangan Kala:
 * - Cover gate: sampul fixed mengunci scroll (CSS :has) sampai "Buka Undangan"
 *   diklik; klik menandai is-opened (membuka kunci), menyembunyikan sampul,
 *   lalu fokus ke konten.
 * - Countdown acara (WIB absolut) dengan fallback tanpa JS = tanggal/jam statis.
 * - Lightbox galeri memakai <dialog> native; tanpa JS tautan membuka foto di tab baru.
 *
 * Fungsi `initCountdown` & `initLightbox` diekspor agar dapat dipanggil ulang oleh
 * skrip pratinjau live (`undangan-preview.ts`) tanpa membuat timer/listener ganda.
 *
 * Tanpa penyimpanan data di browser, tanpa request jaringan, tanpa injeksi HTML
 * mentah (semua teks via textContent), dan aman bila elemen tidak ada.
 */
import {
  computeCountdown,
  padCountdownUnit,
  parseEventStartIso,
} from '../lib/invitations/countdown';
// Helper bersama ini juga dipakai script editor/RSVP → Vite memecahnya ke chunk
// bersama sehingga bundle template diekspor sebagai `/_astro/*.js` eksternal.
// Script kecil tanpa import akan di-inline Astro dan diblokir CSP `script-src 'self'`.
import { collapseWhitespace } from '../lib/invitations/format';
import { initInvitationMotion, runCoverExit } from './undangan-motion';

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function setText(el: HTMLElement | null, text: string): void {
  if (el) el.textContent = text;
}

/** Perbarui digit countdown dengan transisi opacity/transform ringan. */
function setCountdownText(el: HTMLElement | null, text: string): void {
  if (!el || el.textContent === text) return;
  const changed = Boolean(el.textContent);
  el.textContent = text;
  if (!changed || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate(
    [
      { opacity: 0.25, transform: 'translate3d(0, -0.18em, 0)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ],
    { duration: 240, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
  );
}

function initCover(): void {
  const cover = document.querySelector<HTMLElement>('[data-cover]');
  const openButton = document.querySelector<HTMLElement>('[data-cover-open]');
  const content = document.getElementById('konten-undangan');
  if (!cover || !openButton) return;

  let opening = false;
  openButton.addEventListener('click', (event) => {
    event.preventDefault();
    if (opening) return;
    opening = true;
    const reduced = prefersReducedMotion();
    cover.classList.add('is-opened');

    const focusContent = () => {
      opening = false;
      cover.hidden = true;
      cover.classList.remove('is-opened');
      cover.classList.remove('is-gsap-opening');
      if (content) {
        content.scrollIntoView({ behavior: 'auto', block: 'start' });
        content.focus({ preventScroll: true });
      }
    };

    if (reduced) {
      focusContent();
      return;
    }

    if (content) content.scrollIntoView({ behavior: 'auto', block: 'start' });
    // Enhancement pro (bila sudah termuat) mengambil alih timeline keluar;
    // fallback transisi CSS tetap ~360 ms bila belum/tidak tersedia.
    if (!runCoverExit(cover, focusContent)) {
      window.setTimeout(focusContent, 360);
    }
  });
}

let countdownTimerId: number | null = null;
let countdownGeneration = 0;

function stopCountdownTimer(): void {
  if (countdownTimerId !== null) {
    window.clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
}

export function initCountdown(): void {
  // Hentikan timer lama agar tidak ada timer ganda saat data acara berubah.
  stopCountdownTimer();
  countdownGeneration += 1;
  const generation = countdownGeneration;

  const root = document.querySelector<HTMLElement>('[data-countdown]');
  if (!root) return;

  const targetMs = parseEventStartIso(root.dataset.eventStart);
  if (targetMs === null) {
    root.hidden = true;
    return;
  }

  const grid = root.querySelector<HTMLElement>('[data-countdown-grid]');
  const past = root.querySelector<HTMLElement>('[data-countdown-past]');
  const days = root.querySelector<HTMLElement>('[data-countdown-days]');
  const hours = root.querySelector<HTMLElement>('[data-countdown-hours]');
  const minutes = root.querySelector<HTMLElement>('[data-countdown-minutes]');
  const seconds = root.querySelector<HTMLElement>('[data-countdown-seconds]');

  const render = (): boolean => {
    if (generation !== countdownGeneration) return false;
    const result = computeCountdown(targetMs, Date.now());
    if (result.status === 'invalid') {
      root.hidden = true;
      return false;
    }

    root.hidden = false;
    if (result.status === 'past') {
      if (grid) grid.hidden = true;
      if (past) past.hidden = false;
      return false;
    }

    if (grid) grid.hidden = false;
    if (past) past.hidden = true;
    setCountdownText(days, padCountdownUnit(result.value.days));
    setCountdownText(hours, padCountdownUnit(result.value.hours));
    setCountdownText(minutes, padCountdownUnit(result.value.minutes));
    setCountdownText(seconds, padCountdownUnit(result.value.seconds));
    return true;
  };

  if (render()) {
    if (generation !== countdownGeneration) return;
    countdownTimerId = window.setInterval(() => {
      if (!render() && generation === countdownGeneration) stopCountdownTimer();
    }, 1000);
  }
}

interface LightboxState {
  dialog: HTMLDialogElement;
  image: HTMLImageElement | null;
  caption: HTMLElement | null;
  closeButton: HTMLButtonElement | null;
  lastTrigger: HTMLAnchorElement | null;
}

let lightboxState: LightboxState | null = null;
let lightboxClosing = false;
let lightboxCloseTimer = 0;

export function initLightbox(): void {
  const dialog = document.querySelector<HTMLDialogElement>('[data-lightbox-dialog]');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const image = dialog.querySelector<HTMLImageElement>('[data-lightbox-img]');
  const caption = dialog.querySelector<HTMLElement>('[data-lightbox-caption]');
  const closeButton = dialog.querySelector<HTMLButtonElement>('[data-lightbox-close]');
  const triggers = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-lightbox]'));
  if (triggers.length === 0) return;

  if (!lightboxState || lightboxState.dialog !== dialog) {
    const state: LightboxState = {
      dialog,
      image,
      caption,
      closeButton,
      lastTrigger: null,
    };
    lightboxState = state;
    lightboxClosing = false;
    window.clearTimeout(lightboxCloseTimer);

    const close = () => {
      if (!dialog.open || lightboxClosing) return;
      if (prefersReducedMotion()) {
        dialog.close();
        return;
      }
      lightboxClosing = true;
      dialog.classList.add('is-closing');
      lightboxCloseTimer = window.setTimeout(() => {
        lightboxClosing = false;
        dialog.classList.remove('is-closing');
        if (dialog.open) dialog.close();
      }, 180);
    };

    if (closeButton) closeButton.addEventListener('click', close);

    // Klik di area backdrop (target = dialog itu sendiri) menutup lightbox.
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) close();
    });

    // Tombol Escape tetap ditangani native, tetapi beri animasi tutup halus.
    dialog.addEventListener('cancel', (event) => {
      if (prefersReducedMotion()) return;
      event.preventDefault();
      close();
    });

    dialog.addEventListener('close', () => {
      lightboxClosing = false;
      window.clearTimeout(lightboxCloseTimer);
      dialog.classList.remove('is-closing');
      if (state.lastTrigger) {
        state.lastTrigger.focus();
        state.lastTrigger = null;
      }
    });
  } else {
    lightboxState.image = image;
    lightboxState.caption = caption;
    lightboxState.closeButton = closeButton;
  }

  const state = lightboxState;
  for (const trigger of triggers) {
    if (trigger.dataset.lightboxBound === '1') continue;
    trigger.dataset.lightboxBound = '1';
    trigger.addEventListener('click', (event) => {
      const src = trigger.dataset.lightboxSrc || trigger.getAttribute('href') || '';
      if (!src) return;
      event.preventDefault();
      if (lightboxClosing) {
        lightboxClosing = false;
        window.clearTimeout(lightboxCloseTimer);
        state.dialog.classList.remove('is-closing');
      }
      state.lastTrigger = trigger;
      const altText = collapseWhitespace(trigger.dataset.lightboxAlt);
      const alt = altText || 'Foto undangan';
      if (state.image) {
        state.image.src = src;
        state.image.alt = alt;
      }
      setText(state.caption, altText);
      state.dialog.showModal();
      if (state.closeButton) state.closeButton.focus();
    });
  }
}

function connectionIsConstrained(): boolean {
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  const connection = nav.connection;
  if (!connection) return false;
  if (connection.saveData) return true;
  return /(^|-)2g$/i.test(String(connection.effectiveType || ''));
}

/**
 * Muat enhancement gerak pro secara lazy setelah first paint/idle.
 * - Tidak pernah dimuat saat prefers-reduced-motion atau koneksi hemat/2G.
 * - Kegagalan import diabaikan; baseline tetap berjalan tanpa error.
 */
function motionProDisabled(): boolean {
  if (document.documentElement.getAttribute('data-inv-motion') === 'off') return true;
  const root = document.querySelector<HTMLElement>('[data-inv]');
  return root?.getAttribute('data-inv-motion') === 'off';
}

function scheduleMotionPro(): void {
  if (typeof window === 'undefined') return;
  if (prefersReducedMotion() || connectionIsConstrained() || motionProDisabled()) return;

  const run = (): void => {
    if (prefersReducedMotion() || connectionIsConstrained() || motionProDisabled()) return;
    const start = (): void => {
      import('./undangan-motion-pro')
        .then((mod) => {
          try {
            const root = document.querySelector<HTMLElement>('[data-inv]');
            mod.initMotionPro(root || document.documentElement);
          } catch {
            // Biarkan baseline tetap berjalan.
          }
        })
        .catch(() => {
          // Chunk gagal dimuat (offline/CSP): baseline tetap utuh.
        });
    };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(start, { timeout: 1200 });
    } else {
      window.setTimeout(start, 180);
    }
  };

  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
}

function initInvitation(): void {
  initCover();
  initCountdown();
  initLightbox();
  initInvitationMotion();
  scheduleMotionPro();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initInvitation, { once: true });
} else {
  initInvitation();
}
