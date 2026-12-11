import { enhanceSelect } from './popup-select';
import { monaco } from './monaco-setup';
import { createWidgetPreviewHost } from './widget-preview';

type File = 'code' | 'css';

export function initializeWidgetWorkbench(form: HTMLFormElement) {
  const find = <T extends HTMLElement>(selector: string) => form.querySelector<T>(selector)!;
  const textarea = { code: find<HTMLTextAreaElement>('[name=code]'), css: find<HTMLTextAreaElement>('[name=css]') };
  const mount = find('[data-monaco]');
  const fileTabs = form.querySelectorAll<HTMLButtonElement>('[data-file]');
  const panes = form.querySelectorAll<HTMLButtonElement>('[data-pane]');
  const splitter = find('[role=separator]');
  const split = find('[data-active-pane]');
  const slug = find<HTMLInputElement>('[name=slug]');
  const title = find<HTMLInputElement>('[name=title]');
  const exports = form.querySelector('[data-export]') as unknown as HTMLSelectElement;
  const exportMenu = enhanceSelect(exports, { variant: 'toolbar' });
  const propsDialog = form.nextElementSibling as HTMLDialogElement;
  const propField = propsDialog.querySelector<HTMLInputElement>('[data-props]')!;
  const propsForm = propsDialog.querySelector<HTMLFormElement>('[data-props-form]')!;
  const propsOpen = find<HTMLButtonElement>('[data-props-open]');
  const propsClear = propsDialog.querySelector<HTMLButtonElement>('[data-props-clear]')!;
  let appliedProps = '';
  const frame = find<HTMLIFrameElement>('iframe');
  const error = find('[data-preview-error]');
  const position = find('[data-position]');
  const reference = find('[data-reference]');
  const copy = form.querySelector<HTMLButtonElement>('[data-copy]');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const submit = find<HTMLButtonElement>('button[type=submit]');
  const models = {
    code: monaco.editor.createModel(textarea.code.value, 'typescript', monaco.Uri.parse('file:///Widget.tsx')),
    css: monaco.editor.createModel(textarea.css.value, 'css', monaco.Uri.parse('file:///styles.css')),
  };
  const theme = () => dark.matches ? 'sunlit-dark' : 'sunlit-light';
  mount.hidden = false;
  const editor = monaco.editor.create(mount, {
    model: models.code, theme: theme(), automaticLayout: true, minimap: { enabled: false },
    fontFamily: '"SFMono-Regular", ui-monospace, Menlo, Consolas, monospace', fontSize: 14, tabSize: 2,
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
    scrollBeyondLastLine: false, wordWrap: 'on', ariaLabel: '组件源码', padding: { top: 10, bottom: 10 },
  });
  dark.addEventListener('change', () => monaco.editor.setTheme(theme()));
  const states: Partial<Record<File, monaco.editor.ICodeEditorViewState | null>> = {};
  let file: File = 'code';
  let wantedExport = exports.dataset.initialExport || 'default';
  let timer = 0;
  let manualSlug = Boolean(slug.value);
  let lastSnippet = '';
  const status = () => {
    const cursor = editor.getPosition();
    position.textContent = cursor ? `第 ${cursor.lineNumber} 行，第 ${cursor.column} 列 · ${file === 'code' ? 'TSX' : 'CSS'}` : '';
  };
  function activate(next: File, focus = true) {
    if (next !== file) {
      states[file] = editor.saveViewState();
      file = next;
      editor.setModel(models[file]);
      const state = states[file];
      if (state) editor.restoreViewState(state);
    }
    fileTabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.file === file)));
    status();
    if (focus) editor.focus();
  }
  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }
  function params() {
    const entries = [...new URLSearchParams(appliedProps)].filter(([key]) => key && !['__proto__', 'constructor', 'prototype', 'export'].includes(key));
    return Object.fromEntries(entries.slice(0, wantedExport === 'default' ? 12 : 11));
  }
  function updateReference() {
    const query = new URLSearchParams(wantedExport === 'default' ? {} : { export: wantedExport });
    for (const [key, value] of Object.entries(params())) query.set(key, value);
    const search = query.toString();
    lastSnippet = slug.value ? `[!widget](${slug.value}${search ? `?${search}` : ''})` : '';
    reference.textContent = lastSnippet;
    find('[data-reference-bar]').hidden = !lastSnippet;
  }
  function updateExports(names: string[], recover: boolean) {
    const options = [...new Set(names)];
    if (!options.length) return false;
    exports.replaceChildren(...options.map(name => new Option(name === 'default' ? '默认导出' : name, name)));
    const fallback = options.includes('default') ? 'default' : options[0];
    const changed = !options.includes(wantedExport);
    if (changed) wantedExport = fallback;
    exports.value = wantedExport;
    exportMenu.sync();
    updateReference();
    if (changed && recover) void render();
    return changed && recover;
  }
  const host = createWidgetPreviewHost(frame, {
    stage: true,
    onLoaded(names) { updateExports(names, false); showError(); },
    onError(message, names) { if (!names || !updateExports(names, true)) showError(message); },
    onResize(height) { frame.style.minHeight = `${Math.min(760, Math.max(240, height))}px`; },
  });
  function sync() {
    textarea.code.value = models.code.getValue();
    textarea.css.value = models.css.getValue();
  }
  async function render() {
    clearTimeout(timer);
    sync();
    updateReference();
    if (!textarea.code.value.trim()) return showError('请输入 React 组件源码。');
    if (textarea.code.value.length > textarea.code.maxLength || textarea.css.value.length > textarea.css.maxLength) {
      return showError('源码超出长度上限。');
    }
    await host.render({ code: textarea.code.value, css: textarea.css.value, exportName: wantedExport === 'default' ? undefined : wantedExport, props: params(), separateParts: wantedExport === 'default' });
  }
  function queue() {
    clearTimeout(timer);
    timer = window.setTimeout(() => void render(), 250);
  }
  function switchPane(pane: 'code' | 'preview') {
    exportMenu.close();
    split.dataset.activePane = pane;
    panes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pane === pane)));
    if (pane === 'code') requestAnimationFrame(() => editor.layout());
  }
  function setSplit(value: number) {
    const percent = Math.round(Math.max(30, Math.min(70, value)));
    split.style.setProperty('--code-width', `${percent}%`);
    splitter.setAttribute('aria-valuenow', String(percent));
  }
  splitter.addEventListener('pointerdown', event => { if (event.button === 0) splitter.setPointerCapture(event.pointerId); });
  splitter.addEventListener('pointermove', event => {
    if (!splitter.hasPointerCapture(event.pointerId)) return;
    const { left, width } = split.getBoundingClientRect();
    setSplit((event.clientX - left) / width * 100);
  });
  splitter.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setSplit(Number(splitter.getAttribute('aria-valuenow')) + (event.key === 'ArrowLeft' ? -3 : 3));
  });
  fileTabs.forEach(button => button.addEventListener('click', () => activate(button.dataset.file as File)));
  panes.forEach(button => button.addEventListener('click', () => switchPane(button.dataset.pane as 'code' | 'preview')));
  editor.onDidChangeCursorPosition(status);
  Object.values(models).forEach(model => model.onDidChangeContent(queue));
  exports.addEventListener('change', () => { wantedExport = exports.value; void render(); });
  function closeProps() {
    propsDialog.close();
    propsOpen.focus({ preventScroll: true });
  }
  function applyProps(value: string) {
    appliedProps = value.trim();
    propsOpen.dataset.active = String(Boolean(appliedProps));
    closeProps();
    void render();
  }
  const syncClear = () => { propsClear.hidden = !propField.value.trim() && !appliedProps; };
  propsOpen.addEventListener('click', () => {
    exportMenu.close();
    propField.value = appliedProps;
    syncClear();
    propsDialog.showModal();
    propField.focus();
  });
  propsDialog.querySelector('[data-props-cancel]')?.addEventListener('click', closeProps);
  propsDialog.addEventListener('click', event => { if (event.target === propsDialog) closeProps(); });
  propsDialog.addEventListener('cancel', event => { event.preventDefault(); closeProps(); });
  propsForm.addEventListener('submit', event => { event.preventDefault(); applyProps(propField.value); });
  propField.addEventListener('input', syncClear);
  propsClear.addEventListener('click', () => applyProps(''));
  find('[data-run]').addEventListener('click', () => void render());
  slug.addEventListener('input', () => { manualSlug = true; updateReference(); });
  title.addEventListener('input', () => {
    if (!manualSlug && !slug.readOnly) {
      const value = title.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 49).replace(/-+$/, '');
      slug.value = value === 'new' ? '' : value;
      updateReference();
    }
  });
  copy?.addEventListener('click', async () => {
    const message = find('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(lastSnippet);
      copy.textContent = '已复制';
      message.textContent = '已复制引用';
    } catch {
      switchPane('preview');
      const range = document.createRange();
      range.selectNodeContents(reference);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
      message.textContent = '未能自动复制，请复制选中的文字。';
    }
    window.setTimeout(() => { copy.textContent = '复制引用'; }, 1500);
  });
  form.addEventListener('submit', event => {
    sync();
    if (!textarea.code.value.trim() || textarea.code.value.length > textarea.code.maxLength || textarea.css.value.length > textarea.css.maxLength) {
      event.preventDefault();
      switchPane('preview');
      void render();
    }
  });
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => form.requestSubmit(submit));
  form.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && !event.defaultPrevented) {
      event.preventDefault();
      form.requestSubmit(submit);
    }
  });

  textarea.code.required = false;
  find('[data-code-fallback]').hidden = true;
  for (const element of [find('[data-file-tabs]'), find('[data-mobile-tabs]'), splitter, position, find('[data-preview]'), copy]) {
    if (element) element.hidden = false;
  }
  status();
  void render();
}
