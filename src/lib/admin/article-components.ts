import type { editor } from 'monaco-editor';
import { compileModule } from '../component-compiler.ts';
import { parseComponents, writeSource, type ComponentSource } from '../component-markdown.ts';

export function previewSource({ code, css }: ComponentSource) {
  try {
    return { source: { ...compileModule(code), css } };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '编译失败。' };
  }
}

// Tiptap edits only the body. Keep untouched fences byte-for-byte, even on a prose edit.
export class ArticleComponents {
  tail = '';
  body = '';
  changed = new Set<string>();
  openOnInsert?: string;
  editors = new Set<() => void>();
  models = new Map<string, Record<keyof ComponentSource, editor.ITextModel>>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  sources = new Map<string, ComponentSource>();
  previews = new Map<string, ReturnType<typeof previewSource>>();
  listeners = new Map<string, Set<() => void>>();

  load(markdown: string) {
    const { blocks, tail, misplaced, diagnostics } = parseComponents(markdown);
    if (misplaced || blocks.some(b => diagnostics.some(d => d.line === b.line))) return;
    const sources = new Map<string, ComponentSource>();
    const fields = new Set<string>();
    for (const block of blocks) {
      const key = `${block.name}.${block.file}`;
      if (fields.has(key)) return;
      fields.add(key);
      const source = sources.get(block.name) ?? { code: '', css: '' };
      source[block.file] = block.value;
      sources.set(block.name, source);
    }
    this.closeEditors();
    this.changed.clear();
    this.body = markdown.slice(0, tail);
    this.tail = markdown.slice(tail);
    this.sources = sources;
    this.previews.clear();
    return this.body;
  }

  appendTo(body?: string) {
    for (const name of this.changed) this.tail = writeSource(this.tail, name, this.sources.get(name)!).trimStart();
    this.changed.clear();
    if (body !== undefined) this.body = this.tail ? `${body.trimEnd()}\n\n` : body;
    else if (this.tail && this.body && !this.body.endsWith('\n')) this.body += '\n\n';
    return this.body + this.tail;
  }

  // Keep every keystroke for save / mode changes. Only the preview is debounced.
  update(name: string, source: ComponentSource, delay = 0) {
    this.changed.add(name);
    this.sources.set(name, source);
    this.previews.delete(name);
    clearTimeout(this.timers.get(name));
    const refresh = () => {
      this.timers.delete(name);
      this.listeners.get(name)?.forEach(run => run());
    };
    if (delay) this.timers.set(name, setTimeout(refresh, delay));
    else refresh();
  }

  closeEditors() {
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers.clear();
    this.editors.forEach(close => close());
    const models = this.models;
    this.models = new Map();
    queueMicrotask(() => models.forEach(({ code, css }) => { code.dispose(); css.dispose(); }));
  }

  preview(name: string): ReturnType<typeof previewSource> {
    const source = this.sources.get(name);
    if (!source) return { error: '缺少组件定义，请编辑源码。' };
    if (!this.previews.has(name)) this.previews.set(name, previewSource(source));
    return this.previews.get(name)!;
  }

  subscribe(name: string, run: () => void) {
    const listeners = this.listeners.get(name) ?? new Set();
    listeners.add(run);
    this.listeners.set(name, listeners);
    run();
    return () => listeners.delete(run);
  }
}

export function componentChoices(library: ArticleComponents) {
  const choices = new Map<string, string>();
  for (const name of library.sources.keys()) {
    const exports = library.preview(name).source?.exports ?? [];
    // Avoid offering exported helpers alongside React components.
    const candidates = exports.filter(key => key === 'default' || /^[A-Z]/.test(key));
    for (const key of candidates.length ? candidates : exports) {
      if (key === 'default') choices.set(name, name);
      else choices.set(`${name}/${key}`, `${key} · ${name}`);
    }
    if (!exports.length) choices.set(name, name);
  }
  return choices;
}
