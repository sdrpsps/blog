import { closeHistory } from '@tiptap/pm/history';
import type { Node } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Step, StepResult } from '@tiptap/pm/transform';
import type { ComponentSource, Reference } from '../component-markdown.ts';
import type { ArticleComponents } from './article-components.ts';

// Fences live outside the ProseMirror body. Carry their inverse in the same
// history event as the reference. Only dispatched steps may mutate the library
// (can().undo() also applies steps to a speculative transaction).
class SourceStep extends Step {
  readonly name: string;
  readonly before?: ComponentSource;
  readonly after?: ComponentSource;
  constructor(name: string, before?: ComponentSource, after?: ComponentSource) {
    super();
    this.name = name;
    this.before = before;
    this.after = after;
  }
  apply(doc: Node) { return StepResult.ok(doc); }
  invert() { return new SourceStep(this.name, this.after, this.before); }
  map() { return this; }
  toJSON() { return { stepType: 'articleSource', name: this.name, before: this.before, after: this.after }; }
}

export function syncComponents(library: ArticleComponents, tr: Transaction) {
  for (const step of tr.steps) {
    if (step instanceof SourceStep) library.update(step.name, step.after);
  }
}

export function componentTransaction(state: EditorState, library: ArticleComponents, ref: Reference, source: ComponentSource | undefined, pos?: number) {
  const tr = closeHistory(state.tr);
  const previous = library.sources.get(ref.name);
  if (source && (previous?.code !== source.code || previous.css !== source.css)) {
    tr.step(new SourceStep(ref.name, previous, source));
  }
  const block = state.schema.nodes.componentBlock.create(ref);
  if (pos !== undefined) {
    const current = tr.doc.nodeAt(pos);
    if (current?.type !== block.type) throw new Error('找不到要修改的组件。');
    if (!current.eq(block)) tr.setNodeMarkup(pos, undefined, ref);
  } else {
    const { $to } = state.selection;
    const empty = $to.depth === 1 && $to.parent.type.name === 'paragraph' && !$to.parent.content.size;
    const at = empty ? $to.before(1) : $to.depth ? $to.after(1) : $to.pos;
    tr.replaceWith(at, empty ? $to.after(1) : at, [block, state.schema.nodes.paragraph.create()]);
    tr.setSelection(TextSelection.create(tr.doc, at + block.nodeSize + 1)).scrollIntoView();
  }
  return tr;
}
