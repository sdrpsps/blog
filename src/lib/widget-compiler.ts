import { transform } from 'sucrase';

export function compileWidgetModule(code: string) {
  return transform(code, {
    transforms: ['typescript', 'jsx', 'imports'],
    jsxRuntime: 'classic',
    production: true,
    disableESTransforms: true,
  }).code;
}

export class WidgetValidationError extends Error {}

export function validateWidgetCode(code: string) {
  let compiled: string;
  try {
    compiled = compileWidgetModule(code);
  } catch (error) {
    const detail = error instanceof Error ? error.message : '语法错误';
    throw new WidgetValidationError(`无法编译 TSX：${detail}`);
  }

  const names = new Set<string>();
  // Keep quoted literals as whole tokens so their contents cannot look like assignments or calls.
  const tokens = compiled.match(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|`(?:\\[\s\S]|[^`\\])*`|[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*|===?|=>|[^\s]/gu)
    ?.filter(token => !token.startsWith('//') && !token.startsWith('/*')) ?? [];
  for (const [index, token] of tokens.entries()) {
    if (tokens[index - 1] === '.') continue;
    const next = tokens[index + 1];
    const name = tokens[index + 2];
    const operator = tokens[index + 3];
    if (token === 'require' && next === '(') {
      const literal = name?.match(/^(['"])([\s\S]*)\1$/);
      if (literal && (operator === ')' || operator === ',')) {
        const module = literal[2];
        if (module !== 'react' && !module.endsWith('.css')) {
          throw new WidgetValidationError(`不支持的导入：${module}。只支持 React，CSS 请单独填写。`);
        }
      }
    }
    if (next !== '.' || operator !== '=') continue;
    if (token === 'module' && name === 'exports') names.add('default');
    if (token === 'exports' && name !== '__esModule' && /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name)) {
      names.add(name);
    }
  }
  if (!names.size) throw new WidgetValidationError('请提供默认或命名 React 组件导出。');
  const exports = [...names].filter(name => name !== 'default');
  if (names.has('default')) exports.unshift('default');
  return { compiled, exports };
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
