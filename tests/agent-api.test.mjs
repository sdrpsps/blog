import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  createAgentDraft, createAgentWidget, getAgentArticle, getAgentWidget, listAgentArticles, listAgentWidgets,
  updateAgentDraft, updateAgentWidget,
} from '../src/lib/agent-service.ts';
import { changePublication, createDraft, getPublic } from '../src/lib/blog.ts';
import { extractWidgetRefs } from '../src/lib/markdown.mjs';
import { handleMcpMessage } from '../src/lib/mcp.ts';
import { validateWidgetCode } from '../src/lib/widget-compiler.ts';
import { saveWidget } from '../src/lib/widgets.ts';

const migrationDir = new URL('../migrations/', import.meta.url);
const migrations = await Promise.all((await readdir(migrationDir)).filter(file => file.endsWith('.sql')).sort()
  .map(file => readFile(new URL(file, migrationDir), 'utf8')));

function database(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const sql of migrations) sqlite.exec(sql);
  function prepare(query, args = []) {
    return {
      bind: (...values) => prepare(query, values),
      run: () => sqlite.prepare(query).run(...args),
      raw: async () => {
        const stmt = sqlite.prepare(query);
        stmt.setReturnArrays(true);
        return stmt.all(...args);
      },
      all: async () => ({ results: sqlite.prepare(query).all(...args) }),
    };
  }
  return {
    sqlite, prepare,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => ({ success: true, meta: statement.run(), results: [] }));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

const owner = 'owner:sunny@example.com';
const agent = 'agent:study-agent';
const example = { slug: 'demo', title: 'Interactive Demo', code: 'export default () => <p>Demo</p>;', css: 'p { margin: 0; }' };
const input = { slug: 'learning/tokens', title: 'Token Notes', summary: 'Training details', tags: ['学习'], cover: '/cover.webp', markdown: '公开正文\n\n[!widget](demo)' };

async function publishNote(db) {
  const { draft } = await createDraft(db, input, owner);
  await changePublication(db, draft.id, 'publish', draft.version, null, owner);
  return draft;
}

test('validates React TSX without executing it and identifies available exports', async () => {
  const fixture = await readFile(new URL('./fixtures/bpe-demo.tsx', import.meta.url), 'utf8');
  const { compiled, exports } = validateWidgetCode(fixture);
  assert.match(compiled, /require\('react'\)/);
  assert.ok(exports.includes('BpeTrainingDemo'));
  assert.deepEqual(validateWidgetCode(`import React from 'react'; import './style.css';
    const sample = "require('fs')"; // require('fs')
    /* exports.Wrong = true; */
    export const Other = () => <span>{sample}</span>;
    export default function Demo() { return <Other />; }
    throw new Error('must never execute');`).exports, ['default', 'Other']);
  assert.throws(() => validateWidgetCode('export default () => <p>'), /无法编译 TSX/);
  assert.throws(() => validateWidgetCode("import 'fs'; export default () => null;"), /不支持的导入：fs/);
  assert.throws(() => validateWidgetCode('const count = 1;'), /请提供默认或命名/);
});

test('extracts the same standalone widget references as the article renderer', async () => {
  const markdown = ['[!widget](demo)', '[!widget: 观察](other?export=Other&value=A%20B&constructor=ignored)',
    '前文 [!widget](inline)', '> [!widget](nested)', '```markdown\n[!widget](fenced)\n```'].join('\n\n');
  assert.deepEqual(await extractWidgetRefs(markdown), [
    { slug: 'demo', caption: null, exportName: null, props: {} },
    { slug: 'other', caption: '观察', exportName: 'Other', props: { value: 'A B' } },
  ]);
});

test('lists and reads owner articles with version-specific Markdown and current widget source', async t => {
  const db = database(t);
  const published = await publishNote(db);
  await createAgentWidget(db, example, agent);
  await saveWidget(db, { ...example, slug: 'legacy', code: 'const value = 1;' }, owner, true);
  const revision = await updateAgentDraft(db, { slug: input.slug }, published.version,
    { markdown: '草稿正文\n\n[!widget](demo?text=A)\n\n[!widget](demo?text=B)\n\n[!widget](missing)\n\n[!widget](legacy)' }, agent, { partial: true });
  const newInput = { ...input, slug: 'todo', tags: ['计划'] };
  const created = await createAgentDraft(db, newInput, agent, 'new-note');
  assert.equal((await createAgentDraft(db, newInput, agent, 'new-note')).draft.id, created.draft.id);
  assert.deepEqual((await listAgentArticles(db, { status: 'published', tag: '学习', query: 'TRAINING' })).items.map(a => a.id), [published.id]);
  assert.deepEqual((await listAgentArticles(db, { status: 'unpublished' })).items.map(a => a.id), [created.draft.id]);
  assert.deepEqual((await listAgentArticles(db, { status: 'draft', limit: 1, offset: 1 })).items.length, 1);
  assert.equal((await listAgentArticles(db, { status: 'draft' })).total, 2);
  assert.equal(await getAgentArticle(db, { id: created.draft.id }, { view: 'published' }), null);

  const current = await getAgentArticle(db, { id: published.id }, { includeWidgets: true });
  assert.equal(current.version, revision.version);
  assert.equal(current.publishedVersion, published.version);
  assert.equal(current.owner, owner);
  assert.deepEqual(current.widgetRefs.slice(0, 2).map(({ props }) => props.text), ['A', 'B']);
  assert.deepEqual(current.missingWidgets, ['missing']);
  assert.equal(current.widgets.length, 2);
  const demo = current.widgets.find(widget => widget.slug === 'demo');
  assert.equal(demo.code, example.code);
  assert.equal(demo.css, example.css);
  assert.match(demo.etag, /^w_[a-f0-9]{24}$/);
  assert.deepEqual(demo.exports, ['default']);
  assert.deepEqual(current.widgets.find(widget => widget.slug === 'legacy').exports, []);
  const live = await getAgentArticle(db, { slug: input.slug }, { view: 'published' });
  assert.equal(live.markdown, input.markdown);
  assert.equal(live.version, published.version);
  assert.equal(live.draftVersion, revision.version);
  assert.equal(live.widgets, undefined);
});

test('saves changes to a published owner article as a new draft revision with conflict detection', async t => {
  const db = database(t);
  const live = await publishNote(db);
  const updated = await updateAgentDraft(db, { id: live.id }, live.version,
    { title: 'Revised', summary: null, cover: null }, agent, { partial: true });
  assert.notEqual(updated.version, live.version);
  assert.equal(updated.status, 'draft');
  assert.equal(updated.markdown, live.markdown);
  assert.equal(updated.summary, null);
  assert.equal(updated.cover, null);
  assert.deepEqual(updated.tags, input.tags);
  assert.equal((await getPublic(db, input.slug)).title, input.title);
  assert.equal(db.sqlite.prepare('SELECT actor FROM revisions WHERE id = ?').get(updated.version).actor, agent);
  await assert.rejects(updateAgentDraft(db, { id: live.id }, live.version, { title: 'Conflict' }, agent, { partial: true }), { status: 409 });
});

test('widget writes validate source, identify draft and live usages, and reject competing updates', async t => {
  const db = database(t);
  const live = await publishNote(db);
  await updateAgentDraft(db, { id: live.id }, live.version, { markdown: '草稿中的引用已移除' }, agent, { partial: true });
  const { draft } = await createDraft(db, { ...input, slug: 'draft-only' }, owner);
  const saved = await createAgentWidget(db, example, agent);
  await assert.rejects(createAgentWidget(db, example, agent), { status: 409 });
  await assert.rejects(createAgentWidget(db, { ...example, slug: 'broken', code: 'export default () => <p>' }, agent), { status: 400 });
  assert.deepEqual((await listAgentWidgets(db, 'interactive')).map(widget => widget.slug), ['demo']);
  const widget = await getAgentWidget(db, example.slug);
  assert.equal(widget.etag, saved.etag);
  assert.deepEqual(widget.usedBy.map(({ id, inDraft, inPublished }) => [id, inDraft, inPublished]), [
    [draft.id, true, false], [live.id, false, true],
  ]);
  const attempts = await Promise.allSettled(['#root { padding: 4px; }', '#root { padding: 8px; }'].map(css =>
    updateAgentWidget(db, example.slug, saved.etag, { css }, agent, { partial: true })));
  const successful = attempts.filter(result => result.status === 'fulfilled');
  const rejected = attempts.filter(result => result.status === 'rejected');
  assert.equal(successful.length, 1);
  assert.equal(rejected[0].reason.status, 409);
  assert.notEqual(successful[0].value.etag, saved.etag);
  assert.equal(successful[0].value.code, example.code);
  assert.deepEqual(successful[0].value.usedBy, widget.usedBy);
});

test('MCP exposes the article and React workflow with shared validation', async t => {
  const db = database(t);
  const seeded = await publishNote(db);
  const request = (method, params) => handleMcpMessage(db, agent, { jsonrpc: '2.0', id: 1, method, params });
  const call = async (name, args) => (await request('tools/call', { name, arguments: args })).body.result;
  const result = async (...args) => {
    const response = await call(...args);
    assert.ok(!response.isError, response.content[0].text);
    return JSON.parse(response.content[0].text);
  };
  assert.equal((await request('initialize', { protocolVersion: '2025-03-26' })).body.result.protocolVersion, '2025-03-26');
  assert.equal((await request('initialize', { protocolVersion: 'other' })).body.result.protocolVersion, '2025-06-18');
  assert.deepEqual(await handleMcpMessage(db, agent, { jsonrpc: '2.0', method: 'notifications/initialized' }), { status: 202 });
  assert.deepEqual((await request('ping')).body.result, {});
  const tools = (await request('tools/list')).body.result.tools;
  assert.deepEqual(tools.map(tool => tool.name), [
    'list_articles', 'get_article', 'create_draft', 'update_draft', 'list_widgets', 'get_widget', 'create_widget', 'update_widget',
  ]);
  assert.ok(tools.every(tool => tool.inputSchema.type === 'object'));
  const resources = (await request('resources/list')).body.result.resources;
  assert.deepEqual(resources.map(r => r.uri), ['blog://guide/widgets', 'blog://guide/writing']);
  assert.match((await request('resources/read', { uri: resources[0].uri })).body.result.contents[0].text, /44 × 44 px/);
  assert.match((await request('resources/read', { uri: resources[0].uri })).body.result.contents[0].text, /\[!details:/);
  assert.match((await request('resources/read', { uri: resources[1].uri })).body.result.contents[0].text, /learning-notes\.md/);
  assert.equal((await request('unknown')).body.error.code, -32601);
  assert.equal((await request('tools/call', { name: 'unknown' })).body.error.code, -32602);

  assert.equal((await result('list_articles')).items[0].id, seeded.id);
  assert.equal((await result('get_article', { id: seeded.id, view: 'published' })).owner, owner);
  assert.equal((await call('get_article', {})).isError, true);
  await result('create_widget', example);
  const listedWidgets = await result('list_widgets', {});
  assert.deepEqual(listedWidgets[0].exports, ['default']);
  const created = await result('create_draft', { draft: { slug: 'new', title: 'New', markdown: 'Notes' }, idempotencyKey: 'new-one' });
  assert.equal(created.draft.slug, 'new');
  const updated = await result('update_draft', { id: seeded.id, expectedVersion: seeded.version,
    changes: { markdown: '已校正\n\n[!widget](demo)' } });
  assert.deepEqual(updated.tags, input.tags);
  const article = await result('get_article', { slug: input.slug, includeWidgets: true });
  assert.equal(article.widgets[0].code, example.code);
  const widget = await result('get_widget', { slug: example.slug });
  assert.equal(widget.usedBy[0].inDraft, true);
  assert.equal(widget.usedBy[0].inPublished, true);
  await result('update_widget', { slug: example.slug, expectedEtag: widget.etag, changes: { title: 'Changed' } });
  assert.match((await call('update_widget', { slug: example.slug, expectedEtag: widget.etag,
    changes: { title: 'Stale' } })).content[0].text, /^409 /);
  assert.match((await call('create_widget', { ...example, slug: 'broken', code: 'export default () => <p>' })).content[0].text, /^400 /);
});
