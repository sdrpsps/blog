import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { createDb, widgets } from '../db/index.ts';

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
