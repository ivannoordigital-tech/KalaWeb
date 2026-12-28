/**
 * Enhancement gerak kelas atas Undangan Digital Kala (lazy chunk).
 *
 * Modul ini TIDAK diimpor statis oleh entry; `undangan-invitation.ts` baru
 * memuatnya secara dinamis setelah load/idle bila pengguna tidak meminta
 * reduced-motion dan koneksinya tidak hemat/2G.
 *
 * Prinsip:
 * - Baseline tanpa library tetap utuh; modul ini hanya menambah efek setelah
 *   siap dan menandai `<html class="has-gsap">` agar CSS baseline menyerahkan
 *   kendali transform ke GSAP. Bila inisialisasi gagal, semua inline style
 *   dibersihkan dan konten tetap terlihat.
 * - Efek hanya memakai transform/opacity/clip-path (tanpa animasi layout,
 *   tanpa smooth-scroll/scroll-jacking, tanpa request jaringan).
 * - Mode pratinjau live (`inv--preview`): tanpa SplitText, tanpa pin galeri,
 *   tanpa pointer tilt, tanpa mask galeri dinamis; refresh aman via
 *   `refreshMotionPro()`.
 * - Dekoratif aria-hidden; SplitText memakai `aria: 'auto'` agar teks asli
 *   tetap terbaca screen reader; tidak mengubah DOM field live preview.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { setCoverExitAnimator } from './undangan-motion';

gsap.registerPlugin(ScrollTrigger, SplitText);

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const FINE_DESKTOP_QUERY = '(min-width: 768px) and (pointer: fine)';
const FINE_POINTER_QUERY = '(pointer: fine)';

const MANAGED_SELECTOR = [
  '[data-cover]',
  '.inv-cover__inner',
  '.inv-cover__media',
  '.inv-cover__bg',
  '.inv-cover__scrim',
  '[data-intro-item]',
  '.inv-cover .inv-ornament',
  '[data-inv-monogram]',
  '.inv-chapter-mark',
  '[data-split-heading]',
  '[data-split-heading] *',
  '[data-scene="gallery"]',
  '[data-gallery-card]',
  '[data-gallery-card] *',
  '[data-mask-reveal]',
  '[data-mask-reveal] img',
  '[data-chapter-num]',
  '[data-divider]',
  '[data-gsap-parallax]',
  '[data-gsap-tilt]',
  '[data-gsap-ticker]',
  '[data-ambient-dot]',
].join(',');

let initialized = false;
let activeRoot: HTMLElement | null = null;
let previewMode = false;
let pinActive = false;
const splits: SplitText[] = [];
const splitTriggers: ScrollTrigger[] = [];
const cleanups: Array<() => void> = [];
let tickerResetTimer = 0;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(REDUCED_QUERY).matches
  );
}

function readRadius(el: HTMLElement, fallback: string): string {
  try {
    const value = window.getComputedStyle(el).borderRadius;
    return value && value !== '0px' ? value : fallback;
  } catch {
    return fallback;
  }
}

function addBoundClass(el: HTMLElement): void {
  el.classList.add('is-visible');
}

function revertSplits(): void {
  for (const trigger of splitTriggers.splice(0)) {
    try {
      trigger.kill(true);
    } catch {
      try {
        trigger.kill();
      } catch {
        // abaikan
      }
    }
  }
  for (const split of splits.splice(0)) {
    try {
      split.revert();
    } catch {
      // abaikan
    }
  }
}

function clearManagedStyles(root: HTMLElement): void {
  const nodes = new Set<HTMLElement>();
  if (root !== document.documentElement) nodes.add(root);
  if (root === document.documentElement) {
    nodes.add(root);
  }
  for (const el of root.querySelectorAll<HTMLElement>(MANAGED_SELECTOR)) {
    nodes.add(el);
  }
  // Span hasil SplitText yang mungkin masih tersisa.
  for (const el of document.querySelectorAll<HTMLElement>(
    '.inv-split-line, .inv-split-word'
  )) {
    nodes.add(el);
  }
  for (const el of nodes) {
    el.removeAttribute('style');
    el.removeAttribute('data-pro-mask');
    el.removeAttribute('data-pro-tilt');
    el.removeAttribute('data-pro-split');
  }
}

function teardownMotionPro(): void {
  initialized = false;
  pinActive = false;
  try {
    setCoverExitAnimator(null);
  } catch {
    // abaikan
  }
  for (const cleanup of cleanups.splice(0)) {
    try {
      cleanup();
    } catch {
      // abaikan
    }
  }
  if (tickerResetTimer) {
    window.clearTimeout(tickerResetTimer);
    tickerResetTimer = 0;
  }
  revertSplits();
  try {
    for (const trigger of ScrollTrigger.getAll()) {
      try {
        trigger.kill(true);
      } catch {
        try {
          trigger.kill();
        } catch {
          // abaikan
        }
      }
    }
  } catch {
    // abaikan
  }
  try {
    if (activeRoot) clearManagedStyles(activeRoot);
  } catch {
    // abaikan
  }
  try {
    document.documentElement.classList.remove('has-gsap');
  } catch {
    // abaikan
  }
  activeRoot = null;
}

// ---------------------------------------------------------------------------
// 1. Cover intro timeline
// ---------------------------------------------------------------------------

function setupCoverIntro(root: HTMLElement, preview: boolean): void {
  const cover = root.querySelector<HTMLElement>('[data-cover]');
  if (!cover || cover.hidden || cover.classList.contains('is-opened')) return;
  const inner = cover.querySelector<HTMLElement>('[data-cover-intro]');
  if (!inner) return;

  const bg = cover.querySelector<HTMLElement>('.inv-cover__bg');
  const eyebrow = cover.querySelector<HTMLElement>('[data-intro-item="eyebrow"]');
  const title = cover.querySelector<HTMLElement>('[data-intro-item="title"]');
  const names = cover.querySelector<HTMLElement>('[data-intro-item="names"]');
  const date = cover.querySelector<HTMLElement>('[data-intro-item="date"]');
  const card = cover.querySelector<HTMLElement>('[data-intro-item="card"]');
  const cta = cover.querySelector<HTMLElement>('[data-intro-item="cta"]');
  const accents = Array.from(
    cover.querySelectorAll<HTMLElement>(
      '.inv-cover .inv-ornament, .inv-cover [data-inv-monogram], .inv-chapter-mark'
    )
  );

  let titleTargets: Element[] | null = null;
  if (title && !preview) {
    try {
      const split = SplitText.create(title, {
        type: 'lines,words',
        mask: 'lines',
        linesClass: 'inv-split-line',
        wordsClass: 'inv-split-word',
        aria: 'auto',
      });
      splits.push(split);
      const words = Array.from(split.words);
      const lines = Array.from(split.lines);
      titleTargets = words.length ? words : lines.length ? lines : null;
      if (!titleTargets) {
        split.revert();
        splits.pop();
      } else {
        title.dataset.proSplit = '1';
      }
    } catch {
      titleTargets = null;
    }
  }

  const timeline = gsap.timeline({ defaults: { ease: 'power3.out' } });

  if (bg) {
    gsap.set(bg, { transformOrigin: '50% 50%' });
    timeline.fromTo(
      bg,
      { scale: 1.12, yPercent: -1.5 },
      { scale: 1, yPercent: 0, duration: 1.6, ease: 'power2.out' },
      0
    );
    // Drift halus setelah intro selesai.
    gsap.to(bg, {
      yPercent: 1.2,
      duration: 7,
      yoyo: true,
      repeat: -1,
      ease: 'sine.inOut',
      delay: 1.75,
    });
  }

  if (accents.length) {
    timeline.fromTo(
      accents,
      { opacity: 0, scale: 0.9, y: 12 },
      { opacity: 1, scale: 1, y: 0, duration: 0.6, stagger: 0.08 },
      0.06
    );
    gsap.to(accents, {
      y: -5,
      rotate: 1.5,
      duration: 5.5,
      yoyo: true,
      repeat: -1,
      ease: 'sine.inOut',
      delay: 1.55,
      stagger: 0.2,
    });
  }

  if (eyebrow) {
    timeline.fromTo(
      eyebrow,
      { opacity: 0, y: 10 },
      { opacity: 1, y: 0, duration: 0.5 },
      0.12
    );
  }

  if (titleTargets) {
    timeline.fromTo(
      titleTargets,
      { yPercent: 115, rotateX: -32, opacity: 0, transformPerspective: 700 },
      {
        yPercent: 0,
        rotateX: 0,
        opacity: 1,
        duration: 0.75,
        stagger: 0.045,
      },
      0.2
    );
  } else if (title) {
    timeline.fromTo(
      title,
      { opacity: 0, y: 26 },
      { opacity: 1, y: 0, duration: 0.7 },
      0.2
    );
  }

  if (names) {
    timeline.fromTo(
      names,
      { opacity: 0, y: 18 },
      { opacity: 1, y: 0, duration: 0.55 },
      0.42
    );
  }

  if (date) {
    timeline.fromTo(
      date,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.5 },
      0.52
    );
  }

  if (card) {
    timeline.fromTo(
      card,
      { opacity: 0, y: 22, scale: 0.96 },
      { opacity: 1, y: 0, scale: 1, duration: 0.6 },
      0.58
    );
  }

  if (cta) {
    // Hanya opacity/transform: tombol tetap bisa diklik selama animasi.
    timeline.fromTo(
      cta,
      { opacity: 0, y: 16 },
      { opacity: 1, y: 0, duration: 0.5 },
      0.78
    );
  }

  // Netralkan reveal CSS baseline untuk elemen yang kini diatur GSAP.
  for (const el of cover.querySelectorAll<HTMLElement>('[data-reveal]')) {
    addBoundClass(el);
  }
}

// ---------------------------------------------------------------------------
// 2. Split heading reveal on scroll
// ---------------------------------------------------------------------------

function setupSplitHeadings(root: HTMLElement, preview: boolean): void {
  const headings = Array.from(
    root.querySelectorAll<HTMLElement>('[data-split-heading]')
  );
  if (headings.length === 0) return;

  if (preview) {
    for (const el of headings) addBoundClass(el);
    return;
  }

  const entries: Array<{ el: HTMLElement; targets: Element[] }> = [];
  for (const el of headings) {
    if (el.hidden || el.dataset.proSplit === '1') continue;
    if (!el.textContent || !el.textContent.trim()) continue;
    addBoundClass(el);
    try {
      const split = SplitText.create(el, {
        type: 'lines,words',
        mask: 'lines',
        linesClass: 'inv-split-line',
        wordsClass: 'inv-split-word',
        aria: 'auto',
      });
      splits.push(split);
      const words = Array.from(split.words);
      const lines = Array.from(split.lines);
      const targets: Element[] = words.length ? words : lines;
      if (targets.length === 0) {
        split.revert();
        splits.pop();
        continue;
      }
      el.dataset.proSplit = '1';
      gsap.set(targets, {
        yPercent: 110,
        rotateX: -32,
        opacity: 0,
        transformPerspective: 700,
      });
      entries.push({ el, targets });
    } catch {
      addBoundClass(el);
    }
  }

  if (entries.length === 0) return;

  const triggers = ScrollTrigger.batch(
    entries.map((entry) => entry.el),
    {
      start: 'top 82%',
      once: true,
      onEnter: (batch: Element[]) => {
        for (const node of batch) {
          const entry = entries.find((item) => item.el === node);
          if (!entry) continue;
          gsap.to(entry.targets, {
            yPercent: 0,
            rotateX: 0,
            opacity: 1,
            duration: 0.85,
            ease: 'power3.out',
            stagger: 0.03,
            overwrite: true,
          });
        }
      },
    }
  );
  if (Array.isArray(triggers)) {
    for (const trigger of triggers) splitTriggers.push(trigger);
  }
}

// ---------------------------------------------------------------------------
// 3. Sticky scene galeri (pin + stack/clip reveal + parallax internal)
// ---------------------------------------------------------------------------

function setupGalleryScene(root: HTMLElement, preview: boolean): boolean {
  const scene = root.querySelector<HTMLElement>('[data-scene="gallery"]');
  if (!scene || scene.hidden) return false;
  const cards = Array.from(
    scene.querySelectorAll<HTMLElement>('[data-gallery-card]')
  ).filter((card) => !card.hidden);
  if (cards.length === 0) return false;

  const allowPin =
    !preview &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(FINE_DESKTOP_QUERY).matches;
  if (!allowPin) return false;

  const timeline = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: scene,
      start: 'top top',
      end: () => `+=${Math.round(window.innerHeight * 0.75)}`,
      pin: true,
      pinSpacing: true,
      scrub: 0.6,
      anticipatePin: 1,
      invalidateOnRefresh: true,
      fastScrollEnd: false,
    },
  });

  const steps = Math.max(1, cards.length - 1);
  const totalDuration = cards.length === 1 ? 0.8 : 1.55;

  cards.forEach((card, index) => {
    const direction = index % 2 === 0 ? -1 : 1;
    const img = card.querySelector<HTMLImageElement>('img');
    const radius = readRadius(card, '16px');
    gsap.set(card, {
      zIndex: cards.length - index,
      transformOrigin: 'center center',
      clipPath: `inset(12% 12% 12% 12% round ${radius})`,
      webkitClipPath: `inset(12% 12% 12% 12% round ${radius})`,
      scale: 0.92,
      rotate: direction * 2.2,
      xPercent: direction * 5,
      yPercent: 8,
      opacity: 0.45,
    });
    const at =
      index === 0 ? 0 : 0.25 + (index - 1) * (0.75 / steps);
    timeline.to(
      card,
      {
        clipPath: `inset(0% 0% 0% 0% round ${radius})`,
        webkitClipPath: `inset(0% 0% 0% 0% round ${radius})`,
        scale: 1,
        rotate: 0,
        xPercent: 0,
        yPercent: 0,
        opacity: 1,
        duration: 0.55,
        ease: 'power2.out',
      },
      at
    );
    if (img) {
      timeline.fromTo(
        img,
        { yPercent: -5, scale: 1.1, transformOrigin: 'center center' },
        { yPercent: 5, scale: 1, ease: 'none', duration: totalDuration },
        0
      );
    }
  });

  return true;
}

// ---------------------------------------------------------------------------
// 4. Layered parallax cover pratinjau (publik: cover fixed, tidak scroll)
// ---------------------------------------------------------------------------

function setupCoverParallax(root: HTMLElement, preview: boolean): void {
  if (!preview) return;
  const cover = root.querySelector<HTMLElement>('[data-scene="cover"]');
  if (!cover) return;
  const media = cover.querySelector<HTMLElement>('.inv-cover__media');
  const scrim = cover.querySelector<HTMLElement>('.inv-cover__scrim');
  const layers = Array.from(
    cover.querySelectorAll<HTMLElement>('[data-gsap-parallax]')
  );
  const card = cover.querySelector<HTMLElement>('[data-intro-item="card"]');
  if (!media && !scrim && layers.length === 0 && !card) return;

  const timeline = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: cover,
      start: 'top top',
      end: 'bottom top',
      scrub: 0.5,
      invalidateOnRefresh: true,
    },
  });
  if (media) timeline.to(media, { yPercent: 10 }, 0);
  if (scrim) timeline.to(scrim, { yPercent: 16 }, 0);
  if (layers.length) {
    timeline.to(layers, { yPercent: -14, xPercent: 4, rotate: 2 }, 0);
  }
  if (card) timeline.to(card, { yPercent: -6 }, 0);
}

// ---------------------------------------------------------------------------
// 5. Image mask reveal (foto profil & galeri non-pin)
// ---------------------------------------------------------------------------

function setupMaskReveals(
  root: HTMLElement,
  preview: boolean,
  skipPinnedGallery: boolean
): void {
  const elements = Array.from(
    root.querySelectorAll<HTMLElement>('[data-mask-reveal]')
  );
  for (const el of elements) {
    if (el.dataset.proMask === '1') continue;
    if (el.hidden) continue;
    const inGallery = Boolean(el.closest('[data-scene="gallery"]'));
    if (inGallery && (skipPinnedGallery || preview)) continue;

    const img =
      el.tagName === 'IMG'
        ? (el as HTMLImageElement)
        : el.querySelector<HTMLImageElement>('img');
    const radius = readRadius(el, inGallery ? '16px' : '0px');
    const startInset = `inset(12% 12% 12% 12% round ${radius})`;
    const endInset = `inset(0% 0% 0% 0% round ${radius})`;
    el.dataset.proMask = '1';
    addBoundClass(el);
    gsap.set(el, { clipPath: startInset, webkitClipPath: startInset });
    if (img) gsap.set(img, { scale: 1.12, transformOrigin: 'center center' });

    ScrollTrigger.create({
      trigger: el,
      start: 'top 88%',
      once: true,
      onEnter: () => {
        gsap.to(el, {
          clipPath: endInset,
          webkitClipPath: endInset,
          duration: 0.9,
          ease: 'power3.out',
          overwrite: true,
        });
        if (img) {
          gsap.to(img, {
            scale: 1,
            duration: 1.1,
            ease: 'power3.out',
            overwrite: true,
            onComplete: () => {
              try {
                gsap.set(img, { clearProps: 'transform' });
              } catch {
                // abaikan
              }
            },
          });
        }
      },
    });
  }
}

// ---------------------------------------------------------------------------
// 6. Chapter/section number & divider scrub
// ---------------------------------------------------------------------------

function setupSectionScrub(root: HTMLElement): void {
  const sections = Array.from(
    root.querySelectorAll<HTMLElement>('.inv-content section[id]')
  );
  for (const section of sections) {
    if (section.hidden) continue;
    const nums = Array.from(
      section.querySelectorAll<HTMLElement>('[data-chapter-num]')
    );
    const dividers = Array.from(
      section.querySelectorAll<HTMLElement>('[data-divider]')
    );
    if (nums.length === 0 && dividers.length === 0) continue;

    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: section,
        start: 'top bottom',
        end: 'bottom top',
        scrub: true,
        invalidateOnRefresh: true,
      },
    });

    if (nums.length) {
      gsap.set(nums, { yPercent: 20, rotate: -3 });
      timeline.to(nums, { yPercent: -18, rotate: 3, ease: 'none' }, 0);
    }
    if (dividers.length) {
      gsap.set(dividers, {
        scaleX: 0.45,
        opacity: 0.55,
        transformOrigin: 'center center',
      });
      timeline.to(
        dividers,
        { scaleX: 1, opacity: 0.9, ease: 'none' },
        0
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 7. Pointer tilt 3D ringan (desktop pointer fine, bukan preview)
// ---------------------------------------------------------------------------

function setupPointerTilt(root: HTMLElement): void {
  if (previewMode) return;
  if (
    typeof window.matchMedia !== 'function' ||
    !window.matchMedia(FINE_POINTER_QUERY).matches
  ) {
    return;
  }
  const cards = Array.from(
    root.querySelectorAll<HTMLElement>('[data-gsap-tilt]')
  );
  for (const card of cards) {
    if (card.dataset.proTilt === '1' || card.hidden) continue;
    card.dataset.proTilt = '1';
    gsap.set(card, { transformPerspective: 800, transformOrigin: 'center center' });
    const toRotateX = gsap.quickTo(card, 'rotationX', {
      duration: 0.5,
      ease: 'power2.out',
    });
    const toRotateY = gsap.quickTo(card, 'rotationY', {
      duration: 0.5,
      ease: 'power2.out',
    });
    let rect = card.getBoundingClientRect();
    const refreshRect = () => {
      rect = card.getBoundingClientRect();
    };
    const onMove = (event: PointerEvent) => {
      if (
        event.pointerType &&
        event.pointerType !== 'mouse' &&
        event.pointerType !== 'pen'
      ) {
        return;
      }
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = (event.clientX - rect.left) / rect.width - 0.5;
      const py = (event.clientY - rect.top) / rect.height - 0.5;
      toRotateY(px * 6);
      toRotateX(-py * 6);
    };
    const onLeave = () => {
      toRotateX(0);
      toRotateY(0);
    };
    card.addEventListener('pointerenter', refreshRect);
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerleave', onLeave);
    card.addEventListener('pointercancel', onLeave);
    cleanups.push(() => {
      card.removeEventListener('pointerenter', refreshRect);
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerleave', onLeave);
      card.removeEventListener('pointercancel', onLeave);
    });
  }
}

// ---------------------------------------------------------------------------
// 8. Ticker scroll-aware (skew halus dari kecepatan/arah scroll)
// ---------------------------------------------------------------------------

function setupTicker(root: HTMLElement): void {
  const ticker = root.querySelector<HTMLElement>('[data-gsap-ticker]');
  if (!ticker) return;
  addBoundClass(ticker);
  gsap.set(ticker, { transformOrigin: 'center center' });
  const setSkew = gsap.quickTo(ticker, 'skewY', {
    duration: 0.45,
    ease: 'power2.out',
  });
  ScrollTrigger.create({
    trigger: root === document.documentElement ? document.body : root,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (self: ScrollTrigger) => {
      const velocity = self.getVelocity();
      const target = gsap.utils.clamp(-2.2, 2.2, velocity / 1100);
      setSkew(target);
      if (tickerResetTimer) window.clearTimeout(tickerResetTimer);
      tickerResetTimer = window.setTimeout(() => {
        tickerResetTimer = 0;
        setSkew(0);
      }, 180);
    },
  });
  cleanups.push(() => {
    if (tickerResetTimer) {
      window.clearTimeout(tickerResetTimer);
      tickerResetTimer = 0;
    }
  });
}

// ---------------------------------------------------------------------------
// 9. Partikel/ornamen ambient ringan (dekoratif, pointer-events: none)
// ---------------------------------------------------------------------------

function setupAmbient(root: HTMLElement): void {
  const dots = Array.from(
    root.querySelectorAll<HTMLElement>('[data-ambient-dot]')
  );
  for (let index = 0; index < dots.length; index += 1) {
    const dot = dots[index];
    const direction = index % 2 === 0 ? 1 : -1;
    const seed = index + 1;
    gsap.set(dot, {
      x: 0,
      y: 0,
      rotate: 0,
      opacity: 0.28 + (index % 3) * 0.08,
    });
    gsap.to(dot, {
      y: direction * (8 + (seed % 3) * 3),
      x: (index % 3 - 1) * 6,
      rotate: direction * (12 + (seed % 4) * 4),
      duration: 4.8 + (seed % 4) * 1.1,
      yoyo: true,
      repeat: -1,
      ease: 'sine.inOut',
      delay: index * 0.18,
    });
  }
}

// ---------------------------------------------------------------------------
// 10. Cover gate exit timeline (≤ ~500 ms) + refresh setelah unlock
// ---------------------------------------------------------------------------

function animateCoverExit(cover: HTMLElement, done: () => void): boolean {
  if (!cover || cover.hidden) return false;
  cover.classList.add('is-gsap-opening');
  const inner = cover.querySelector<HTMLElement>('.inv-cover__inner');
  const items = inner ? Array.from(inner.children) : [];

  const timeline = gsap.timeline({
    defaults: { ease: 'power2.inOut' },
    onComplete: () => {
      cover.classList.remove('is-gsap-opening');
      done();
      gsap.set(cover, {
        clearProps: 'opacity,transform,filter,clipPath,webkitClipPath',
      });
      try {
        ScrollTrigger.refresh();
      } catch {
        // abaikan
      }
    },
  });

  timeline.to(
    cover,
    {
      opacity: 0,
      scale: 1.05,
      filter: 'blur(8px)',
      clipPath: 'inset(0% 0% 14% 0%)',
      webkitClipPath: 'inset(0% 0% 14% 0%)',
      duration: 0.48,
      ease: 'power2.inOut',
    },
    0
  );
  if (items.length) {
    timeline.to(
      items,
      {
        opacity: 0,
        y: -14,
        duration: 0.3,
        stagger: 0.02,
        ease: 'power2.in',
      },
      0
    );
  }
  return true;
}

// ---------------------------------------------------------------------------
// Reduced-motion & refresh events
// ---------------------------------------------------------------------------

function bindReducedMotion(): void {
  if (typeof window.matchMedia !== 'function') return;
  const media = window.matchMedia(REDUCED_QUERY);
  const onChange = () => {
    if (media.matches) teardownMotionPro();
  };
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onChange);
    cleanups.push(() => media.removeEventListener('change', onChange));
  }
}

function bindRefreshEvents(): void {
  const refresh = () => {
    if (!initialized) return;
    try {
      ScrollTrigger.refresh();
    } catch {
      // abaikan
    }
  };

  const onLoad = () => refresh();
  if (document.readyState !== 'complete') {
    window.addEventListener('load', onLoad, { once: true });
    cleanups.push(() => window.removeEventListener('load', onLoad));
  }

  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
    document.fonts.ready
      .then(() => refresh())
      .catch(() => {
        // abaikan
      });
  }

  if (activeRoot) {
    const images = Array.from(activeRoot.querySelectorAll<HTMLImageElement>('img'));
    for (const img of images) {
      if (img.complete) continue;
      const onImageLoad = () => refresh();
      img.addEventListener('load', onImageLoad, { once: true });
      cleanups.push(() => img.removeEventListener('load', onImageLoad));
    }
  }

  const onPageHide = () => teardownMotionPro();
  window.addEventListener('pagehide', onPageHide, { once: true });
  cleanups.push(() => window.removeEventListener('pagehide', onPageHide));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Inisialisasi enhancement (idempoten). Tidak melakukan apa pun bila
 * reduced-motion aktif. Bila terjadi error, semua perubahan dibersihkan dan
 * konten kembali ke tampilan baseline yang selalu terlihat.
 */
export function initMotionPro(rootArg?: Element | null): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (initialized) return;
  if (prefersReducedMotion()) return;

  let root: HTMLElement | null = null;
  if (rootArg instanceof HTMLElement) root = rootArg;
  if (!root) root = document.querySelector<HTMLElement>('[data-inv]');
  if (!root) root = document.documentElement;
  if (
    root.getAttribute('data-inv-motion') === 'off' ||
    document.documentElement.getAttribute('data-inv-motion') === 'off'
  ) {
    return;
  }

  activeRoot = root;
  previewMode =
    root.classList.contains('inv--preview') ||
    root.getAttribute('data-preview') === 'true' ||
    Boolean(root.querySelector('.inv--preview')) ||
    Boolean(document.querySelector('.inv--preview'));

  initialized = true;
  document.documentElement.classList.add('has-gsap');

  try {
    ScrollTrigger.config({ ignoreMobileResize: true });
    setupCoverIntro(root, previewMode);
    setupSplitHeadings(root, previewMode);
    pinActive = setupGalleryScene(root, previewMode);
    setupMaskReveals(root, previewMode, pinActive);
    setupCoverParallax(root, previewMode);
    setupSectionScrub(root);
    setupPointerTilt(root);
    setupTicker(root);
    setupAmbient(root);
    setCoverExitAnimator(animateCoverExit);
    bindReducedMotion();
    bindRefreshEvents();
    ScrollTrigger.refresh();
  } catch {
    teardownMotionPro();
  }
}

/**
 * Segarkan konten live pratinjau (postMessage): SplitText publik di-revert
 * sebelum dipecah ulang (tanpa duplikasi), elemen mask baru dipasang, lalu
 * ScrollTrigger di-refresh. Di mode pratinjau SplitText/pin/tilt tidak dibuat,
 * jadi refresh aman dan cepat.
 */
export function refreshMotionPro(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!initialized || !activeRoot) return;
  if (prefersReducedMotion()) {
    teardownMotionPro();
    return;
  }
  try {
    if (!previewMode) {
      revertSplits();
      const headings = Array.from(
        activeRoot.querySelectorAll<HTMLElement>('[data-split-heading]')
      );
      for (const heading of headings) heading.removeAttribute('data-pro-split');
      setupSplitHeadings(activeRoot, previewMode);
    }
    setupMaskReveals(activeRoot, previewMode, pinActive);
    ScrollTrigger.refresh();
  } catch {
    teardownMotionPro();
  }
}
