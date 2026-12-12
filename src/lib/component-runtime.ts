import React from 'react';
import { createRoot } from 'react-dom/client';
import type { ComponentBuild } from './component-markdown.ts';

type Module = ComponentBuild['modules'][string];
const factories = new WeakMap<Module, Function>();

// Trusted article code runs in the page. Shadow DOM scopes styles only.
export function executeModule(source: Module) {
  let factory = factories.get(source);
  if (!factory) {
    factory = new Function('exports', 'require', 'React', source.compiled);
    factories.set(source, factory);
  }
  const exports = Object.create(null);
  factory(exports, (name: string) => {
    if (name === 'react') return React;
    throw new Error(`不支持的导入：${name}`);
  }, React);
  return exports;
}

export function resolveExport(module: Record<string, unknown>, name = 'default') {
  const component = module[name];
  if (!Object.hasOwn(module, name) || typeof component !== 'function') throw new Error(`找不到组件导出：${name}`);
  return component as React.ComponentType<Record<string, string>>;
}

class Boundary extends React.Component<React.PropsWithChildren, { message?: string }> {
  state: { message?: string } = {};
  static getDerivedStateFromError(error: unknown) { return { message: error instanceof Error && error.message || '渲染失败。' }; }
  render() {
    return this.state.message ? React.createElement('p', { role: 'alert' }, `组件无法显示：${this.state.message}`) : this.props.children;
  }
}

export function createComponentHost(element: HTMLElement) {
  const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
  const base = document.createElement('style');
  base.textContent = `:host { display:block; min-width:0; color:var(--label); overflow-wrap:anywhere; font:1rem/1.55 system-ui,sans-serif; }
    *,*::before,*::after { box-sizing:border-box; } #root { display:flow-root; overflow-x:auto; }
    button,input,select,textarea { color:inherit; font:inherit; } button { cursor:pointer; min-width:44px; min-height:44px; }
    :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }`;
  const style = document.createElement('style');
  const container = document.createElement('div');
  container.id = 'root';
  shadow.replaceChildren(base, style, container);
  const root = createRoot(container);
  let generation = 0;
  let lastCode: string | undefined;
  let lastProps: string | undefined;
  return {
    run(source: Module | undefined, { export: name, ...props }: Record<string, string>, error?: string, force = true) {
      style.textContent = source?.css ?? '';
      const signature = JSON.stringify([name, props]);
      if (!force && source && source.compiled === lastCode && signature === lastProps) return;
      lastCode = source?.compiled;
      lastProps = signature;
      try {
        if (!source) throw new Error(error || '缺少组件定义。');
        const component = resolveExport(executeModule(source), name || 'default');
        root.render(React.createElement(Boundary, { key: ++generation }, React.createElement(component, props)));
      } catch (error) {
        root.render(React.createElement('p', { role: 'alert' }, error instanceof Error ? error.message : '组件无法加载。'));
      }
    },
    destroy() { queueMicrotask(() => root.unmount()); },
  };
}
