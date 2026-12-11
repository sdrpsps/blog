import React from 'react';
import { createRoot } from 'react-dom/client';
import { PreviewParts } from '../lib/widget-preview-parts.ts';
import { compileWidgetModule, executeWidgetModule, resolveWidgetExport } from '../lib/widget-compiler.ts';

class WidgetBoundary extends React.Component<React.PropsWithChildren<{ onError: (error: Error) => void }>, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { this.props.onError(error); }
  render() {
    return this.state.failed ? React.createElement('p', { role: 'alert' }, '交互组件无法显示。') : this.props.children;
  }
}

function start() {
  if (window === window.top || window.origin !== 'null') return;
  const script = document.currentScript as HTMLScriptElement | null;
  const { parentOrigin, token } = script?.dataset ?? {};
  const root = document.getElementById('root');
  if (!parentOrigin || !token || !root || new URL(parentOrigin).origin !== parentOrigin) return;

  const send = (type: string, extra?: object) => parent.postMessage({ type, token, ...extra }, parentOrigin);
  const report = () => send('widget:resize', { height: Math.ceil(root.getBoundingClientRect().height) });
  new ResizeObserver(report).observe(root);
  let mounted = false;
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== parent || event.origin !== parentOrigin || mounted) return;
    const data = event.data;
    if (data?.type !== 'widget:mount' || data.token !== token) return;
    const { code, css, exportName, props, separateParts } = data.payload ?? {};
    if (typeof code !== 'string' || code.length > 100_000 || typeof css !== 'string' || css.length > 50_000
      || (exportName !== undefined && typeof exportName !== 'string')
      || (separateParts !== undefined && typeof separateParts !== 'boolean')
      || !props || typeof props !== 'object' || Array.isArray(props)
      || !Object.values(props).every(value => typeof value === 'string')) return;
    mounted = true;
    let exports: string[] | undefined;
    try {
      const module = executeWidgetModule(compileWidgetModule(code), React);
      const functionNames = typeof module === 'function' ? ['default'] : module && typeof module === 'object'
        ? Object.entries(module).filter(([, value]) => typeof value === 'function').map(([name]) => name) : [];
      const componentNames = functionNames.filter(name => name === 'default' || /^[A-Z]/.test(name));
      exports = componentNames.length ? componentNames : functionNames;
      const component = resolveWidgetExport(module, exportName) as React.ComponentType<Record<string, string>>;
      const styles = document.createElement('style');
      styles.textContent = css;
      document.head.appendChild(styles);
      const preview = separateParts === true && !exportName && typeof component === 'function' && !component.prototype?.isReactComponent
        ? React.createElement(PreviewParts, { component: component as React.FC<Record<string, string>>, props })
        : React.createElement(component, props);
      createRoot(root).render(React.createElement(WidgetBoundary, {
        onError: error => send('widget:error', { message: error.message || '组件渲染异常', exports }),
      }, preview));
      send('widget:loaded', { exports });
      requestAnimationFrame(report);
    } catch (error) {
      const message = document.createElement('p');
      message.setAttribute('role', 'alert');
      const reason = error instanceof Error ? error.message : '未知错误';
      message.textContent = '交互组件无法加载：' + reason;
      send('widget:error', { message: reason, exports });
      root.replaceChildren(message);
      report();
    }
  });
  send('widget:ready');
}

start();
