/**
 * Modul gerak ringan Undangan Digital Kala (tanpa library eksternal).
 *
 * Prinsip:
 * - Konten selalu terlihat tanpa JS: CSS hanya menyembunyikan `[data-reveal]`
 *   setelah modul ini menambahkan kelas `has-motion` pada `<html>` dan hanya
 *   bila `prefers-reduced-motion: reduce` tidak aktif.
 * - Reveal/stagger: IntersectionObserver menambahkan kelas `is-visible`;
 *   jeda stagger diatur CSS lewat atribut `data-reveal-delay`.
 * - Parallax: satu listener scroll pasif + requestAnimationFrame; posisi
 *   elemen di-cache saat init/resize (bukan dibaca tiap frame), hanya elemen
 *   dalam viewport yang diperbarui lewat CSS custom property `--inv-parallax`
 *   (CSS memakai properti `translate` sehingga aman digabung dengan transform
 *   reveal/hover).
 * - Scroll progress & active section: progress memakai geometri konten yang
 *   di-cache; active section memakai IntersectionObserver.
 * - Berhenti saat `document.hidden`.
 *
 * Tanpa penyimpanan browser, tanpa request jaringan, tanpa HTML mentah.
 */

const REVEAL_SELECTOR = '[data-reveal]';
const PARALLAX_SELECTOR = '[data-parallax]';
const SECTION_SELECTOR = '.inv-content section[id]';
const NAV_LINK_SELECTOR = '.inv-nav__links a[href^="#"]';
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

interface ParallaxItem {
  el: HTMLElement;
  top: number;
  height: number;
  speed: number;
  max: number;
}

let revealObserver: IntersectionObserver | null = null;
let sectionObserver: IntersectionObserver | null = null;
let reducedBound = false;
let nav: HTMLElement | null = null;
let content: HTMLElement | null = null;
let parallaxElements: HTMLElement[] = [];
let parallaxItems: ParallaxItem[] = [];
let scrollBound = false;
let rafId = 0;
let layoutDirty = true;
let viewportH = 0;
let contentTop = 0;
let contentHeight = 0;
let activeSectionId = '';

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function setActiveSection(id: string): void {
  if (!id || id === activeSectionId) return;
  activeSectionId = id;
  const links = document.querySelectorAll<HTMLAnchorElement>(NAV_LINK_SELECTOR);
  for (const link of links) {
    const isActive = link.getAttribute('href') === `#${id}` && !link.hidden;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function measure(): void {
  layoutDirty = false;
  viewportH = window.innerHeight;
  const scrollY = window.scrollY;
  if (content) {
    const rect = content.getBoundingClientRect();
    contentTop = rect.top + scrollY;
    contentHeight = rect.height;
  }
  const items: ParallaxItem[] = [];
  for (const el of parallaxElements) {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) continue;
    const rawSpeed = Number.parseFloat(el.dataset.parallaxSpeed || '');
    const speed = Number.isFinite(rawSpeed) ? rawSpeed : 0.1;
    items.push({
      el,
      top: rect.top + scrollY,
      height: rect.height,
      speed,
      max: Math.min(22, Math.max(4, rect.height * 0.06)),
    });
  }
  parallaxItems = items;
}

function update(): void {
  if (document.hidden) return;
  if (layoutDirty) measure();
  const scrollY = window.scrollY;

  // Scroll progress (geometri konten di-cache; tanpa membaca layout per frame).
  if (nav) {
    const scrollable = contentTop + contentHeight - viewportH;
    let progress = 0;
    if (scrollable > 0) progress = clamp(scrollY / scrollable, 0, 1);
    else if (contentHeight > 0) progress = scrollY > contentTop ? 1 : 0;
    nav.style.setProperty('--inv-progress', progress.toFixed(4));
  }

  // Parallax ringan hanya untuk elemen yang berada di sekitar viewport.
  const viewTop = scrollY - 80;
  const viewBottom = scrollY + viewportH + 80;
  for (const item of parallaxItems) {
    if (item.top + item.height < viewTop || item.top > viewBottom) continue;
    const center = item.top + item.height / 2;
    const relative = (scrollY + viewportH / 2 - center) / viewportH;
    const offset = clamp(relative * item.speed * 180, -item.max, item.max);
    item.el.style.setProperty('--inv-parallax', `${offset.toFixed(2)}px`);
  }
}

function scheduleUpdate(): void {
  if (rafId !== 0) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    update();
  });
}

function requestRefresh(): void {
  layoutDirty = true;
  scheduleUpdate();
}

function onScroll(): void {
  if (document.hidden) return;
  scheduleUpdate();
}

function onResize(): void {
  layoutDirty = true;
  scheduleUpdate();
}

function onVisibilityChange(): void {
  if (document.hidden) {
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    return;
  }
  requestRefresh();
}

function shouldParallax(el: HTMLElement): boolean {
  const cover = el.closest<HTMLElement>('.inv-cover');
  if (!cover) return true;
  // Cover gate publik bersifat fixed & terkunci; parallax scroll hanya untuk
  // mode pratinjau yang cover-nya relatif mengikuti dokumen.
  return cover.classList.contains('inv-cover--preview');
}

function scan(): void {
  nav = document.querySelector<HTMLElement>('.inv-nav');
  content = document.getElementById('konten-undangan');

  if (!revealObserver) {
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-visible');
          revealObserver?.unobserve(entry.target);
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -6% 0px' }
    );
  }
  const reveals = document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR);
  for (const el of reveals) {
    if (el.dataset.motionBound === '1') continue;
    el.dataset.motionBound = '1';
    if (el.classList.contains('is-visible')) continue;
    revealObserver.observe(el);
  }

  if (!sectionObserver) {
    sectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        }
      },
      { rootMargin: '-45% 0px -50% 0px', threshold: 0 }
    );
  }
  const sections = document.querySelectorAll<HTMLElement>(SECTION_SELECTOR);
  for (const section of sections) {
    if (section.dataset.navBound === '1') continue;
    section.dataset.navBound = '1';
    sectionObserver.observe(section);
  }

  parallaxElements = Array.from(
    document.querySelectorAll<HTMLElement>(PARALLAX_SELECTOR)
  ).filter(shouldParallax);

  if (!scrollBound) {
    scrollBound = true;
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
}

function bindReducedMotion(): void {
  if (reducedBound || typeof window.matchMedia !== 'function') return;
  reducedBound = true;
  const media = window.matchMedia(REDUCED_QUERY);
  const onChange = () => {
    if (media.matches) {
      document.documentElement.classList.remove('has-motion');
    } else if (!document.documentElement.classList.contains('has-motion')) {
      initInvitationMotion();
    }
  };
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onChange);
  }
}

/** Pasang sistem gerak; idempoten & aman dipanggil ulang. */
export function initInvitationMotion(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
    root.classList.remove('has-motion');
    return;
  }
  try {
    bindReducedMotion();
    root.classList.add('has-motion');
    scan();
    requestRefresh();
  } catch {
    // Bila gagal, jangan pernah menyembunyikan konten.
    root.classList.remove('has-motion');
  }
}

/**
 * Jembatan opsional untuk animasi keluar cover yang disediakan modul
 * enhancement pro (dimuat lazy). Entry baseline tidak mengimpor modul pro;
 * bila animator belum terdaftar, pemanggil memakai fallback CSS/transisi waktu.
 */
export type CoverExitAnimator = (
  cover: HTMLElement,
  done: () => void
) => boolean;

let coverExitAnimator: CoverExitAnimator | null = null;

export function setCoverExitAnimator(animator: CoverExitAnimator | null): void {
  coverExitAnimator = animator;
}

export function runCoverExit(cover: HTMLElement, done: () => void): boolean {
  if (!coverExitAnimator) return false;
  try {
    return coverExitAnimator(cover, done) === true;
  } catch {
    return false;
  }
}

/**
 * Pindai ulang elemen baru (mis. galeri hasil update pratinjau live) tanpa
 * menggandakan observer/listener.
 */
export function refreshInvitationMotion(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (prefersReducedMotion()) {
    root.classList.remove('has-motion');
    return;
  }
  if (!root.classList.contains('has-motion')) return;
  try {
    scan();
    requestRefresh();
  } catch {
    root.classList.remove('has-motion');
  }
}
