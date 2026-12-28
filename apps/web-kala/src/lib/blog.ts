import { mediaUrl, type PayloadArticle, type PayloadService } from './payload';

export interface ArticleAncestor {
  title: string;
  slug: string;
  fullSlug: string;
}

export interface ArticleChildSummary {
  title: string;
  description: string;
  slug: string;
  fullSlug: string;
  category: 'bayi' | 'ibu-menyusui' | 'layanan' | 'kehamilan';
}

export interface RelatedServiceLink {
  name: string;
  slug: string;
}

export interface ArticleTreeMeta {
  fullSlug: string;
  ancestors: ArticleAncestor[];
  children: ArticleChildSummary[];
  relatedArticles: ArticleChildSummary[];
  relatedServices: RelatedServiceLink[];
}

export interface BlogEntryData {
  title: string;
  description: string;
  pubDate: Date;
  updatedDate: Date;
  author: string;
  authorTitle?: string;
  category: 'bayi' | 'ibu-menyusui' | 'layanan' | 'kehamilan';
  heroImage?: string;
  heroImageAlt?: string;
  keywords?: string[];
  medicalReviewer?: string;
  fullSlug?: string;
  isPillarArticle?: boolean;
  ancestors?: ArticleAncestor[];
  children?: ArticleChildSummary[];
  relatedArticles?: ArticleChildSummary[];
  relatedServices?: RelatedServiceLink[];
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

function resolveRefId(ref: string | { id?: string } | null | undefined): string | null {
  if (!ref) return null;
  if (typeof ref === 'string' || typeof ref === 'number') return String(ref);
  return ref.id ? String(ref.id) : null;
}

/**
 * Normalisasi keywords dari CMS yang bisa berupa array objek { keyword },
 * array string, atau string dipisah koma (data lama/produksi).
 */
function normalizeKeywords(value: unknown): string[] {
  if (value == null) return [];
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    const result: string[] = [];
    for (const item of value) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) result.push(trimmed);
      } else if (item && typeof item === 'object' && 'keyword' in item) {
        const keyword = (item as { keyword?: unknown }).keyword;
        if (typeof keyword === 'string' && keyword.length > 0) result.push(keyword);
      }
    }
    return result;
  }
  return [];
}

/**
 * AG-002: Bangun peta hierarki nested post (fullSlug, ancestors, children, relatedArticles, relatedServices)
 * dari daftar artikel CMS.
 */
export function buildArticleTreeMetadata(articles: PayloadArticle[]): Map<string, ArticleTreeMeta> {
  const byId = new Map<string, PayloadArticle>();
  for (const art of articles) {
    if (art.id) byId.set(String(art.id), art);
  }

  const computedFullSlug = new Map<string, string>();
  const getFullSlug = (art: PayloadArticle): string => {
    const idKey = String(art.id);
    if (computedFullSlug.has(idKey)) return computedFullSlug.get(idKey)!;
    if (art.fullSlug) {
      computedFullSlug.set(idKey, art.fullSlug);
      return art.fullSlug;
    }
    const segments: string[] = [art.slug];
    const visited = new Set<string>([idKey]);
    let parentId = resolveRefId(art.internalLinking?.parentPillar as any);
    let guard = 0;
    while (parentId && guard < 10 && !visited.has(parentId)) {
      visited.add(parentId);
      const parentDoc = byId.get(parentId);
      if (!parentDoc) break;
      segments.unshift(parentDoc.slug);
      parentId = resolveRefId(parentDoc.internalLinking?.parentPillar as any);
      guard++;
    }
    const result = segments.join('/');
    computedFullSlug.set(idKey, result);
    return result;
  };

  // Hitung semua fullSlug terlebih dahulu
  for (const art of articles) {
    getFullSlug(art);
  }

  // Kumpulkan children per parentId
  const childrenByParent = new Map<string, ArticleChildSummary[]>();
  for (const art of articles) {
    const parentId = resolveRefId(art.internalLinking?.parentPillar as any);
    if (parentId && byId.has(parentId)) {
      const list = childrenByParent.get(parentId) || [];
      list.push({
        title: art.title,
        description: art.description,
        slug: art.slug,
        fullSlug: getFullSlug(art),
        category: art.category,
      });
      childrenByParent.set(parentId, list);
    }
  }

  const metaMap = new Map<string, ArticleTreeMeta>();
  for (const art of articles) {
    const idKey = String(art.id);
    const ancestors: ArticleAncestor[] = [];
    const visited = new Set<string>([idKey]);
    let parentId = resolveRefId(art.internalLinking?.parentPillar as any);
    let guard = 0;
    while (parentId && guard < 10 && !visited.has(parentId)) {
      visited.add(parentId);
      const parentDoc = byId.get(parentId);
      if (!parentDoc) break;
      ancestors.unshift({
        title: parentDoc.title,
        slug: parentDoc.slug,
        fullSlug: getFullSlug(parentDoc),
      });
      parentId = resolveRefId(parentDoc.internalLinking?.parentPillar as any);
      guard++;
    }

    const relatedArticles: ArticleChildSummary[] = [];
    for (const rel of art.internalLinking?.relatedArticles || []) {
      const relId = resolveRefId(rel as any);
      const relDoc = relId ? byId.get(relId) : (typeof rel === 'object' ? rel : undefined);
      if (relDoc && String(relDoc.id) !== idKey) {
        relatedArticles.push({
          title: relDoc.title,
          description: relDoc.description,
          slug: relDoc.slug,
          fullSlug: getFullSlug(relDoc),
          category: relDoc.category,
        });
      }
    }

    const relatedServices: RelatedServiceLink[] = [];
    for (const srv of art.internalLinking?.relatedServices || []) {
      if (typeof srv === 'object' && srv !== null && (srv as PayloadService).slug) {
        relatedServices.push({
          name: (srv as PayloadService).name,
          slug: (srv as PayloadService).slug,
        });
      }
    }

    metaMap.set(idKey, {
      fullSlug: getFullSlug(art),
      ancestors,
      children: childrenByParent.get(idKey) || [],
      relatedArticles,
      relatedServices,
    });
  }

  return metaMap;
}

/** Ubah artikel CMS menjadi bentuk yang dipahami BlogPostLayout. */
export function toBlogEntry(article: PayloadArticle, treeMeta?: ArticleTreeMeta): BlogEntry {
  const resolvedFullSlug = treeMeta?.fullSlug || article.fullSlug || article.slug;
  return {
    slug: resolvedFullSlug,
    data: {
      title: article.title,
      description: article.description,
      pubDate: new Date(article.pubDate),
      updatedDate: new Date(article.updatedDate || article.pubDate),
      author: article.author,
      authorTitle: article.authorTitle,
      category: article.category,
      heroImage: mediaUrl(article.heroImage, article.heroImageUrlFallback || '/images/hero-baby.jpg'),
      heroImageAlt: article.heroImageAlt,
      keywords: normalizeKeywords(article.keywords),
      medicalReviewer: article.medicalReviewer,
      fullSlug: resolvedFullSlug,
      isPillarArticle: Boolean(article.internalLinking?.isPillarArticle),
      ancestors: treeMeta?.ancestors || [],
      children: treeMeta?.children || [],
      relatedArticles: treeMeta?.relatedArticles || [],
      relatedServices: treeMeta?.relatedServices || [],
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
