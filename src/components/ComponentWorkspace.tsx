import { Component, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Check, GitFork, Plus, RotateCw, X } from 'lucide-react';
import type { Node } from '@tiptap/pm/model';
import { componentChoices, componentExports, previewSource, type ArticleComponents } from '../lib/admin/article-components';
import type { ComponentAction } from '../lib/admin/article-editor';
import { availableName, draftReference, missingExports, readSettings, starter } from '../lib/admin/component-draft';
import { isSaveShortcut } from '../lib/admin/shortcuts';
import { componentProps, type ComponentSource, type Reference } from '../lib/component-markdown';
import { createComponentHost } from '../lib/component-runtime';
import { ReactMark } from './ReactMark';
import { EditorDialog, EditorSelect } from './EditorControls';
import '../styles/component-workspace.css';

// Browsers cache failed module imports by URL. Give an explicit retry a distinct entry.
const retryEditor = import.meta.glob<typeof import('./ComponentEditor')>('./ComponentEditor.tsx', { query: '?retry' });
function lazyEditor(retry = false) {
  return lazy(() => new Promise<typeof import('./ComponentEditor')>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('载入代码编辑器超时')), 15000);
    const request = retry ? retryEditor['./ComponentEditor.tsx']() : import('./ComponentEditor');
    request.then(resolve, reject).finally(() => clearTimeout(timeout));
  }));
}

// Keep the article and pending component edits mounted if the Monaco chunk fails.
class CodePane extends Component<ComponentProps<typeof import('./ComponentEditor').default>> {
  state = { Editor: lazyEditor(), failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    const { Editor, failed } = this.state;
    if (failed) return <div className="component-code">
      <div className="load-status" role="alert">暂时无法载入代码编辑器。
        <button type="button" className="btn-secondary btn-sm" onClick={() => this.setState({ Editor: lazyEditor(true), failed: false })}>重新载入</button>
      </div>
    </div>;
    return <Suspense fallback={<div className="component-code" aria-busy="true">
      <div className="load-status is-loading" role="status">正在载入代码编辑器…</div>
    </div>}><Editor {...this.props} /></Suspense>;
  }
}

type Props = {
  library: ArticleComponents;
  doc: Node;
  initial?: Reference;
  action?: ComponentAction;
  apply: (ref: Reference, source?: ComponentSource) => void;
  cancel: () => void;
};

function usage(doc: Node) {
  const usages = new Map<string, Reference[]>();
  doc.forEach(node => {
    if (node.type.name !== 'componentBlock') return;
    const ref = node.attrs as Reference;
    const list = usages.get(ref.name) ?? [];
    list.push(ref);
    usages.set(ref.name, list);
  });
  return usages;
}

export function ComponentWorkspace(props: Props) {
  const { library, doc, initial, cancel } = props;
  const [usages] = useState(() => usage(doc));
  const [choices] = useState(() => initial ? new Map<string, string>() : componentChoices(library));
  const [selected, select] = useState<Reference | null | undefined>(initial ?? (choices.size ? undefined : null));
  const [filter, setFilter] = useState('');
  const matches = [...choices].filter(([key, label]) => `${key} ${label}`.toLowerCase().includes(filter.trim().toLowerCase()));
  if (selected === undefined) return <EditorDialog title="插入组件" onDismiss={cancel}
    actions={<button type="button" className="btn-secondary" onClick={cancel}>取消</button>}
    onSubmit={event => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>('.component-choice')?.click(); }}>
    <button type="button" className="btn-primary" onClick={() => select(null)}><Plus size="1em" /> 新建组件</button>
    <label>本文组件<input data-initial-focus type="search" placeholder="搜索组件名称或标识" value={filter} onChange={e => setFilter(e.target.value)} /></label>
    <div className="component-choices">
      {matches.map(([key, label]) => {
        const [name, entry] = key.split('/');
        return <button type="button" className="component-choice" key={key} onClick={() => select({ name, query: entry ? `export=${entry}` : '', caption: '' })}>
          <ReactMark /><span>{label}</span>
        </button>;
      })}
      {!matches.length && <small>没有匹配的组件</small>}
    </div>
  </EditorDialog>;
  return <Workspace key={selected?.name ?? ''} {...props} usages={usages} selected={selected} select={select} />;
}

function Preview({ build, query, caption, reset }: {
  build: ReturnType<typeof previewSource>; query: string; caption: string; reset: number;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const host = useRef<ReturnType<typeof createComponentHost> | null>(null);
  const lastReset = useRef(reset);
  useEffect(() => {
    const instance = createComponentHost(mount.current!);
    host.current = instance;
    return instance.destroy;
  }, []);
  useEffect(() => {
    host.current?.run(build.source, componentProps(query), build.error, lastReset.current !== reset);
    lastReset.current = reset;
  }, [build, query, reset]);
  return <figure className="studio-example"><div ref={mount} />{caption && <figcaption>{caption}</figcaption>}</figure>;
}

function Workspace({ library, initial, selected, action, usages, select, cancel, apply }: Props & {
  selected: Reference | null;
  usages: Map<string, Reference[]>;
  select: (ref: Reference) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const settings = useRef<HTMLDivElement>(null);
  const description = useRef<HTMLInputElement>(null);
  const [used] = useState(() => new Set([...usages.keys(), ...library.sources.keys()]));
  const base = selected ? library.sources.get(selected.name) ?? { code: '', css: '' } : starter;
  const [source, setSource] = useState(base);
  const [code, setCode] = useState(source.code);
  const [independent, setIndependent] = useState(!selected || action === 'copy');
  const [name, setName] = useState(() => independent ? availableName(used, selected?.name) : selected!.name);
  const [caption, setCaption] = useState(selected?.caption ?? '');
  const [rows, setRows] = useState(() => readSettings(selected?.query ?? '').rows);
  const [entry, setEntry] = useState(() => selected ? readSettings(selected.query).entry : '');
  const [reset, setReset] = useState(0);
  const [phone, setPhone] = useState(false);
  const [split, setSplit] = useState(51);
  const [showPreview, setShowPreview] = useState(action === 'settings' || action === 'caption' || (!!selected && selected !== initial));
  const [ready, setReady] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [picker, setPicker] = useState(false);
  const compiled = useMemo(() => previewSource({ code, css: '' }), [code]);
  const build = useMemo(() => compiled.source ? { source: { ...compiled.source, css: source.css }, error: undefined } : compiled, [compiled, source.css]);
  const exports = build.source?.exports ?? [];
  const candidates = componentExports(exports);
  const active = entry || candidates[0] || 'default';
  const { ref, error } = draftReference(name, caption, active, rows, selected ?? undefined);
  const problem = error || (independent && used.has(name) ? '此标识已使用，请换一个标识。' : '');
  const issue = build.error || (exports.includes(active) ? '' : `找不到组件导出：${active}`);
  const references = usages.get(name) ?? [];
  const shared = !independent && references.length > (initial?.name === name ? 1 : 0);
  const edited = source.code !== base.code || source.css !== base.css;
  const missing = edited && shared && build.source ? missingExports(references, initial, exports) : [];
  const dirty = edited || ref.caption !== (initial?.caption ?? '') || ref.query !== (initial?.query ?? '') || (initial && ref.name !== initial.name);
  function fork() {
    setIndependent(true);
    setName(availableName(used, selected!.name));
    setPicker(false);
  }
  function finish() {
    if (problem) return;
    // Finishing immediately after paste must use the new exports, even before the preview timer runs.
    if (!entry && code !== source.code) {
      const latest = previewSource(source).source?.exports ?? [];
      const target = componentExports(latest)[0] || 'default';
      const result = draftReference(name, caption, target, rows);
      if (result.error) { setCode(source.code); return; }
      apply(result.ref, source);
    } else apply(ref, independent || edited ? source : undefined);
  }
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.focus({ preventScroll: true });
    setReady(true);
    if (action === 'caption') description.current?.focus();
    else if (showPreview) settings.current?.querySelector<HTMLElement>('[aria-label="参数名 1"], [data-add]')?.focus();
    return () => element.close();
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setCode(source.code), 250);
    return () => clearTimeout(timer);
  }, [source.code]);
  function resize(value: number) { setSplit(Math.round(Math.min(65, Math.max(35, value)))); }
  return <dialog ref={dialog} className="component-studio" aria-label={initial ? '编辑组件' : selected ? '复用组件' : '新建组件'}
    onCancel={event => { event.preventDefault(); if (discard) setDiscard(false); else if (dirty) setDiscard(true); else cancel(); }}
    onKeyDownCapture={event => {
      if (isSaveShortcut(event.nativeEvent)) {
        event.preventDefault(); event.stopPropagation();
        if (!discard) finish();
      }
    }}>
    <header className="studio-header">
      <div className="studio-title"><ReactMark />
        {independent ? <input aria-label="组件标识" value={name} maxLength={49} spellCheck={false} onChange={e => setName(e.target.value.toLowerCase())} /> : <strong title={name}>{name}</strong>}
      </div>
      <div className="studio-actions">
        {shared && <button type="button" className="tool-btn studio-fork" onClick={fork} aria-label="创建独立副本" data-tooltip="复制为独立组件，单独编辑此处的源码">
          <GitFork /><span>创建独立副本</span>
        </button>}
        <button type="button" className="tool-btn" onClick={cancel}>取消</button>
        <button type="button" className="btn-primary" disabled={!!problem} onClick={finish}>{!initial && selected ? '插入组件' : '完成'}</button>
      </div>
    </header>
    {problem && <div role="alert" className="studio-problem">{problem}</div>}
    {missing.length > 0 && <div role="alert" className="studio-problem">其他位置仍在使用已移除的导出「{missing.join('、')}」</div>}
    <div className="studio-mobile ui-segmented" role="group" aria-label="工作区视图">
      <button type="button" aria-pressed={!showPreview} onClick={() => setShowPreview(false)}>代码</button>
      <button type="button" aria-pressed={showPreview} onClick={() => setShowPreview(true)}>预览与设置</button>
    </div>
    <div className="studio-panes" data-preview={showPreview} style={{ gridTemplateColumns: `minmax(0, ${split}fr) 14px minmax(0, ${100 - split}fr)` }}>
      {ready && <CodePane initial={source} name={name} autoFocus={!showPreview} selectTemplate={!selected} entry={active} change={setSource} error={issue} />}
      <div className="studio-divider" role="separator" aria-label="调整代码区域宽度" aria-orientation="vertical" tabIndex={0}
        aria-valuemin={35} aria-valuemax={65} aria-valuenow={split}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerMove={e => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
          resize((e.clientX - bounds.left) * 100 / bounds.width);
        }} onDoubleClick={() => resize(51)} onKeyDown={e => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); resize(split + (e.key === 'ArrowLeft' ? -3 : 3)); }
        }} />
      <section className="studio-right" aria-label="实时预览">
        <div className="studio-preview-bar">
          <strong>实时预览</strong>
          <div className="ui-segmented" role="group" aria-label="预览宽度">
            <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}>正文</button>
            <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}>手机</button>
          </div>
          <button type="button" className="tool-btn" aria-label="重新运行" onClick={() => setReset(reset + 1)}><RotateCw /></button>
        </div>
        <div className="studio-scroll">
          <div className="studio-stage" data-phone={phone}>
            <Preview build={build} query={ref.query} caption={ref.caption} reset={reset} />
          </div>
          <div className="studio-settings draft-form" ref={settings}>
            <div className="settings-title"><strong>此处设置</strong>
              {!independent && library.sources.size > 1 && <button type="button" className="tool-btn" onClick={() => setPicker(!picker)} disabled={edited} title={edited ? '请先完成源码修改' : undefined}>更换组件</button>}
            </div>
            {picker && <div className="studio-select-field">
              <span>选择组件</span>
              <EditorSelect searchable aria-label="选择组件" disabled={edited} value={selected?.name} onChange={e => {
                const name = e.target.value;
                const key = componentExports(library.preview(name).source?.exports ?? [])[0];
                const query = draftReference(name, caption, key || 'default', rows).ref.query;
                select({ name, query, caption });
              }}>
                {[...new Set([selected!.name, ...library.sources.keys()])].map(key => <option key={key}>{key}</option>)}
              </EditorSelect>
            </div>}
            {(candidates.length > 1 || active !== 'default' || !exports.includes(active)) && <div className="studio-select-field">
              <span>导出组件</span>
              <EditorSelect aria-label="导出组件" value={active} onChange={e => setEntry(e.target.value)}>
                {[...new Set([...candidates, active])].map(key => <option key={key} value={key}>{key === 'default' ? '默认导出' : key}</option>)}
              </EditorSelect>
            </div>}
            {rows.map(([key, value], index) => <div className="studio-param" key={index}>
              <input aria-label={`参数名 ${index + 1}`} placeholder="参数名" value={key} onChange={e => setRows(rows.map((row, i) => i === index ? [e.target.value, value] : row))} />
              <input aria-label={`参数值 ${index + 1}`} placeholder="参数值" value={value} onChange={e => setRows(rows.map((row, i) => i === index ? [key, e.target.value] : row))} />
              <button type="button" className="tool-btn" aria-label={`移除参数 ${index + 1}`} onClick={() => setRows(rows.filter((_, i) => i !== index))}><X /></button>
            </div>)}
            <button type="button" data-add className="tool-btn" disabled={rows.length >= (active === 'default' ? 12 : 11)} onClick={() => {
              setRows([...rows, ['', '']]);
              requestAnimationFrame(() => settings.current?.querySelector<HTMLInputElement>(`[aria-label="参数名 ${rows.length + 1}"]`)?.focus());
            }}><Plus /> 添加参数</button>
            <label>组件描述<input ref={description} value={caption} placeholder="选填" maxLength={200} onChange={e => setCaption(e.target.value)} /></label>
          </div>
        </div>
      </section>
    </div>
    <footer className={code !== source.code ? 'studio-status is-loading' : 'studio-status'} role="status">{code !== source.code ? '正在更新预览…' : issue || missing.length ? '编译或导出有误' : <><Check size="1em" /> 编译通过</>}</footer>
    {discard && <EditorDialog title="放弃本次修改？" onDismiss={() => setDiscard(false)} onSubmit={e => e.preventDefault()}
      actions={<><button type="button" className="btn-secondary" onClick={() => setDiscard(false)}>继续编辑</button><button type="button" className="btn-danger" onClick={cancel}>放弃修改</button></>}>尚未完成的修改将不会写入文章。</EditorDialog>}
  </dialog>;
}
