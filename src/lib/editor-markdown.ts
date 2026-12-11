import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

type Mark = { type: string; attrs?: Record<string, unknown> };
export interface TiptapNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: TiptapNode[];
  text?: string;
  marks?: Mark[];
}

type MarkdownNode = {
  type: string;
  children?: MarkdownNode[];
  value?: string;
  url?: string;
  title?: string | null;
  alt?: string | null;
  depth?: number;
  start?: number | null;
  ordered?: boolean | null;
  checked?: boolean | null;
  lang?: string | null;
  identifier?: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
};

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const txt = (text: string, marks: Mark[] = []): TiptapNode[] => text ? [{ type: 'text', text, ...(marks.length && { marks }) }] : [];
const container = (type: string, content: TiptapNode[], attrs?: TiptapNode['attrs']): TiptapNode => ({
  type, ...(attrs && { attrs }), ...(content.length && { content }),
});
const labelOf = (node: MarkdownNode): string => node.value ?? node.children?.map(labelOf).join('') ?? '';
const markTypes: Record<string, string> = { strong: 'bold', emphasis: 'italic', delete: 'strike' };
export const widgetReference = /^([a-z0-9][a-z0-9-]{0,48})(?:\?([^\r\n]*))?$/;

export function markdownToTiptap(markdown: string): TiptapNode {
  const tree: MarkdownNode = parser.parse(markdown);
  const definitions = new Map<string, MarkdownNode>();
  function collect(node: MarkdownNode) {
    if (node.type === 'definition' && node.identifier && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
    node.children?.forEach(collect);
  }
  collect(tree);
  const original = (node: MarkdownNode) => node.position ? markdown.slice(node.position.start.offset, node.position.end.offset) : '';
  const target = (node: MarkdownNode) => node.identifier ? definitions.get(node.identifier) : node;

  function inline(node: MarkdownNode, marks: Mark[] = []): TiptapNode[] {
    if (Object.hasOwn(markTypes, node.type)) return (node.children ?? []).flatMap(child => inline(child, [...marks, { type: markTypes[node.type] }]));
    switch (node.type) {
      case 'text': case 'html': return txt(node.value ?? '', marks);
      case 'inlineCode': return txt(node.value ?? '', [...marks, { type: 'code' }]);
      case 'link': case 'linkReference': {
        const link = target(node);
        return link?.url !== undefined
          ? (node.children ?? []).flatMap(child => inline(child, [...marks, { type: 'link', attrs: { href: link.url, title: link.title ?? null } }]))
          : txt(original(node), marks);
      }
      case 'image': case 'imageReference': {
        const image = target(node);
        return image?.url !== undefined ? [{ type: 'image', attrs: { src: image.url, alt: node.alt ?? '', title: image.title ?? null }, ...(marks.length && { marks }) }] : txt(original(node), marks);
      }
      case 'break': return [{ type: 'hardBreak' }];
      case 'inlineMath': return [{ type: 'inlineMath', attrs: { latex: node.value ?? '' }, ...(marks.length && { marks }) }];
      default: return txt(original(node), marks);
    }
  }

  function block(node: MarkdownNode, top = false): TiptapNode[] {
    const children = node.children ?? [];
    const blocks = () => children.flatMap(child => block(child));
    const inlines = () => children.flatMap(child => inline(child));
    switch (node.type) {
      case 'heading': return [container('heading', inlines(), { level: node.depth })];
      case 'paragraph': {
        const link = children.length === 1 && ['link', 'linkReference'].includes(children[0].type) ? children[0] : undefined;
        const href = link && target(link)?.url;
        if (link && href) {
          const label = labelOf(link);
          const match = top && (label === '!widget' || label.startsWith('!widget: ')) && widgetReference.exec(href);
          if (match) return [{ type: 'widgetBlock', attrs: { name: match[1], caption: label.slice(9).trim(), query: match[2] ?? '' } }];
          if (label.startsWith('!video: ') && /^https:\/\//i.test(href)) return [{ type: 'videoBlock', attrs: { src: href, caption: label.slice(8) } }];
        }
        return [container('paragraph', inlines())];
      }
      case 'blockquote': return [container('blockquote', blocks())];
      case 'list': {
        // Keep mixed ordinary/task items distinct so an edit won't add checkboxes to ordinary items.
        const result: TiptapNode[] = [];
        let items: TiptapNode[] = [];
        let runStart = 0;
        let task = false;
        const flush = () => {
          if (!items.length) return;
          result.push(container(task ? 'taskList' : node.ordered ? 'orderedList' : 'bulletList', items,
            !task && node.ordered ? { start: (node.start ?? 1) + runStart } : undefined));
          items = [];
        };
        children.forEach((item, index) => {
          const checked = typeof item.checked === 'boolean' && !node.ordered;
          if (checked !== task) { flush(); task = checked; runStart = index; }
          const content = (item.children ?? []).flatMap(child => block(child));
          if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph' });
          items.push(container(task ? 'taskItem' : 'listItem', content, task ? { checked: item.checked } : undefined));
        });
        flush();
        return result;
      }
      case 'code': return [container('codeBlock', txt(node.value ?? ''), { language: node.lang ?? '' })];
      case 'math': return [{ type: 'blockMath', attrs: { latex: node.value ?? '' } }];
      case 'thematicBreak': return [{ type: 'horizontalRule' }];
      case 'table': {
        const rows = children.map((row, index) => {
          const cells = (row.children ?? []).map(cell => {
            const line = (cell.children ?? []).flatMap(child => inline(child));
            return container(index ? 'tableCell' : 'tableHeader', [container('paragraph', line)]);
          });
          return container('tableRow', cells);
        });
        return [container('table', rows)];
      }
      case 'definition': return [];
      default: return [container('paragraph', txt(node.value ?? original(node)))];
    }
  }

  const content = (tree.children ?? []).flatMap(node => block(node, true));
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

const attr = (node: TiptapNode, key: string) => String(node.attrs?.[key] ?? '');
const escape = (text: string) => text.replace(/[\\`*_{}\[\]<>~$]/g, '\\$&')
  .replace(/^(\s*)([#>+-](?=\s)|\d+[.)](?=\s)|-{3,}\s*$|={2,}\s*$)/gm, (_, indent: string, marker: string) => indent + marker.replace(/[#>+=.)-]/g, '\\$&'));
const longest = (value: string, char: RegExp) => Math.max(0, ...(value.match(char) ?? []).map(run => run.length));
const destination = (url: string) => /[\s()<>\\]/.test(url) ? `<${url.replace(/[<>\\]/g, '\\$&')}>` : url;
const title = (value: string) => value ? ` "${value.replace(/["\\]/g, '\\$&')}"` : '';

function inlineMarkdown(nodes: TiptapNode[], table = false): string {
  const order = ['link', 'bold', 'italic', 'strike', 'code'];
  const marks = (node: TiptapNode) => (node.marks ?? []).filter(mark => order.includes(mark.type)).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const tableText = (value: string) => table ? value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ') : value;
  function serialize(entries: { node: TiptapNode; marks: Mark[] }[]): string {
    let output = '';
    for (let i = 0; i < entries.length;) {
      const { node, marks } = entries[i];
      if (!marks.length) {
        switch (node.type) {
          case 'text': output += tableText(escape(node.text ?? '')); break;
          case 'hardBreak': output += table ? ' ' : '  \n'; break;
          case 'image': output += tableText(`![${escape(attr(node, 'alt'))}](${destination(attr(node, 'src'))}${title(attr(node, 'title'))})`); break;
          case 'inlineMath': {
            const latex = attr(node, 'latex');
            const fence = '$'.repeat(longest(latex, /\$+/g) + 1);
            output += tableText(`${fence}${fence.length > 1 ? ' ' : ''}${latex}${fence.length > 1 ? ' ' : ''}${fence}`);
            break;
          }
        }
        i++;
        continue;
      }
      const mark = marks[0];
      let end = i + 1;
      while (end < entries.length && JSON.stringify(entries[end].marks[0]) === JSON.stringify(mark)) end++;
      const group = entries.slice(i, end);
      if (mark.type === 'code') {
        const value = group.map(({ node }) => node.text ?? '').join('');
        const fence = '`'.repeat(longest(value, /`+/g) + 1);
        const padding = /^`|`$/.test(value) || (/^ .* $/.test(value) && value.trim()) ? ' ' : '';
        output += tableText(`${fence}${padding}${value}${padding}${fence}`);
      } else {
        const value = serialize(group.map(({ node, marks }) => ({ node, marks: marks.slice(1) })));
        if (mark.type === 'link') output += `[${value}](${tableText(destination(String(mark.attrs?.href ?? '')) + title(String(mark.attrs?.title ?? '')))})`;
        else {
          const marker = mark.type === 'bold' ? '**' : mark.type === 'italic' ? '_' : '~~';
          output += value.replace(/^(\s*)(\S[\s\S]*?)(\s*)$/, (_, before, body, after) => `${before}${marker}${body}${marker}${after}`);
        }
      }
      i = end;
    }
    return output;
  }
  return serialize(nodes.map(node => ({ node, marks: marks(node) })));
}

export function tiptapToMarkdown(doc: TiptapNode): string {
  function block(node: TiptapNode): string {
    const children = node.content ?? [];
    switch (node.type) {
      case 'doc': return children.map(block).filter(Boolean).join('\n\n');
      case 'paragraph': return inlineMarkdown(children);
      case 'heading': return `${'#'.repeat(Number(node.attrs?.level) || 1)} ${inlineMarkdown(children)}`;
      case 'blockquote': return children.map(block).join('\n\n').split('\n').map(line => line ? `> ${line}` : '>').join('\n');
      case 'bulletList': case 'orderedList': case 'taskList': return children.map((item, i) => {
        const marker = node.type === 'orderedList' ? `${(Number(node.attrs?.start) || 1) + i}. ` : '- ';
        const check = item.type === 'taskItem' ? (item.attrs?.checked ? '[x] ' : '[ ] ') : '';
        const parts = (item.content ?? []).map(block);
        const body = parts.reduce((text, part, index) => text + (index === 0 ? '' : /^(?:[-*+] |\d+\. )/.test(part) ? '\n' : '\n\n') + part, '');
        const [first, ...rest] = body.split('\n');
        return `${marker}${check}${first}${rest.map(line => '\n' + (line ? ' '.repeat(marker.length) + line : '')).join('')}`;
      }).join('\n');
      case 'codeBlock': {
        const code = children.map(child => child.text ?? '').join('');
        const fence = '`'.repeat(Math.max(3, longest(code, /`+/g) + 1));
        return `${fence}${attr(node, 'language')}\n${code}\n${fence}`;
      }
      case 'blockMath': {
        const latex = attr(node, 'latex');
        const fence = '$'.repeat(Math.max(2, longest(latex, /\$+/g) + 1));
        return `${fence}\n${latex}\n${fence}`;
      }
      case 'horizontalRule': return '---';
      case 'widgetBlock': {
        const caption = attr(node, 'caption');
        const query = attr(node, 'query');
        const href = attr(node, 'name') + (query ? `?${query}` : '');
        return `[!widget${caption ? `: ${escape(caption)}` : ''}](${destination(href)})`;
      }
      case 'videoBlock': return `[!video: ${escape(attr(node, 'caption'))}](${destination(attr(node, 'src'))})`;
      case 'table': {
        const rows = children.map(row => (row.content ?? []).map(cell => (cell.content ?? []).map(part => inlineMarkdown(part.content ?? [], true)).join(' ')));
        const columns = Math.max(0, ...rows.map(row => row.length));
        if (!columns) return '';
        const format = (row: string[]) => `| ${Array.from({ length: columns }, (_, i) => row[i] ?? '').join(' | ')} |`;
        return [format(rows[0]), format(Array.from({ length: columns }, () => '---')), ...rows.slice(1).map(format)].join('\n');
      }
      default: return inlineMarkdown([node]);
    }
  }
  return block(doc);
}
