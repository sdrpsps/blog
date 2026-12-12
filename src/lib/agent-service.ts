import {
  BlogError, createDraft, draftSchema, getArticle, listArticles, updateDraft,
  type ArticleFilter, type ArticleLookup, type ArticleView, type DraftInput,
} from './blog.ts';
import { serializeDraft } from './http.ts';

export async function listAgentArticles(db: D1Database, filter?: ArticleFilter) {
  const result = await listArticles(db, filter);
  return {
    ...result,
    items: result.items.map(({ id, slug, title, summary, tags, owner, version, publicVersion, publishedAt, updatedAt }) => ({
      id, slug, title, summary, tags, owner, version, publishedVersion: publicVersion, publishedAt, updatedAt,
      status: publicVersion === version ? 'published' : 'draft', hasPublishedVersion: publicVersion !== null,
    })),
  };
}

export async function getAgentArticle(db: D1Database, lookup: ArticleLookup, options: { view?: ArticleView } = {}) {
  const article = await getArticle(db, lookup, options.view);
  if (!article) return null;
  const { compiledComponents, ...content } = article;
  return { ...content, diagnostics: compiledComponents?.diagnostics ?? [] };
}

export async function createAgentDraft(db: D1Database, input: DraftInput, actor: string, idempotencyKey?: string) {
  const { created, draft } = await createDraft(db, input, actor, idempotencyKey);
  return { created, draft: serializeDraft(draft) };
}

export async function updateAgentDraft(
  db: D1Database, lookup: ArticleLookup, expectedVersion: string, input: Partial<DraftInput>, actor: string,
  { partial = false } = {},
) {
  const current = await getArticle(db, lookup, 'draft');
  if (!current) throw new BlogError(404, '找不到稿件。');
  if (input.slug !== undefined && input.slug !== current.slug) throw new BlogError(409, '稿件建立后，公开路径固定。');
  const { slug, title, markdown, summary, tags, cover } = current;
  const parsed = draftSchema.safeParse(partial ? { slug, title, markdown, summary, tags, cover, ...input } : input);
  if (!parsed.success) throw new BlogError(400, '请检查稿件字段和长度限制。');
  const draft = await updateDraft(db, current.id, expectedVersion, parsed.data, actor);
  return serializeDraft(draft);
}
