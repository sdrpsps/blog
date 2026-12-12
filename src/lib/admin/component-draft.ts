import { componentName, componentProps, type Reference } from '../component-markdown.ts';

export const starter = {
  code: `import { useState } from 'react';

export default function Counter({ start = '0' }) {
  const [count, setCount] = useState(Number(start));

  return (
    <button className="counter" type="button" onClick={() => setCount(count + 1)}>
      加一 · {count}
    </button>
  );
}`,
  css: `.counter {
  display: block;
  margin: 0 auto;
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 10px;
  background: var(--accent-fill);
  color: var(--accent-on-fill);
}`,
};

export function availableName(used: Set<string>, base = 'demo') {
  for (let i = 1; ; i++) {
    const suffix = '-' + i;
    const name = base.slice(0, 49 - suffix.length) + suffix;
    if (!used.has(name)) return name;
  }
}

export function missingExports(references: Reference[], current: Reference | undefined, exports: string[]) {
  const otherEntries = references.filter(ref => ref !== current).map(ref => componentProps(ref.query).export || 'default');
  return [...new Set(otherEntries.filter(key => !exports.includes(key)))];
}

export function readSettings(query: string) {
  const entry = componentProps(query).export || 'default';
  const rows = [...new URLSearchParams(query)].filter(([key]) => key !== 'export');
  return { entry, rows };
}

export function draftReference(name: string, caption: string, entry: string, rows: string[][], initial?: Reference) {
  const params = new URLSearchParams();
  if (entry !== 'default') params.set('export', entry);
  let error = componentName.test(name) ? '' : '标识限 1–49 位小写字母、数字或连字符，不能以连字符开头。';
  for (const [key, value] of rows) {
    if (!key && !value) continue;
    if (!key.trim()) error ||= '请填写参数名。';
    if (['export', '__proto__', 'prototype', 'constructor'].includes(key)) error ||= `不能使用参数名 ${key}。`;
    if (params.has(key)) error ||= `参数名 ${key} 重复。`;
    params.append(key, value);
  }
  if (params.size > 12) error ||= '最多 12 个参数，包含具名导出。';
  // Preserve original encoding and order for code-only or caption-only edits.
  const original = initial && readSettings(initial.query);
  const unchanged = original?.entry === entry && JSON.stringify(original.rows) === JSON.stringify(rows);
  return { ref: { name, caption: caption.trim(), query: unchanged ? initial!.query : params.toString() }, error };
}
