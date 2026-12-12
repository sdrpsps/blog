import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { compileComponents, compileModule } from '../src/lib/component-compiler.ts';
import { componentProps, markdownLimit, parseComponents, writeSource } from '../src/lib/component-markdown.ts';

const migration = readFileSync(new URL('../migrations/0002_article_components.sql', import.meta.url), 'utf8');
const cleanup = readFileSync(new URL('../migrations/0003_retire_widgets.sql', import.meta.url), 'utf8');
const staging = migration.split('--> statement-breakpoint')[0];
const historical = ext => readFileSync(new URL(`../tests/fixtures/bpe-demo.${ext}`, import.meta.url), 'utf8').trim();

export function convertRevision(markdown, sources) {
  const { refs } = parseComponents(markdown, '!widget');
  for (const ref of [...refs].reverse()) {
    const original = markdown.slice(ref.start, ref.end);
    assert.ok(original.startsWith('[!widget'), `请手动检查第 ${ref.line} 行的旧引用`);
    markdown = markdown.slice(0, ref.start) + original.replace('[!widget', '[!react-component') + markdown.slice(ref.end);
  }
  for (const name of new Set(refs.map(ref => ref.name))) {
    let source = sources.get(name);
    assert.ok(source, `缺少 ${name} 源码`);
    // The current BPE module removed four exports used by the first two revisions.
    if (name === 'bpe-demo') {
      const { exports } = compileModule(source.code);
      if (refs.some(ref => ref.name === name && !exports.includes(componentProps(ref.query).export || 'default'))) {
        source = { code: historical('tsx'), css: historical('css') };
      }
    }
    markdown = writeSource(markdown, name, source);
  }
  assert.ok(markdown.length <= markdownLimit);
  const identity = ({ name, caption, query }) => ({ name, caption, query });
  assert.deepEqual(parseComponents(markdown).refs.map(identity), refs.map(identity));
  const build = compileComponents(markdown);
  assert.deepEqual(build.diagnostics, []);
  return { markdown, build: JSON.stringify(build), references: refs.length };
}

// Hex chunks keep individual D1 statements below 100 KB and preserve arbitrary TSX verbatim.
function stageRow(kind, id, original, markdown, build) {
  const key = `CAST(X'${Buffer.from(id).toString('hex')}' AS TEXT)`;
  let sql = `INSERT OR REPLACE INTO component_stage VALUES ('${kind}',${key},'','','');\n`;
  for (const [field, value] of Object.entries({ original, markdown, build })) {
    const bytes = Buffer.from(value);
    for (let i = 0; i < bytes.length; i += 40000) {
      const chunk = bytes.subarray(i, i + 40000).toString('hex');
      sql += `UPDATE component_stage SET ${field}=${field} || X'${chunk}' WHERE kind='${kind}' AND id=${key};\n`;
    }
  }
  return sql;
}

export function rehearse(db) {
  const rows = query => db.prepare(query).all();
  const unchanged = () => [rows('SELECT * FROM posts ORDER BY id'), rows('SELECT * FROM publication_events ORDER BY id'),
    rows('SELECT id,post_id,title,summary,tags,cover,actor,created_at FROM revisions ORDER BY id')];
  const before = unchanged();
  const sources = new Map(rows('SELECT slug,code,css FROM widgets').map(row => [row.slug, row]));
  let sql = staging + 'DELETE FROM component_stage;\n';
  for (const [name, { code, css }] of sources) sql += stageRow('source', name, code, css, '');
  const converted = rows('SELECT id,markdown FROM revisions ORDER BY id').map(({ id, markdown }) => {
    let result;
    try {
      result = convertRevision(markdown, sources);
    } catch (error) {
      throw new Error(`无法迁移修订 ${id}`, { cause: error });
    }
    sql += stageRow('revision', id, markdown, result.markdown, result.build);
    return result;
  });
  db.exec(sql);
  db.exec(migration);
  assert.deepEqual(before, unchanged());
  assert.deepEqual(rows('PRAGMA foreign_key_check'), []);
  const saved = rows('SELECT markdown,compiled_components FROM revisions ORDER BY id');
  saved.forEach((row, i) => {
    assert.equal(row.markdown, converted[i].markdown);
    assert.equal(row.compiled_components, converted[i].build);
  });
  db.exec(cleanup);
  return { sql, total: saved.length, references: converted.map(c => c.references).filter(Boolean) };
}

if (import.meta.main) {
  const [, , input, output] = process.argv;
  assert.ok(input && output && output.startsWith('.wrangler/backups/') && output.endsWith('.sql'), '需要 D1 备份和 .wrangler/backups/ 下的暂存 SQL 输出路径');
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=OFF');
  if (input.endsWith('.sql')) db.exec(readFileSync(input, 'utf8'));
  else {
    db.prepare('ATTACH DATABASE ? AS snapshot').run(input);
    for (const table of ['posts', 'publication_events', 'revisions', 'widgets']) {
      db.exec(db.prepare('SELECT sql FROM snapshot.sqlite_schema WHERE name=?').get(table).sql);
      db.exec(`INSERT INTO ${table} SELECT * FROM snapshot.${table}`);
    }
    for (const { sql } of db.prepare("SELECT sql FROM snapshot.sqlite_schema WHERE type='trigger' AND tbl_name IN ('posts','revisions')").all()) db.exec(sql);
  }
  db.exec('PRAGMA foreign_keys=ON');
  const { sql, total, references } = rehearse(db);
  writeFileSync(output, sql, { flag: 'wx', mode: 0o600 });
  // Wrangler normally applies every pending migration. This config limits the
  // live cutover to the data migration until the new Worker has been verified.
  const dir = output.slice(0, -4);
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  mkdirSync(`${dir}/migrations`, { recursive: true });
  writeFileSync(`${dir}/migrations/0002_article_components.sql`, migration);
  writeFileSync(`${dir}/wrangler.json`, JSON.stringify({ name: config.name, d1_databases: config.d1_databases }));
  console.log({ total, references, upgradeConfig: `${dir}/wrangler.json` });
}
