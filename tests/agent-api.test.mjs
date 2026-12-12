import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  createAgentDraft, getAgentArticle, listAgentArticles, updateAgentDraft,
} from '../src/lib/agent-service.ts';
import { changePublication, createDraft, getPublic } from '../src/lib/blog.ts';
import { handleMcpMessage } from '../src/lib/mcp.ts';
import { parse as parseYaml } from 'yaml';
import { compileModule, compileComponents } from '../src/lib/component-compiler.ts';
import { writeSource } from '../src/lib/component-markdown.ts';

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
const input = { slug: 'learning/tokens', title: 'Token Notes', summary: 'Training details', tags: ['学习'], cover: '/cover.webp', markdown: writeSource('公开正文\n\n[!react-component](demo)', 'demo', example) };

async function publishNote(db) {
  const { draft } = await createDraft(db, input, owner);
  await changePublication(db, draft.id, 'publish', draft.version, null, owner);
  return draft;
}

test('validates React TSX without executing it and identifies available exports', async () => {
  const fixture = await readFile(new URL('./fixtures/bpe-demo.tsx', import.meta.url), 'utf8');
  const { compiled, exports } = compileModule(fixture);
  assert.match(compiled, /require\('react'\)/);
  assert.ok(exports.includes('BpeTrainingDemo'));
  assert.deepEqual(compileModule(`import React from 'react';
    const sample = "require('fs')"; // require('fs')
    /* exports.Wrong = true; */
    export const Other = () => <span>{sample}</span>;
    export default function Demo() { return <Other />; }
    throw new Error('must never execute');`).exports, ['default', 'Other']);
  assert.throws(() => compileModule('export default () => <p>'), /无法编译 TSX/);
  assert.throws(() => compileModule("import 'fs'; export default () => null;"), /不支持的导入：fs/);
  assert.throws(() => compileModule('const count = 1;'), /请提供默认或命名/);
});

test('lists and reads owner articles with version-specific Markdown and versioned component source', async t => {
  const db = database(t);
  const published = await publishNote(db);
  const revision = await updateAgentDraft(db, { slug: input.slug }, published.version,
    { markdown: '[!react-component](missing)\n\n' + input.markdown }, agent, { partial: true });
  const newInput = { ...input, slug: 'todo', tags: ['计划'] };
  const created = await createAgentDraft(db, newInput, agent, 'new-note');
  assert.equal((await createAgentDraft(db, newInput, agent, 'new-note')).draft.id, created.draft.id);
  assert.deepEqual((await listAgentArticles(db, { status: 'published', tag: '学习', query: 'TRAINING' })).items.map(a => a.id), [published.id]);
  assert.deepEqual((await listAgentArticles(db, { status: 'unpublished' })).items.map(a => a.id), [created.draft.id]);
  assert.deepEqual((await listAgentArticles(db, { status: 'draft', limit: 1, offset: 1 })).items.length, 1);
  assert.equal((await listAgentArticles(db, { status: 'draft' })).total, 2);
  assert.equal(await getAgentArticle(db, { id: created.draft.id }, { view: 'published' }), null);

  const current = await getAgentArticle(db, { id: published.id });
  assert.equal(current.version, revision.version);
  assert.equal(current.publishedVersion, published.version);
  assert.equal(current.owner, owner);
  assert.deepEqual(current.diagnostics.map(d => d.name), ['missing']);
  assert.deepEqual(current.diagnostics, revision.diagnostics);
  assert.equal(current.compiledComponents, undefined);
  assert.ok(current.markdown.includes(example.css));
  const live = await getAgentArticle(db, { slug: input.slug }, { view: 'published' });
  assert.equal(live.markdown, input.markdown);
  assert.equal(live.version, published.version);
  assert.equal(live.draftVersion, revision.version);
  assert.deepEqual(live.diagnostics, []);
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
    'list_articles', 'get_article', 'create_draft', 'update_draft',
  ]);
  assert.ok(tools.every(tool => tool.inputSchema.type === 'object'));
  const resources = (await request('resources/list')).body.result.resources;
  assert.deepEqual(resources.map(r => r.uri), ['blog://guide/react-components', 'blog://guide/writing']);
  const guide = (await request('resources/read', { uri: resources[0].uri })).body.result.contents[0].text;
  const api = parseYaml(await readFile('public/openapi.yaml', 'utf8'));
  const [example] = api.components.schemas.DraftInput.properties.markdown.examples;
  assert.ok(guide.includes(example));
  assert.deepEqual(compileComponents(example).diagnostics, []);
  assert.match(guide, /44 × 44 px/);
  assert.match((await request('resources/read', { uri: resources[0].uri })).body.result.contents[0].text, /\[!details:/);
  assert.match((await request('resources/read', { uri: resources[1].uri })).body.result.contents[0].text, /learning-notes\.md/);
  assert.equal((await request('unknown')).body.error.code, -32601);
  assert.equal((await request('tools/call', { name: 'unknown' })).body.error.code, -32602);

  assert.equal((await result('list_articles')).items[0].id, seeded.id);
  assert.equal((await result('get_article', { id: seeded.id, view: 'published' })).owner, owner);
  assert.equal((await call('get_article', {})).isError, true);
  const created = await result('create_draft', { draft: { slug: 'new', title: 'New', markdown: 'Notes' }, idempotencyKey: 'new-one' });
  assert.equal(created.draft.slug, 'new');
  const updated = await result('update_draft', { id: seeded.id, expectedVersion: seeded.version,
    changes: { markdown: '已校正\n\n' + input.markdown } });
  assert.deepEqual(updated.tags, input.tags);
  const article = await result('get_article', { slug: input.slug });
  assert.equal(article.markdown, '已校正\n\n' + input.markdown);
  assert.deepEqual(article.diagnostics, []);
  assert.equal(article.compiledComponents, undefined);
  assert.match((await request('initialize', { protocolVersion: '2025-06-18' })).body.result.instructions, /审核文章默认只读/);
});

test('pre-migration editors cannot overwrite the embedded definition with a stale reference', async t => {
  const db = database(t);
  const live = await publishNote(db);
  await assert.rejects(updateAgentDraft(db, { id: live.id }, live.version, { ...input, markdown: '公开正文\n\n[!widget](demo)' }, agent), { status: 409 });
  assert.equal((await getAgentArticle(db, { id: live.id })).markdown, input.markdown);
});
