import GithubSlugger from 'github-slugger';
import hljs from 'highlight.js/lib/common';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

const text = value => ({ type: 'text', value });
const element = (tagName, properties, children = []) => ({ type: 'element', tagName, properties, children });
const nodeText = node => node.value ?? node.children?.map(nodeText).join('') ?? '';
const imageCaption = node => String(node.properties?.title ?? '').trim() || String(node.properties?.alt ?? '').trim();
const isBreak = node => node?.type === 'element' && node.tagName === 'br';
const isCaptionedImage = node => node?.type === 'element' && node.tagName === 'img' && Boolean(imageCaption(node));

function trimBoundaryBreaks(nodes) {
  const list = nodes.map(node => (node.type === 'text' ? { ...node } : node));
  while (list.length) {
    const first = list[0];
    if (isBreak(first)) { list.shift(); continue; }
    if (first.type === 'text') {
      const trimmed = first.value.replace(/^[ \t]*(?:\r?\n)+/, '');
      if (!trimmed) { list.shift(); continue; }
      first.value = trimmed;
    }
    break;
  }
  while (list.length) {
    const last = list.at(-1);
    if (isBreak(last)) { list.pop(); continue; }
    if (last.type === 'text') {
      const trimmed = last.value.replace(/(?:\r?\n)+[ \t]*$/, '');
      if (!trimmed) { list.pop(); continue; }
      last.value = trimmed;
    }
    break;
  }
  return list;
}

function splitCaptionedImages(children) {
  const isBlockImage = index => {
    if (!isCaptionedImage(children[index])) return false;
    const prev = children[index - 1];
    const next = children[index + 1];
    const startsLine = !prev || isBreak(prev) || (prev.type === 'text' && (/\r?\n[ \t]*$/.test(prev.value) || (index === 1 && /^[ \t]*$/.test(prev.value))));
    const endsLine = !next || isBreak(next) || (next.type === 'text' && (/^[ \t]*\r?\n/.test(next.value) || (index === children.length - 2 && /^[ \t]*$/.test(next.value))));
    return startsLine && endsLine;
  };
  if (!children.some((_, index) => isBlockImage(index))) return null;

  const blocks = [];
  let inline = [];
  const flush = () => {
    const trimmed = trimBoundaryBreaks(inline);
    inline = [];
    if (!trimmed.length || trimmed.every(node => node.type === 'text' && !node.value.trim())) return;
    blocks.push(element('p', {}, trimmed));
  };

  for (let i = 0; i < children.length; i++) {
    if (!isBlockImage(i)) {
      inline.push(children[i]);
      continue;
    }
    flush();
    const img = children[i];
    const caption = imageCaption(img);
    if (String(img.properties?.title ?? '').trim() === caption) delete img.properties.title;
    blocks.push(element('figure', { className: ['prose-figure'] }, [img, element('figcaption', {}, [text(caption)])]));
  }
  flush();
  return blocks;
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkRehype, { clobberPrefix: '' })
  .use(rehypeSanitize, {
    ...defaultSchema,
    clobber: ['name'],
    attributes: {
      ...defaultSchema.attributes,
      code: [...(defaultSchema.attributes?.code ?? []), ['className', 'math-inline', 'math-display']],
    },
  })
  .use(rehypeKatex)
  .use(rehypeStringify, { allowDangerousHtml: true });

/** @typedef {{type: 'widget', name: string, caption: string | null, props: Record<string, string>}} WidgetSegment */
/** @typedef {{type: 'html', html: string} | WidgetSegment} ArticleSegment */

/** @param {string} markdown */
export async function renderMarkdown(markdown) {
  const slugger = new GithubSlugger();
  /** @type {{id: string, text: string, level: number}[]} */
  const headings = [];
  const tree = await parser.run(parser.parse(markdown));
  /** @type {Map<object, WidgetSegment>} */
  const widgets = new Map();
  visit(tree, 'element', (node, index, parent) => {
    if (/^h[1-6]$/.test(node.tagName) && !node.properties.id) {
      const label = nodeText(node);
      const id = slugger.slug(label) || slugger.slug('section');
      node.properties.id = id;
      const level = Number(node.tagName[1]);
      if (level >= 1 && level <= 4) headings.push({ id, text: label, level });
    }
    if (node.tagName === 'img') {
      node.properties.loading = 'lazy';
      node.properties.decoding = 'async';
    }
    if (node.tagName === 'table' && parent && index !== undefined) {
      parent.children[index] = element('div', { className: ['table-scroll'], tabIndex: 0, ariaLabel: '表格' }, [node]);
      return ['skip', index + 1];
    }
    if (node.tagName === 'pre') {
      const code = node.children[0];
      if (code?.type === 'element' && code.tagName === 'code') {
        const language = code.properties.className?.find?.(value => typeof value === 'string' && value.startsWith('language-'))?.slice(9);
        if (language && hljs.getLanguage(language)) {
          const highlighted = hljs.highlight(nodeText(code), { language, ignoreIllegals: true });
          // Highlight.js escapes source text and emits only its own span markup.
          code.children = [{ type: 'raw', value: highlighted.value }];
          code.properties.className.push('hljs');
        }
      }
    }
    if (node.tagName === 'blockquote') {
      const firstIndex = node.children.findIndex(child => child.type === 'element');
      const first = firstIndex >= 0 ? node.children[firstIndex] : null;
      if (first?.tagName === 'p') {
        const whole = nodeText(first).trim();
        const exact = /^\[!details:\s*([^\]]+)\]$/.exec(whole);
        if (exact && first.children.length === 1 && first.children[0].type === 'text') {
          const rest = node.children.filter((_, i) => i !== firstIndex);
          node.tagName = 'details';
          node.properties.className = ['prose-details'];
          node.children = [
            element('summary', {}, [text(exact[1].trim())]),
            element('div', { className: ['prose-details-body'] }, rest),
          ];
          return;
        }
        const firstChild = first.children[0];
        if (firstChild?.type === 'text') {
          const lead = /^\[!details:\s*([^\]]+)\][ \t]*\r?\n/.exec(firstChild.value);
          if (lead) {
            firstChild.value = firstChild.value.slice(lead[0].length);
            const rest = node.children.slice(firstIndex);
            node.tagName = 'details';
            node.properties.className = ['prose-details'];
            node.children = [
              element('summary', {}, [text(lead[1].trim())]),
              element('div', { className: ['prose-details-body'] }, rest),
            ];
            return;
          }
        }
      }
    }
    if (node.tagName === 'p' && parent && index !== undefined) {
      const blocks = splitCaptionedImages(node.children);
      if (blocks) {
        parent.children.splice(index, 1, ...blocks);
        return index;
      }
    }
    const link = node.children[0];
    if (node.tagName !== 'p' || node.children.length !== 1 || link?.type !== 'element' || link.tagName !== 'a') return;
    const label = nodeText(link);
    const href = String(link.properties.href ?? '');
    if (parent === tree && (label === '!widget' || label.startsWith('!widget: '))) {
      const match = /^([a-z0-9][a-z0-9-]{0,48})(?:\?([^\r\n]*))?$/.exec(href);
      if (!match) return;
      const [, name, query] = match;
      const props = Object.fromEntries([...new URLSearchParams(query)].slice(0, 12)
        .filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key)));
      widgets.set(node, { type: 'widget', name, caption: label.slice(9).trim() || null, props });
      return 'skip';
    }
    if (label.startsWith('!video: ') && /^https:\/\//i.test(href)) {
      node.tagName = 'figure';
      node.properties.className = ['media'];
      node.children = [
        element('video', { controls: true, playsInline: true, preload: 'metadata', src: href }),
        element('figcaption', {}, [text(label.slice(8))]),
      ];
    }
  });

  /** @type {ArticleSegment[]} */
  const segments = [];
  let start = 0;
  function appendHtml(end) {
    const html = parser.stringify({ ...tree, children: tree.children.slice(start, end) });
    if (html.trim()) segments.push({ type: 'html', html });
  }
  for (const [index, node] of tree.children.entries()) {
    const widget = widgets.get(node);
    if (!widget) continue;
    appendHtml(index);
    segments.push(widget);
    start = index + 1;
  }
  appendHtml(tree.children.length);
  const html = segments.map(segment => segment.type === 'html' ? segment.html : '').join('');
  return { html, headings, segments };
}

/** @typedef {{slug: string, caption: string | null, exportName: string | null, props: Record<string, string>}} WidgetRef */

/** @param {string} markdown @returns {Promise<WidgetRef[]>} */
export async function extractWidgetRefs(markdown) {
  const { segments } = await renderMarkdown(markdown);
  return segments.flatMap(segment => {
    if (segment.type !== 'widget') return [];
    const { export: exportName, ...props } = segment.props;
    return [{ slug: segment.name, caption: segment.caption, exportName: exportName || null, props }];
  });
}
