import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { createDb, widgets } from '../db/index.ts';
import { BlogError, sha256 } from './blog.ts';
import { validateWidgetCode, WidgetValidationError } from './widget-compiler.ts';

export const widgetSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/).refine(slug => slug !== 'new');
export const widgetSchema = z.strictObject({
  slug: widgetSlug,
  title: z.string().trim().min(1).max(120),
  code: z.string().max(100_000).refine(code => code.trim().length > 0),
  css: z.string().max(50_000).default(''),
});

export type Widget = typeof widgets.$inferSelect;
export type WidgetSource = Pick<Widget, 'title' | 'code' | 'css'>;

export function listWidgets(db: D1Database) {
  return createDb(db).select({ slug: widgets.slug, title: widgets.title, updatedAt: widgets.updatedAt })
    .from(widgets).orderBy(desc(widgets.updatedAt), widgets.slug).all();
}

export function getWidget(db: D1Database, slug: string) {
  return createDb(db).select().from(widgets).where(eq(widgets.slug, slug)).get();
}

export async function getWidgetsBySlugs(db: D1Database, slugs: string[]) {
  const keys = [...new Set(slugs)];
  const result = new Map<string, Widget>();
  for (let i = 0; i < keys.length; i += 100) {
    const rows = await createDb(db).select().from(widgets).where(inArray(widgets.slug, keys.slice(i, i + 100))).all();
    for (const row of rows) result.set(row.slug, row);
  }
  return result;
}

export async function saveWidget(db: D1Database, input: z.input<typeof widgetSchema>, owner: string, createOnly = false) {
  const { slug, ...fields } = widgetSchema.parse(input);
  const updatedAt = new Date().toISOString();
  const values = { ...fields, updatedBy: owner, updatedAt };
  const insert = createDb(db).insert(widgets).values({ slug, ...values, createdAt: updatedAt });
  return (createOnly ? insert.onConflictDoNothing({ target: widgets.slug })
    : insert.onConflictDoUpdate({ target: widgets.slug, set: values })).returning().get();
}

export function listWidgetsDetailed(db: D1Database) {
  return createDb(db).select({
    slug: widgets.slug, title: widgets.title, code: widgets.code, updatedBy: widgets.updatedBy,
    createdAt: widgets.createdAt, updatedAt: widgets.updatedAt,
  }).from(widgets).orderBy(desc(widgets.updatedAt), widgets.slug).all();
}

export async function widgetEtag({ slug, title, code, css, updatedAt }: Pick<Widget, 'slug' | 'title' | 'code' | 'css' | 'updatedAt'>) {
  return 'w_' + (await sha256(JSON.stringify([slug, title, code, css, updatedAt]))).slice(0, 24);
}

function validateWidgetInput(input: unknown) {
  const parsed = widgetSchema.safeParse(input);
  if (!parsed.success) throw new BlogError(400, '请检查组件名称、标识及源码长度。');
  try {
    return { fields: parsed.data, exports: validateWidgetCode(parsed.data.code).exports };
  } catch (error) {
    if (error instanceof WidgetValidationError) throw new BlogError(400, error.message);
    throw error;
  }
}

export async function createWidget(db: D1Database, input: unknown, actor: string) {
  const { fields, exports } = validateWidgetInput(input);
  const widget = await saveWidget(db, fields, actor, true);
  if (!widget) throw new BlogError(409, '此组件标识已被使用。');
  return { widget, etag: await widgetEtag(widget), exports };
}

export async function updateWidget(db: D1Database, slug: string, expectedEtag: string, input: Partial<z.input<typeof widgetSchema>>, actor: string) {
  if (!widgetSlug.safeParse(slug).success || (input.slug !== undefined && input.slug !== slug)) {
    throw new BlogError(400, '组件标识与路径不匹配或格式无效。');
  }
  const { fields, exports } = validateWidgetInput({ ...input, slug });
  const current = await getWidget(db, slug);
  if (!current) throw new BlogError(404, '找不到交互组件。');
  const conflict = () => new BlogError(409, '交互组件已有更新，请重新读取最新版本。');
  if (await widgetEtag(current) !== expectedEtag) throw conflict();
  const widget = await createDb(db).update(widgets).set({
    title: fields.title, code: fields.code, css: fields.css, updatedBy: actor,
    updatedAt: new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1 || 0)).toISOString(),
  }).where(and(eq(widgets.slug, slug), eq(widgets.updatedAt, current.updatedAt),
    eq(widgets.title, current.title), eq(widgets.code, current.code), eq(widgets.css, current.css)))
    .returning().get();
  if (!widget) throw conflict();
  return { widget, etag: await widgetEtag(widget), exports };
}

export async function deleteWidget(db: D1Database, slug: string) {
  await createDb(db).delete(widgets).where(eq(widgets.slug, slug)).run();
}

export function serializeWidget(widget: WidgetSource, { export: exportName, ...props }: Record<string, string>) {
  return JSON.stringify({ code: widget.code, css: widget.css, exportName, props }).replaceAll('<', '\\u003c');
}

export function widgetForm(form: FormData) {
  return {
    slug: String(form.get('slug') ?? ''),
    title: String(form.get('title') ?? ''),
    code: String(form.get('code') ?? ''),
    css: String(form.get('css') ?? ''),
  };
}
