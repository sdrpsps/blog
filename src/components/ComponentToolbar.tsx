import { useEffect, useId, useRef, useState } from 'react';
import { Copy, Ellipsis, GitFork, RotateCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { ReactMark } from './ReactMark';
import type { ComponentAction } from '../lib/admin/article-editor';
import { componentProps } from '../lib/component-markdown';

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
      <ReactMark />
      {named && <span className="component-module">{name} /</span>}
      <span className="component-name">{named ? selected : name}</span>
    </div>
    <span className="component-feedback" role="status">{message}</span>
    {controls && <button type="button" className="btn-secondary btn-sm" onClick={() => controls.edit('edit')}>编辑组件</button>}
    <button className="tool-btn component-run" type="button" aria-label="重新运行" onClick={event => {
      run();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        event.currentTarget.querySelector('svg')?.animate({ transform: ['rotate(0)', 'rotate(360deg)'] }, { duration: 360, easing: 'ease-out' });
      }
    }}><RotateCw /></button>
    {controls && <>
      <button className="tool-btn component-more" type="button" ref={trigger} popoverTarget={id} aria-label="更多操作">
        <Ellipsis />
      </button>
      <div ref={menu} id={id} popover="auto" className="editor-more-menu component-menu"
        onBeforeToggle={event => {
          if (event.newState === 'open') positionMenu();
          setOpen(event.newState === 'open');
        }}>
        <button className="tool-btn" type="button" onClick={() => { dismiss(); controls.edit('settings'); }}><SlidersHorizontal />编辑参数</button>
        <button className="tool-btn" type="button" onClick={() => { dismiss(); controls.edit('copy'); }}><GitFork />创建独立副本</button>
        <button className="tool-btn" type="button" onClick={async () => {
          dismiss();
          try { await navigator.clipboard.writeText(controls.reference); feedback('已复制引用'); }
          catch { feedback('复制失败'); }
        }}><Copy />复制引用</button>
        <span className="editor-menu-sep" />
        <button className="tool-btn tool-danger" type="button" onClick={() => { dismiss(); controls.remove(); }}><Trash2 />移除此处引用</button>
      </div>
    </>}
  </div>;
}
