import { mediaUrl, type PayloadArticle } from './payload';

/**
 * True jika artikel punya isi Lexical yang benar-benar berisi teks.
 * Dipakai untuk mencegah artikel "cangkang" (metadata saja) tayang sebagai halaman kosong.
 */
export function hasArticleContent(article: Pick<PayloadArticle, 'content'> | null | undefined): boolean {
  const collect = (node: any): string => {
    if (!node || typeof node !== 'object') return '';
    if (typeof node.text === 'string') return node.text;
    if (Array.isArray(node.children)) return node.children.map(collect).join(' ');
    return '';
  };
  return collect(article?.content?.root).trim().length > 0;
}

export interface BlogEntryData {
  title: string;
  description: string;
  pubDate: Date;
  updatedDate: Date;
  author: string;
  authorTitle?: string;
  category: string;
  tags?: string[];
  quickSummary?: string[];
  heroImage?: string;
  heroImageAlt?: string;
  keywords?: string[];
  seo?: {
    metaTitle?: string;
    ogImage?: { url?: string; alt?: string } | string;
    noIndex?: boolean;
    canonicalUrl?: string;
  };
}

export interface BlogEntry {
  slug: string;
  data: BlogEntryData;
}

/** Pecah teks koma (tags/keywords dari CMS) menjadi daftar bersih. Toleran bentuk lama (array). */
export function splitCommaList(value: string | Array<{ tag?: string; keyword?: string }> | null | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((item) => String(item?.tag || item?.keyword || '')).map((s) => s.trim()).filter(Boolean);
  }
  return String(value).split(',').map((s) => s.trim()).filter(Boolean);
}

/** Pecah teks ringkasan cepat (satu poin per baris) menjadi daftar bersih. */
export function splitLineList(value: string | Array<{ point?: string }> | null | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((item) => String(item?.point || '')).map((s) => s.trim()).filter(Boolean);
  }
  return String(value)
    .split(/\r?\n/)
    .map((s) => s.replace(/^[\s•\-*]\s*/, '').trim())
    .filter(Boolean);
}

/** Ubah artikel CMS menjadi bentuk yang dipahami BlogPostLayout. */
export function toBlogEntry(article: PayloadArticle): BlogEntry {
  return {
    slug: article.slug,
    data: {
      title: article.title,
      description: article.description,
      pubDate: new Date(article.pubDate),
      updatedDate: new Date(article.updatedDate || article.pubDate),
      author: article.author,
      authorTitle: article.authorTitle,
      category: article.category,
      tags: splitCommaList(article.tags),
      quickSummary: splitLineList(article.quickSummary),
      heroImage: mediaUrl(article.heroImage, article.heroImageUrlFallback || '/images/hero-baby.jpg'),
      heroImageAlt: article.heroImageAlt,
      keywords: splitCommaList(article.keywords),
      seo: article.seo
        ? {
            metaTitle: article.seo.metaTitle,
            ogImage: article.seo.ogImage
              ? { url: mediaUrl(article.seo.ogImage.url), alt: article.seo.ogImage.alt }
              : undefined,
            noIndex: article.seo.noIndex,
            canonicalUrl: article.seo.canonicalUrl,
          }
        : undefined,
    },
  };
}

export const ARTICLE_CATEGORY_LABELS: Record<string, string> = {
  bayi: 'Bayi & Newborn',
  'ibu-menyusui': 'Ibu Menyusui & Postpartum',
  layanan: 'Layanan & Paket Homecare',
  kehamilan: 'Kehamilan & Persiapan Lahir',
};

/** Label kategori: pakai label resmi bila ada, selain itu rapikan slug bebas editor. */
export function articleCategoryLabel(value: string): string {
  const key = String(value || '').trim();
  if (!key) return 'Umum';
  if (ARTICLE_CATEGORY_LABELS[key]) return ARTICLE_CATEGORY_LABELS[key];
  return key.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Plain text dari pohon Lexical (untuk hitung waktu baca). */
export function lexicalPlainText(content: any): string {
  const collect = (node: any): string => {
    if (!node || typeof node !== 'object') return '';
    if (typeof node.text === 'string') return node.text;
    if (Array.isArray(node.children)) return node.children.map(collect).join(' ');
    return '';
  };
  return collect(content?.root || content).replace(/\s+/g, ' ').trim();
}

/** Estimasi waktu baca: ~200 kata/menit, minimal 1 menit. */
export function estimateReadingMinutesFromText(text: string): number {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export function estimateReadingMinutes(article: Pick<PayloadArticle, 'content'>): number {
  return estimateReadingMinutesFromText(lexicalPlainText(article?.content));
}

export interface ArticleHeading {
  level: 2 | 3;
  text: string;
  id: string;
}

function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'bagian';
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

/**
 * Sisipkan id pada heading H2/H3 di HTML hasil render Lexical sekaligus
 * kembalikan daftar heading untuk Table of Contents.
 */
export function addHeadingIds(html: string): { html: string; headings: ArticleHeading[] } {
  const headings: ArticleHeading[] = [];
  const seen = new Map<string, number>();

  const withIds = String(html || '').replace(/<h([23])((?:[^>]*)?)>([\s\S]*?)<\/h\1>/gi, (match, levelRaw, attrs, inner) => {
    const text = decodeHtmlEntities(String(inner).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!text) return match;
    const existing = String(attrs).match(/\bid="([^"]+)"/i)?.[1];
    let id = existing || slugifyHeading(text);
    const count = (seen.get(id) || 0) + 1;
    seen.set(id, count);
    if (count > 1) id = `${id}-${count}`;
    headings.push({ level: Number(levelRaw) as 2 | 3, text, id });
    if (existing) return match;
    return `<h${levelRaw} id="${id}"${attrs}>${inner}</h${levelRaw}>`;
  });

  return { html: withIds, headings };
}

export interface RelatedArticleInput {
  slug: string;
  title: string;
  category: string;
  tags?: string[];
  pubDate: Date;
  heroImage?: string;
  heroImageAlt?: string;
}

function normalizeTag(tag: string): string {
  return String(tag || '').trim().toLowerCase();
}

/**
 * Artikel terkait di bawah artikel: dicocokkan dari kategori yang sama
 * dan tags yang berbagi kata. Bila hasil cocok kurang dari batas, sisanya
 * diisi artikel terbaru lain (tidak termasuk artikel itu sendiri).
 */
export function getRelatedArticles(
  current: RelatedArticleInput,
  all: RelatedArticleInput[],
  limit = 3
): RelatedArticleInput[] {
  const currentTags = new Set((current.tags || []).map(normalizeTag).filter(Boolean));
  const scored = all
    .filter((article) => article.slug !== current.slug)
    .map((article) => {
      const sharedTags = (article.tags || []).filter((tag) => currentTags.has(normalizeTag(tag))).length;
      const score = (article.category === current.category ? 2 : 0) + sharedTags * 3;
      return { article, score };
    });

  const matched = scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || b.article.pubDate.valueOf() - a.article.pubDate.valueOf())
    .map((row) => row.article);

  if (matched.length >= limit) return matched.slice(0, limit);

  const picked = new Set(matched.map((a) => a.slug));
  const fill = scored
    .filter((row) => !picked.has(row.article.slug))
    .sort((a, b) => b.article.pubDate.valueOf() - a.article.pubDate.valueOf())
    .map((row) => row.article);

  return [...matched, ...fill].slice(0, limit);
}
