import {
  BlogError, createDraft, draftSchema, findArticlesUsingWidget, getArticle, listArticles, updateDraft,
  type ArticleFilter, type ArticleLookup, type ArticleView, type DraftInput,
} from './blog.ts';
import { serializeDraft } from './http.ts';
import { extractWidgetRefs } from './markdown.mjs';
import { validateWidgetCode, WidgetValidationError } from './widget-compiler.ts';
import {
  createWidget, getWidget, getWidgetsBySlugs, listWidgetsDetailed, updateWidget, widgetEtag, widgetSlug,
} from './widgets.ts';

type WidgetInput = Parameters<typeof updateWidget>[3];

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

function describeWidgetCode(code: string) {
  try {
    return validateWidgetCode(code).exports;
  } catch (error) {
    if (error instanceof WidgetValidationError) return [];
    throw error;
  }
}

async function articleWidgets(db: D1Database, markdown: string, includeSource = false) {
  const widgetRefs = await extractWidgetRefs(markdown);
  const slugs = [...new Set(widgetRefs.map(ref => ref.slug))];
  const found = await getWidgetsBySlugs(db, slugs);
  const missingWidgets = slugs.filter(slug => !found.has(slug));
  const widgets = includeSource ? await Promise.all([...found.values()].map(async widget => ({
    ...widget, etag: await widgetEtag(widget), exports: describeWidgetCode(widget.code),
  }))) : undefined;
  return { widgetRefs, missingWidgets, ...(widgets && { widgets }) };
}

export async function getAgentArticle(db: D1Database, lookup: ArticleLookup, options: { view?: ArticleView; includeWidgets?: boolean } = {}) {
  const article = await getArticle(db, lookup, options.view);
  if (!article) return null;
  return { ...article, ...await articleWidgets(db, article.markdown, options.includeWidgets) };
}

export async function createAgentDraft(db: D1Database, input: DraftInput, actor: string, idempotencyKey?: string) {
  const { created, draft } = await createDraft(db, input, actor, idempotencyKey);
  return { created, draft: { ...serializeDraft(draft), ...await articleWidgets(db, draft.markdown) } };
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
  return { ...serializeDraft(draft), ...await articleWidgets(db, draft.markdown) };
}

export async function listAgentWidgets(db: D1Database, query?: string) {
  const widgets = await listWidgetsDetailed(db);
  const search = query?.trim().toLowerCase();
  const matched = search
    ? widgets.filter(({ slug, title }) => slug.includes(search) || title.toLowerCase().includes(search))
    : widgets;
  return matched.map(({ code, ...summary }) => ({
    ...summary,
    exports: describeWidgetCode(code),
  }));
}

export async function getAgentWidget(db: D1Database, slug: string) {
  if (!widgetSlug.safeParse(slug).success) return null;
  const widget = await getWidget(db, slug);
  if (!widget) return null;
  const [etag, usedBy] = await Promise.all([widgetEtag(widget), findArticlesUsingWidget(db, slug)]);
  return { ...widget, etag, exports: describeWidgetCode(widget.code), usedBy };
}

export async function createAgentWidget(db: D1Database, input: unknown, actor: string) {
  const { widget, etag, exports } = await createWidget(db, input, actor);
  return { ...widget, etag, exports };
}

export async function updateAgentWidget(
  db: D1Database, slug: string, expectedEtag: string, input: WidgetInput, actor: string, { partial = false } = {},
) {
  if (partial) {
    const current = await getWidget(db, slug);
    if (!current) throw new BlogError(404, '找不到交互组件。');
    const { title, code, css } = current;
    input = { title, code, css, ...input };
  }
  const { widget, etag, exports } = await updateWidget(db, slug, expectedEtag, input, actor);
  return { ...widget, etag, exports, usedBy: await findArticlesUsingWidget(db, slug) };
}
