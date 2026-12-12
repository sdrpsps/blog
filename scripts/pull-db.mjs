import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const tables = ['revisions', 'posts', 'publication_events'];
const queries = tables.map(table => `SELECT * FROM ${table} ORDER BY id`);

function wrangler(...args) {
  const result = spawnSync('wrangler', ['d1', ...args], {
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (!args.includes('--json')) console.error(result.stdout);
    else {
      const message = JSON.parse(result.stdout || '{}').error?.text;
      if (message) console.error(message);
    }
    throw new Error(`Wrangler 执行失败，退出码 ${result.status}`);
  }
  return result.stdout;
}

function snapshot(results) {
  return Object.fromEntries(tables.map((table, index) => {
    const entry = results[index];
    if (!entry?.success || !Array.isArray(entry.results)) throw new Error(`读取 ${table} 失败`);
    return [table, entry.results];
  }));
}

export async function syncContent(database, remote, backup) {
  if (!remote.posts.length || !remote.revisions.length) throw new Error('线上文章或修订为空，已取消同步');
  const read = () => database.batch(queries.map(query => database.prepare(query))).then(snapshot);
  const local = await read();
  if (isDeepStrictEqual(local, remote)) return false;
  if (tables.some(table => local[table].length)) backup(local);

  const statements = [database.prepare('PRAGMA defer_foreign_keys = ON')];
  for (const table of tables) statements.push(database.prepare(`DELETE FROM ${table}`));
  for (const table of tables) {
    const rows = remote[table];
    if (!rows.length) continue;
    const columns = Object.keys(rows[0]);
    const names = columns.map(column => `"${column.replaceAll('"', '""')}"`).join(', ');
    const insert = database.prepare(`INSERT INTO ${table} (${names}) VALUES (${columns.map(() => '?').join(', ')})`);
    for (const row of rows) statements.push(insert.bind(...columns.map(column => row[column])));
  }
  await database.batch(statements);
  if (!isDeepStrictEqual(await read(), remote)) throw new Error('本地数据与线上快照不一致，请检查备份');
  return true;
}

function backupLocal(content) {
  mkdirSync('.wrangler/backups', { recursive: true, mode: 0o700 });
  const path = `.wrangler/backups/before-pull-${Date.now()}.json`;
  writeFileSync(path, JSON.stringify(content), { mode: 0o600, flag: 'wx' });
  console.log(`本地文章已备份到 ${path}`);
}

if (import.meta.main) {
  const { getPlatformProxy } = await import('wrangler');
  console.log('正在读取线上 D1 文章和历史版本…');
  const remote = snapshot(JSON.parse(wrangler('execute', 'DB', '--remote', '--json', '--command', queries.join('; '))));
  wrangler('migrations', 'apply', 'DB', '--local');
  const proxy = await getPlatformProxy({ configPath: 'wrangler.jsonc', remoteBindings: false });
  try {
    const changed = await syncContent(proxy.env.DB, remote, backupLocal);
    const published = remote.posts.filter(post => post.public_version !== null).length;
    console.log(`${changed ? '已同步' : '数据已一致'}，共 ${remote.posts.length} 篇文章，${published} 篇已发布，${remote.revisions.length} 个修订，${remote.publication_events.length} 条发布记录。`);
  } finally {
    await proxy.dispose();
  }
}
