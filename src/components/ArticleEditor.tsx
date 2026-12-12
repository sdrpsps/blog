import { Fragment, useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { EditorState } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { componentTransaction } from '../lib/admin/component-transaction';
import type { Editor } from '@tiptap/core';
import { applyInsert, createArticleEditor, definitions, editorActions, isHttps, isLocal, prepareInsert, type ComponentAction, type Insert } from '../lib/admin/article-editor';
import { markdownToTiptap, tiptapToMarkdown } from '../lib/editor-markdown';
import '../styles/prose.css';
import { EditorDialog, EditorSelect } from './EditorControls';
import { ArticleComponents } from '../lib/admin/article-components';
import { markdownLimit, type Reference } from '../lib/component-markdown';
import { ComponentIcon } from './ComponentToolbar';
import { MarkdownPreviews } from './MarkdownPreviews';
import { CoverPreview } from './CoverPreview';
import { ComponentWorkspace } from './ComponentWorkspace';

interface Props {
  errorMessage?: string;
  values: { slug: string; title: string; summary: string; markdown: string; tags: string; cover: string };
  draftPath?: string;
  publicPath?: string;
  version?: string;
}
const icons = {
  bold: 'M6 4h7a4 4 0 0 1 0 8H6zm0 8h8a4 4 0 0 1 0 8H6z',
  italic: 'M10 4h9M5 20h9M15 4 9 20', strike: 'M4 12h16M7 17c1 2 3 3 6 3 3 0 5-1 5-4 0-2-2-3-5-4S7 10 7 7c0-2 2-4 5-4 2 0 4 1 5 3',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18', link: 'm10 13 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 1 1-1a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0',
  quote: 'M4 12h6v6H4v-6c0-4 1-6 4-7m6 7h6v6h-6v-6c0-4 1-6 4-7', bulletList: 'M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1',
  orderedList: 'M10 7h10m-10 10h10M4 4h1v6m-2 0h4m-4 5c0-2 4-2 4 0 0 1-4 3-4 5h4', taskList: 'm3 6 2 2 3-4m-5 12 2 2 3-4m3-7h10m-10 10h10',
  undo: 'm8 5-5 5 5 5m-5-5h11a5 5 0 0 1 0 10', redo: 'm16 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10',
  meta: 'M4 7h16M4 12h16M4 17h10',
  image: 'M4 4h16v16H4zM4 16l5-5 5 5 2-2 4 4M15 8h.1',
  codeBlock: 'M4 4h16v16H4zM4 8h16m-9 3-3 3 3 3m3-6 3 3-3 3',
  table: 'M4 5h16v14H4zM4 10h16M4 14h16M10 10v9m5-9v9',
  divider: 'M4 12h16M7 6h10M7 18h10',
  video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  formula: 'M16 4h-3c-2 0-3 2-3 4l-1 8c0 2-1 4-3 4H4m3-9h9m0 4 4 5m0-5-4 5',
  equation: 'M4 5h16v14H4zM8 10h8m-8 4h8',
  plus: 'M12 5v14M5 12h14', down: 'm6 9 6 6 6-6',
};
const formatGroups = [
  [['bold', '加粗'], ['italic', '斜体'], ['strike', '删除线'], ['code', '行内代码'], ['link', '添加链接']],
  [['quote', '引用'], ['bulletList', '无序列表'], ['orderedList', '有序列表'], ['taskList', '任务列表']],
] as const;
const inserts = [
  [['codeBlock', '代码块'], ['table', '表格'], ['divider', '分隔线']],
  [['video', '视频'], ['formula', '行内公式'], ['equation', '公式块']],
] as const;
const tableActions = [['addRowAfter', '添加行'], ['addColumnAfter', '添加列'], ['deleteRow', '删除行'], ['deleteColumn', '删除列'], ['deleteTable', '删除表格']] as const;
const levels = [1, 2, 3] as const;
type Panel = ReturnType<typeof prepareInsert> & { action?: ComponentAction };

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}

function Toolbar({ editor, onInsert }: { editor: Editor; onInsert: (panel: Panel) => void }) {
  const more = useRef<HTMLDetailsElement>(null);
  const [, refresh] = useReducer(count => count + 1, 0);
  useEffect(() => {
    const menu = more.current!;
    const dismiss = (event: PointerEvent) => {
      if (menu.open && !event.composedPath().includes(menu)) menu.open = false;
    };
    document.addEventListener('pointerdown', dismiss);
    editor.on('transaction', refresh);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      editor.off('transaction', refresh);
    };
  }, [editor]);

  const actions = editorActions(editor);
  const level = levels.find(level => editor.isActive('heading', { level }));
  function command(action: Insert | keyof typeof actions) {
    return {
      'data-command': action,
      onClick() {
        more.current!.open = false;
        if (action in actions) actions[action as keyof typeof actions]();
        else onInsert(prepareInsert(editor, action as Insert));
      },
    };
  }

  return <div className="article-edit-controls">
    <div className="editor-toolbar" role="group" aria-label="正文格式">
      <EditorSelect variant="toolbar" aria-label="段落层级" value={level ? `h${level}` : 'paragraph'} onChange={event => {
        const next = levels.find(level => event.target.value === `h${level}`);
        const chain = editor.chain().focus();
        if (next) chain.setHeading({ level: next }).run();
        else chain.setParagraph().run();
      }}>
        <option value="paragraph">正文</option>
        <option value="h1">一级标题</option>
        <option value="h2">二级标题</option>
        <option value="h3">三级标题</option>
      </EditorSelect>
      {formatGroups.map(group => <Fragment key={group[0][0]}>
        <span className="tool-sep" aria-hidden="true" />
        <div className="tool-group">
          {group.map(([action, label]) => <button key={action} type="button" className="tool-btn" {...command(action)}
            aria-label={label} title={label} aria-pressed={editor.isActive(action === 'quote' ? 'blockquote' : action)}><Icon name={action} /></button>)}
        </div>
      </Fragment>)}
      <span className="tool-sep" aria-hidden="true" />
      <div className="tool-group">
        <button type="button" className="tool-btn" {...command('image')}><Icon name="image" /> 插入图片</button>
        <button type="button" className="tool-btn" {...command('component')} aria-haspopup="dialog"><ComponentIcon /> 插入 React 组件</button>
        <details ref={more} className="editor-more" onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}>
          <summary className="tool-btn"><Icon name="plus" /> 插入内容 <Icon name="down" /></summary>
          <div className="editor-more-menu">
            {inserts.map((group, index) => <Fragment key={group[0][0]}>
              {index > 0 && <span className="editor-menu-sep" aria-hidden="true" />}
              {group.map(([action, label]) => <button key={action} type="button" className="tool-btn" {...command(action)}><Icon name={action} /> {label}</button>)}
            </Fragment>)}
          </div>
        </details>
      </div>
      <div className="tool-group tool-end">
        <button type="button" className="tool-btn" {...command('undo')} disabled={!editor.can().undo()} aria-label="撤销" title="撤销"><Icon name="undo" /></button>
        <button type="button" className="tool-btn" {...command('redo')} disabled={!editor.can().redo()} aria-label="重做" title="重做"><Icon name="redo" /></button>
      </div>
    </div>
    {editor.isActive('table') && <div className="editor-actions editor-table-tools" role="group" aria-label="编辑表格">
      {tableActions.map(([action, label]) => <button key={action} type="button" className={action === 'deleteTable' ? 'tool-btn tool-danger' : 'tool-btn'} {...command(action)}>{label}</button>)}
    </div>}
  </div>;
}

function InsertDialog({ editor, panel, close }: { editor: Editor; panel: Panel; close: () => void }) {
  const [error, setError] = useState('');
  const { kind, attrs, position } = panel;
  const definition = definitions[kind];
  function dismiss() {
    close();
    editor.commands.focus(undefined, { scrollIntoView: false });
  }
  const title = `${position ? '编辑' : '添加'}${definition.label}`;
  return <EditorDialog title={title} onDismiss={dismiss}
    onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const next = Object.fromEntries(definition.fields.map(({ key }) => [key, String(data.get(key) ?? '').trim()]));
      const message = applyInsert(editor, panel, next);
      if (message) setError(message);
      else close();
    }}
    actions={<>
      <button type="button" className="btn-secondary btn-sm" onClick={dismiss}>取消</button>
      <button type="submit" className="btn-primary btn-sm">{position ? '应用更改' : '插入'}</button>
    </>}>
    <div className="editor-dialog-fields">
      {definition.fields.map(({ key, label, max, placeholder }) => {
        const field = { name: key, defaultValue: attrs[key] ?? '', maxLength: max, placeholder };
        return <label key={key}>{label}{kind === 'equation' ? <textarea {...field} /> : <input {...field} />}</label>;
      })}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </EditorDialog>;
}

export default function ArticleEditor({ values, draftPath, publicPath, version, errorMessage }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const metaForm = useRef<HTMLFormElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const source = useRef<HTMLTextAreaElement>(null);
  const original = useRef(values.markdown);
  const dirty = useRef(false);
  const initialized = useRef(false);
  const [library] = useState(() => new ArticleComponents());
  const [updatingPreview, setUpdatingPreview] = useState(false);
  const [preview, setPreview] = useState(values.markdown);
  const timer = useRef(0);
  const [editor, setEditor] = useState<Editor>();
  const [visual, setVisual] = useState(true);
  const [panel, setPanel] = useState<Panel>();
  const [metaOpen, setMetaOpen] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState({ slug: values.slug, summary: values.summary, tags: values.tags, cover: values.cover });
  const cover = meta.cover.trim();

  useLayoutEffect(() => {
    const body = library.load(original.current);
    initialized.current = body !== undefined;
    if (!initialized.current) setVisual(false);
    const instance = createArticleEditor(surface.current!, body ?? '',
      (kind, attrs, position, action) => setPanel({ ...prepareInsert(instance, kind, attrs, position), action }),
      () => { dirty.current = true; setError(''); }, library);
    setEditor(instance);
    return () => { clearTimeout(timer.current); instance.destroy(); };
  }, []);

  function syncMarkdown() {
    if (visual && editor && (dirty.current || library.dirty)) {
      const body = dirty.current ? tiptapToMarkdown(editor.getJSON() as Parameters<typeof tiptapToMarkdown>[0]) : undefined;
      original.current = library.appendTo(body);
      source.current!.value = original.current;
      dirty.current = false;
    }
  }
  function switchMode(next: boolean) {
    if (next === visual || !editor) return;
    clearTimeout(timer.current);
    setUpdatingPreview(false);
    if (!next) {
      syncMarkdown();
      setPanel(undefined);
      setPreview(original.current);
    } else if (source.current!.value !== original.current || !initialized.current) {
      const body = library.load(source.current!.value);
      if (body === undefined) {
        setError('请先在 Markdown 源码中修正文末的组件定义、位置或重复标识。草稿仍可保存。');
        return;
      }
      original.current = source.current!.value;
      initialized.current = true;
      // A raw Markdown rewrite replaces body and fences together. Discard stale steps.
      editor.view.updateState(EditorState.create({
        doc: editor.schema.nodeFromJSON(markdownToTiptap(body)), plugins: editor.state.plugins,
      }));
      editor.view.dispatch(editor.state.tr);
      library.listeners.forEach(group => group.forEach(run => run()));
      dirty.current = false;
    }
    setVisual(next);
    setError('');
  }
  function requestSave(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      form.current!.requestSubmit();
    }
  }
  function field(name: keyof typeof meta) {
    return {
      value: meta[name],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setMeta({ ...meta, [name]: event.target.value }),
    };
  }

  return <>
    <form ref={form} method="post" className="draft-form article-editor-form" onKeyDown={requestSave} onSubmit={event => {
      syncMarkdown();
      if (!metaForm.current!.checkValidity()) {
        event.preventDefault();
        setMetaOpen(true);
        requestAnimationFrame(() => metaForm.current?.reportValidity());
        return;
      }
      setMetaOpen(false);
      const markdown = source.current!;
      if (!markdown.value.trim() || markdown.value.length > markdown.maxLength) {
        event.preventDefault();
        setError(markdown.value.trim() ? '正文超出 300,000 字符上限。' : '请输入文章正文。');
        if (visual) editor?.commands.focus();
        else markdown.focus();
      }
    }}>
      {version && <input type="hidden" name="version" value={version} />}
      {Object.entries(meta).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <header className="workbench-heading">
        <div>
          <a href="/admin" className="text-link"><span aria-hidden="true">←</span> 返回写作后台</a>
          <h1>{draftPath ? '编辑文章' : '新建文章'}</h1>
        </div>
        <div className="editor-actions">
          {publicPath && <a className="text-link" href={publicPath}>查看线上版本 <span aria-hidden="true">↗</span></a>}
          {draftPath && <a className="btn-secondary btn-sm" href={draftPath + '/preview'}>预览已保存草稿</a>}
          <button className="btn-primary btn-sm" type="submit" data-pending-label="保存中…">保存草稿并预览</button>
        </div>
      </header>
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
      <div data-editor-content className="min-w-0 rounded-ui-lg border border-separator bg-cell motion-safe:transition-[background-color,color] motion-safe:duration-[0.32s] motion-safe:ease-[var(--ease-structure)]">
        <div className="article-editor-top">
          <input className="article-editor-title" name="title" defaultValue={values.title} required maxLength={200} aria-label="文章标题" placeholder="输入文章标题…" />
          <div className="article-meta-bar">
            <button type="button" className="btn-secondary btn-sm" aria-haspopup="dialog" data-meta-open onClick={() => setMetaOpen(true)}><Icon name="meta" /> 编辑文章信息</button>
            <span className="article-meta-summary text-[0.875rem] text-label-3">{[meta.slug.trim() || '未设置文章路径', meta.tags.trim()].filter(Boolean).join(' · ')}</span>
            <div className="ui-segmented ms-auto" role="group" aria-label="正文编辑模式">
              <button type="button" aria-pressed={visual} onClick={() => switchMode(true)}>可视化编辑</button>
              <button type="button" aria-pressed={!visual} onClick={() => switchMode(false)}>Markdown 源码</button>
            </div>
          </div>
        </div>
        {editor && visual && <Toolbar editor={editor} onInsert={setPanel} />}
        <div className="article-editor-body">
          <div className="editor-surface" ref={surface} hidden={!visual} />
          <textarea ref={source} name="markdown" hidden={visual} defaultValue={values.markdown} className="markdown-editor" aria-label="Markdown 正文" rows={16} maxLength={markdownLimit} spellCheck={false} placeholder="开始写正文…" onChange={() => {
            setError('');
            clearTimeout(timer.current);
            setUpdatingPreview(source.current!.value.includes('react-component'));
            timer.current = window.setTimeout(() => {
              setPreview(source.current!.value);
              setUpdatingPreview(false);
            }, 250);
          }} />
          {!visual && updatingPreview && <div className="load-status is-loading markdown-progress" role="status">正在更新组件预览…</div>}
          {!visual && <MarkdownPreviews markdown={preview} />}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      </div>
    </form>
    <EditorDialog ref={metaForm} open={metaOpen} title="文章信息" noValidate onDismiss={() => setMetaOpen(false)}
      onKeyDown={requestSave} onSubmit={event => { event.preventDefault(); setMetaOpen(false); }}
      actions={<button type="submit" className="btn-primary btn-sm">返回正文</button>}>
      <div className="editor-dialog-fields">
        <label>文章路径<input {...field('slug')} required readOnly={Boolean(draftPath)} maxLength={180} pattern="[a-z0-9]+(\x2d[a-z0-9]+)*(/[a-z0-9]+(\x2d[a-z0-9]+)*)*" placeholder={draftPath ? undefined : 'example-post'} /></label>
        <label>摘要<textarea {...field('summary')} rows={2} maxLength={500} /></label>
        <div className="form-pair">
          <label>标签<input {...field('tags')} placeholder="随笔, 旅行" /></label>
          <label>封面地址<input {...field('cover')} maxLength={2048} placeholder="https://… 或 /…" /></label>
        </div>
        {(isHttps(cover) || isLocal(cover)) && <CoverPreview key={cover} src={cover} />}
      </div>
    </EditorDialog>
    {editor && panel && (panel.kind === 'component' ? <ComponentWorkspace
      library={library} doc={editor.state.doc} initial={panel.position ? panel.attrs as Reference : undefined}
      action={panel.action} cancel={() => {
        setPanel(undefined);
        if (!panel.position) editor.commands.focus(undefined, { scrollIntoView: false });
      }}
      apply={(ref, source) => {
        const pos = panel.position?.();
        if (panel.position && pos === undefined) return;
        const tr = componentTransaction(editor.state, library, ref, source, pos);
        setPanel(undefined);
        if (tr.steps.length) {
          editor.view.dispatch(tr);
          editor.view.dispatch(closeHistory(editor.state.tr));
        }
        if (!panel.position) editor.commands.focus();
        else requestAnimationFrame(() => {
          const card = editor.view.nodeDOM(pos!);
          if (card instanceof HTMLElement) card.querySelector<HTMLElement>('.btn-secondary')?.focus({ preventScroll: true });
        });
      }} /> : <InsertDialog editor={editor} panel={panel} close={() => setPanel(undefined)} />)}
  </>;
}
