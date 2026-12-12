import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentAction } from '../lib/admin/article-editor';
import { componentProps } from '../lib/component-markdown';

const paths = {
  undo: 'm8 5-5 5 5 5m-5-5h11a5 5 0 0 1 0 10',
  redo: 'm16 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10',
  fork: 'M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 7v10m0-3c0-4 12 0 12-7m2-2a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  run: 'M20 10a8 8 0 1 0-.8 6M20 4v6h-6',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  edit: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  copy: 'M9 8h10q2 0 2 2v9q0 2-2 2H10q-2 0-2-2V10q0-2 1-2ZM4 16q-1 0-1-2V5q0-2 2-2h9q2 0 2 1',
  remove: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
};

export function ComponentIcon({ name = 'component' }: { name?: 'component' | keyof typeof paths }) {
  if (name === 'component') return <svg viewBox="-12 -12 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
    <circle r="2.15" fill="currentColor" stroke="none" />
    {[0, 60, 120].map(angle => <ellipse key={angle} rx="11" ry="4.2" transform={`rotate(${angle})`} />)}
  </svg>;
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.5 : 1.8}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

type Controls = { edit: (action: ComponentAction) => void; remove: () => void; reference: string };
type Props = { name: string; query: string; run: () => void; controls?: Controls };

export function ComponentToolbar({ name, query, run, controls }: Props) {
  const selected = componentProps(query).export;
  const named = selected && selected !== 'default';
  const title = named ? `${name} / ${selected}` : name;
  const [message, setMessage] = useState('');
  const timer = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  function feedback(text: string) {
    if (!trigger.current) return;
    clearTimeout(timer.current);
    setMessage(text);
    timer.current = window.setTimeout(() => setMessage(''), 1600);
  }
  function positionMenu() {
    const rect = trigger.current!.getBoundingClientRect();
    const above = rect.top > window.innerHeight - rect.bottom;
    Object.assign(menu.current!.style, {
      right: `${Math.max(8, document.documentElement.clientWidth - rect.right)}px`,
      top: above ? 'auto' : `${rect.bottom + 4}px`,
      bottom: above ? `${window.innerHeight - rect.top + 4}px` : 'auto',
      maxHeight: `${Math.max(0, (above ? rect.top : window.innerHeight - rect.bottom) - 12)}px`,
    });
  }
  function dismiss() { menu.current?.hidePopover(); }
  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', dismiss);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss);
      window.removeEventListener('resize', dismiss);
    };
  }, [open]);

  return <div className="component-toolbar" role="group" aria-label={title}>
    <div className="component-identity" title={title}>
      <ComponentIcon />
      {named && <span className="component-module">{name} /</span>}
      <span className="component-name">{named ? selected : name}</span>
    </div>
    <span className="component-feedback" role="status">{message}</span>
    {controls && <button type="button" className="btn-secondary btn-sm" onClick={() => controls.edit('edit')}>编辑组件</button>}
    <button className="tool-btn component-run" type="button" title="重新运行" aria-label="重新运行" onClick={event => {
      run();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        event.currentTarget.querySelector('svg')?.animate({ transform: ['rotate(0)', 'rotate(360deg)'] }, { duration: 360, easing: 'ease-out' });
      }
    }}><ComponentIcon name="run" /></button>
    {controls && <>
      <button className="tool-btn component-more" type="button" ref={trigger} popoverTarget={id} title="更多操作" aria-label="更多操作">
        <ComponentIcon name="more" />
      </button>
      <div ref={menu} id={id} popover="auto" className="editor-more-menu component-menu"
        onBeforeToggle={event => {
          if (event.newState === 'open') positionMenu();
          setOpen(event.newState === 'open');
        }}>
        <button className="tool-btn" type="button" onClick={() => { dismiss(); controls.edit('settings'); }}><ComponentIcon name="edit" />编辑参数</button>
        <button className="tool-btn" type="button" onClick={() => { dismiss(); controls.edit('copy'); }}><ComponentIcon name="fork" />创建独立副本</button>
        <button className="tool-btn" type="button" onClick={async () => {
          dismiss();
          try { await navigator.clipboard.writeText(controls.reference); feedback('已复制引用'); }
          catch { feedback('复制失败'); }
        }}><ComponentIcon name="copy" />复制引用</button>
        <span className="editor-menu-sep" />
        <button className="tool-btn tool-danger" type="button" onClick={() => { dismiss(); controls.remove(); }}><ComponentIcon name="remove" />移除此处引用</button>
      </div>
    </>}
  </div>;
}
