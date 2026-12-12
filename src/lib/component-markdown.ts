import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

export const markdownLimit = 300_000;
export const definitionMeta = /^react-component(?:\s|=|$)/;
export const componentName = /^[a-z0-9][a-z0-9-]{0,48}$/;
export const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
export type ComponentSource = { code: string; css: string };
export type Diagnostic = { name: string; message: string; line: number; severity: 'error' | 'warning' };
export type ComponentBuild = { modules: Record<string, { compiled: string; css: string }>; diagnostics: Diagnostic[] };
export type Reference = { name: string; query: string; caption: string };

export function componentReference(label: string, href: string, tag = '!react-component'): Reference | undefined {
  if (label !== tag && !label.startsWith(tag + ': ')) return;
  const [name, ...query] = href.split('?');
  if (!componentName.test(name)) return;
  return { name, query: query.join('?'), caption: label.slice(tag.length + 1).trim() };
}

export function componentProps(query: string): Record<string, string> {
  return Object.fromEntries([...new URLSearchParams(query)].slice(0, 12)
    .filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key)));
}

export function componentFence(name: string, language: 'tsx' | 'css', value: string) {
  let length = 3;
  for (const match of value.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
  const fence = '`'.repeat(length);
  return `${fence}${language} react-component=${name}\n${value}\n${fence}`;
}

// Keep offsets in the original document. Editing one component must not reformat the others.
export function parseComponents(markdown: string, tag = '!react-component') {
  const tree = parser.parse(markdown);
  const definitions = new Map<string, string>();
  visit(tree, 'definition', node => { if (!definitions.has(node.identifier)) definitions.set(node.identifier, node.url); });
  const refs: (Reference & { start: number; end: number; line: number })[] = [];
  const blocks: { name: string; file: keyof ComponentSource; value: string; start: number; end: number; line: number }[] = [];
  const diagnostics: Diagnostic[] = [];
  let tail = markdown.length;
  let misplaced = false;
  for (const node of tree.children) {
    const { start, end } = node.position!;
    const range = { start: start.offset!, end: end.offset!, line: start.line };
    if (node.type === 'code' && definitionMeta.test(node.meta ?? '')) {
      const name = node.meta!.slice('react-component='.length).trim();
      const raw = markdown.slice(range.start, range.end);
      const fence = raw.match(/^(`{3,}|~{3,})/)?.[1];
      const closed = fence && new RegExp(`\\n {0,3}${fence[0]}{${fence.length},}[ \\t]*\\r?$`).test(raw);
      if (!closed || !node.meta!.startsWith('react-component=') || !componentName.test(name) || !['tsx', 'css'].includes(node.lang ?? '')) {
        diagnostics.push({ name, line: start.line, severity: 'error', message: '请检查组件标识、tsx/css 语言和代码块结束标记。' });
      }
      blocks.push({ ...range, name, file: node.lang === 'css' ? 'css' : 'code', value: node.value });
      tail = Math.min(tail, range.start);
      continue;
    }
    if (blocks.length && !misplaced) {
      misplaced = true;
      diagnostics.push({ name: blocks[0].name, line: start.line, severity: 'error', message: '请将所有组件定义集中放在文末。' });
    }
    if (node.type !== 'paragraph' || node.children.length !== 1) continue;
    const link = node.children[0];
    if (link.type !== 'link' && link.type !== 'linkReference') continue;
    const href = link.type === 'link' ? link.url : definitions.get(link.identifier) ?? '';
    const label = plainText(link);
    const ref = componentReference(label, href, tag);
    if (ref) refs.push({ ...ref, ...range });
    else if (label === tag || label.startsWith(tag + ': ')) diagnostics.push({ name: href, line: start.line, severity: 'error', message: '组件引用格式无效。' });
  }
  return { refs, blocks, diagnostics, tail, misplaced };
}

function plainText(node: { value?: string; children?: unknown[] }): string {
  return node.value ?? node.children?.map(child => plainText(child as typeof node)).join('') ?? '';
}

export function readSource(markdown: string, name: string): ComponentSource {
  const { blocks } = parseComponents(markdown);
  const value = (file: keyof ComponentSource) => blocks.find(b => b.name === name && b.file === file)?.value ?? '';
  return { code: value('code'), css: value('css') };
}

export function writeSource(markdown: string, name: string, source: ComponentSource) {
  if (!componentName.test(name)) throw new Error('组件标识无效。');
  const { blocks } = parseComponents(markdown);
  for (const file of ['code', 'css'] as const) {
    const matches = blocks.filter(b => b.name === name && b.file === file);
    if (matches.length > 1) throw new Error('存在重名定义，请在 Markdown 源码中处理。');
  }
  const found = blocks.filter(b => b.name === name);
  for (const b of found.reverse()) {
    if (source[b.file] === b.value) continue;
    const text = b.file === 'css' && !source.css ? '' : componentFence(name, b.file === 'code' ? 'tsx' : 'css', source[b.file]);
    markdown = markdown.slice(0, b.start) + text + markdown.slice(b.end);
  }
  if (!found.some(b => b.file === 'code')) markdown += '\n\n' + componentFence(name, 'tsx', source.code);
  if (source.css && !found.some(b => b.file === 'css')) markdown += '\n\n' + componentFence(name, 'css', source.css);
  return markdown;
}
