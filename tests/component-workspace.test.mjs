import assert from 'node:assert/strict';
import test from 'node:test';
import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { closeHistory, history, redo, undo, undoDepth } from '@tiptap/pm/history';
import { ArticleComponents } from '../src/lib/admin/article-components.ts';
import { componentTransaction, syncComponents } from '../src/lib/admin/component-transaction.ts';
import { availableName, draftReference, missingExports, readSettings, starter } from '../src/lib/admin/component-draft.ts';
import { isSaveShortcut } from '../src/lib/admin/shortcuts.ts';
import { markdownToTiptap, tiptapToMarkdown } from '../src/lib/editor-markdown.ts';
import { parseComponents, readSource, writeSource } from '../src/lib/component-markdown.ts';
import { compileComponents } from '../src/lib/component-compiler.ts';

test('article and component saves only handle an unclaimed Cmd+S or Ctrl+S', () => {
  for (const metaKey of [true, false]) {
    const save = { key: 's', metaKey, ctrlKey: !metaKey };
    assert.ok(isSaveShortcut(save));
    assert.ok(isSaveShortcut({ ...save, key: 'S' }));
    for (const flag of ['shiftKey', 'altKey', 'isComposing', 'defaultPrevented']) {
      assert.equal(isSaveShortcut({ ...save, [flag]: true }), false);
    }
    assert.equal(isSaveShortcut({ ...save, key: 'z' }), false);
  }
  assert.equal(isSaveShortcut({ key: 's', metaKey: false, ctrlKey: false }), false);
  assert.equal(isSaveShortcut({ key: 's', metaKey: true, ctrlKey: true }), false);
});

const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, paragraph: { group: 'block', content: 'text*' }, text: {},
  componentBlock: { group: 'block', atom: true, attrs: { name: {}, query: {}, caption: {} } },
} });
const counter = { name: 'counter', caption: '从 2 开始', query: 'start=2' };
const body = '保留  **原文**  \n\n[!react-component: 从 2 开始](counter?start=2)';
function article(markdown = '') {
  const library = new ArticleComponents();
  const input = library.load(markdown);
  const doc = input ? schema.nodeFromJSON(markdownToTiptap(input)) : schema.topNodeType.createAndFill();
  let state = EditorState.create({ doc, plugins: [history()] });
  const dispatch = tr => {
    state = state.apply(tr);
    syncComponents(library, tr);
  };
  return {
    library, get state() { return state; }, dispatch,
    complete(ref, source, position) {
      dispatch(componentTransaction(state, library, ref, source, position));
      dispatch(closeHistory(state.tr));
    },
    undo() { assert.ok(undo(state, dispatch)); },
    redo() { assert.ok(redo(state, dispatch)); },
    markdown() { return library.appendTo(tiptapToMarkdown(state.doc.toJSON())); },
  };
}

test('a new component replaces an empty line, keeps a writing cursor and undoes separately from typing', () => {
  const a = article();
  a.complete(counter, starter);
  assert.equal(a.state.doc.childCount, 2);
  assert.equal(a.state.selection.$from.parent.type.name, 'paragraph');
  const saved = a.markdown();
  assert.deepEqual(compileComponents(saved).diagnostics, []);
  assert.deepEqual(readSource(saved, 'counter'), starter);
  a.dispatch(a.state.tr.insertText('继续写'));
  assert.equal(undoDepth(a.state), 2);
  a.undo();
  assert.equal(a.markdown(), saved);
  a.undo();
  assert.equal(a.markdown(), '');
  assert.equal(a.library.sources.size, 0);
  a.redo();
  assert.equal(a.markdown(), saved);
});

test('a single undo rolls back shared code and the edited reference, while fork changes only one instance', () => {
  const a = article();
  a.complete(counter, starter);
  a.complete({ ...counter, caption: '第二处', query: 'start=5' });
  const before = a.markdown();
  const ref = { ...counter, caption: '测试', query: 'start=8' };
  const updated = { code: starter.code.replace('加一', '递增'), css: '' };
  a.complete(ref, updated, 1);
  const saved = a.markdown();
  assert.deepEqual(parseComponents(saved).refs.map(r => r.query), ['start=2', 'start=8']);
  assert.deepEqual(readSource(saved, 'counter'), updated);
  a.undo();
  assert.equal(a.markdown(), before);
  a.redo();
  assert.equal(a.markdown(), saved);
  a.complete({ ...ref, name: 'counter-1' }, starter, 1);
  const forked = a.markdown();
  assert.deepEqual(readSource(forked, 'counter-1'), starter);
  assert.deepEqual(readSource(forked, 'counter'), updated);
  assert.deepEqual(compileComponents(forked).diagnostics, []);
  a.undo();
  assert.equal(a.markdown(), saved);
  a.redo();
  assert.equal(a.markdown(), forked);
});

test('source-only changes preserve Markdown, discarded and speculative steps cannot leak, removal keeps the definition', () => {
  const text = writeSource(body, 'counter', starter);
  const library = new ArticleComponents();
  assert.equal(library.load(text).trimEnd(), body.trimEnd());
  const doc = schema.node('doc', null, [schema.node('componentBlock', counter)]);
  const state = EditorState.create({ doc, plugins: [history()] });
  const updated = { ...starter, css: 'button { color: red; }' };
  const tr = componentTransaction(state, library, counter, updated, 0);
  const next = state.apply(tr);
  assert.equal(library.appendTo(), text);
  syncComponents(library, tr);
  assert.equal(library.appendTo(), writeSource(body, 'counter', updated));
  assert.ok(undo(next));
  assert.deepEqual(library.sources.get('counter'), updated);
  undo(next, inverse => syncComponents(library, inverse));
  assert.equal(library.appendTo(), text);
  const a = article();
  a.complete(counter, starter);
  a.dispatch(a.state.tr.delete(0, 1));
  assert.equal(parseComponents(a.markdown()).refs.length, 0);
  assert.deepEqual(readSource(a.markdown(), 'counter'), starter);
});

test('component settings encode literal values and respect the runtime query limit', () => {
  const initial = { ...counter, query: 'start=2&text=a%20b&export=Counter' };
  const { entry, rows } = readSettings(initial.query);
  assert.equal(draftReference('counter', '修改', entry, rows, initial).ref.query, initial.query);
  const { ref, error } = draftReference('counter', '计数器示例', 'Counter', [['text', 'a & b=+? 中文']]);
  assert.equal(error, '');
  assert.equal(ref.caption, '计数器示例');
  assert.deepEqual(readSettings(ref.query), { entry: 'Counter', rows: [['text', 'a & b=+? 中文']] });
  const twelve = Array.from({ length: 12 }, (_, i) => [`k${i}`, 'x']);
  assert.equal(draftReference('counter', '', 'default', twelve).error, '');
  assert.ok(draftReference('counter', '', 'Counter', twelve).error);
  for (const rows of [[['export','x']], [['x','1'],['x','2']], [['','1']], [['__proto__','x']]]) {
    assert.ok(draftReference('counter', '', 'default', rows).error);
  }
  assert.equal(availableName(new Set(['demo-1','demo-2'])), 'demo-3');
  assert.equal(availableName(new Set(), 'x'.repeat(49)).length, 49);
});


test('a shared edit checks other exports without flagging the current reference', () => {
  const other = { ...counter, query: 'export=Quiz' };
  assert.deepEqual(missingExports([counter, other], counter, ['Quiz']), []);
  assert.deepEqual(missingExports([counter, other], counter, ['default']), ['Quiz']);
  assert.deepEqual(missingExports([counter, { ...counter }], counter, ['Quiz']), ['default']);
});

test('undoing a missing definition repair after Markdown inspection restores the original unresolved reference', () => {
  const a = article('[!react-component: 从 2 开始](counter?start=2)');
  a.complete(counter, starter, 0);
  assert.deepEqual(readSource(a.markdown(), 'counter'), starter);
  assert.equal(a.library.dirty, false);
  a.undo();
  assert.equal(a.library.dirty, true);
  assert.equal(parseComponents(a.library.appendTo()).blocks.length, 0);
});
