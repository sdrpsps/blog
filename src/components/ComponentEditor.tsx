import { useId, useLayoutEffect, useRef, useState } from 'react';
import { monaco } from '../lib/admin/monaco-setup';
import type { ArticleComponents } from '../lib/admin/article-components';
import type { ComponentSource } from '../lib/component-markdown';
import { ComponentIcon } from './ComponentToolbar';

type File = keyof ComponentSource;
export type SourceView = { file: File } & Partial<Record<File, monaco.editor.ICodeEditorViewState | null>>;
type Props = { view: SourceView; library: ArticleComponents; name: string; entry: string };
const extensions = { code: '.tsx', css: '.css' } as const;

// Two open views of the same definition share edits and undo history, but not cursors.
let sequence = 0;
function createSession(library: ArticleComponents, name: string) {
  const initial = library.sources.get(name) ?? { code: '', css: '' };
  const base = `file:///article-${++sequence}/${name}`;
  const code = monaco.editor.createModel(initial.code, 'typescript', monaco.Uri.parse(`${base}.tsx`));
  const css = monaco.editor.createModel(initial.css, 'css', monaco.Uri.parse(`${base}.css`));
  const change = () => library.update(name, { code: code.getValue(), css: css.getValue() }, 250);
  code.onDidChangeContent(change);
  css.onDidChangeContent(change);
  return { code, css };
}

export default function ComponentEditor({ view, library, name, entry }: Props) {
  const id = useId();
  const mount = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File>(view.file);
  const activate = useRef<(next: File, focusEditor?: boolean) => void>(null);
  useLayoutEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const theme = () => dark.matches ? 'sunlit-dark' : 'sunlit-light';
    const updateTheme = () => monaco.editor.setTheme(theme());
    const models = library.models.get(name) ?? createSession(library, name);
    library.models.set(name, models);
    let active = view.file;
    const editor = monaco.editor.create(mount.current!, {
      model: models[active], theme: theme(), automaticLayout: true, minimap: { enabled: false },
      fontFamily: '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace', fontSize: 14, tabSize: 2,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false, alwaysConsumeMouseWheel: false },
      scrollBeyondLastLine: false, wordWrap: 'on', ariaLabel: name + extensions[active], padding: { top: 10, bottom: 10 },
      lineNumbersMinChars: 3, folding: false, stickyScroll: { enabled: false },
    });
    const saved = view[active];
    if (saved) editor.restoreViewState(saved);
    else {
      const declarations = models.code.getValue().matchAll(/^[ \t]*export\s+(?:(default)\b|(?:function|const|class|let|var)\s+([\w$]+))/gm);
      for (const declaration of declarations) {
        if ((declaration[1] ?? declaration[2]) !== entry) continue;
        const position = models.code.getPositionAt(declaration.index);
        editor.setPosition(position);
        editor.revealLineNearTop(position.lineNumber);
        break;
      }
    }
    activate.current = (next, focusEditor = true) => {
      if (active !== next) {
        view[active] = editor.saveViewState();
        active = next;
        editor.setModel(models[next]);
        editor.updateOptions({ ariaLabel: name + extensions[next] });
        const state = view[next];
        if (state) editor.restoreViewState(state);
        setFile(next);
      }
      if (focusEditor) editor.focus();
    };
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => mount.current?.closest('form')?.requestSubmit());
    dark.addEventListener('change', updateTheme);
    return () => {
      dark.removeEventListener('change', updateTheme);
      view.file = active;
      view[active] = editor.saveViewState();
      editor.dispose();
    };
  }, [library, entry, name, view]);

  return <section className="component-code" aria-label="组件代码">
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
        <span>{name}</span>{extensions[key]}
      </button>)}
    </div>
    <div className="workbench-monaco" id={id} role="tabpanel" aria-labelledby={`${id}-${file}`} ref={mount} />
  </section>;
}
