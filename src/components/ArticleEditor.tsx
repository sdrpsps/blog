import { Fragment, useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowLeft, ArrowUpRight, Bold, ChevronDown, CodeXml, CornerDownLeft, Ellipsis, Image, Italic, Link,
  LinkOff, List, ListChecks, ListIndentDecrease, ListIndentIncrease, ListOrdered, Quote, Redo2, RemoveFormatting,
  SeparatorHorizontal, Sigma, SquareCode, SquareEqual, SquarePlay, Strikethrough, Table2, TextAlignStart, Undo2,
  type LucideIcon,
} from 'lucide-react';
import { EditorState } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { componentTransaction } from '../lib/admin/component-transaction';
import { installEditorTooltips } from '../lib/admin/editor-tooltips';
import { isSaveShortcut } from '../lib/admin/shortcuts';
import type { Editor } from '@tiptap/core';
import { activeListItem, applyInsert, createArticleEditor, definitions, editorActions, isHttps, isLocal, prepareInsert, type ComponentAction, type Insert } from '../lib/admin/article-editor';
import { markdownToTiptap, tiptapToMarkdown } from '../lib/editor-markdown';
import '../styles/prose.css';
import { EditorDialog, EditorSelect } from './EditorControls';
import { ArticleComponents } from '../lib/admin/article-components';
import { markdownLimit, type Reference } from '../lib/component-markdown';
import { ReactMark } from './ReactMark';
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
type Command = Insert | keyof ReturnType<typeof editorActions>;
const shortcuts: Partial<Record<Command, string>> = {
  bold: 'Mod+B', italic: 'Mod+I', strike: 'Shift+Mod+S', code: 'Mod+E', quote: 'Shift+Mod+B',
  orderedList: 'Shift+Mod+7', bulletList: 'Shift+Mod+8', taskList: 'Shift+Mod+9',
  indent: 'Tab', outdent: 'Shift+Tab', hardBreak: 'Shift+Enter', undo: 'Mod+Z', redo: 'Shift+Mod+Z',
};
const tooltips: Partial<Record<Command, string>> = {
  image: '通过图片地址插入图片', component: '新建或复用 React 组件', table: '插入 3 行 3 列的表格',
  clearFormat: '清除选中文字的格式，保留链接', unlink: '移除链接，保留文字',
  addRowBefore: '在当前行上方插入一行', addRowAfter: '在当前行下方插入一行',
  addColumnBefore: '在当前列左侧插入一列', addColumnAfter: '在当前列右侧插入一列',
  deleteRow: '删除选中的行', deleteColumn: '删除选中的列', deleteTable: '删除整张表格',
};
type Tool = readonly [Command, string, LucideIcon];
const textTools = [
  ['bold', '加粗', Bold], ['italic', '斜体', Italic], ['strike', '删除线', Strikethrough],
  ['code', '行内代码', CodeXml], ['link', '添加链接', Link],
] as const;
const blockTools = [
  ['quote', '引用', Quote], ['bulletList', '无序列表', List], ['orderedList', '有序列表', ListOrdered], ['taskList', '任务列表', ListChecks],
] as const;
const formatTools = [['unlink', '取消链接', LinkOff], ['clearFormat', '清除文字格式', RemoveFormatting]] as const;
const listTools = [['outdent', '减少列表缩进', ListIndentDecrease], ['indent', '增加列表缩进', ListIndentIncrease]] as const;
const quickInserts = [['codeBlock', '插入代码块', SquareCode], ['table', '插入表格', Table2]] as const;
const insertTools = [
  ['video', '插入视频', SquarePlay], ['formula', '插入行内公式', Sigma], ['equation', '插入公式块', SquareEqual],
  ['divider', '插入分隔线', SeparatorHorizontal], ['hardBreak', '段内换行', CornerDownLeft],
] as const;
const tableActions = [
  ['addRowBefore', '上方插入行'], ['addRowAfter', '下方插入行'], ['addColumnBefore', '左侧插入列'], ['addColumnAfter', '右侧插入列'],
  ['deleteRow', '删除行'], ['deleteColumn', '删除列'], ['deleteTable', '删除表格'],
] as const;
const levels = [1, 2, 3, 4, 5, 6] as const;
type Panel = ReturnType<typeof prepareInsert> & { action?: ComponentAction };

function Toolbar({ editor, onInsert }: { editor: Editor; onInsert: (panel: Panel) => void }) {
  const more = useRef<HTMLDetailsElement>(null);
  const [wide, setWide] = useState(() => matchMedia('(min-width: 1100px)').matches);
  const [, refresh] = useReducer(count => count + 1, 0);
  useEffect(() => {
    const layout = matchMedia('(min-width: 1100px)');
    const resize = () => setWide(layout.matches);
    layout.addEventListener('change', resize);
    const menu = more.current!;
    const dismiss = (event: PointerEvent) => {
      if (menu.open && !event.composedPath().includes(menu)) menu.open = false;
    };
    document.addEventListener('pointerdown', dismiss);
    editor.on('transaction', refresh);
    return () => {
      layout.removeEventListener('change', resize);
      document.removeEventListener('pointerdown', dismiss);
      editor.off('transaction', refresh);
    };
  }, [editor]);

  const actions = editorActions(editor);
  const level = levels.find(level => editor.isActive('heading', { level }));
  const item = activeListItem(editor);
  const inTable = editor.isActive('table');
  const unavailable: Partial<Record<Command, string | false>> = {
    unlink: !editor.isActive('link') && '选中链接后可取消链接', clearFormat: editor.state.selection.empty && '选中文字后可清除格式',
    outdent: (!item || !editor.can().liftListItem(item)) && '在列表项中可减少缩进',
    indent: (!item || !editor.can().sinkListItem(item)) && '从第二个列表项起可增加缩进',
    addRowBefore: editor.isActive('tableHeader') && '表头上方不能插入行', table: inTable && '表格内不能嵌套表格',
    codeBlock: inTable && '表格内不能插入代码块', hardBreak: inTable && '表格内不能插入段内换行',
    undo: !editor.can().undo() && '暂无可撤销的操作', redo: !editor.can().redo() && '暂无可重做的操作',
  };
  function command(action: Command) {
    return {
      'data-command': action,
      'data-tooltip': unavailable[action] || tooltips[action],
      'data-shortcut': shortcuts[action],
      disabled: Boolean(unavailable[action]),
      onClick() {
        more.current!.open = false;
        if (action in actions) actions[action as keyof typeof actions]();
        else onInsert(prepareInsert(editor, action as Insert));
      },
    };
  }

  function tool([action, label, Icon]: Tool, menu = false) {
    return <button key={action} type="button" className="tool-btn" {...command(action)}
      aria-label={label} aria-haspopup={action in definitions ? 'dialog' : undefined}>
      <Icon />{menu && label}
    </button>;
  }
  function toggle([action, label, Icon]: Tool) {
    return <button key={action} type="button" className="tool-btn" {...command(action)} aria-label={label}
      aria-pressed={editor.isActive(action === 'quote' ? 'blockquote' : action)}><Icon /></button>;
  }
  const menuGroups = wide ? [insertTools] : [quickInserts, insertTools, formatTools, listTools];

  return <div className="article-edit-controls">
    <div className="editor-toolbar" role="group" aria-label="正文格式">
      <EditorSelect variant="toolbar" aria-label="段落层级" value={level ? `h${level}` : 'paragraph'} onChange={event => {
        const next = levels.find(level => event.target.value === `h${level}`);
        const chain = editor.chain().focus();
        if (next) chain.setHeading({ level: next }).run();
        else chain.setParagraph().run();
      }}>
        <option value="paragraph">正文</option>
        {levels.map(n => <option key={n} value={`h${n}`} data-short-label={`H${n}`}>{'一二三四五六'[n - 1]}级标题</option>)}
      </EditorSelect>
      <div className="tool-group tool-text">
        {textTools.map(toggle)}
        {wide && formatTools.map(entry => tool(entry))}
      </div>
      <div className="tool-group tool-block">
        {blockTools.map(toggle)}
        {wide && listTools.map(entry => tool(entry))}
      </div>
      {wide && <div className="tool-group">{quickInserts.map(entry => tool(entry))}</div>}
      <div className="tool-group tool-insert">
        <button type="button" className="tool-btn" {...command('image')} aria-haspopup="dialog"><Image />插入图片</button>
        <button type="button" className="tool-btn" {...command('component')} aria-haspopup="dialog"><ReactMark />插入组件</button>
        <details ref={more} className="editor-more" onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}>
          <summary className="tool-btn" data-tooltip="查看其他编辑和插入操作"><Ellipsis />更多操作<ChevronDown /></summary>
          <div className="editor-more-menu">
            {menuGroups.map((group, index) => <Fragment key={group[0][0]}>
              {index > 0 && <span className="editor-menu-sep" aria-hidden="true" />}
              {group.map(entry => tool(entry, true))}
            </Fragment>)}
          </div>
        </details>
      </div>
      <div className="tool-group tool-end">
        <button type="button" className="tool-btn" {...command('undo')} aria-label="撤销"><Undo2 /></button>
        <button type="button" className="tool-btn" {...command('redo')} aria-label="重做"><Redo2 /></button>
      </div>
    </div>
    {inTable && <div className="editor-actions editor-table-tools" role="group" aria-label="编辑表格">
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

  useEffect(installEditorTooltips, []);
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
    if (isSaveShortcut(event.nativeEvent)) {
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
          <a href="/admin" className="text-link"><ArrowLeft size="1em" /> 返回写作后台</a>
          <h1>{draftPath ? '编辑文章' : '新建文章'}</h1>
        </div>
        <div className="editor-actions">
          {publicPath && <a className="text-link" href={publicPath}>查看线上版本 <ArrowUpRight size="1em" /></a>}
          {draftPath && <a className="btn-secondary btn-sm" href={draftPath + '/preview'}>预览已保存草稿</a>}
          <button className="btn-primary btn-sm" type="submit" data-pending-label="保存中…">保存草稿并预览</button>
        </div>
      </header>
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
      <div data-editor-content className="min-w-0 rounded-ui-lg border border-separator bg-cell motion-safe:transition-[background-color,color] motion-safe:duration-[0.32s] motion-safe:ease-[var(--ease-structure)]">
        <div className="article-editor-top">
          <input className="article-editor-title" name="title" defaultValue={values.title} required maxLength={200} aria-label="文章标题" placeholder="输入文章标题…" />
          <div className="article-meta-bar">
            <button type="button" className="btn-secondary btn-sm" aria-haspopup="dialog" data-meta-open onClick={() => setMetaOpen(true)}><TextAlignStart /> 编辑文章信息</button>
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
