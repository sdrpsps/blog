import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { monaco } from '../lib/admin/monaco-setup';
import { createWidgetPreviewHost } from '../lib/admin/widget-preview';
import { EditorDialog, EditorSelect } from './EditorControls';

type Source = { code: string; css: string };
type File = keyof Source;
interface Props {
  values: Source & { slug: string; title: string };
  savedTitle?: string;
  saved?: boolean;
  exportName?: string | null;
  errorMessage?: string;
}

function sourceError({ code, css }: Source) {
  if (!code.trim()) return '请输入 React 组件源码。';
  if (code.length > 100000 || css.length > 50000) return '源码超出长度上限。';
  return '';
}

function previewParams(query: string, name: string): Record<string, string> {
  const entries = [...new URLSearchParams(query)].filter(([key]) => key && !['__proto__', 'constructor', 'prototype', 'export'].includes(key));
  return Object.fromEntries(entries.slice(0, name === 'default' ? 12 : 11));
}

function referenceFor(slug: string, name: string, params: Record<string, string>) {
  if (!slug) return '';
  const query = new URLSearchParams(name === 'default' ? params : { export: name, ...params }).toString();
  return `[!widget](${slug}${query ? `?${query}` : ''})`;
}

type CodeEditorProps = {
  initial: Source;
  read: RefObject<() => Source>;
  onPreview: (source: Source) => void;
  save: () => void;
};

function CodeEditor({ initial, read, onPreview, save }: CodeEditorProps) {
  const mount = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState('');
  const [file, setFile] = useState<File>('code');
  const activate = useRef<(next: File) => void>(null);

  useLayoutEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const theme = () => dark.matches ? 'sunlit-dark' : 'sunlit-light';
    const updateTheme = () => monaco.editor.setTheme(theme());
    const models = {
      code: monaco.editor.createModel(initial.code, 'typescript', monaco.Uri.parse('file:///Widget.tsx')),
      css: monaco.editor.createModel(initial.css, 'css', monaco.Uri.parse('file:///styles.css')),
    };
    const editor = monaco.editor.create(mount.current!, {
      model: models.code, theme: theme(), automaticLayout: true, minimap: { enabled: false },
      fontFamily: '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace', fontSize: 14, tabSize: 2,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
      scrollBeyondLastLine: false, wordWrap: 'on', ariaLabel: '组件源码', padding: { top: 10, bottom: 10 },
    });
    const states: Partial<Record<File, monaco.editor.ICodeEditorViewState | null>> = {};
    let active: File = 'code';
    let timer = 0;
    function status() {
      const cursor = editor.getPosition();
      setPosition(cursor ? `第 ${cursor.lineNumber} 行，第 ${cursor.column} 列 · ${active === 'code' ? 'TSX' : 'CSS'}` : '');
    }
    activate.current = next => {
      if (active !== next) {
        states[active] = editor.saveViewState();
        active = next;
        editor.setModel(models[next]);
        const state = states[next];
        if (state) editor.restoreViewState(state);
        setFile(next);
        status();
      }
      editor.focus();
    };
    read.current = () => {
      clearTimeout(timer);
      return { code: models.code.getValue(), css: models.css.getValue() };
    };
    editor.onDidChangeCursorPosition(status);
    editor.onDidChangeModelContent(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => onPreview(read.current()), 250);
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, save);
    dark.addEventListener('change', updateTheme);
    status();
    return () => {
      clearTimeout(timer);
      dark.removeEventListener('change', updateTheme);
      editor.dispose();
      models.code.dispose();
      models.css.dispose();
    };
  }, [initial, onPreview, read, save]);

  return <section className="workbench-editor-pane editor-panel" id="widget-code" aria-label="组件代码">
    <div className="editor-bar">
      <div className="ui-segmented" role="group" aria-label="源码文件">
        <button type="button" className="btn-secondary" aria-pressed={file === 'code'} onClick={() => activate.current?.('code')}>Widget.tsx</button>
        <button type="button" className="btn-secondary" aria-pressed={file === 'css'} onClick={() => activate.current?.('css')}>styles.css</button>
      </div>
    </div>
    <div className="workbench-monaco" ref={mount} />
    <p className="workbench-position editor-bar">{position}</p>
  </section>;
}

function PropsDialog({ query, apply, close }: { query: string; apply: (value: string) => void; close: () => void }) {
  const [draft, setDraft] = useState(query);
  return <EditorDialog title="测试组件参数" onDismiss={close} onSubmit={event => { event.preventDefault(); apply(draft.trim()); }}
    actions={<>
      {(draft.trim() || query) && <button type="button" className="btn-secondary btn-sm" onClick={() => apply('')}>清空</button>}
      <button type="submit" className="btn-primary btn-sm">应用并运行</button>
    </>}>
    <div className="editor-dialog-fields">
      <label>参数（Props）<input value={draft} onChange={event => setDraft(event.target.value)} placeholder="text=ABCD&amp;step=2" maxLength={1000} /></label>
    </div>
  </EditorDialog>;
}

export default function WidgetWorkbench({ values, savedTitle, saved, exportName, errorMessage }: Props) {
  const editing = savedTitle !== undefined;
  const form = useRef<HTMLFormElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const code = useRef<HTMLInputElement>(null);
  const css = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const reference = useRef<HTMLElement>(null);
  const split = useRef<HTMLDivElement>(null);
  const manualSlug = useRef(Boolean(values.slug));
  const read = useRef<() => Source>(() => values);
  const [source, setSource] = useState<Source>(values);
  const [slug, setSlug] = useState(values.slug);
  const [pane, setPane] = useState<'code' | 'preview'>('code');
  const [width, setWidth] = useState(52);
  const [dialog, setDialog] = useState<'props' | 'delete'>();
  const [query, setQuery] = useState('');
  const [name, setName] = useState(exportName || 'default');
  const [names, setNames] = useState([name]);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const snippet = referenceFor(slug, name, previewParams(query, name));
  const save = useCallback(() => form.current!.requestSubmit(submit.current), []);

  useEffect(() => {
    const problem = sourceError(source);
    setError(problem);
    if (problem) return;
    const element = frame.current!;
    function updateExports(exports: string[]) {
      const options = [...new Set(exports)];
      if (!options.length) return false;
      setNames(options);
      if (options.includes(name)) return false;
      setName(options.includes('default') ? 'default' : options[0]);
      return true;
    }
    const host = createWidgetPreviewHost(element, {
      stage: true,
      onLoaded: updateExports,
      onError(message, names) { if (!names || !updateExports(names)) setError(message); },
      onResize(height) { element.style.minHeight = `${Math.min(760, Math.max(240, height))}px`; },
    });
    void host.render({
      code: source.code, css: source.css, props: previewParams(query, name),
      exportName: name === 'default' ? undefined : name, separateParts: name === 'default',
    });
    return () => host.destroy();
  }, [source, name, query]);

  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(''), 1500);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopyStatus('已复制引用');
    } catch {
      setPane('preview');
      setCopyStatus('未能自动复制，请复制选中的文字。');
      requestAnimationFrame(() => getSelection()?.selectAllChildren(reference.current!));
    }
  }
  function resize(value: number) {
    setWidth(Math.round(Math.max(30, Math.min(70, value))));
  }
  const closeDialog = () => setDialog(undefined);

  return <>
    <form method="post" className="draft-form workbench-form" ref={form} onSubmit={event => {
      const latest = read.current();
      if (sourceError(latest)) {
        event.preventDefault();
        setPane('preview');
        setSource(latest);
        return;
      }
      code.current!.value = latest.code;
      css.current!.value = latest.css;
    }} onKeyDown={event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && !event.defaultPrevented) {
        event.preventDefault();
        save();
      }
    }}>
      <input ref={code} type="hidden" name="code" />
      <input ref={css} type="hidden" name="css" />
      <header className="workbench-heading">
        <div>
          <a href="/admin/widgets" className="text-link"><span aria-hidden="true">←</span> 返回交互组件</a>
          <h1>{editing ? '编辑组件' : '新建组件'}</h1>
        </div>
        <div className="editor-actions">
          {saved && <span className="status-badge status-published" role="status">已保存</span>}
          {editing && <>
            <button type="button" className="btn-danger btn-sm" aria-haspopup="dialog" onClick={() => setDialog('delete')}>删除组件</button>
            <button type="button" className="btn-secondary btn-sm" onClick={copy}>{copyStatus === '已复制引用' ? '已复制' : '复制引用'}</button>
          </>}
          <button className="btn-primary btn-sm" ref={submit} type="submit" name="intent" value="save">{editing ? '保存组件' : '创建组件'}</button>
        </div>
      </header>
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
      <div className="form-pair workbench-fields">
        <label>名称<input name="title" defaultValue={values.title} required maxLength={120} onChange={event => {
          if (editing || manualSlug.current) return;
          const next = event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 49).replace(/-+$/, '');
          setSlug(next === 'new' ? '' : next);
        }} /></label>
        <label>组件标识<input name="slug" value={slug} required readOnly={editing} maxLength={49} pattern="[a-z0-9][a-z0-9\x2d]{0,48}"
          placeholder={editing ? undefined : 'example-widget'} onChange={event => { manualSlug.current = true; setSlug(event.target.value); }} /></label>
      </div>
      <div className="ui-segmented workbench-mobile" role="group" aria-label="工作台视图">
        <button type="button" aria-pressed={pane === 'code'} onClick={() => setPane('code')}>编辑代码</button>
        <button type="button" aria-pressed={pane === 'preview'} onClick={() => setPane('preview')}>查看预览</button>
      </div>
      <div ref={split} className="workbench-split" data-active-pane={pane} style={{ '--code-width': `${width}%` } as CSSProperties}>
        <CodeEditor initial={values} read={read} onPreview={setSource} save={save} />
        <div className="workbench-divider" role="separator" tabIndex={0} aria-label="调整代码区域宽度" aria-controls="widget-code" aria-orientation="vertical"
          aria-valuemin={30} aria-valuemax={70} aria-valuenow={width}
          onPointerDown={event => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerMove={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const bounds = split.current!.getBoundingClientRect();
            resize((event.clientX - bounds.left) / bounds.width * 100);
          }}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            resize(width + (event.key === 'ArrowLeft' ? -3 : 3));
          }} />
        <section className="workbench-preview-pane editor-panel" aria-label="实时预览" data-preview>
          <div className="editor-bar editor-actions preview-toolbar">
            <h2>实时预览</h2>
            <EditorSelect aria-label="组件导出" value={name} onChange={event => { setName(event.target.value); setSource(read.current()); }}>
              {names.map(option => <option key={option} value={option}>{option === 'default' ? '默认导出' : option}</option>)}
            </EditorSelect>
            <button type="button" className="btn-secondary btn-sm" aria-haspopup="dialog" data-props-open data-active={Boolean(query)} onClick={() => setDialog('props')}>测试参数</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setSource(read.current())}>重新运行</button>
          </div>
          {error && <p className="form-error workbench-error" role="status">{error}</p>}
          <iframe ref={frame} title="组件实时预览" sandbox="allow-scripts" referrerPolicy="no-referrer" />
          {snippet && <div className="editor-bar workbench-reference">
            <code ref={reference}>{snippet}</code>
            <span className="text-[0.875rem] text-label-3" role="status">{copyStatus}</span>
          </div>}
        </section>
      </div>
    </form>
    {dialog === 'props' && <PropsDialog query={query} apply={value => { setQuery(value); setSource(read.current()); closeDialog(); }} close={closeDialog} />}
    {dialog === 'delete' && <EditorDialog title="删除组件" describedBy="delete-widget-copy" method="post" onDismiss={closeDialog}
      actions={<>
        <button type="button" className="btn-secondary btn-sm" data-initial-focus onClick={closeDialog}>取消</button>
        <button type="submit" className="btn-danger btn-sm" name="intent" value="delete">确认删除</button>
      </>}>
      <p className="editor-dialog-copy" id="delete-widget-copy">删除「{savedTitle}」后，已引用此组件的文章将不再显示它。</p>
    </EditorDialog>}
  </>;
}
