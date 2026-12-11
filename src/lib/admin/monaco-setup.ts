import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

self.MonacoEnvironment = {
  getWorker: (_id, label) => label === 'typescript' || label === 'javascript' ? new TsWorker()
    : label === 'css' ? new CssWorker() : new EditorWorker(),
};

const ts = monaco.typescript;
ts.typescriptDefaults.setCompilerOptions({
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.NodeJs,
  jsx: ts.JsxEmit.React,
  allowNonTsExtensions: true,
  esModuleInterop: true,
  allowSyntheticDefaultImports: true,
});

// The widget runtime supplies React and accepts CSS imports without resolving files.
ts.typescriptDefaults.addExtraLib(`
  declare namespace React {
    type ReactNode = JSX.Element | string | number | boolean | null | undefined | Iterable<ReactNode>;
    type FC<P = {}> = (props: P) => ReactNode;
    type ComponentType<P = {}> = FC<P>;
    type CSSProperties = Record<string, string | number | undefined>;
    interface SyntheticEvent<T = Element, E = Event> { currentTarget: T; target: EventTarget & T; nativeEvent: E; preventDefault(): void; stopPropagation(): void; }
    interface ChangeEvent<T = Element> extends SyntheticEvent<T> {}
    interface FormEvent<T = Element> extends SyntheticEvent<T> {}
    interface MouseEvent<T = Element> extends SyntheticEvent<T, globalThis.MouseEvent> { clientX: number; clientY: number; }
    interface KeyboardEvent<T = Element> extends SyntheticEvent<T, globalThis.KeyboardEvent> { key: string; }
    function useState<T>(value: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void];
    function useState<T = undefined>(): [T | undefined, (next: T | ((previous: T | undefined) => T)) => void];
    function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
    const useLayoutEffect: typeof useEffect;
    function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
    function useCallback<T extends (...args: any[]) => any>(callback: T, deps: readonly unknown[]): T;
    function useRef<T>(initial: T): { current: T };
    function useReducer<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, (action: A) => void];
    function useId(): string;
    const Fragment: FC<{ children?: ReactNode }>;
  }
  declare namespace JSX { interface Element {} interface IntrinsicElements { [element: string]: any; } }
  declare module 'react' { export = React; }
  declare module '*.css' {}
`, 'file:///widget-environment.d.ts');

for (const dark of [false, true]) {
  const [background, foreground, line, cursor, comment, keyword, string, number, type] = dark
    ? ['#26221E', '#F5EFE8', '#1E1B18', '#F08A5D', '#A39589', '#F49B74', '#8FD19E', '#E8B86D', '#8AC4F2']
    : ['#FFFDF9', '#1F1A17', '#FAF6F0', '#C85A32', '#6B5B51', '#A9411D', '#2E6F40', '#8A4B08', '#2A5B84'];
  monaco.editor.defineTheme(dark ? 'sunlit-dark' : 'sunlit-light', {
    base: dark ? 'vs-dark' : 'vs',
    inherit: false,
    rules: Object.entries({ comment, keyword, string, number, type, tag: keyword, 'attribute.name': type, 'attribute.value': string }).map(([token, color]) => ({ token, foreground: color.slice(1) })),
    colors: {
      'editor.background': background, 'editor.foreground': foreground, 'editor.lineHighlightBackground': line,
      'editorLineNumber.foreground': comment, 'editorLineNumber.activeForeground': foreground,
      'editorCursor.foreground': cursor, 'editor.selectionBackground': dark ? '#362923' : '#F3E3D2',
      'editor.inactiveSelectionBackground': dark ? '#302620' : '#F5E9DC',
      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': dark ? '#F5EFE829' : '#382C2529',
      'scrollbarSlider.hoverBackground': dark ? '#F5EFE84D' : '#382C254D',
      'scrollbarSlider.activeBackground': dark ? '#F5EFE870' : '#382C2570',
      'editorSuggestWidget.background': line, 'editorSuggestWidget.foreground': foreground,
    },
  });
}

export { monaco };
