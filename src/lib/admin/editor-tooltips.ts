import { isiOS, isMacOS } from '@tiptap/core';

// One tooltip for the editor, including component toolbars mounted in separate React roots.
export function installEditorTooltips() {
  const tip = document.createElement('div');
  tip.id = 'editor-tooltip';
  tip.className = 'editor-tooltip';
  tip.role = 'tooltip';
  tip.popover = 'manual';
  const mac = isMacOS() || isiOS();
  let current: HTMLElement | undefined;
  let timer = 0;

  function hide() {
    if (!current) return;
    clearTimeout(timer);
    if (current.getAttribute('aria-describedby') === tip.id) current.removeAttribute('aria-describedby');
    tip.remove();
    current = undefined;
  }

  function show(control: HTMLElement) {
    const { left, width, top, bottom } = control.getBoundingClientRect();
    if (!width || bottom <= 0 || top >= window.innerHeight) return;
    if (control.matches('[aria-expanded=true], details[open] > summary, .component-more:has(+ :popover-open)')) return;
    const label = control.dataset.tooltip || control.ariaLabel;
    if (!label) return;
    tip.textContent = label;
    const shortcut = control.dataset.shortcut;
    if (shortcut && !control.matches(':disabled')) {
      const keys = document.createElement('kbd');
      keys.textContent = mac ? shortcut.replace('Shift+', '⇧').replace('Mod+', '⌘') : shortcut.replace('Mod+', 'Ctrl+');
      tip.appendChild(keys);
    }
    (control.closest('dialog') ?? document.body).appendChild(tip);
    tip.showPopover();
    if (!control.hasAttribute('aria-describedby') && (label !== control.ariaLabel || shortcut)) control.setAttribute('aria-describedby', tip.id);
    const x = left + (width - tip.offsetWidth) / 2;
    tip.style.left = `${Math.max(8, Math.min(x, document.documentElement.clientWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${top >= tip.offsetHeight + 14 ? top - tip.offsetHeight - 6 : bottom + 6}px`;
  }

  function enter(event: PointerEvent | FocusEvent) {
    const control = event.target;
    if (!(control instanceof HTMLElement)) return;
    if (control === tip) { clearTimeout(timer); return; }
    if (!control.matches('[data-tooltip], .tool-btn[aria-label]')) return;
    const keyboard = event.type === 'focusin';
    if (keyboard && !control.matches(':focus-visible')) return;
    if (event instanceof PointerEvent && (event.pointerType === 'touch' || event.buttons)) return;
    const immediate = keyboard || tip.isConnected;
    hide();
    current = control;
    timer = window.setTimeout(() => show(control), immediate ? 0 : 350);
  }

  function leave(event: Event) {
    if (event.target !== current && event.target !== tip) return;
    clearTimeout(timer);
    // Allow crossing the small gap between the button and its tooltip.
    if (tip.isConnected && event.type === 'pointerleave') timer = window.setTimeout(hide, 120);
    else hide();
  }

  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  document.addEventListener('pointerenter', enter, options);
  document.addEventListener('pointerleave', leave, options);
  document.addEventListener('focusin', enter, options);
  document.addEventListener('focusout', leave, options);
  document.addEventListener('pointerdown', hide, options);
  document.addEventListener('keydown', event => {
    // Hovering a toolbar must not intercept Escape in Monaco, its find widget or the document.
    if (event.key === 'Escape' && !event.isComposing && tip.isConnected && event.target === current) {
      event.preventDefault();
      event.stopPropagation();
    }
    hide();
  }, options);
  window.addEventListener('blur', hide, { signal: controller.signal });
  window.addEventListener('resize', hide, options);
  // Scrolling a control into view can finish just after pointerenter.
  window.addEventListener('scroll', () => { if (tip.isConnected) hide(); }, options);
  return () => { controller.abort(); hide(); };
}
