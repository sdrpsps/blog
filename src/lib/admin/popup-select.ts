import { Check, ChevronsUpDown, createElement, Search, type IconNode } from 'lucide';

export interface PopupSelectOptions {
  variant?: 'default' | 'toolbar';
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
}

export interface PopupSelectController {
  trigger: HTMLButtonElement;
  sync(): void;
  open(fromKeyboard?: boolean): void;
  close(): void;
  destroy(): void;
}

let nextId = 0;
const icon = (node: IconNode) => createElement(node, { width: 14, height: 14, 'aria-hidden': 'true' });

export function enhanceSelect(select: HTMLSelectElement, options: PopupSelectOptions = {}): PopupSelectController {
  const name = select.getAttribute('aria-label') ?? '选择选项';
  const wrapper = document.createElement('div');
  wrapper.className = `ui-select ui-select-${options.variant ?? 'default'}`;
  if (options.searchable) wrapper.classList.add('ui-select-searchable');
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ui-select-trigger';
  if (options.variant === 'toolbar') trigger.dataset.tooltip = '切换正文或标题层级';
  trigger.setAttribute('aria-haspopup', 'listbox');
  const value = document.createElement('span');
  trigger.appendChild(value);
  trigger.appendChild(icon(ChevronsUpDown));
  const menu = document.createElement('div');
  menu.className = 'ui-select-menu';
  menu.hidden = true;
  const list = document.createElement('div');
  list.id = `ui-select-${++nextId}`;
  list.className = 'ui-select-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', name);
  list.tabIndex = -1;
  trigger.setAttribute('aria-controls', list.id);
  const empty = document.createElement('p');
  empty.className = 'ui-select-empty';
  empty.setAttribute('role', 'status');
  empty.textContent = options.emptyText ?? '没有可选项';
  const search = options.searchable ? document.createElement('input') : undefined;
  if (search) {
    search.type = 'search';
    search.className = 'ui-select-search-input';
    search.placeholder = options.searchPlaceholder ?? '搜索选项';
    search.setAttribute('aria-label', search.placeholder);
    const field = document.createElement('div');
    field.className = 'ui-select-search';
    field.appendChild(icon(Search));
    field.appendChild(search);
    menu.appendChild(field);
  }
  menu.appendChild(list);
  menu.appendChild(empty);
  wrapper.appendChild(trigger);
  wrapper.appendChild(menu);
  const wasHidden = select.hidden;
  select.hidden = true;
  select.parentNode?.insertBefore(wrapper, select.nextSibling);
  let entries: { button: HTMLButtonElement; index: number }[] = [];
  let activeEvents: AbortController | undefined;

  function sync() {
    const selected = select.selectedOptions[0];
    value.textContent = selected?.label ?? '请选择';
    if (selected?.dataset.shortLabel) value.dataset.shortLabel = selected.dataset.shortLabel;
    else delete value.dataset.shortLabel;
    trigger.setAttribute('aria-label', `${name}：${value.textContent}`);
    trigger.setAttribute('aria-expanded', String(!menu.hidden));
    trigger.disabled = select.disabled;
    if (!menu.hidden) {
      const focused = entries.find(entry => entry.button === document.activeElement)?.index;
      render();
      if (focused !== undefined) (entries.find(entry => entry.index === focused)?.button ?? entries[0]?.button ?? list).focus();
    }
  }

  function choose(index: number) {
    const changed = select.selectedIndex !== index;
    select.selectedIndex = index;
    close();
    trigger.focus({ preventScroll: true });
    if (changed) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function render() {
    const query = search?.value.trim().toLowerCase() ?? '';
    entries = [];
    Array.from(select.options).forEach((option, index) => {
      if (option.hidden || option.disabled || !`${option.label} ${option.value}`.toLowerCase().includes(query)) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.className = 'ui-select-option';
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(option.selected));
      const label = document.createElement('span');
      const split = options.searchable ? option.label.lastIndexOf(' · ') : -1;
      label.textContent = split < 0 ? option.label : option.label.slice(0, split);
      if (split >= 0) {
        const sub = document.createElement('span');
        sub.className = 'ui-select-sub';
        sub.textContent = option.label.slice(split + 3);
        label.appendChild(sub);
      }
      button.appendChild(icon(Check));
      button.appendChild(label);
      button.onclick = () => choose(index);
      entries.push({ button, index });
    });
    list.replaceChildren(...entries.map(({ button }) => button));
    empty.hidden = entries.length > 0;
  }

  function close() {
    menu.hidden = true;
    activeEvents?.abort();
    activeEvents = undefined;
    sync();
  }

  function position() {
    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? document.documentElement.clientWidth);
    const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
    const below = bottom - rect.bottom - 12;
    const above = rect.top - top - 12;
    const flip = below < 260 && above > below;
    const availableWidth = Math.max(0, right - left - 16);
    const maxWidth = Math.min(Math.max(360, rect.width), availableWidth);
    Object.assign(menu.style, {
      minWidth: `${Math.min(maxWidth, Math.max(rect.width, search ? 280 : 168))}px`,
      maxWidth: `${maxWidth}px`,
      width: search ? `${Math.min(maxWidth, Math.max(rect.width, 300))}px` : 'max-content',
      maxHeight: `${Math.max(0, Math.min(320, flip ? above : below))}px`,
      top: flip ? 'auto' : `${rect.bottom + 4}px`,
      bottom: flip ? `${document.documentElement.clientHeight - rect.top + 4}px` : 'auto',
    });
    const width = menu.getBoundingClientRect().width;
    menu.style.left = `${Math.max(left + 8, Math.min(rect.left, right - width - 8))}px`;
  }

  function open(fromKeyboard = false) {
    if (!menu.hidden || select.disabled) return;
    if (search) search.value = '';
    menu.hidden = false;
    sync();
    position();
    const active = entries.find(entry => entry.index === select.selectedIndex)?.button ?? entries[0]?.button;
    (search ?? (fromKeyboard ? active : undefined) ?? list).focus({ preventScroll: true });
    activeEvents = new AbortController();
    const { signal } = activeEvents;
    document.addEventListener('pointerdown', event => { if (!event.composedPath().includes(wrapper)) close(); }, { signal });
    window.addEventListener('resize', close, { signal });
    window.addEventListener('scroll', event => {
      if (event.target instanceof Node && event.target.contains(trigger)) close();
    }, { capture: true, signal });
    window.visualViewport?.addEventListener('resize', position, { signal });
    window.visualViewport?.addEventListener('scroll', position, { signal });
  }

  trigger.onclick = event => menu.hidden ? open(event.detail === 0) : close();
  search?.addEventListener('input', render);
  wrapper.addEventListener('focusout', event => {
    if (!menu.hidden && event.relatedTarget instanceof Node && !wrapper.contains(event.relatedTarget)) close();
  });
  wrapper.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const key = event.key;
    if (menu.hidden) {
      if (key === 'ArrowDown' || key === 'ArrowUp') { event.preventDefault(); open(true); }
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.focus({ preventScroll: true });
      return;
    }
    if (key === 'Enter' && event.target === search) {
      event.preventDefault();
      if (entries[0]) choose(entries[0].index);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key) || ((key === 'Home' || key === 'End') && event.target === search)) return;
    event.preventDefault();
    const current = entries.findIndex(({ button }) => button === document.activeElement);
    const last = entries.length - 1;
    const next = key === 'Home' ? 0 : key === 'End' ? last : key === 'ArrowDown' ? Math.min(last, current + 1) : current < 0 ? last : current - 1;
    if (next < 0 && search) search.focus();
    else entries[Math.max(0, next)]?.button.focus();
  });
  select.addEventListener('change', sync);
  sync();
  return { trigger, sync, open, close, destroy() {
    close();
    select.removeEventListener('change', sync);
    wrapper.remove();
    select.hidden = wasHidden;
  } };
}
