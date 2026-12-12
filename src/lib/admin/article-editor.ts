import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ComponentBlock } from '../../components/ComponentBlock';
import { Editor, Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { markdownToTiptap } from '../editor-markdown';
import type { Reference } from '../component-markdown';
import { syncComponents } from './component-transaction';
import type { ArticleComponents } from './article-components';

type Attrs = Record<string, string>;
type Field = { key: string; label: string; placeholder?: string; max?: number };
export type Insert = 'link' | 'image' | 'video' | 'component' | 'formula' | 'equation' | 'codeBlock';
export type ComponentAction = 'edit' | 'copy' | 'settings' | 'caption';
type EditNode = (kind: Insert, attrs: Attrs, pos: () => number | undefined, action?: ComponentAction) => void;

export const definitions: Record<Insert, { label: string; node?: string; fields: Field[] }> = {
  link: { label: '链接', fields: [{ key: 'href', label: '链接地址', placeholder: 'https://…', max: 2048 }, { key: 'label', label: '链接文字', max: 200 }] },
  image: { label: '图片', node: 'image', fields: [{ key: 'src', label: '图片地址', placeholder: 'https://… 或 /…', max: 2048 }, { key: 'alt', label: '替代文字', max: 200 }] },
  video: { label: '视频', node: 'videoBlock', fields: [{ key: 'src', label: '视频地址', placeholder: 'https://…', max: 2048 }, { key: 'caption', label: '说明', max: 200 }] },
  component: { label: '组件', node: 'componentBlock', fields: [{ key: 'name', label: '组件' }, { key: 'caption', label: '组件描述', max: 200 }, { key: 'query', label: '引用参数', placeholder: 'text=ABCD', max: 1000 }] },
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

function embeddedNodes(edit: EditNode, library: ArticleComponents) {
  function atom(kind: 'component' | 'video' | 'formula' | 'equation') {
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
          const remove = () => {
            const pos = getPos();
            if (typeof pos === 'number') editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
          };
          if (kind === 'component') {
            dom.className = 'editor-component-card';
            const root = createRoot(dom);
            root.render(createElement(ComponentBlock, {
              library, attrs: attrs as Reference, remove,
              edit: action => edit(kind, attrs, getPos, action),
            }));
            return { dom, stopEvent: () => true, ignoreMutation: () => true, destroy: () => queueMicrotask(() => root.unmount()) };
          }
          dom.className = 'media';
          const top = document.createElement('div');
          dom.appendChild(top);
          top.className = 'editor-actions editor-embed-bar';
          const title = document.createElement('strong');
          title.textContent = '视频';
          top.appendChild(title);
          top.appendChild(button('编辑视频', open));
          top.appendChild(button('删除', remove));
          if (isHttps(attrs.src)) {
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
            ignoreMutation: () => true,
          };
        };
      },
    });
  }
  return [atom('component'), atom('video'), atom('formula'), atom('equation')];
}

export function createArticleEditor(surface: HTMLElement, markdown: string, edit: EditNode, onUpdate: () => void, library: ArticleComponents) {
  const standard = StarterKit.configure({
    link: { openOnClick: false, enableClickSelection: true },
    trailingNode: false,
  });
  const SafeImage = Image.extend({
    addNodeView() {
      return ({ node }) => {
        const image = document.createElement('img');
        image.alt = node.attrs.alt || '';
        if (node.attrs.title) image.title = node.attrs.title;
        image.onerror = () => {
          image.alt = image.alt || '图片无法载入，请检查地址。';
          image.title = '图片无法载入，请检查地址。';
          image.classList.add('image-error');
        };
        if (isImageUrl(node.attrs.src ?? '')) image.src = node.attrs.src;
        // A loading error is visual feedback, never a change to the saved alt text.
        return { dom: image, ignoreMutation: mutation => mutation.type === 'attributes' };
      };
    },
    renderHTML({ HTMLAttributes }) {
      const { src, ...attributes } = HTMLAttributes;
      return ['img', mergeAttributes(attributes, isImageUrl(String(src ?? '')) ? { src } : {})];
    },
  });
  return new Editor({
    element: surface,
    extensions: [standard, SafeImage.configure({ inline: true, allowBase64: false }), Table.configure({ renderWrapper: true }),
      TableRow, TableHeader, TableCell, TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder: '开始写正文…' }),
      ...embeddedNodes(edit, library)],
    content: markdownToTiptap(markdown),
    editorProps: { attributes: { class: 'prose tiptap-prose', 'aria-label': '可视化正文', role: 'textbox', 'aria-multiline': 'true' } },
    onTransaction: ({ transaction }) => syncComponents(library, transaction),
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
    chain.insertContent({ type: definition.node, attrs: next }).run();
  }
}

export function activeListItem(editor: Editor) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name;
    if (name === 'listItem' || name === 'taskItem') return name;
  }
}

export function editorActions(editor: Editor) {
  const item = activeListItem(editor);
  return {
    bold: () => editor.chain().focus().toggleBold().run(), italic: () => editor.chain().focus().toggleItalic().run(),
    strike: () => editor.chain().focus().toggleStrike().run(), code: () => editor.chain().focus().toggleCode().run(),
    quote: () => editor.chain().focus().toggleBlockquote().run(), bulletList: () => editor.chain().focus().toggleBulletList().run(),
    orderedList: () => editor.chain().focus().toggleOrderedList().run(), taskList: () => editor.chain().focus().toggleTaskList().run(),
    clearFormat: () => editor.chain().focus().unsetBold().unsetItalic().unsetStrike().unsetCode().unsetUnderline().run(),
    unlink: () => editor.chain().focus().extendMarkRange('link').unsetLink().run(),
    indent: () => item && editor.chain().focus().sinkListItem(item).run(),
    outdent: () => item && editor.chain().focus().liftListItem(item).run(),
    hardBreak: () => editor.chain().focus().setHardBreak().run(),
    divider: () => editor.chain().focus().setHorizontalRule().run(), undo: () => editor.chain().focus().undo().run(), redo: () => editor.chain().focus().redo().run(),
    table: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    addRowBefore: () => editor.chain().focus().addRowBefore().run(), addColumnBefore: () => editor.chain().focus().addColumnBefore().run(),
    addRowAfter: () => editor.chain().focus().addRowAfter().run(), addColumnAfter: () => editor.chain().focus().addColumnAfter().run(),
    deleteRow: () => editor.chain().focus().deleteRow().run(), deleteColumn: () => editor.chain().focus().deleteColumn().run(),
    deleteTable: () => editor.chain().focus().deleteTable().run(),
  };
}
