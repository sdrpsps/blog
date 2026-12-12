import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { enhanceSelect, type PopupSelectController } from '../lib/admin/popup-select';
import '../styles/admin-editors.css';

type DialogProps = ComponentProps<'form'> & {
  title: string;
  actions: ReactNode;
  onDismiss: () => void;
  open?: boolean;
  describedBy?: string;
};

export function EditorDialog({ title, actions, children, onDismiss, open = true, describedBy, ...form }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (!open) return;
    element.showModal();
    element.querySelector<HTMLElement>('[data-initial-focus], .editor-dialog-fields :is(input, textarea, button):not([hidden], [readonly])')?.focus();
    return () => element.close();
  }, [open]);

  return <dialog ref={dialog} className="editor-dialog" aria-labelledby={titleId} aria-describedby={describedBy}
    onCancel={event => { event.preventDefault(); onDismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}>
    <form method="dialog" className="draft-form editor-dialog-box" {...form}>
      <header className="editor-dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="tool-btn dialog-close" onClick={onDismiss} aria-label="关闭">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="editor-dialog-body">{children}</div>
      <footer className="editor-dialog-actions">{actions}</footer>
    </form>
  </dialog>;
}

export function EditorSelect({ searchable, variant, ...props }: ComponentProps<'select'> & {
  searchable?: boolean;
  variant?: 'default' | 'toolbar';
}) {
  const select = useRef<HTMLSelectElement>(null);
  const menu = useRef<PopupSelectController | null>(null);
  useLayoutEffect(() => {
    const control = enhanceSelect(select.current!, {
      variant, searchable, searchPlaceholder: '搜索组件名称或标识', emptyText: '暂无匹配的组件',
    });
    menu.current = control;
    return () => control.destroy();
  }, [searchable, variant]);
  useLayoutEffect(() => menu.current?.sync(), [props.value, props.disabled, props.children]);
  return <select {...props} ref={select} />;
}
