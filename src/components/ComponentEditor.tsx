import { useId, useLayoutEffect, useRef, useState } from 'react';
import { monaco } from '../lib/admin/monaco-setup';
import type { ComponentSource } from '../lib/component-markdown';
import { ComponentIcon } from './ComponentToolbar';

type File = keyof ComponentSource;
type Props = {
  initial: ComponentSource;
  name: string;
  entry: string;
  autoFocus: boolean;
  selectTemplate: boolean;
  change: (source: ComponentSource) => void;
  error?: string;
};
const extensions = { code: '.tsx', css: '.css' } as const;
let sequence = 0;

// One set of models per workspace. Switching files preserves both undo stacks.
export default function ComponentEditor({ initial, name, entry, autoFocus, selectTemplate, change, error }: Props) {
  const id = useId();
  const mount = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File>('code');
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor>(null);
  const activate = useRef<(next: File, focusEditor?: boolean) => void>(null);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const location = error?.match(/\((\d+):(\d+)\)/);
  useLayoutEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const theme = () => dark.matches ? 'sunlit-dark' : 'sunlit-light';
    const updateTheme = () => monaco.editor.setTheme(theme());
    const base = `file:///article-${++sequence}/component`;
    const models = {
      code: monaco.editor.createModel(initial.code, 'typescript', monaco.Uri.parse(`${base}.tsx`)),
      css: monaco.editor.createModel(initial.css, 'css', monaco.Uri.parse(`${base}.css`)),
    };
    const views: Partial<Record<File, monaco.editor.ICodeEditorViewState | null>> = {};
    let active: File = 'code';
    const editor = monaco.editor.create(mount.current!, {
      model: models.code, theme: theme(), automaticLayout: true, minimap: { enabled: false },
      fontFamily: '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace', fontSize: 14, tabSize: 2,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false, alwaysConsumeMouseWheel: false },
      scrollBeyondLastLine: false, wordWrap: 'on', padding: { top: 16, bottom: 16 },
      lineNumbersMinChars: 3, folding: false, stickyScroll: { enabled: false },
    });
    editorRef.current = editor;
    const refresh = () => setHistory({ undo: models[active].canUndo(), redo: models[active].canRedo() });
    editor.onDidChangeModelContent(() => {
      change({ code: models.code.getValue(), css: models.css.getValue() });
      refresh();
    });
    const declarations = initial.code.matchAll(/^[ \t]*export\s+(?:(default)\b|(?:function|const|class|let|var)\s+([\w$]+))/gm);
    for (const declaration of declarations) {
      if ((declaration[1] ?? declaration[2]) !== entry) continue;
      const position = models.code.getPositionAt(declaration.index);
      editor.setPosition(position);
      editor.revealLineNearTop(position.lineNumber);
      break;
    }
    activate.current = (next, focusEditor = true) => {
      if (active !== next) {
        views[active] = editor.saveViewState();
        active = next;
        editor.setModel(models[next]);
        const state = views[next];
        if (state) editor.restoreViewState(state);
        setFile(next);
        refresh();
      }
      if (focusEditor) editor.focus();
    };
    if (selectTemplate) editor.setSelection(models.code.getFullModelRange());
    dark.addEventListener('change', updateTheme);
    return () => {
      dark.removeEventListener('change', updateTheme);
      editor.dispose();
      models.code.dispose();
      models.css.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    const dialog = mount.current?.closest('dialog');
    if (autoFocus && (document.activeElement === dialog || dialog?.querySelector('.studio-mobile :focus'))) editorRef.current?.focus();
  }, [autoFocus]);
  useLayoutEffect(() => { editorRef.current?.updateOptions({ ariaLabel: name + extensions[file] }); }, [name, file]);

  return <section className="component-code" aria-label="组件代码">
    <div className="code-bar">
      <div className="component-files" role="tablist" aria-label="源码文件" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'code' : event.key === 'End' ? 'css' : file === 'code' ? 'css' : 'code';
        activate.current?.(next, false);
        document.getElementById(`${id}-${next}`)?.focus();
      }}>
        {(['code', 'css'] as const).map(key => <button key={key} type="button" role="tab" id={`${id}-${key}`}
          aria-selected={file === key} aria-controls={id} tabIndex={file === key ? 0 : -1} title={name + extensions[key]}
          onClick={() => activate.current?.(key)}>
          {key === 'code' ? <ComponentIcon /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M10 3 6 21M18 3l-4 18M4 9h17M3 15h17" />
          </svg>}
          {key === 'code' ? 'TSX' : 'CSS'}
        </button>)}
      </div>
      {(['undo', 'redo'] as const).map(action => {
        const label = action === 'undo' ? '撤销代码修改' : '重做代码修改';
        return <button type="button" key={action} disabled={!history[action]} className="tool-btn" aria-label={label} title={label}
          onClick={() => { editorRef.current?.focus(); editorRef.current?.trigger('toolbar', action, null); }}><ComponentIcon name={action} /></button>;
      })}
    </div>
    <div className="workbench-monaco" id={id} role="tabpanel" aria-labelledby={`${id}-${file}`} ref={mount} />
    {error && <button type="button" className="code-error" disabled={!location} onClick={() => {
      if (!location) return;
      activate.current?.('code');
      editorRef.current?.setPosition({ lineNumber: Number(location[1]), column: Number(location[2]) });
      editorRef.current?.revealLineInCenter(Number(location[1]));
    }}>{error}</button>}
  </section>;
}
