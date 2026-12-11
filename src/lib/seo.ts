import { config } from './config.ts';

export const DEFAULT_OG_IMAGE = '/avatar.jpg';
export const SITE_LOCALE = 'zh_CN';

export type ArticleSeo = { publishedAt: string; modifiedAt?: string | null; tags?: readonly string[] };
export type JsonLdNode = Record<string, unknown>;
export type BreadcrumbItem = { name: string; path: string };

const context = 'https://schema.org';
const inLanguage = 'zh-CN';

export function resolveAbsoluteUrl(pathOrUrl: string, site: URL | string): string {
  return new URL(pathOrUrl, site).href;
}

export function serializeJsonLd(data: JsonLdNode | readonly JsonLdNode[]): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function buildAuthor(site: URL | string) {
  return {
    '@type': 'Person',
    name: config.author.name,
    url: resolveAbsoluteUrl('/about', site),
    image: resolveAbsoluteUrl(DEFAULT_OG_IMAGE, site),
    sameAs: [config.author.github],
  };
}

export function buildWebsiteJsonLd(site: URL | string): JsonLdNode {
  return {
    '@context': context,
    '@type': 'WebSite',
    name: config.metadata.title,
    description: config.metadata.description,
    url: resolveAbsoluteUrl('/', site),
    inLanguage,
    author: buildAuthor(site),
  };
}

export function buildProfilePageJsonLd(site: URL | string): JsonLdNode {
  return {
    '@context': context,
    '@type': 'ProfilePage',
    url: resolveAbsoluteUrl('/about', site),
    inLanguage,
    mainEntity: { ...buildAuthor(site), description: config.author.about },
  };
}

export function buildBlogPostingJsonLd(site: URL | string, post: ArticleSeo & {
  title: string; description: string; path: string; cover?: string | null;
}): JsonLdNode {
  const url = resolveAbsoluteUrl(post.path, site);
  const author = buildAuthor(site);
  return {
    '@context': context,
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    inLanguage,
    datePublished: new Date(post.publishedAt).toISOString(),
    dateModified: new Date(post.modifiedAt ?? post.publishedAt).toISOString(),
    image: resolveAbsoluteUrl(post.cover || DEFAULT_OG_IMAGE, site),
    author,
    publisher: author,
    ...(post.tags?.length ? { keywords: post.tags.join(', ') } : {}),
  };
}

export function buildBreadcrumbJsonLd(site: URL | string, items: readonly BreadcrumbItem[]): JsonLdNode {
  return {
    '@context': context,
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ name, path }, index) => ({
      '@type': 'ListItem', position: index + 1, name, item: resolveAbsoluteUrl(path, site),
    })),
  };
}
