import { useEffect, useState } from 'react';

export function CoverPreview({ src }: { src: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    if (state !== 'loading') return;
    const timeout = window.setTimeout(() => setState('error'), 15000);
    return () => clearTimeout(timeout);
  }, [state]);
  return <div className="cover-preview">
    {state === 'error' ? <div className="load-status" role="status">封面无法载入，请检查地址。
      <button type="button" className="btn-secondary btn-sm" onClick={() => setState('loading')}>重试</button>
    </div> : <>
      <img className="editor-cover" alt="封面预览" src={src} aria-busy={state === 'loading'}
        onLoad={() => setState('ready')} onError={() => setState('error')} />
      {state === 'loading' && <span className="load-status is-loading" role="status">正在载入封面…</span>}
    </>}
  </div>;
}
