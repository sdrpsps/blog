import { Editor, Node, mergeAttributes, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { markdownToTiptap, widgetReference } from '../editor-markdown';
import { createWidgetPreviewHost } from './widget-preview';

type Attrs = Record<string, string>;
type Field = { key: string; label: string; placeholder?: string; max?: number };
export type Insert = 'link' | 'image' | 'video' | 'widget' | 'formula' | 'equation' | 'codeBlock';
type EditNode = (kind: Insert, attrs: Attrs, pos: () => number | undefined) => void;
type WidgetMeta = { slug: string; title: string };

export const definitions: Record<Insert, { label: string; node?: string; fields: Field[] }> = {
  link: { label: '链接', fields: [{ key: 'href', label: '链接地址', placeholder: 'https://…', max: 2048 }, { key: 'label', label: '链接文字', max: 200 }] },
  image: { label: '图片', node: 'image', fields: [{ key: 'src', label: '图片地址', placeholder: 'https://… 或 /…', max: 2048 }, { key: 'alt', label: '替代文字', max: 200 }] },
  video: { label: '视频', node: 'videoBlock', fields: [{ key: 'src', label: '视频地址', placeholder: 'https://…', max: 2048 }, { key: 'caption', label: '说明', max: 200 }] },
  widget: { label: '组件', node: 'widgetBlock', fields: [{ key: 'name', label: '组件' }, { key: 'caption', label: '说明', max: 200 }, { key: 'query', label: '测试参数', placeholder: 'export=Demo&text=ABCD', max: 1000 }] },
  formula: { label: '行内公式', node: 'inlineMath', fields: [{ key: 'latex', label: 'LaTeX', max: 4000 }] },
  equation: { label: '公式块', node: 'blockMath', fields: [{ key: 'latex', label: 'LaTeX', max: 8000 }] },
  codeBlock: { label: '代码块', node: 'codeBlock', fields: [{ key: 'language', label: '语言', placeholder: 'typescript', max: 50 }] },
};

export function isHttps(value: string) {
  if (!/^https:\/\//i.test(value)) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
export const isLocal = (value: string) => /^\/(?![/\\])/.test(value);
function isImageUrl(value: string) {
  return isHttps(value) || isLocal(value) || Boolean(value && !/^\s*(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(value));
}
function button(label: string, action: () => void) {
  const control = document.createElement('button');
  control.className = 'btn-secondary';
  control.textContent = label;
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function embeddedNodes(edit: EditNode) {
  const cache = new Map<string, Promise<WidgetMeta & { code: string; css: string }>>();
  function widgetSource(name: string) {
    let result = cache.get(name);
    if (!result) {
      result = fetch(`/admin/api/widgets/${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } }).then(response => {
        if (!response.ok) throw new Error(response.status === 404 ? `未找到交互组件：${name}` : '无法加载交互组件。');
        return response.json() as Promise<WidgetMeta & { code: string; css: string }>;
      }).catch(error => { cache.delete(name); throw error; });
      cache.set(name, result);
    }
    return result;
  }

  function atom(kind: 'widget' | 'video' | 'formula' | 'equation') {
    const config = definitions[kind];
    const inline = kind === 'formula';
    const math = inline || kind === 'equation';
    return Node.create({
      name: config.node!,
      group: inline ? 'inline' : 'block',
      inline,
      atom: true,
      addAttributes: () => Object.fromEntries(config.fields.map(({ key }) => [key, { default: '' }])),
      renderHTML: ({ node }) => [inline ? 'span' : 'div', {}, math ? node.attrs.latex : node.attrs.caption || node.attrs.name || node.attrs.src],
      addNodeView() {
        return ({ node, getPos, editor }) => {
          const attrs = node.attrs as Attrs;
          const dom = document.createElement(inline ? 'span' : 'figure');
          const open = () => edit(kind, attrs, getPos);
          dom.contentEditable = 'false';
          if (math) {
            dom.className = inline ? 'editor-inline-math' : 'editor-block-math';
            const render = button('编辑公式', open);
            render.setAttribute('aria-label', `编辑公式：${attrs.latex}`);
            katex.render(attrs.latex, render, { throwOnError: false, displayMode: !inline });
            dom.appendChild(render);
            return { dom, stopEvent: event => event.target instanceof HTMLElement && render.contains(event.target) || event.composedPath().includes(render) };
          }
          dom.className = kind === 'widget' ? 'editor-widget-card' : 'media';
          const top = document.createElement('div');
          top.className = 'editor-actions editor-embed-bar';
          const title = document.createElement('strong');
          title.textContent = kind === 'widget' ? attrs.name : '视频';
          top.appendChild(title);
          top.appendChild(button(kind === 'widget' ? '设置组件' : '编辑视频', open));
          top.appendChild(button('删除', () => {
            const pos = getPos();
            if (typeof pos === 'number') editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
          }));
          dom.appendChild(top);
          let host: ReturnType<typeof createWidgetPreviewHost> | undefined;
          let destroyed = false;
          if (kind === 'widget') {
            const frame = document.createElement('iframe');
            frame.className = 'widget-frame';
            frame.title = attrs.caption || attrs.name;
            const status = document.createElement('p');
            status.className = 'widget-missing';
            status.textContent = '正在载入交互组件…';
            status.setAttribute('role', 'status');
            frame.hidden = true;
            dom.appendChild(status);
            dom.appendChild(frame);
            host = createWidgetPreviewHost(frame, {
              onLoaded() { status.hidden = true; frame.hidden = false; },
              onError(message) { status.hidden = false; status.textContent = message; frame.hidden = true; },
              onResize(height) { frame.style.height = `${height}px`; },
            });
            const params = Object.fromEntries([...new URLSearchParams(attrs.query)].slice(0, 12).filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key)));
            const { export: exportName, ...props } = params;
            if (widgetReference.test(attrs.name) && !attrs.name.includes('?')) {
              const preview = host;
              void widgetSource(attrs.name).then(widget => {
                if (destroyed) return;
                title.textContent = widget.title;
                return preview.render({ code: widget.code, css: widget.css, exportName: exportName || undefined, props });
              }).catch(error => { status.textContent = error instanceof Error ? error.message : '无法加载交互组件。'; });
            } else status.textContent = '组件标识无效。';
          } else if (isHttps(attrs.src)) {
            const video = document.createElement('video');
            video.controls = true;
            video.playsInline = true;
            video.preload = 'metadata';
            video.src = attrs.src;
            dom.appendChild(video);
          }
          if (attrs.caption) {
            const caption = document.createElement('figcaption');
            caption.textContent = attrs.caption;
            dom.appendChild(caption);
          }
          return {
            dom,
            stopEvent: event => event.target instanceof Element && Boolean(event.target.closest('button, video')),
            destroy() { destroyed = true; host?.destroy(); },
          };
        };
      },
    });
  }
  return [atom('widget'), atom('video'), atom('formula'), atom('equation')];
}

export function createArticleEditor(surface: HTMLElement, markdown: string, edit: EditNode, onUpdate: () => void) {
  const standard = StarterKit.configure({
    link: { openOnClick: false, enableClickSelection: true },
    trailingNode: false,
  });
  const SafeImage = Image.extend({
    renderHTML({ HTMLAttributes }) {
      const { src, ...attributes } = HTMLAttributes;
      return ['img', mergeAttributes(attributes, isImageUrl(String(src ?? '')) ? { src } : {})];
    },
  });
  return new Editor({
    element: surface,
    extensions: [standard, SafeImage.configure({ inline: true, allowBase64: false }), Table.configure({ renderWrapper: true }),
      TableRow, TableHeader, TableCell, TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder: '开始写正文…' }),
      ...embeddedNodes(edit)],
    content: markdownToTiptap(markdown),
    editorProps: { attributes: { class: 'prose tiptap-prose', 'aria-label': '可视化正文', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate,
  });
}

export function prepareInsert(editor: Editor, kind: Insert, attrs: Attrs = {}, position?: () => number | undefined) {
  const { selection } = editor.state;
  if (kind === 'link') attrs = { ...editor.getAttributes('link'), label: editor.state.doc.textBetween(selection.from, selection.to) };
  if (kind === 'codeBlock' && editor.isActive('codeBlock')) attrs = editor.getAttributes('codeBlock');
  return { kind, attrs, position, selection };
}

export function applyInsert(editor: Editor, { kind, attrs, position, selection }: ReturnType<typeof prepareInsert>, next: Attrs) {
  const definition = definitions[kind];
  let message = '';
  switch (kind) {
    case 'link':
      if (next.href && !(isHttps(next.href) || isLocal(next.href) || /^(mailto:[^\s@]+@[^\s@]+|#[^\s]+)$/i.test(next.href))) message = '请输入有效的 HTTPS 链接、站内路径或锚点。';
      if (!next.href && !editor.isActive('link')) message = '请输入链接地址。';
      break;
    case 'image': if (!(isHttps(next.src) || isLocal(next.src))) message = '请输入 HTTPS 图片地址或站内路径。'; break;
    case 'video': if (!isHttps(next.src)) message = '请输入 HTTPS 视频地址。'; break;
    case 'widget':
      if (!next.name) message = '请选择一个组件。';
      next.query = new URLSearchParams(next.query).toString();
      break;
    case 'formula': case 'equation': if (!next.latex) message = '请输入 LaTeX 公式。'; break;
    case 'codeBlock': if (next.language && !/^[a-z0-9_+.-]+$/i.test(next.language)) message = '请输入有效的语言标识。'; break;
  }
  if (message) return message;
  const chain = editor.chain().focus(undefined, { scrollIntoView: false });
  if (position) {
    const pos = position();
    if (typeof pos === 'number') {
      chain.command(({ tr }) => {
        const node = tr.doc.nodeAt(pos);
        if (!node || node.type.name !== definition.node) return false;
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...next });
        return true;
      }).run();
    }
  } else if (kind === 'link') {
    chain.setTextSelection({ from: selection.from, to: selection.to });
    if (!next.href) chain.extendMarkRange('link').unsetLink().run();
    else if ((next.label && next.label !== attrs.label) || (selection.empty && !editor.isActive('link'))) {
      chain.insertContent({ type: 'text', text: next.label || next.href, marks: [{ type: 'link', attrs: { href: next.href } }] }).run();
    } else chain.extendMarkRange('link').setLink({ href: next.href }).run();
  } else if (kind === 'codeBlock') {
    chain.setTextSelection({ from: selection.from, to: selection.to }).setNode('codeBlock', next).run();
  } else {
    chain.setTextSelection({ from: selection.from, to: selection.to });
    if (kind === 'widget') chain.insertContentAt(selection.$to.depth ? selection.$to.after(1) : selection.to, [
      { type: definition.node, attrs: next }, { type: 'paragraph' },
    ] as JSONContent[]).run();
    else chain.insertContent({ type: definition.node, attrs: next }).run();
  }}

export function editorActions(editor: Editor) {
  return {
    bold: () => editor.chain().focus().toggleBold().run(), italic: () => editor.chain().focus().toggleItalic().run(),
    strike: () => editor.chain().focus().toggleStrike().run(), code: () => editor.chain().focus().toggleCode().run(),
    quote: () => editor.chain().focus().toggleBlockquote().run(), bulletList: () => editor.chain().focus().toggleBulletList().run(),
    orderedList: () => editor.chain().focus().toggleOrderedList().run(), taskList: () => editor.chain().focus().toggleTaskList().run(),
    divider: () => editor.chain().focus().setHorizontalRule().run(), undo: () => editor.chain().focus().undo().run(), redo: () => editor.chain().focus().redo().run(),
    table: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    addRowAfter: () => editor.chain().focus().addRowAfter().run(), addColumnAfter: () => editor.chain().focus().addColumnAfter().run(),
    deleteRow: () => editor.chain().focus().deleteRow().run(), deleteColumn: () => editor.chain().focus().deleteColumn().run(),
    deleteTable: () => editor.chain().focus().deleteTable().run(),
  };
}
