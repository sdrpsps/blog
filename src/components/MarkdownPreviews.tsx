import { memo, useEffect, useRef } from 'react';
import { componentProps, parseComponents, type ComponentBuild } from '../lib/component-markdown';
import { compileComponents } from '../lib/component-compiler';
import { ComponentToolbar } from './ComponentToolbar';
import { createComponentHost } from '../lib/component-runtime';

function Instance({ source, query, name, error, caption }: { caption: string; error?: string; source?: ComponentBuild['modules'][string]; query: string; name: string }) {
  const mount = useRef<HTMLDivElement>(null);
  const host = useRef<ReturnType<typeof createComponentHost> | null>(null);
  useEffect(() => {
    const instance = createComponentHost(mount.current!);
    host.current = instance;
    return instance.destroy;
  }, []);
  const run = (force = true) => host.current?.run(source, componentProps(query), error, force);
  useEffect(() => { run(false); }, [source?.compiled, source?.css, query, error]);
  return <figure className="editor-component-card">
    <ComponentToolbar name={name} query={query} run={run} />
    <div ref={mount} />
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

export const MarkdownPreviews = memo(function MarkdownPreviews({ markdown }: { markdown: string }) {
  if (!markdown.includes('react-component')) return null;
  const parsed = parseComponents(markdown);
  const { modules, diagnostics } = compileComponents(markdown, parsed);
  return <>
    {diagnostics.map((d, i) => <p key={i} className={d.severity === 'error' ? 'form-error' : ''}>第 {d.line} 行 {d.name} · {d.message}</p>)}
    {parsed.refs.map(({ name, query, caption }, i) => <Instance caption={caption} key={`${name}-${i}`} source={modules[name]} name={name} query={query}
      error={diagnostics.find(d => d.name === name && d.severity === 'error')?.message} />)}
  </>;
});
