import { and, asc, desc, eq, exists, isNotNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { createDb, posts, publicationEvents, revisions, type PublicationAction } from '../db/index.ts';
import { extractWidgetRefs } from './markdown.mjs';

export const slugSchema = z.string().max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/);
export const draftSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(200),
  markdown: z.string().min(1).max(100_000).refine(value => value.trim().length > 0),
  summary: z.string().trim().max(500).nullish().transform(value => value || null),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([])
    .transform(values => [...new Set(values)]),
  cover: z.string().trim().max(2048).refine(value => {
    if (/^\/(?![\\/])/.test(value) && !/[\\\s]/.test(value)) return true;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch { return false; }
  }).nullish().transform(value => value || null),
}).strict();

export type DraftInput = z.output<typeof draftSchema>;
const revisionFields = {
  version: revisions.id, title: revisions.title, summary: revisions.summary,
  tags: revisions.tags, cover: revisions.cover, createdAt: revisions.createdAt,
};
const contentFields = { ...revisionFields, markdown: revisions.markdown };
const draftSummaryFields = {
  id: posts.id, owner: posts.owner, publicVersion: posts.publicVersion,
  version: revisions.id, title: revisions.title, createdAt: revisions.createdAt,
};
const publicFields = {
  ...revisionFields, slug: posts.slug,
  publishedAt: sql<string>`${posts.firstPublishedAt}`,
  publicUpdatedAt: sql<string>`${posts.publicUpdatedAt}`,
};

export type PublicPost = Awaited<ReturnType<typeof listPublic>>[number];
export type Draft = NonNullable<Awaited<ReturnType<typeof getDraft>>>;

export function listPublic(d1: D1Database) {
  return createDb(d1).select(publicFields).from(posts)
    .innerJoin(revisions, eq(revisions.id, posts.publicVersion))
    .where(isNotNull(posts.publicVersion))
    .orderBy(desc(posts.firstPublishedAt), asc(posts.slug));
}

export async function getPublic(d1: D1Database, slug: string) {
  const post = await createDb(d1).select({ ...publicFields, markdown: revisions.markdown }).from(posts)
    .innerJoin(revisions, eq(revisions.id, posts.publicVersion)).where(eq(posts.slug, slug)).limit(1).get();
  return post ?? null;
}

export function listDrafts(d1: D1Database) {
  const createdAt = sql<string>`COALESCE(${posts.createdAt}, ${revisions.createdAt})`;
  return createDb(d1).select({ ...draftSummaryFields, createdAt, publishedAt: posts.firstPublishedAt }).from(posts)
    .innerJoin(revisions, eq(revisions.id, posts.draftVersion))
    .orderBy(desc(sql`COALESCE(${posts.firstPublishedAt}, ${createdAt})`), asc(posts.slug));
}

export async function getDraft(d1: D1Database, id: string, owner?: string) {
  const draft = await createDb(d1).select({
    ...draftSummaryFields, ...contentFields, slug: posts.slug, publishedAt: posts.firstPublishedAt,
  })
    .from(posts).innerJoin(revisions, eq(revisions.id, posts.draftVersion))
    .where(and(eq(posts.id, id), owner ? eq(posts.owner, owner) : undefined)).limit(1).get();
  return draft ?? null;
}

export const articleStatuses = ['all', 'published', 'draft', 'unpublished'] as const;
export const articleViews = ['draft', 'published'] as const;
export type ArticleView = typeof articleViews[number];
export type ArticleLookup = { id: string; slug?: never } | { id?: never; slug: string };
export type ArticleFilter = {
  status?: typeof articleStatuses[number];
  tag?: string;
  query?: string;
  limit?: number;
  offset?: number;
};

export async function listArticles(d1: D1Database, filter: ArticleFilter = {}) {
  const articles = await createDb(d1).select({
    ...draftSummaryFields, slug: posts.slug, summary: revisions.summary, tags: revisions.tags,
    cover: revisions.cover, publishedAt: posts.firstPublishedAt, publicUpdatedAt: posts.publicUpdatedAt,
    updatedAt: sql<string>`COALESCE(${posts.updatedAt}, ${revisions.createdAt})`,
  }).from(posts).innerJoin(revisions, eq(revisions.id, posts.draftVersion))
    .orderBy(desc(posts.updatedAt), asc(posts.slug)).all();
  const query = filter.query?.trim().toLowerCase();
  const matches = articles.filter(article => {
    if (filter.status === 'published' && !article.publicVersion) return false;
    if (filter.status === 'unpublished' && article.publicVersion) return false;
    if (filter.status === 'draft' && article.publicVersion === article.version) return false;
    if (filter.tag && !article.tags.includes(filter.tag)) return false;
    return !query || [article.title, article.slug, article.summary ?? '', ...article.tags]
      .some(value => value.toLowerCase().includes(query));
  });
  const limit = Math.min(200, Math.max(1, filter.limit ?? 50));
  const offset = Math.max(0, filter.offset ?? 0);
  return { items: matches.slice(offset, offset + limit), total: matches.length, limit, offset };
}

export async function getArticle(d1: D1Database, lookup: ArticleLookup, view: ArticleView = 'draft') {
  const row = await createDb(d1).select({
    ...contentFields, id: posts.id, slug: posts.slug, owner: posts.owner,
    draftVersion: posts.draftVersion, publishedVersion: posts.publicVersion,
    publishedAt: posts.firstPublishedAt, publicUpdatedAt: posts.publicUpdatedAt,
  }).from(posts).innerJoin(revisions, eq(revisions.id, view === 'published' ? posts.publicVersion : posts.draftVersion))
    .where(lookup.id !== undefined ? eq(posts.id, lookup.id) : eq(posts.slug, lookup.slug)).get();
  if (!row) return null;
  const { createdAt, ...content } = row;
  return {
    ...content, view, draftVersion: content.draftVersion!, updatedAt: createdAt,
    status: content.publishedVersion === content.draftVersion ? 'published' as const : 'draft' as const,
    hasPublishedVersion: content.publishedVersion !== null,
  };
}

export async function findArticlesUsingWidget(d1: D1Database, widgetSlug: string) {
  const rows = await createDb(d1).select({
    id: posts.id, slug: posts.slug, draftVersion: posts.draftVersion, publicVersion: posts.publicVersion,
    version: revisions.id, title: revisions.title, markdown: revisions.markdown,
  }).from(posts).innerJoin(revisions, and(eq(revisions.postId, posts.id),
    or(eq(revisions.id, posts.draftVersion), eq(revisions.id, posts.publicVersion))))
    .orderBy(asc(posts.slug)).all();
  const usages = new Map<string, {
    id: string; slug: string; title: string; hasPublishedVersion: boolean; inDraft: boolean; inPublished: boolean;
  }>();
  for (const row of rows) {
    const prior = usages.get(row.id);
    const inDraft = row.version === row.draftVersion;
    const references = (await extractWidgetRefs(row.markdown)).some(ref => ref.slug === widgetSlug);
    usages.set(row.id, {
      id: row.id, slug: row.slug, title: inDraft ? row.title : prior?.title ?? row.title,
      hasPublishedVersion: row.publicVersion !== null,
      inDraft: Boolean(prior?.inDraft || (references && inDraft)),
      inPublished: Boolean(prior?.inPublished || (references && row.version === row.publicVersion)),
    });
  }
  return [...usages.values()].filter(row => row.inDraft || row.inPublished);
}

export async function sha256(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export class BlogError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export async function createDraft(d1: D1Database, draft: DraftInput, owner: string, key?: string) {
  const db = createDb(d1);
  const { slug, ...content } = draft;
  const hash = key ? await sha256(JSON.stringify(draft)) : null;
  const id = crypto.randomUUID();
  const version = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await db.batch([
      db.insert(posts).values({ id, slug, owner, idempotencyKey: key, requestHash: hash, createdAt: now, updatedAt: now }),
      db.insert(revisions).values({ ...content, id: version, postId: id, actor: owner, createdAt: now }),
    ]);
  } catch (error) {
    if (key) {
      const existing = await db.select({ id: posts.id, requestHash: posts.requestHash }).from(posts)
        .where(and(eq(posts.owner, owner), eq(posts.idempotencyKey, key))).limit(1).get();
      if (existing) {
        if (existing.requestHash !== hash) throw new BlogError(409, '此幂等键已用于另一份稿件。');
        return { draft: (await getDraft(d1, existing.id))!, created: false };
      }
    }
    if (await db.select({ id: posts.id }).from(posts).where(eq(posts.slug, slug)).limit(1).get()) {
      throw new BlogError(409, '此文章路径已被使用。');
    }
    throw error;
  }
  return { draft: (await getDraft(d1, id))!, created: true };
}

export async function updateDraft(
  d1: D1Database, id: string, expected: string, input: DraftInput, actor: string, owner?: string,
) {
  const current = await getDraft(d1, id, owner);
  if (!current) throw new BlogError(404, '找不到稿件。');
  if (current.slug !== input.slug) throw new BlogError(409, '稿件建立后，公开路径固定。');
  const { title, markdown, summary, tags, cover } = input;
  const version = crypto.randomUUID();
  const now = new Date().toISOString();
  // Compare-and-insert must be one statement; the trigger advances the draft in the same write.
  const saved = await createDb(d1).all<{ id: string }>(sql`
    INSERT INTO ${revisions}(id, post_id, title, markdown, summary, tags, cover, actor, created_at)
    SELECT ${version}, ${id}, ${title}, ${markdown}, ${summary}, ${sql.param(tags, revisions.tags)}, ${cover}, ${actor}, ${now}
    FROM ${posts} WHERE ${posts.id} = ${id} AND ${posts.draftVersion} = ${expected}
    RETURNING id
  `);
  if (!saved.length) throw new BlogError(409, '稿件已有更新，请重新打开最新版本。');
  return (await getDraft(d1, id, owner))!;
}

export function history(d1: D1Database, id: string) {
  return createDb(d1).select({
    action: sql<PublicationAction>`${publicationEvents.action}`,
    version: publicationEvents.version, previousVersion: publicationEvents.previousVersion,
    actor: publicationEvents.actor, createdAt: publicationEvents.createdAt, title: revisions.title,
  }).from(publicationEvents).leftJoin(revisions, eq(revisions.id, publicationEvents.version))
    .where(eq(publicationEvents.postId, id)).orderBy(desc(publicationEvents.id));
}

export async function getPublishedRevision(d1: D1Database, id: string, version: string) {
  const db = createDb(d1);
  const published = db.select({ id: publicationEvents.id }).from(publicationEvents)
    .where(and(eq(publicationEvents.postId, id), eq(publicationEvents.version, version)));
  const revision = await db.select(contentFields).from(revisions)
    .where(and(eq(revisions.postId, id), eq(revisions.id, version), exists(published))).limit(1).get();
  return revision ?? null;
}

export async function changePublication(
  d1: D1Database, id: string, action: PublicationAction,
  version: string, expectedPublic: string | null, actor: string,
) {
  const db = createDb(d1);
  const now = new Date().toISOString();
  const next = action === 'unpublish' ? null : version;
  const guard = action === 'publish' ? eq(posts.draftVersion, version)
    : action === 'restore' ? exists(db.select({ id: publicationEvents.id }).from(publicationEvents)
      .where(and(eq(publicationEvents.postId, id), eq(publicationEvents.version, version))))
    : eq(posts.publicVersion, version);
  const changed = await db.update(posts).set({
    publicVersion: next,
    ...(next !== null && {
      firstPublishedAt: sql`COALESCE(${posts.firstPublishedAt}, ${now})`,
      publicUpdatedAt: now,
      updatedAt: now,
    }),
    lastAction: action, actionBy: actor, actionAt: now,
  }).where(and(eq(posts.id, id), sql`${posts.publicVersion} IS ${expectedPublic}`, guard,
    sql`${posts.publicVersion} IS NOT ${next}`)).returning({ id: posts.id }).get();
  if (!changed) throw new BlogError(409, '文章状态或预览版本已变化，请重新核对。');
}

export function postPath(slug: string) {
  return '/posts/' + slug.split('/').map(encodeURIComponent).join('/');
}

export function formatDay(value: string) {
  return value.slice(0, 10).replaceAll('-', '.');
}

export function extractExcerpt(markdown: string, maxChars = 128): string {
  const prose = markdown
    .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|$(?![\s\S]))/gm, '')
    .replace(/^[ \t]*(?:\[!(?:video:|widget(?:\]|:)).*|#{1,6}[ \t].*|[-*_]{3,}[ \t]*)$/gm, '')
    .replace(/^[ \t]*(?:>[ \t]?|[-*+][ \t]+|\d+\.[ \t]+)/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, (match, label: string) => match.startsWith('!') ? '' : label)
    .replace(/[`*]|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(prose);
  if (chars.length <= maxChars) return prose;
  if (maxChars <= 0) return '';
  return chars.slice(0, maxChars - 1).join('').trimEnd() + '…';
}

export function decodeRouteParam(value = '') {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}
