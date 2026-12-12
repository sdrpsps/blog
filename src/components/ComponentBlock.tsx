import { useLayoutEffect, useRef } from 'react';
import type { ArticleComponents } from '../lib/admin/article-components';
import type { ComponentAction } from '../lib/admin/article-editor';
import { componentProps, type Reference } from '../lib/component-markdown';
import { createComponentHost } from '../lib/component-runtime';
import { referenceMarkdown } from '../lib/editor-markdown';
import { ComponentToolbar } from './ComponentToolbar';

type Props = {
  library: ArticleComponents;
  attrs: Reference;
  edit: (action: ComponentAction) => void;
  remove: () => void;
};

export function ComponentBlock({ library, attrs, edit, remove }: Props) {
  const { name, query, caption } = attrs;
  const mount = useRef<HTMLDivElement>(null);
  const host = useRef<ReturnType<typeof createComponentHost> | null>(null);
  function run(force = false) {
    const preview = library.preview(name);
    host.current?.run(preview.source, componentProps(query), preview.error, force);
  }
  useLayoutEffect(() => {
    const instance = createComponentHost(mount.current!);
    host.current = instance;
    const unsubscribe = library.subscribe(name, run);
    return () => { unsubscribe(); instance.destroy(); };
  }, [library, name, query]);

  return <>
    <ComponentToolbar name={name} query={query} run={() => run(true)} controls={{
      edit, remove, reference: referenceMarkdown({ type: 'componentBlock', attrs }),
    }} />
    <div ref={mount} data-component={name} />
    {caption && <figcaption><button type="button" title="编辑组件描述" onClick={() => edit('caption')}>{caption}</button></figcaption>}
  </>;
}
