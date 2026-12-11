import { Editor, Node, mergeAttributes, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { markdownToTiptap, tiptapToMarkdown, widgetReference } from '../editor-markdown';
import { enhanceSelect, type PopupSelectController } from './popup-select';
import { createWidgetPreviewHost } from './widget-preview';

type Attrs = Record<string, string>;
type Field = { key: string; label: string; placeholder?: string; max?: number };
type Insert = 'link' | 'image' | 'video' | 'widget' | 'formula' | 'equation' | 'codeBlock';
type EditNode = (kind: Insert, attrs: Attrs, pos: () => number | undefined) => void;
type WidgetMeta = { slug: string; title: string };

const definitions: Record<Insert, { label: string; node?: string; fields: Field[] }> = {
  link: { label: '链接', fields: [{ key: 'href', label: '链接地址', placeholder: 'https://…', max: 2048 }, { key: 'label', label: '链接文字', max: 200 }] },
  image: { label: '图片', node: 'image', fields: [{ key: 'src', label: '图片地址', placeholder: 'https://… 或 /…', max: 2048 }, { key: 'alt', label: '替代文字', max: 200 }] },
  video: { label: '视频', node: 'videoBlock', fields: [{ key: 'src', label: '视频地址', placeholder: 'https://…', max: 2048 }, { key: 'caption', label: '说明', max: 200 }] },
  widget: { label: '组件', node: 'widgetBlock', fields: [{ key: 'name', label: '组件' }, { key: 'caption', label: '说明', max: 200 }, { key: 'query', label: '测试参数', placeholder: 'export=Demo&text=ABCD', max: 1000 }] },
  formula: { label: '行内公式', node: 'inlineMath', fields: [{ key: 'latex', label: 'LaTeX', max: 4000 }] },
  equation: { label: '公式块', node: 'blockMath', fields: [{ key: 'latex', label: 'LaTeX', max: 8000 }] },
  codeBlock: { label: '代码块', node: 'codeBlock', fields: [{ key: 'language', label: '语言', placeholder: 'typescript', max: 50 }] },
};

function isHttps(value: string) {
  if (!/^https:\/\//i.test(value)) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
const isLocal = (value: string) => /^\/(?![/\\])/.test(value);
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

export function initializeArticleEditor(form: HTMLFormElement) {
  const find = <T extends HTMLElement>(selector: string) => form.querySelector<T>(selector)!;
  const surface = find('[data-visual]');
  const controls = find('[data-visual-controls]');
  const field = find<HTMLTextAreaElement>('[name=markdown]');
  const editorError = find('[data-editor-error]');
  const modeButtons = form.querySelectorAll<HTMLButtonElement>('[data-mode]');
  const panel = document.querySelector<HTMLDialogElement>('[data-insert-panel]')!;
  const metaDialog = document.querySelector<HTMLDialogElement>('[data-meta-dialog]')!;
  const panelTitle = panel.querySelector('[data-insert-title]')!;
  const panelFields = panel.querySelector<HTMLElement>('[data-insert-fields]')!;
  const panelError = panel.querySelector<HTMLElement>('[data-insert-error]')!;
  const apply = panel.querySelector<HTMLButtonElement>('[data-apply]')!;
  const dialogForm = panel.querySelector<HTMLFormElement>('[data-insert-form]')!;
  const tableTools = find('[data-table-tools]');
  const more = find<HTMLDetailsElement>('[data-more]');
  const blockStyle = form.querySelector('[data-block-style]') as unknown as HTMLSelectElement;
  const blockStyleMenu = enhanceSelect(blockStyle, { variant: 'toolbar' });
  const widgets: WidgetMeta[] = JSON.parse(find('[data-available-widgets]').textContent ?? '[]');
  let mode: 'visual' | 'source' = 'visual';
  let visualDirty = false;
  let updateFrame = 0;
  let original = field.value;
  let widgetMenu: PopupSelectController | undefined;
  let usePanel: (() => void) | undefined;

  function sync() {
    if (mode === 'visual' && visualDirty) field.value = tiptapToMarkdown(editor.getJSON() as Parameters<typeof tiptapToMarkdown>[0]);
  }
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
  const editor = new Editor({
    element: surface,
    extensions: [standard, SafeImage.configure({ inline: true, allowBase64: false }), Table.configure({ renderWrapper: true }),
      TableRow, TableHeader, TableCell, TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder: '开始写正文…' }),
      ...embeddedNodes((kind, attrs, pos) => openPanel(kind, attrs, pos))],
    content: markdownToTiptap(original),
    editorProps: { attributes: { class: 'prose tiptap-prose', 'aria-label': '可视化正文', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: () => {
      visualDirty = true;
      cancelAnimationFrame(updateFrame);
      updateFrame = requestAnimationFrame(sync);
      editorError.hidden = true;
    },
  });

  const marks = { bold: 'bold', italic: 'italic', strike: 'strike', code: 'code', link: 'link', quote: 'blockquote', bulletList: 'bulletList', orderedList: 'orderedList', taskList: 'taskList' };
  const headingLevels = [1, 2, 3] as const;
  function refreshTools() {
    for (const control of form.querySelectorAll<HTMLButtonElement>('button[data-command][aria-pressed]')) {
      const command = control.dataset.command!;
      const mark = marks[command as keyof typeof marks];
      const active = Boolean(mark && editor.isActive(mark));
      control.setAttribute('aria-pressed', String(active));
    }
    const level = headingLevels.find(level => editor.isActive('heading', { level }));
    const style = level ? `h${level}` : 'paragraph';
    if (blockStyle.value !== style) {
      blockStyle.value = style;
      blockStyleMenu.sync();
    }
    tableTools.hidden = !editor.isActive('table');
    find<HTMLButtonElement>('[data-command=undo]').disabled = !editor.can().undo();
    find<HTMLButtonElement>('[data-command=redo]').disabled = !editor.can().redo();
  }
  editor.on('transaction', refreshTools);
  refreshTools();
  blockStyle.addEventListener('change', () => {
    const level = headingLevels.find(level => blockStyle.value === `h${level}`);
    const chain = editor.chain().focus();
    if (level) chain.setHeading({ level }).run();
    else chain.setParagraph().run();
  });

  function closePanel() {
    if (panel.open) panel.close();
    widgetMenu?.destroy();
    widgetMenu = undefined;
    panelError.hidden = true;
    usePanel = undefined;
  }
  function openPanel(kind: Insert, attrs: Attrs = {}, position?: () => number | undefined) {
    const selection = editor.state.selection;
    const definition = definitions[kind];
    closePanel();
    panelFields.replaceChildren();
    if (kind === 'link') attrs = { ...editor.getAttributes('link'), label: editor.state.doc.textBetween(selection.from, selection.to) };
    if (kind === 'codeBlock' && editor.isActive('codeBlock')) attrs = editor.getAttributes('codeBlock');
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
    for (const field of definition.fields) {
      const label = document.createElement('label');
      label.textContent = field.label;
      if (kind === 'widget' && field.key === 'name') {
        const select = document.createElement('select');
        select.setAttribute('aria-label', field.label);
        const options = [...widgets];
        if (attrs.name && !options.some(widget => widget.slug === attrs.name)) options.push({ slug: attrs.name, title: attrs.name });
        const placeholder = new Option('选择组件', '');
        placeholder.disabled = true;
        select.replaceChildren(placeholder, ...options.map(widget => new Option(`${widget.title} · ${widget.slug}`, widget.slug)));
        select.value = attrs.name || '';
        const group = document.createElement('div');
        group.className = 'widget-picker-field';
        const title = document.createElement('span');
        title.textContent = field.label;
        group.appendChild(title);
        group.appendChild(select);
        panelFields.appendChild(group);
        widgetMenu = enhanceSelect(select, { searchable: true, searchPlaceholder: '搜索组件名称或标识', emptyText: '暂无匹配的组件' });
        inputs.set(field.key, select);
      } else {
        const input = document.createElement(kind === 'equation' ? 'textarea' : 'input');
        input.value = attrs[field.key] ?? '';
        if (field.placeholder) input.placeholder = field.placeholder;
        if (field.max) input.maxLength = field.max;
        label.appendChild(input);
        inputs.set(field.key, input);
        panelFields.appendChild(label);
      }
    }
    panelTitle.textContent = `${position ? '编辑' : '添加'}${definition.label}`;
    apply.textContent = position ? '应用更改' : '插入';
    panel.showModal();
    const first = widgetMenu?.trigger ?? inputs.values().next().value;
    first?.focus();
    usePanel = () => {
      const next: Attrs = Object.fromEntries([...inputs].map(([key, input]) => [key, input.value.trim()]));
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
      if (message) { panelError.textContent = message; panelError.hidden = false; return; }
      closePanel();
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
      }
    };
  }
  dialogForm.addEventListener('submit', event => { event.preventDefault(); usePanel?.(); });
  function dismissPanel() {
    closePanel();
    editor.commands.focus(undefined, { scrollIntoView: false });
  }
  panel.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click', dismissPanel));
  panel.addEventListener('cancel', event => { event.preventDefault(); dismissPanel(); });
  panel.addEventListener('click', event => { if (event.target === panel) dismissPanel(); });

  document.addEventListener('pointerdown', event => {
    if (more.open && !event.composedPath().includes(more)) more.open = false;
  });
  more.addEventListener('keydown', event => {
    if (!more.open || event.key !== 'Escape') return;
    event.preventDefault();
    more.open = false;
    more.querySelector('summary')?.focus();
  });

  const actions = {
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
  form.querySelectorAll<HTMLButtonElement>('[data-command]').forEach(control => control.addEventListener('click', () => {
    const action = control.dataset.command!;
    more.open = false;
    if (Object.hasOwn(definitions, action)) openPanel(action as Insert);
    else if (Object.hasOwn(actions, action)) {
      closePanel();
      actions[action as keyof typeof actions]();
    }
  }));

  function switchMode(next: typeof mode) {
    if (next !== mode && next === 'source') {
      sync();
      original = field.value;
      closePanel();
    } else if (next !== mode && next === 'visual' && field.value !== original) {
      editor.commands.setContent(markdownToTiptap(field.value), { emitUpdate: false });
      original = field.value;
      visualDirty = false;
    }
    mode = next;
    if (mode === 'source') blockStyleMenu.close();
    surface.hidden = controls.hidden = mode === 'source';
    field.hidden = mode === 'visual';
    modeButtons.forEach(control => control.setAttribute('aria-pressed', String(control.dataset.mode === mode)));
    editorError.hidden = true;
  }
  modeButtons.forEach(control => control.addEventListener('click', () => switchMode(control.dataset.mode === 'source' ? 'source' : 'visual')));
  const metaOpen = find<HTMLButtonElement>('[data-meta-open]');
  const metaSummary = find('[data-meta-summary]');
  const metaForm = metaDialog.querySelector<HTMLFormElement>('[data-meta-form]')!;
  const slugField = metaForm.querySelector<HTMLInputElement>('[data-meta-field=slug]')!;
  const summaryField = metaForm.querySelector<HTMLTextAreaElement>('[data-meta-field=summary]')!;
  const tagsField = metaForm.querySelector<HTMLInputElement>('[data-meta-field=tags]')!;
  const coverField = metaForm.querySelector<HTMLInputElement>('[data-meta-field=cover]')!;
  const coverPreview = metaDialog.querySelector<HTMLImageElement>('[data-cover-preview]')!;
  const metaFields = { slug: slugField, summary: summaryField, tags: tagsField, cover: coverField };
  const metadata = Object.entries(metaFields).map(([name, field]) => [field, find<HTMLInputElement>(`input[type=hidden][name=${name}]`)] as const);
  function syncMeta() {
    for (const [field, hidden] of metadata) hidden.value = field.value;
    metaSummary.textContent = [slugField.value.trim() || '未设置文章路径', tagsField.value.trim()].filter(Boolean).join(' · ');
    const cover = coverField.value.trim();
    coverPreview.hidden = !isHttps(cover) && !isLocal(cover);
    if (coverPreview.hidden) coverPreview.removeAttribute('src');
    else if (coverPreview.getAttribute('src') !== cover) coverPreview.src = cover;
  }
  function closeMeta() {
    if (metaDialog.open) metaDialog.close();
    syncMeta();
    metaOpen.focus({ preventScroll: true });
  }
  metaOpen.addEventListener('click', () => {
    metaDialog.showModal();
    (slugField.readOnly ? summaryField : slugField).focus();
  });
  metaForm.addEventListener('input', syncMeta);
  metaForm.addEventListener('submit', event => { event.preventDefault(); closeMeta(); });
  metaDialog.querySelector('[data-meta-close]')?.addEventListener('click', closeMeta);
  metaDialog.addEventListener('click', event => { if (event.target === metaDialog) closeMeta(); });
  metaDialog.addEventListener('cancel', event => { event.preventDefault(); closeMeta(); });
  syncMeta();
  find('[data-modes]').hidden = false;
  field.required = false;
  switchMode('visual');
  form.addEventListener('submit', event => {
    syncMeta();
    sync();
    if (!metaForm.checkValidity()) {
      event.preventDefault();
      if (!metaDialog.open) metaDialog.showModal();
      metaForm.reportValidity();
      return;
    }
    if (!field.value.trim() || field.value.length > field.maxLength) {
      event.preventDefault();
      editorError.textContent = field.value.trim() ? '正文超出 100,000 字符上限。' : '请输入文章正文。';
      editorError.hidden = false;
      if (mode === 'visual') editor.commands.focus();
      else field.focus();
    }
  });
  const saveButton = find<HTMLButtonElement>('button[type=submit]');
  const requestSave = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!panel.open) {
        if (metaDialog.open) closeMeta();
        form.requestSubmit(saveButton);
      }
    }
  };
  form.addEventListener('keydown', requestSave);
  metaDialog.addEventListener('keydown', requestSave);
}
