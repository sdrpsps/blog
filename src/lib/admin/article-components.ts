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
  private changed = new Set<string>();
  dirty = false;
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
    this.changed.clear();
    this.dirty = false;
    this.body = markdown.slice(0, tail);
    this.tail = markdown.slice(tail);
    this.sources = sources;
    this.previews.clear();
    return this.body;
  }

  appendTo(body?: string) {
    let tail = this.tail;
    for (const name of this.changed) {
      const source = this.sources.get(name);
      if (source) tail = writeSource(tail, name, source).trimStart();
    }
    if (body !== undefined) this.body = tail ? `${body.trimEnd()}\n\n` : body;
    else if (tail && this.body && !this.body.endsWith('\n')) this.body += '\n\n';
    this.dirty = false;
    return this.body + tail;
  }

  update(name: string, source?: ComponentSource) {
    this.dirty = true;
    if (source) {
      this.sources.set(name, source);
      this.changed.add(name);
    } else {
      // Undo creation, including a detached copy. Existing fences are never deleted.
      this.sources.delete(name);
      this.changed.delete(name);
    }
    this.previews.delete(name);
    this.listeners.get(name)?.forEach(run => run());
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
    return () => {
      listeners.delete(run);
      if (!listeners.size) this.listeners.delete(name);
    };
  }
}

export function componentExports(exports: string[]) {
  const candidates = exports.filter(key => key === 'default' || /^[A-Z]/.test(key));
  return candidates.length ? candidates : exports;
}

export function componentChoices(library: ArticleComponents) {
  const choices = new Map<string, string>();
  for (const name of library.sources.keys()) {
    const exports = library.preview(name).source?.exports ?? [];
    // Avoid offering exported helpers alongside React components.
    for (const key of componentExports(exports)) {
      if (key === 'default') choices.set(name, name);
      else choices.set(`${name}/${key}`, `${key} · ${name}`);
    }
    if (!exports.length) choices.set(name, name);
  }
  return choices;
}
