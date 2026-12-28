/**
 * Helper URL halaman tunggal (Fase 1 — trailing slash).
 *
 * Semua URL halaman HTML wajib memakai trailing slash, sedangkan file,
 * endpoint /api, dan URL eksternal dibiarkan apa adanya. Helper ini adalah
 * satu-satunya tempat logika tersebut berada; template dan konfigurasi
 * Astro memakainya agar canonical = og:url = twitter:url = <loc> sitemap.
 */

const FILE_EXTENSION_RE = /\.[a-z0-9]{1,8}$/i;

/** Pisahkan path dari suffix query/hash pada karakter pertama `?` atau `#`. */
function splitPathSuffix(raw: string): { path: string; suffix: string } {
  const queryIndex = raw.indexOf('?');
  const hashIndex = raw.indexOf('#');
  let cut = raw.length;
  if (queryIndex !== -1) cut = Math.min(cut, queryIndex);
  if (hashIndex !== -1) cut = Math.min(cut, hashIndex);
  return { path: raw.slice(0, cut), suffix: raw.slice(cut) };
}

function hasFileExtension(path: string): boolean {
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  return FILE_EXTENSION_RE.test(lastSegment);
}

/**
 * Normalisasi path root-relative menjadi bentuk trailing slash.
 *
 * - `''` / null / undefined -> `'/'`
 * - tidak diawali `'/'`, atau diawali `'//'` -> apa adanya
 * - `'/'` -> `'/' + suffix` (tetap)
 * - `'/api'` atau diawali `'/api/'` -> apa adanya
 * - segmen terakhir bere ekstensi file (mis. `.xml`, `.txt`, `.webp`) -> apa adanya
 * - selain itu tambahkan `'/'` di akhir path, lalu sambungkan suffix
 *
 * Contoh: `'/blog?kategori=bayi'` -> `'/blog/?kategori=bayi'`;
 * `'/tentang-kami/#tim'` -> `'/tentang-kami/#tim'`;
 * `'/images/logo-kala.png'` -> tetap; `'/api/health'` -> tetap.
 */
export function normalizePagePath(input: string): string {
  if (input === null || input === undefined) return '/';
  const raw = String(input);
  if (!raw) return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return raw;

  const { path, suffix } = splitPathSuffix(raw);
  if (path === '/') return `/${suffix}`;
  if (path === '/api' || path.startsWith('/api/')) return raw;
  if (hasFileExtension(path)) return raw;
  return `${path.endsWith('/') ? path : `${path}/`}${suffix}`;
}

/**
 * Normalisasi URL absolut/relatif terhadap base URL situs.
 *
 * - eksternal, `mailto:`, `tel:`, `#…`, dan protocol-relative -> apa adanya
 * - absolut http(s) dengan origin sama dengan `siteBaseUrl` -> pathname dinormalisasi
 * - root-relative -> {@link normalizePagePath}
 */
export function normalizePageUrl(input: string, siteBaseUrl: string): string {
  if (input === null || input === undefined) return normalizePagePath('');
  const raw = String(input);
  if (!raw) return normalizePagePath(raw);

  if (raw.startsWith('#') || raw.startsWith('//')) return raw;
  if (/^(mailto:|tel:|data:|javascript:)/i.test(raw)) return raw;

  if (/^https?:\/\//i.test(raw)) {
    if (!siteBaseUrl) return raw;
    try {
      const url = new URL(raw);
      const base = new URL(siteBaseUrl);
      if (url.origin !== base.origin) return raw;
      url.pathname = normalizePagePath(url.pathname);
      return url.href;
    } catch {
      return raw;
    }
  }

  if (raw.startsWith('/')) return normalizePagePath(raw);
  return raw;
}

/**
 * Helper href untuk template.
 *
 * Eksternal, `mailto:`/`tel:`, `#…`, `//…`, path file, dan `/api` dibiarkan
 * apa adanya; root-relative dinormalisasi; URL absolut same-origin
 * dinormalisasi bila `siteBaseUrl` diberikan.
 */
export function pageHref(input: string, siteBaseUrl?: string): string {
  if (input === null || input === undefined) return '#';
  const raw = String(input);
  if (!raw) return '#';

  if (raw.startsWith('#') || raw.startsWith('//')) return raw;
  if (/^(mailto:|tel:)/i.test(raw)) return raw;
  if (/^https?:\/\//i.test(raw)) {
    return siteBaseUrl ? normalizePageUrl(raw, siteBaseUrl) : raw;
  }
  if (raw.startsWith('/')) return normalizePagePath(raw);
  return raw;
}
