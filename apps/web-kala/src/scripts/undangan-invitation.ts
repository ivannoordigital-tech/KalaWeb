/**
 * Interaksi ringan template undangan `kala-01`:
 * - Cover gate: sampul fixed mengunci scroll (CSS :has) sampai "Buka Undangan"
 *   diklik; klik menandai is-opened (membuka kunci), menyembunyikan sampul,
 *   lalu fokus ke konten.
 * - Countdown acara (WIB absolut) dengan fallback tanpa JS = tanggal/jam statis.
 * - Lightbox galeri memakai <dialog> native; tanpa JS tautan membuka foto di tab baru.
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

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function setText(el: HTMLElement | null, text: string): void {
  if (el) el.textContent = text;
}

function initCover(): void {
  const cover = document.querySelector<HTMLElement>('[data-cover]');
  const openButton = document.querySelector<HTMLElement>('[data-cover-open]');
  const content = document.getElementById('konten-undangan');
  if (!cover || !openButton) return;

  openButton.addEventListener('click', (event) => {
    event.preventDefault();
    const reduced = prefersReducedMotion();
    cover.classList.add('is-opened');

    const focusContent = () => {
      cover.hidden = true;
      cover.classList.remove('is-opened');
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
    window.setTimeout(focusContent, 360);
  });
}

function initCountdown(): void {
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

  let timerId: number | null = null;
  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const render = (): boolean => {
    const result = computeCountdown(targetMs, Date.now());
    if (result.status === 'invalid') {
      root.hidden = true;
      stopTimer();
      return false;
    }

    root.hidden = false;
    if (result.status === 'past') {
      if (grid) grid.hidden = true;
      if (past) past.hidden = false;
      stopTimer();
      return false;
    }

    if (grid) grid.hidden = false;
    if (past) past.hidden = true;
    setText(days, padCountdownUnit(result.value.days));
    setText(hours, padCountdownUnit(result.value.hours));
    setText(minutes, padCountdownUnit(result.value.minutes));
    setText(seconds, padCountdownUnit(result.value.seconds));
    return true;
  };

  if (render()) {
    timerId = window.setInterval(render, 1000);
  }
}

function initLightbox(): void {
  const dialog = document.querySelector<HTMLDialogElement>('[data-lightbox-dialog]');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const image = dialog.querySelector<HTMLImageElement>('[data-lightbox-img]');
  const caption = dialog.querySelector<HTMLElement>('[data-lightbox-caption]');
  const closeButton = dialog.querySelector<HTMLButtonElement>('[data-lightbox-close]');
  const triggers = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-lightbox]'));
  if (triggers.length === 0) return;

  let lastTrigger: HTMLAnchorElement | null = null;

  const close = () => {
    if (dialog.open) dialog.close();
  };

  for (const trigger of triggers) {
    trigger.addEventListener('click', (event) => {
      const src = trigger.dataset.lightboxSrc || trigger.getAttribute('href') || '';
      if (!src) return;
      event.preventDefault();
      lastTrigger = trigger;
      const altText = collapseWhitespace(trigger.dataset.lightboxAlt);
      const alt = altText || 'Foto undangan';
      if (image) {
        image.src = src;
        image.alt = alt;
      }
      setText(caption, altText);
      dialog.showModal();
      if (closeButton) closeButton.focus();
    });
  }

  if (closeButton) closeButton.addEventListener('click', close);

  // Klik di area backdrop (target = dialog itu sendiri) menutup lightbox.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  dialog.addEventListener('close', () => {
    if (lastTrigger) {
      lastTrigger.focus();
      lastTrigger = null;
    }
  });
}

function initInvitation(): void {
  initCover();
  initCountdown();
  initLightbox();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initInvitation, { once: true });
} else {
  initInvitation();
}
