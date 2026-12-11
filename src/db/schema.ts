import { desc, sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export type PublicationAction = 'publish' | 'restore' | 'unpublish';

export const posts = sqliteTable('posts', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  owner: text('owner').notNull(),
  idempotencyKey: text('idempotency_key'),
  requestHash: text('request_hash'),
  draftVersion: text('draft_version').references((): AnySQLiteColumn => revisions.id),
  publicVersion: text('public_version').references((): AnySQLiteColumn => revisions.id),
  firstPublishedAt: text('first_published_at'),
  publicUpdatedAt: text('public_updated_at'),
  actionBy: text('action_by'),
  actionAt: text('action_at'),
  lastAction: text('last_action').$type<PublicationAction>(),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
}, t => [
  unique('posts_owner_idempotency_key_unique').on(t.owner, t.idempotencyKey),
  index('idx_posts_public').on(desc(t.firstPublishedAt), t.slug).where(sql`${t.publicVersion} IS NOT NULL`),
  index('idx_posts_updated').on(desc(t.updatedAt), t.slug),
]);

export const revisions = sqliteTable('revisions', {
  id: text('id').primaryKey(),
  postId: text('post_id').notNull().references(() => posts.id),
  title: text('title').notNull(),
  markdown: text('markdown').notNull(),
  summary: text('summary'),
  tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
  cover: text('cover'),
  actor: text('actor').notNull(),
  createdAt: text('created_at').notNull(),
}, t => [index('revisions_by_post').on(t.postId, desc(t.createdAt))]);

export const publicationEvents = sqliteTable('publication_events', {
  id: integer('id').primaryKey(),
  postId: text('post_id').notNull().references(() => posts.id),
  version: text('version').references(() => revisions.id),
  previousVersion: text('previous_version').references(() => revisions.id),
  actor: text('actor').notNull(),
  createdAt: text('created_at').notNull(),
  action: text('action').$type<PublicationAction>(),
}, t => [
  index('publication_events_by_post').on(t.postId, desc(t.id)),
  index('idx_publication_events_post_version').on(t.postId, t.version).where(sql`${t.version} IS NOT NULL`),
]);

export const widgets = sqliteTable('widgets', {
  slug: text('slug').primaryKey(),
  title: text('title').notNull(),
  code: text('code').notNull(),
  css: text('css').notNull().default(''),
  updatedBy: text('updated_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, t => [index('idx_widgets_updated').on(desc(t.updatedAt), t.slug)]);


export const agentTokens = sqliteTable('agent_tokens', {
  id: text('id').primaryKey(),
  agentId: text('agent_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  tokenPrefix: text('token_prefix').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
}, t => [index('idx_agent_tokens_created').on(desc(t.createdAt), t.id)]);
