/**
 * Skrip iframe Pratinjau Langsung Undangan Digital Kala.
 *
 * - Menerima `postMessage` hanya dari origin yang sama dengan tipe
 *   `kala-preview:update`; bentuk payload divalidasi di `preview.ts`.
 * - Memperbarui DOM template asli (judul, tanggal, lokasi, foto, tema, dll.)
 *   lewat `textContent`/atribut — tanpa injeksi HTML mentah.
 * - Tidak menyimpan data ke storage, tidak melakukan request jaringan, dan
 *   tidak mengirim apa pun ke server.
 */
import {
  PREVIEW_MESSAGE_TYPE,
  derivePreviewDisplay,
  parsePreviewPayload,
  sanitizePreviewUrl,
  type PreviewPayload,
} from '../lib/invitations/preview';
import { initCountdown, initLightbox } from './undangan-invitation';
import { refreshInvitationMotion } from './undangan-motion';

let fallbackPhotoSrc = '/images/og-kala-homecare.png';
let fallbackPhotoAlt = 'Foto undangan';

function setText(selector: string, text: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) el.textContent = text;
}

function setHidden(selector: string, hidden: boolean): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) el.hidden = hidden;
}

function setAllText(selector: string, text: string): void {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) el.textContent = text;
}

function setAllHidden(selector: string, hidden: boolean): void {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) el.hidden = hidden;
}

function setNavHidden(href: string, hidden: boolean): void {
  const link = document.querySelector<HTMLAnchorElement>(
    `.inv-nav__links a[href="${href}"]`
  );
  if (link) link.hidden = hidden;
}

function applyTemplate(templateId: string): void {
  const root = document.querySelector<HTMLElement>('article.inv, .inv');
  if (!root) return;
  for (const cls of Array.from(root.classList)) {
    if (cls.startsWith('inv--kala-')) root.classList.remove(cls);
  }
  root.classList.add(`inv--${templateId}`);
  root.setAttribute('data-template', templateId);
}

function applyPhotos(payload: PreviewPayload): void {
  const display = derivePreviewDisplay(payload);
  const coverSrc = display.photos[0]?.src || fallbackPhotoSrc;
  const coverAlt = display.photos[0]?.alt || fallbackPhotoAlt;

  const coverImg = document.querySelector<HTMLImageElement>('[data-inv-cover-img]');
  if (coverImg) {
    coverImg.setAttribute('src', sanitizePreviewUrl(coverSrc) || fallbackPhotoSrc);
    coverImg.setAttribute('alt', coverAlt);
  }
  const profileImg = document.querySelector<HTMLImageElement>('[data-inv-profile-photo]');
  if (profileImg) {
    profileImg.setAttribute('src', sanitizePreviewUrl(coverSrc) || fallbackPhotoSrc);
    profileImg.setAttribute('alt', coverAlt);
  }

  const gallerySection = document.getElementById('galeri');
  const grid = document.querySelector<HTMLElement>('[data-inv-gallery-grid]');
  const galleryPhotos =
    display.photos.length > 1 ? display.photos.slice(1, 6) : display.photos.slice(0, 1);
  const hasGallery = galleryPhotos.length > 0;

  if (gallerySection) gallerySection.hidden = !hasGallery;
  setNavHidden('#galeri', !hasGallery);

  if (!grid) return;
  grid.replaceChildren();
  if (!hasGallery) return;

  galleryPhotos.forEach((photo, index) => {
    const item = document.createElement('a');
    item.className = 'inv-gallery__item';
    item.setAttribute('href', photo.src);
    item.setAttribute('target', '_blank');
    item.setAttribute('rel', 'noopener noreferrer');
    item.setAttribute('data-lightbox', '');
    item.setAttribute('data-lightbox-src', photo.src);
    item.setAttribute('data-lightbox-alt', photo.alt);
    item.setAttribute('data-reveal', 'zoom');
    item.setAttribute('data-reveal-delay', String(Math.min(index, 5)));
    item.setAttribute('data-parallax', '');
    item.setAttribute('data-parallax-speed', '0.05');
    item.setAttribute('aria-label', `Lihat foto: ${photo.alt}`);

    const img = document.createElement('img');
    img.setAttribute('src', photo.src);
    img.setAttribute('alt', photo.alt);
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    item.appendChild(img);
    grid.appendChild(item);
  });

  initLightbox();
}

function refreshMotionProIfActive(): void {
  // Hanya muat/panggil modul pro bila enhancement memang sudah aktif
  // (menghormati reduced-motion/saveData karena kelas has-gsap tidak dipasang).
  if (!document.documentElement.classList.contains('has-gsap')) return;
  import('./undangan-motion-pro')
    .then((mod) => {
      try {
        mod.refreshMotionPro();
      } catch {
        // abaikan
      }
    })
    .catch(() => {
      // abaikan
    });
}

function applyPreview(payload: PreviewPayload): void {
  const display = derivePreviewDisplay(payload);

  applyTemplate(display.templateId);

  // Sampul
  setText('[data-inv-title]', display.title);
  setText('[data-inv-eyebrow]', display.tagline || 'Undangan Digital');
  setText('[data-inv-names]', display.celebratedName);
  setHidden('[data-inv-names]', !display.celebratedName);
  setText('[data-inv-cover-date]', display.dateText);
  setHidden('[data-inv-cover-date]', !display.dateText);
  setText(
    '[data-inv-guest]',
    display.guestDisplay || 'Bapak/Ibu/Saudara/i'
  );
  setHidden('[data-inv-guest-note]', !display.guestDisplay);
  setText('[data-inv-monogram]', display.initials);
  setHidden('[data-inv-monogram]', !display.initials);

  // Strip ticker editorial (semua salinan duplikat ikut diperbarui).
  setAllText('[data-inv-ticker-item="title"]', display.title);
  setAllText('[data-inv-ticker-item="names"]', display.celebratedName);
  setAllHidden('[data-inv-ticker-item="names"]', !display.celebratedName);
  setAllText('[data-inv-ticker-item="date"]', display.dateText);
  setAllHidden('[data-inv-ticker-item="date"]', !display.dateText);

  // Pembuka
  const opening = document.getElementById('pembuka');
  if (opening) {
    opening.hidden = !display.openingText;
    setText('[data-inv-opening-text]', display.openingText);
  }
  setNavHidden('#pembuka', !display.openingText);

  // Kutipan
  const quote = document.getElementById('kutipan');
  if (quote) {
    quote.hidden = !display.quoteText;
    setText('[data-inv-quote-text]', display.quoteText);
    setText('[data-inv-quote-source]', display.quoteSource ? `— ${display.quoteSource}` : '');
    setHidden('[data-inv-quote-source]', !display.quoteSource);
  }
  setNavHidden('#kutipan', !display.quoteText);

  // Profil
  const profile = document.getElementById('profil');
  if (profile) {
    profile.hidden = !display.celebratedName;
    setText('[data-inv-profile-title]', display.celebratedName);
    setText('[data-inv-profile-date]', display.dateText);
    setHidden('[data-inv-profile-date]', !display.dateText);
  }

  // Detail acara
  for (const [key, value] of [
    ['date', display.dateText],
    ['time', display.timeText],
    ['location', display.locationName],
  ] as const) {
    const row = document.querySelector<HTMLElement>(`[data-inv-row="${key}"]`);
    if (!row) continue;
    row.hidden = !value;
    const dd = row.querySelector<HTMLElement>('dd');
    if (dd) dd.textContent = value;
  }

  // Countdown (timer lama dihentikan di initCountdown)
  const countdown = document.querySelector<HTMLElement>('[data-countdown]');
  if (countdown) {
    const current = countdown.dataset.eventStart || '';
    if (current !== display.eventStartIso) {
      if (display.eventStartIso) countdown.dataset.eventStart = display.eventStartIso;
      else delete countdown.dataset.eventStart;
      initCountdown();
    }
  }

  // Tombol Google Maps
  const maps = document.querySelector<HTMLAnchorElement>('[data-inv-maps]');
  if (maps) {
    const url = sanitizePreviewUrl(display.mapsUrl);
    if (url) {
      maps.setAttribute('href', url);
      maps.hidden = false;
    } else {
      maps.removeAttribute('href');
      maps.hidden = true;
    }
  }

  // Dress code
  const dresscode = document.getElementById('dresscode');
  if (dresscode) {
    dresscode.hidden = !display.dressCode;
    setText('[data-inv-dresscode-text]', display.dressCode);
  }
  setNavHidden('#dresscode', !display.dressCode);

  // Ucapan & doa
  const greeting = document.getElementById('ucapan');
  if (greeting) {
    greeting.hidden = !display.greetingText;
    setText('[data-inv-greeting-text]', display.greetingText);
  }
  setNavHidden('#ucapan', !display.greetingText);

  // Penutup
  const closing = document.getElementById('penutup');
  if (closing) {
    closing.hidden = !display.closingText;
    setText('[data-inv-closing-text]', display.closingText);
  }

  // Foto cover, profil, galeri & lightbox
  applyPhotos(payload);

  // Galeri baru / section yang berubah ikut terpasang ke observer gerak.
  refreshInvitationMotion();
  // Enhancement pro (bila aktif): refresh ScrollTrigger tanpa SplitText/pin.
  refreshMotionProIfActive();
}

function handleMessage(event: MessageEvent): void {
  if (event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if ((data as { type?: unknown }).type !== PREVIEW_MESSAGE_TYPE) return;
  const payload = parsePreviewPayload((data as { payload?: unknown }).payload);
  if (!payload) return;
  applyPreview(payload);
}

function initPreview(): void {
  const coverImg = document.querySelector<HTMLImageElement>('[data-inv-cover-img]');
  if (coverImg) {
    const src = coverImg.getAttribute('src');
    fallbackPhotoSrc = sanitizePreviewUrl(src) || '/images/og-kala-homecare.png';
    fallbackPhotoAlt = coverImg.getAttribute('alt') || 'Foto undangan';
  }
  window.addEventListener('message', handleMessage);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPreview, { once: true });
} else {
  initPreview();
}
