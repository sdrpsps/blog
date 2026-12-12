import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import type { ArticleComponents } from '../lib/admin/article-components';
import { componentProps, type Reference } from '../lib/component-markdown';
import { createComponentHost } from '../lib/component-runtime';
import { referenceMarkdown } from '../lib/editor-markdown';
import type { SourceView } from './ComponentEditor';
import { ComponentFields } from './ComponentFields';
import { ComponentToolbar } from './ComponentToolbar';

const ComponentEditor = lazy(() => import('./ComponentEditor'));

type Props = {
  library: ArticleComponents;
  attrs: Reference;
  startEditing: boolean;
  update: (ref: Reference) => void;
  remove: () => void;
};

export function ComponentBlock({ library, attrs, startEditing, update, remove }: Props) {
  const { name, query, caption } = attrs;
  const [editing, setEditing] = useState(startEditing);
  const [settings, setSettings] = useState(false);
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<SourceView>({ file: 'code' });
  const host = useRef<ReturnType<typeof createComponentHost> | null>(null);
  function run() {
    const preview = library.preview(name);
    host.current?.run(preview.source, componentProps(query), preview.error);
  }
  useLayoutEffect(() => {
    const instance = createComponentHost(mount.current!);
    host.current = instance;
    const unsubscribe = library.subscribe(name, run);
    const close = () => { view.current = { file: 'code' }; setEditing(false); setSettings(false); };
    library.editors.add(close);
    return () => { library.editors.delete(close); unsubscribe(); instance.destroy(); };
  }, [library, name, query]);
  useLayoutEffect(() => {
    if (startEditing) mount.current?.closest('figure')?.scrollIntoView({ block: 'start' });
  }, [startEditing]);

  return <>
    <ComponentToolbar name={name} query={query} run={run} controls={{
      editing, source: setEditing, edit: () => setSettings(true), remove,
      reference: referenceMarkdown({ type: 'componentBlock', attrs }),
    }} />
    {settings && <ComponentFields initial={attrs} library={library} cancel={() => setSettings(false)}
      apply={ref => { setSettings(false); update(ref); }} />}
    <div className={editing ? 'component-workspace' : undefined}>
      {editing && <Suspense fallback={<div className="component-code" role="status">正在加载源码编辑器…</div>}>
        <ComponentEditor view={view.current} library={library} name={name} entry={componentProps(query).export || 'default'} />
      </Suspense>}
      <div ref={mount} data-component={name} />
    </div>
    {caption && <figcaption>{caption}</figcaption>}
  </>;
}
