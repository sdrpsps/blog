import { transform } from 'sucrase';

export function compileWidgetModule(code: string) {
  return transform(code, {
    transforms: ['typescript', 'jsx', 'imports'],
    jsxRuntime: 'classic',
    production: true,
    disableESTransforms: true,
  }).code;
}

// Only called by the opaque-origin frame (or with trusted test fixtures).
export function executeWidgetModule(compiled: string, reactModule: typeof import('react')) {
  const module: { exports: unknown } = { exports: {} };
  const require = (name: string) => {
    if (name === 'react') return reactModule;
    if (name.endsWith('.css')) return {};
    throw new Error(`不支持的导入：${name}。只支持 React，CSS 请单独填写。`);
  };
  new Function('module', 'exports', 'require', 'React', compiled)(module, module.exports, require, reactModule);
  return module.exports;
}

export function resolveWidgetExport(module: unknown, name?: string) {
  if (!name && typeof module === 'function') return module;
  if (module && (typeof module === 'object' || typeof module === 'function')) {
    const exports = module as Record<string, unknown>;
    const component = Object.hasOwn(exports, name || 'default') ? exports[name || 'default'] : undefined;
    if (typeof component === 'function') return component;
  }
  throw new Error(name ? `找不到组件导出：${name}` : '请提供默认 React 组件导出。');
}
