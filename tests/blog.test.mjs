import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderMarkdown } from '../src/lib/markdown.mjs';
import { buildBlogPostingJsonLd, buildBreadcrumbJsonLd, buildProfilePageJsonLd, buildWebsiteJsonLd, resolveAbsoluteUrl, serializeJsonLd } from '../src/lib/seo.ts';
import { authenticateAgentToken, createAgentToken, createAgentTokenSchema, listAgentTokens, revokeAgentToken } from '../src/lib/agent-tokens.ts';
import { compileModule, compileComponents } from '../src/lib/component-compiler.ts';
import { executeModule, resolveExport } from '../src/lib/component-runtime.ts';
import { parseComponents, writeSource, readSource } from '../src/lib/component-markdown.ts';
import { convertRevision, rehearse } from '../scripts/migrate-components.mjs';
import { parse as parseYaml } from 'yaml';
import { BlogError, createDraft, extractExcerpt, getDraft, getPublic, getPublishedRevision, history, listDrafts, changePublication, updateDraft } from '../src/lib/blog.ts';

const migrationsDir = new URL('../migrations/', import.meta.url);
const migrationFiles = (await readdir(migrationsDir)).filter(file => file.endsWith('.sql')).sort();
const migrations = await Promise.all(migrationFiles.map(file => readFile(new URL(file, migrationsDir), 'utf8')));

function createDb(sqlFiles = migrations) {
  const sqlite = new DatabaseSync(':memory:', { enableForeignKeyConstraints: true });
  for (const sql of sqlFiles) sqlite.exec(sql);
  function statement(query, parameters = []) {
    const execute = () => sqlite.prepare(query);
    return {
      bind: (...values) => statement(query, values),
      first: async () => execute().get(...parameters) ?? null,
      all: async () => ({ results: execute().all(...parameters) }),
      raw: async () => {
        const stmt = execute();
        stmt.setReturnArrays(true);
        return stmt.all(...parameters);
      },
      run: () => execute().run(...parameters),
    };
  }
  return {
    sqlite,
    prepare: statement,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(query => ({ success: true, meta: query.run(), results: [] }));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

test('agent tokens authenticate, record last use, support rotation, and revoke immediately', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-05-01T00:00:00Z') });
  const db = createDb();
  const agentId = 'writing-agent';
  assert.deepEqual(createAgentTokenSchema.parse({ agentId: ` ${agentId} ` }), { agentId });
  for (const invalid of ['', '-agent', 'Writing-Agent', 'writing_agent', 'x'.repeat(51)]) {
    assert.equal(createAgentTokenSchema.safeParse({ agentId: invalid }).success, false);
  }
  assert.equal(createAgentTokenSchema.safeParse({ agentId, token: 'not allowed' }).success, false);
  const first = await createAgentToken(db, { agentId }, 'owner');
  t.mock.timers.tick(1000);
  const second = await createAgentToken(db, { agentId }, 'owner');
  assert.notEqual(first.token, second.token);
  for (const { id, token, tokenPrefix } of [first, second]) {
    assert.match(token, /^bsp_[\w-]{43}$/);
    assert.equal(tokenPrefix, token.slice(0, 10));
    const row = db.sqlite.prepare('SELECT * FROM agent_tokens WHERE id = ?').get(id);
    assert.equal(row.token_hash, createHash('sha256').update(token).digest('hex'));
    assert.ok(!Object.values(row).includes(token));
    assert.equal(row.created_by, 'owner');
  }
  assert.deepEqual(await listAgentTokens(db), [second, first].map(({ id, agentId, tokenPrefix, createdAt }) => ({
    id, agentId, tokenPrefix, createdAt, lastUsedAt: null,
  })));
  assert.equal(await authenticateAgentToken(db, 'short'), undefined);
  assert.equal(await authenticateAgentToken(db, 'x'.repeat(43)), undefined);
  t.mock.timers.tick(1000);
  assert.equal(await authenticateAgentToken(db, first.token), 'agent:writing-agent');
  assert.equal((await listAgentTokens(db)).find(row => row.id === first.id).lastUsedAt, new Date().toISOString());
  await revokeAgentToken(db, first.id);
  assert.equal(await authenticateAgentToken(db, first.token), undefined);
  assert.equal(await authenticateAgentToken(db, second.token), 'agent:writing-agent');
  assert.deepEqual((await listAgentTokens(db)).map(row => row.id), [second.id]);
});

test('the shared renderer keeps video and code, and drops unsafe HTML', async () => {
  const markdown = [
    '[!video: 旧视频](<https://example.com/clip.mp4>)',
    '## 小标题',
    '## 小标题',
  ].join('\n\n') + '\n\n`x`\n\n```js\nconst x = "<script>";\n```\n\n$y^2$\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)\n';
  const { html, headings } = await renderMarkdown(markdown);
  assert.match(html, /<video controls/);
  assert.match(html, /hljs-keyword/);
  assert.match(html, /class="katex"/);
  assert.match(html, /class="table-scroll"/);
  assert.doesNotMatch(html, /<script|href="javascript:/);
  assert.deepEqual(headings.map(heading => heading.id), ['小标题', '小标题-1']);
});

test('details callout blockquotes render native SSR details elements safely', async () => {
  const markdown = '> [!details: 拓展知识]\n>\n> 第一段内容。\n>\n> <script>alert(1)</script>\n';
  const { html } = await renderMarkdown(markdown);
  assert.match(html, /<details class="prose-details"><summary>拓展知识<\/summary>/);
  assert.match(html, /<div class="prose-details-body">\s*<p>第一段内容。<\/p>/);
  assert.doesNotMatch(html, /<script|\[!details:/);
});

test('custom Markdown tags stay documented across all agent-facing guides', async () => {
  const files = [
    'public/skills/learning-notes.md',
    'public/openapi.yaml',
    'src/lib/mcp.ts',
    'README.md', 'AGENTS.md', '.agents/AGENTS.md',
  ];
  const docs = await Promise.all(files.map(async file => ({ file, text: await readFile(file, 'utf8') })));
  for (const tag of ['[!details:', '[!video:', '[!react-component', 'tsx react-component=', 'css react-component=', '审核', '只读']) {
    for (const { file, text } of docs) {
      assert.ok(text.includes(tag), `${file} is missing documentation for ${tag}`);
    }
  }
});

test('component references split standalone Markdown paragraphs without changing heading IDs', async () => {
  const markdown = [
    '## 小标题', '训练前', '[!react-component](bpe-training)', '训练后',
    '## 小标题', '[!react-component: 合并示例](bpe-encoding?text=ABCD&__proto__=ignored)', '分词后',
  ].join('\n\n');
  const { segments, headings, html } = await renderMarkdown(markdown);
  assert.deepEqual(segments.map(segment => segment.type), ['html', 'component', 'html', 'component', 'html']);
  assert.match(segments[0].html, /训练前/);
  assert.deepEqual(segments[1], { type: 'component', name: 'bpe-training', caption: null, props: {} });
  assert.match(segments[2].html, /训练后/);
  assert.deepEqual(segments[3], { type: 'component', name: 'bpe-encoding', caption: '合并示例', props: { text: 'ABCD' } });
  assert.match(segments[4].html, /分词后/);
  assert.deepEqual(headings.map(heading => heading.id), ['小标题', '小标题-1']);
  assert.doesNotMatch(html, /!react-component/);
});

test('component syntax does not hydrate inline, nested, or unsafe references', async () => {
  const markdown = '前文 [!react-component](bpe-training) 后文\n\n> [!react-component](bpe-training)\n\n[!react-component](../evil)\n\n[!react-component](javascript:alert(1))';
  const { segments, html } = await renderMarkdown(markdown);
  assert.deepEqual(segments.map(segment => segment.type), ['html']);
  assert.doesNotMatch(html, /href="javascript:/i);
});

test('stored BPE demos preserve the training and greedy encoding behavior', async () => {
  const code = await readFile(new URL('./fixtures/bpe-demo.tsx', import.meta.url), 'utf8');
  const exports = executeModule(compileModule(code));
  const { buildTrainingFrames, buildEncodingFrames, DEFAULT_CORPUS, CHINESE_RULES, RECURSIVE_RULES, JUMP_RULES } = exports;
  assert.equal(resolveExport(exports, 'BpeTrainingDemo'), exports.BpeTrainingDemo);
  assert.equal(resolveExport(exports, 'BpePlayground'), exports.BpePlayground);
  const renderBpe = name => renderToStaticMarkup(React.createElement(resolveExport(exports, name)));
  const inputPieces = renderBpe('BpeInputPieces');
  assert.match(inputPieces, /你好，今天来学 BPE 吧！/);
  assert.match(inputPieces, /aria-pressed="true">你好<\/button>/);
  assert.match(inputPieces, />你<\/span><code>E4 BD A0<\/code>/);
  assert.match(inputPieces, />好<\/span><code>E5 A5 BD<\/code>/);
  assert.match(renderBpe('BpeArticleTraining'), /出现 5 次 · 学为第 1 条规则/);
  assert.match(renderBpe('BpeTrainedEncodingDemo'), /AB \+ CD → ABCD/);
  const train = buildTrainingFrames(DEFAULT_CORPUS, 6);
  assert.deepEqual(train[0].pairs.map(p => [p.left, p.right, p.count]), [['a', 'b', 12], ['b', 'c', 9], ['c', 'a', 4]]);
  assert.deepEqual(train.map(f => f.vocab.length), [3, 4, 5, 6]);
  assert.deepEqual(train.at(-1).vocab, ['a', 'b', 'c', 'ab', 'abc', 'abcabc']);
  assert.deepEqual(train.at(-1).rows.map(r => r.tokens), [['abcabc'], ['ab'], ['abc']]);
  assert.deepEqual(buildEncodingFrames('今天天气很好', CHINESE_RULES).map(f => f.tokens), [['今', '天', '天', '气', '很', '好'], ['今', '天天', '气', '很', '好'], ['今', '天天', '气', '很好']]);
  assert.deepEqual(buildEncodingFrames('ABCD', RECURSIVE_RULES).map(f => f.tokens), [['A', 'B', 'C', 'D'], ['AB', 'C', 'D'], ['AB', 'CD'], ['ABCD']]);
  assert.deepEqual(buildEncodingFrames('ABCDEF', JUMP_RULES).map(f => f.tokens), [['A', 'B', 'C', 'D', 'E', 'F'], ['A', 'B', 'C', 'D', 'EF'], ['A', 'BC', 'D', 'EF']]);
  assert.deepEqual(buildEncodingFrames('abcabc', train.at(-1).rules).at(-1).tokens, ['abcabc']);
  assert.deepEqual(buildTrainingFrames([{ text: 'aaa', count: 1 }], 2).at(-1).rows[0].tokens, ['aa', 'a']);
  assert.deepEqual(buildEncodingFrames('aaa', [{ left: 'a', right: 'a', rank: 1 }]).at(-1).tokens, ['aa', 'a']);
  assert.equal(buildTrainingFrames([{ text: 'a', count: 1 }], 4).at(-1).stop, 'no-pairs');
  assert.deepEqual(buildEncodingFrames('', []).at(-1).tokens, []);
  assert.deepEqual(buildEncodingFrames('😀😀', [{ left: '😀', right: '😀', rank: 1 }]).at(-1).tokens, ['😀😀']);
});

test('the home excerpt keeps opening prose without media or Markdown syntax', () => {
  const markdown = [
    '# 标题', '![照片](https://example.com/photo.jpg)',
    '[!video: 海边](<https://example.com/clip.mp4>)', '[!react-component](bpe-training)',
    '[!react-component: 示例](bpe-encoding?text=ABCD)', '```js', 'const x = 1;', '```',
    '---', '> **今天**去了[海边](https://example.com)。', '- 然后去喝了咖啡。',
  ].join('\n');
  assert.equal(extractExcerpt(markdown), '今天去了海边。 然后去喝了咖啡。');
  assert.equal(extractExcerpt(markdown, 8), '今天去了海边。…');
  assert.equal(extractExcerpt('🙂🙂🙂', 2), '🙂…');
  assert.equal(extractExcerpt('~~~js\nconst x = 1;'), '');
});

test('SEO structured data resolves URLs, describes public pages, and stays safe in HTML', () => {
  const site = new URL('https://bytespark.me');
  const cover = 'https://images.example.com/cover.jpg';
  const authorUrl = 'https://bytespark.me/about';
  const postUrl = 'https://bytespark.me/posts/example';
  assert.equal(resolveAbsoluteUrl('/about', site), authorUrl);
  assert.equal(resolveAbsoluteUrl(cover, site), cover);

  const website = buildWebsiteJsonLd(site);
  assert.equal(website['@context'], 'https://schema.org');
  assert.equal(website['@type'], 'WebSite');
  assert.equal(website.inLanguage, 'zh-CN');
  assert.equal(website.url, 'https://bytespark.me/');
  assert.equal(website.author.url, authorUrl);

  const profile = buildProfilePageJsonLd(site);
  assert.equal(profile['@type'], 'ProfilePage');
  assert.equal(profile.inLanguage, 'zh-CN');
  assert.equal(profile.url, authorUrl);
  assert.equal(profile.mainEntity['@type'], 'Person');
  assert.equal(profile.mainEntity.name, website.author.name);

  const post = { title: '例子 </script>', description: '文章摘要', path: '/posts/example', publishedAt: '2026-05-01T08:00:00+08:00' };
  const article = buildBlogPostingJsonLd(site, post);
  assert.equal(article['@type'], 'BlogPosting');
  assert.equal(article.headline, post.title);
  assert.deepEqual(article.mainEntityOfPage, { '@type': 'WebPage', '@id': postUrl });
  assert.equal(article.datePublished, '2026-05-01T00:00:00.000Z');
  assert.equal(article.dateModified, article.datePublished);
  assert.equal(article.image, 'https://bytespark.me/avatar.jpg');
  assert.ok(!Object.hasOwn(article, 'keywords'));
  const updated = buildBlogPostingJsonLd(site, { ...post, cover, modifiedAt: '2026-05-02T00:00:00Z', tags: ['旅行', '随笔'] });
  assert.equal(updated.image, cover);
  assert.equal(updated.dateModified, '2026-05-02T00:00:00.000Z');
  assert.equal(updated.keywords, '旅行, 随笔');

  const breadcrumb = buildBreadcrumbJsonLd(site, [{ name: '首页', path: '/' }, { name: post.title, path: post.path }]);
  assert.equal(breadcrumb['@type'], 'BreadcrumbList');
  assert.deepEqual(breadcrumb.itemListElement.map(({ position, item }) => [position, item]), [[1, 'https://bytespark.me/'], [2, postUrl]]);
  const serialized = serializeJsonLd([article, breadcrumb]);
  assert.doesNotMatch(serialized, /[<>]/);
  assert.deepEqual(JSON.parse(serialized), [article, breadcrumb]);
});

test('publication requires the reviewed draft and leaves the live version intact through edits', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-05-01T00:00:00Z') });
  const db = createDb();
  const owner = 'owner';
  const agent = 'agent:alpha';
  const first = { slug: 'example', title: 'First', markdown: '# First', tags: ['旅行', '碎碎念'], cover: null, summary: null };
  const created = await createDraft(db, first, agent, 'submission-1');
  const { id, version } = created.draft;
  assert.equal((await createDraft(db, first, agent, 'submission-1')).draft.id, id);
  await assert.rejects(createDraft(db, { ...first, title: 'Different' }, agent, 'submission-1'), { status: 409 });
  assert.equal(await getPublic(db, 'example'), null);
  await changePublication(db, id, 'publish', version, null, owner);
  assert.deepEqual((await getPublic(db, 'example')).tags, first.tags);
  t.mock.timers.tick(1000);
  const second = { ...first, title: 'Second', tags: ['新标签'] };
  await assert.rejects(updateDraft(db, id, version, second, 'agent:other', 'agent:other'), { status: 404 });
  const revised = await updateDraft(db, id, version, second, agent, agent);
  assert.deepEqual(revised.tags, second.tags);
  const timestamps = db.sqlite.prepare('SELECT created_at, updated_at FROM posts WHERE id = ?').get(id);
  assert.equal(timestamps.created_at, created.draft.createdAt);
  assert.equal(timestamps.updated_at, revised.createdAt);
  assert.ok(timestamps.updated_at > timestamps.created_at);
  assert.equal((await getPublic(db, 'example')).title, 'First');
  await assert.rejects(updateDraft(db, id, version, second, agent, agent), BlogError);
  await assert.rejects(changePublication(db, id, 'publish', version, version, owner), { status: 409 });
  await changePublication(db, id, 'publish', revised.version, version, owner);
  assert.equal((await getPublic(db, 'example')).title, 'Second');
  await changePublication(db, id, 'restore', version, revised.version, owner);
  assert.equal((await getPublic(db, 'example')).title, 'First');
  const readDates = db.sqlite.prepare('SELECT first_published_at, public_updated_at, updated_at FROM posts WHERE id = ?');
  const beforeUnpublish = readDates.get(id);
  t.mock.timers.tick(1000);
  await assert.rejects(changePublication(db, id, 'unpublish', revised.version, revised.version, owner), { status: 409 });
  await changePublication(db, id, 'unpublish', version, version, owner);
  assert.equal(await getPublic(db, 'example'), null);
  assert.deepEqual(readDates.get(id), beforeUnpublish);
  assert.equal((await listDrafts(db))[0].publishedAt, beforeUnpublish.first_published_at);
  const events = await history(db, id);
  assert.deepEqual(events.map(event => event.actor), Array(4).fill(owner));
  assert.deepEqual(events.map(event => event.action), ['unpublish', 'restore', 'publish', 'publish']);
  assert.ok(events[0].createdAt > beforeUnpublish.public_updated_at);
  await changePublication(db, id, 'publish', revised.version, null, owner);
  assert.equal((await getPublic(db, 'example')).publishedAt, beforeUnpublish.first_published_at);
  assert.deepEqual(db.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
});

test('the admin list combines publication dates and draft creation dates through updates and unpublishing', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-05-01T00:00:00Z') });
  const db = createDb();
  const owner = 'owner';
  const content = { title: 'Example', markdown: 'First draft', summary: null, tags: [], cover: null };
  const older = (await createDraft(db, { ...content, slug: 'older' }, owner)).draft;
  await changePublication(db, older.id, 'publish', older.version, null, owner);

  t.mock.timers.tick(1000);
  const unpublished = (await createDraft(db, { ...content, slug: 'unpublished' }, owner)).draft;

  t.mock.timers.tick(1000);
  const newer = (await createDraft(db, { ...content, slug: 'newer' }, owner)).draft;
  await changePublication(db, newer.id, 'publish', newer.version, null, owner);

  t.mock.timers.tick(1000);
  const revised = await updateDraft(db, older.id, older.version, { ...content, slug: 'older', markdown: 'Revised' }, owner);
  await changePublication(db, older.id, 'publish', revised.version, older.version, owner);
  await updateDraft(db, unpublished.id, unpublished.version, { ...content, slug: 'unpublished', markdown: 'Revised draft' }, owner);
  const drafts = await listDrafts(db);
  assert.deepEqual(drafts.map(draft => draft.id), [newer.id, unpublished.id, older.id]);
  assert.equal(drafts[1].createdAt, unpublished.createdAt);

  t.mock.timers.tick(1000);
  await changePublication(db, older.id, 'unpublish', revised.version, revised.version, owner);
  assert.deepEqual((await listDrafts(db)).map(draft => draft.id), [newer.id, unpublished.id, older.id]);
});

test('component TSX supports React and named or default exports', () => {
  const code = `import React from 'react';
    type Props = { value: string };
    export default function Widget({ value }: Props) { return <strong>{value}</strong>; }
    export const Other = () => <small>Other</small>;`;
  const exports = executeModule(compileModule(code));
  assert.equal(renderToStaticMarkup(React.createElement(resolveExport(exports), { value: '<example>' })), '<strong>&lt;example&gt;</strong>');
  assert.equal(renderToStaticMarkup(React.createElement(resolveExport(exports, 'Other'))), '<small>Other</small>');
  assert.throws(() => resolveExport(exports, 'constructor'), /找不到组件/);
  assert.throws(() => compileModule(`import 'not-react'; export default () => null;`), /不支持的导入/);
});

test('visual article editing round-trips supported Markdown and embedded media', async () => {
  const { markdownToTiptap, tiptapToMarkdown } = await import('../src/lib/editor-markdown.ts');
  const source = [
    '## 小标题', '**粗体和 _斜体_**、~~旧~~、[链接](https://example.com "标题")、`代码`、$x^2$。',
    '![照片](https://example.com/photo.jpg "照片标题")',
    '| 名称 | 值 |\n| --- | --- |\n| A \\| B | `x` |',
    '- [x] 完成\n- [ ] 待办', '9. 上层\n   - 内层\n10. 下层',
    '> 引用\n> 两行', '````js\nconst fence = "```";\n````', '$$\nx^2\n$$', '---',
    '[!react-component](sample)', '[!react-component: 交互示例](sample?export=Other&text=A%20B)',
    '[!video: 视频](https://example.com/clip.mp4)',
  ].join('\n\n');
  const serialized = tiptapToMarkdown(markdownToTiptap(source));
  assert.deepEqual(await renderMarkdown(serialized), await renderMarkdown(source));
  assert.deepEqual(markdownToTiptap(serialized), markdownToTiptap(source));
  assert.equal(tiptapToMarkdown(markdownToTiptap('')), '');
});

test('a travel article renders unchanged after visual editing conversion', async () => {
  const { markdownToTiptap, tiptapToMarkdown } = await import('../src/lib/editor-markdown.ts');
  const markdown = [
    '## 第一天：出发', '清晨离开了城市，沿河一路向西。',
    '![沿途的山](https://example.com/mountain.webp "清晨的山谷")',
    '## 第二天：翻山', '> 山风很冷，但阳光正好。',
    '- 抵达观景台\n- 沿原路返回', '[!video: 山路](<https://example.com/road.mp4>)',
  ].join('\n\n');
  assert.deepEqual(await renderMarkdown(tiptapToMarkdown(markdownToTiptap(markdown))), await renderMarkdown(markdown));
});

test('standalone captioned images render as centered figures with safe captions', async () => {
  const { html: withTitle } = await renderMarkdown('![替代文字](https://example.com/a.webp "图片说明")');
  assert.match(withTitle, /^<figure class="prose-figure"><img[^>]*alt="替代文字"[^>]*loading="lazy" decoding="async"[^>]*><figcaption>图片说明<\/figcaption><\/figure>$/);
  assert.doesNotMatch(withTitle, /title="图片说明"/);

  const { html: altOnly } = await renderMarkdown('![仅替代文字](https://example.com/b.webp)');
  assert.match(altOnly, /^<figure class="prose-figure"><img[^>]*alt="仅替代文字"[^>]*><figcaption>仅替代文字<\/figcaption><\/figure>$/);

  const { html: uncaptioned } = await renderMarkdown('![](https://example.com/c.webp)');
  assert.match(uncaptioned, /^<p><img[^>]*><\/p>$/);
  assert.doesNotMatch(uncaptioned, /<figure|<figcaption/);

  const { html: splitLine } = await renderMarkdown('前一行文字\n![海浪](https://example.com/d.webp "海浪")');
  assert.match(splitLine, /^<p>前一行文字<\/p><figure class="prose-figure"><img[^>]*><figcaption>海浪<\/figcaption><\/figure>$/);

  const { html: seaHtml } = await renderMarkdown([
    '![潮水](https://example.com/tide.webp)',
    '![沙滩](https://example.com/beach.webp)',
    '![落日](https://example.com/sunset.webp)',
  ].join('\n\n'));
  assert.equal((seaHtml.match(/<figcaption>/g) ?? []).length, 3);

  const { html: inlineImage } = await renderMarkdown('前文 ![徽章](https://example.com/e.webp) 后文');
  assert.match(inlineImage, /^<p>前文 <img[^>]*> 后文<\/p>$/);
  assert.doesNotMatch(inlineImage, /<figure|<figcaption/);

  const { html: unsafeCaption } = await renderMarkdown('![x](https://example.com/f.webp "<script>alert(1)</script>")');
  assert.doesNotMatch(unsafeCaption, /<script/);
  assert.match(unsafeCaption, /<figcaption>&#x3C;script>alert\(1\)&#x3C;\/script><\/figcaption>|<figcaption>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/figcaption>/);
});

test('guide example compiles, stays out of SSR prose and matches the OpenAPI contract', async () => {
  const api = parseYaml(await readFile('public/openapi.yaml', 'utf8'));
  assert.deepEqual(Object.keys(api.paths), ['/api/v1/drafts', '/api/v1/drafts/{id}', '/api/v1/articles/{slug}']);
  for (const [, ref] of JSON.stringify(api).matchAll(/"\$ref":"#\/(.*?)"/g)) {
    assert.ok(ref.split('/').reduce((node, key) => node?.[key], api), ref);
  }
  assert.equal(api.components.schemas.DraftInput.properties.markdown.maxLength, 300000);
  const guide = await readFile('public/skills/learning-notes.md', 'utf8');
  const markdown = guide.split('````markdown\n')[1].split('\n````')[0];
  const build = compileComponents(markdown);
  assert.deepEqual(build.diagnostics, []);
  assert.deepEqual(Object.keys(build.modules), ['counter']);
  const exports = executeModule(build.modules.counter);
  assert.equal(exports.default, exports.Counter);
  const { html, segments } = await renderMarkdown(markdown);
  assert.equal(segments.filter(s => s.type === 'component').length, 2);
  assert.doesNotMatch(html + extractExcerpt(markdown), /useState|react-component|min-width/);
  assert.match((await renderMarkdown('```tsx\nconst value = 1;\n```')).html, /value/);
});

test('draft errors block publication and restoration while unused valid components only warn', async () => {
  const db = createDb();
  const source = { code: 'export default () => <span>ok</span>', css: '' };
  const first = { slug: 'demo', title: 'demo', markdown: writeSource('正文', 'x', source), tags: [], summary: null, cover: null };
  const { draft } = await createDraft(db, first, 'owner');
  assert.equal(draft.compiledComponents.diagnostics[0].severity, 'warning');
  await changePublication(db, draft.id, 'publish', draft.version, null, 'owner');
  let current = draft;
  const good = '[!react-component](x)\n\n' + first.markdown;
  for (const markdown of ['[!react-component](missing)', good + '\n\n' + first.markdown.slice(4),
    good.replace('(x)', '(x?export=Missing)'), good.replace('<span>ok</span>', '<span>'),
    good + '\n\n正文', good.slice(0, -3), good.replace('tsx ', 'css ')]) {
    current = await updateDraft(db, draft.id, current.version, { ...first, markdown }, 'agent');
    assert.ok(current.compiledComponents.diagnostics.some(d => d.severity === 'error' && d.line > 0));
    await assert.rejects(changePublication(db, draft.id, 'publish', current.version, draft.version, 'owner'), { status: 400 });
  }
  assert.equal((await getPublic(db, 'demo')).version, draft.version);
  current = await updateDraft(db, draft.id, current.version, { ...first, markdown: good }, 'agent');
  await changePublication(db, draft.id, 'publish', current.version, draft.version, 'owner');
  await changePublication(db, draft.id, 'restore', draft.version, current.version, 'owner');
  assert.equal((await getPublic(db, 'demo')).markdown, first.markdown);
  db.sqlite.prepare('UPDATE revisions SET compiled_components=? WHERE id=?').run(JSON.stringify(compileComponents('[!react-component](missing)')), current.version);
  await assert.rejects(changePublication(db, draft.id, 'restore', current.version, draft.version, 'owner'), { status: 400 });
  await changePublication(db, draft.id, 'unpublish', draft.version, draft.version, 'owner');
});

test('visual edits preserve the original definition tail and only rerun matching cards', async () => {
  const { ArticleComponents } = await import('../src/lib/admin/article-components.ts');
  const library = new ArticleComponents();
  const body = '[!react-component](demo)\n\n[!react-component](other)';
  const source = { code: 'export default () => <p>{"```"}</p>', css: 'p{color:red}' };
  const md = writeSource(writeSource(body, 'demo', source), 'other', source);
  assert.equal(library.load(md).trimEnd(), body);
  let counter = 0;
  library.subscribe('demo', () => counter++);
  library.subscribe('demo', () => counter++);
  library.subscribe('other', () => counter += 10);
  library.update('demo', { ...source, css: '' });
  const saved = library.appendTo(body);
  assert.equal(counter, 14);
  assert.deepEqual(readSource(saved, 'other'), source);
  assert.deepEqual(readSource(saved, 'demo'), { ...source, css: '' });
  assert.equal(library.load(md + '\n\n正文'), undefined);
  assert.equal(parseComponents(saved).refs.length, 2);
});

test('inline source edits survive immediate serialization and refresh shared instances only after typing stops', async t => {
  const { ArticleComponents } = await import('../src/lib/admin/article-components.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const library = new ArticleComponents();
  const body = '保留  **原文**  \n\n[!react-component](demo)\n\n[!react-component](demo?export=Quiz)';
  const source = { code: 'export default () => null; export function Quiz(){}', css: '' };
  library.load(writeSource(body, 'demo', source));
  let calls = 0;
  library.subscribe('demo', () => calls++);
  library.subscribe('demo', () => calls++);
  library.subscribe('other', () => calls += 10);
  library.update('demo', { ...source, code: 'export function' }, 250);
  t.mock.timers.tick(200);
  const final = { ...source, css: 'button { color: red }' };
  library.update('demo', final, 250);
  const saved = library.appendTo();
  assert.equal(saved, writeSource(body, 'demo', final));
  assert.equal(library.appendTo(), saved);
  t.mock.timers.tick(249);
  assert.equal(calls, 12);
  t.mock.timers.tick(1);
  assert.equal(calls, 14);
  library.update('demo', source, 250);
  library.closeEditors();
  t.mock.timers.tick(250);
  assert.equal(calls, 14);
});

test('component picker distinguishes named exports, skips helpers and tracks edited definitions', async () => {
  const { ArticleComponents, componentChoices } = await import('../src/lib/admin/article-components.ts');
  const library = new ArticleComponents();
  library.update('demo', { code: 'export default () => null; export function Quiz(){} export function format(){}', css: '' });
  library.update('other', { code: 'export const Quiz = () => null', css: '' });
  assert.deepEqual([...componentChoices(library)], [['demo', 'demo'], ['demo/Quiz', 'Quiz · demo'], ['other/Quiz', 'Quiz · other']]);
  library.update('demo', { code: 'export function Broken(', css: '' });
  assert.deepEqual([...componentChoices(library).keys()], ['demo', 'other/Quiz']);
});

test('migration protects literal examples, uses historical exports and refuses stale snapshots', () => {
  const examples = ['`[!widget](demo)`', '> [!widget](demo)', '```md\n[!widget](demo)\n```', '正文 [!widget](demo)'].join('\n\n');
  const md = examples + '\n\n[!widget: 示例](bpe-demo?export=BpeArticleTraining&value=A%20B)';
  const result = convertRevision(md, new Map([['bpe-demo', { code: 'export default () => null', css: '' }]]));
  assert.ok(result.markdown.startsWith(examples + '\n\n[!react-component: 示例](bpe-demo?export=BpeArticleTraining&value=A%20B)'));
  assert.match(result.markdown, /function BpeArticleTraining/);
  function legacy() {
    const { sqlite } = createDb(migrations.slice(0, 2));
    sqlite.exec(`INSERT INTO widgets VALUES ('demo','title','export default () => null','','me','then','then');
      INSERT INTO posts (id,slug,owner) VALUES ('post','demo','me');
      INSERT INTO revisions (id,post_id,title,markdown,actor,created_at) VALUES ('r','post','title','[!widget](demo)','me','then');`);
    return sqlite;
  }
  const db = legacy();
  const { sql } = rehearse(db);
  assert.match(db.prepare('SELECT markdown FROM revisions').get().markdown, /tsx react-component=demo/);
  assert.throws(() => db.prepare('SELECT * FROM widgets'));
  const stale = legacy();
  stale.exec(sql);
  stale.exec("UPDATE widgets SET css='changed'");
  assert.throws(() => stale.exec(migrations[2]), /CHECK/);
  assert.equal(stale.prepare('SELECT css FROM widgets').get().css, 'changed');
});

test('non-component exports, dynamic imports and invalid TSX are diagnosed without executing the module', () => {
  for (const code of ['export default 42', 'export default Missing', 'export default () => null; export default () => null', 'export default <div />', 'export const Demo = {}; export default Demo',
    'import("other");export default () => null', 'export default () => {const x = ;}']) {
    assert.throws(() => compileModule(code));
  }
  const compiled = compileModule('export const value = 1; export function Demo(){ return null; }');
  assert.deepEqual(compiled.exports, ['Demo']);
});
