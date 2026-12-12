import { parse, type Expression, type Node } from 'acorn';
import { transform } from 'sucrase';
import { componentProps, parseComponents, type ComponentBuild } from './component-markdown.ts';

// Syntax and module validation only. Never evaluate an article in the Worker.
export function compileModule(code: string) {
  let compiled: string;
  let tree;
  try {
    compiled = transform(code, {
      transforms: ['typescript', 'jsx', 'imports'], jsxRuntime: 'classic', production: true,
      disableESTransforms: true, keepUnusedImports: true,
    }).code;
    tree = parse(compiled, { ecmaVersion: 'latest' });
  } catch (error) {
    throw new Error(`无法编译 TSX：${error instanceof Error ? error.message : '语法错误'}`);
  }
  const names = new Set<string>();
  const constants = new Set<string>();
  const declarations = new Set<string>();
  const assigned = new Set<string>();
  const isValue = (expr: Expression) => {
    if (expr.type === 'Identifier') return constants.has(expr.name);
    if (expr.type === 'MemberExpression' && expr.object.type === 'Identifier' && expr.object.name === 'exports'
      && expr.property.type === 'Identifier') return constants.has(expr.property.name);
    if (expr.type === 'CallExpression' && expr.callee.type === 'MemberExpression'
      && expr.callee.property.type === 'Identifier' && expr.callee.property.name === 'createElement') return true;
    return ['Literal', 'ObjectExpression', 'ArrayExpression', 'TemplateLiteral', 'BinaryExpression'].includes(expr.type);
  };
  for (const statement of tree.body) {
    if ((statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') && statement.id) {
      declarations.add(statement.id.name);
    }
    if (statement.type === 'VariableDeclaration') {
      for (const { id, init } of statement.declarations) {
        if (id.type !== 'Identifier') continue;
        declarations.add(id.name);
        if (statement.kind === 'const' && init && isValue(init)) constants.add(id.name);
      }
    }
  }
  for (const statement of tree.body) {
    if (statement.type !== 'ExpressionStatement') continue;
    const expr = statement.expression;
    if (expr.type !== 'AssignmentExpression' || expr.operator !== '=') continue;
    const left = expr.left;
    if (left.type !== 'MemberExpression' || left.computed || left.object.type !== 'Identifier' || left.property.type !== 'Identifier') continue;
    if (left.object.name !== 'exports' || left.property.name === '__esModule') continue;
    const name = left.property.name;
    if (assigned.has(name)) throw new Error(`组件导出重复：${name}`);
    assigned.add(name);
    if (expr.right.type === 'Identifier' && !declarations.has(expr.right.name)) {
      throw new Error(`导出的标识未定义：${expr.right.name}`);
    }
    if (!isValue(expr.right)) names.add(name);
  }
  function checkImports(node: Node) {
    if (node.type === 'CallExpression') {
      const { callee, arguments: args } = node as import('acorn').CallExpression;
      if (callee.type === 'Identifier' && callee.name === 'require') {
        const name = args[0]?.type === 'Literal' ? args[0].value : '动态模块';
        if (name !== 'react') throw new Error(`不支持的导入：${name}。只支持 React，样式请写入文末 CSS 定义。`);
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => { if (child?.type) checkImports(child); });
      else if (value?.type) checkImports(value);
    }
  }
  checkImports(tree);
  if (!names.size) throw new Error('请提供默认或命名 React 组件导出。');
  const exports = [...names].filter(name => name !== 'default');
  if (names.has('default')) exports.unshift('default');
  return { compiled, exports };
}

export function compileComponents(markdown: string, parsed?: ReturnType<typeof parseComponents>): ComponentBuild {
  const modules: ComponentBuild['modules'] = Object.create(null);
  if (!markdown.includes('react-component')) return { modules, diagnostics: [] };
  const { refs, blocks, diagnostics: syntax } = parsed ?? parseComponents(markdown);
  const diagnostics = [...syntax];
  const definitions = new Map<string, Partial<Record<'code' | 'css', typeof blocks[number]>>>();
  for (const block of blocks) {
    const { name, file, line } = block;
    const definition = definitions.get(name) ?? {};
    if (definition[file]) diagnostics.push({ severity: 'error', name, line, message: `${file === 'code' ? 'TSX' : 'CSS'} 定义重复。` });
    definition[file] = block;
    definitions.set(name, definition);
  }
  for (const ref of refs) {
    if (!definitions.has(ref.name)) diagnostics.push({ severity: 'error', name: ref.name, line: ref.line, message: '缺少组件定义。' });
  }
  for (const [name, { code, css }] of definitions) {
    const line = (code ?? css)!.line;
    const usages = refs.filter(ref => ref.name === name);
    if (!usages.length) diagnostics.push({ severity: 'warning', name, line, message: '正文未引用此组件。' });
    if (diagnostics.some(d => d.severity === 'error' && d.name === name)) continue;
    try {
      if (!code) throw new Error('缺少 TSX 定义。');
      const result = compileModule(code.value);
      for (const ref of usages) {
        const key = componentProps(ref.query).export || 'default';
        if (!result.exports.includes(key)) diagnostics.push({ severity: 'error', name, line: ref.line, message: `找不到组件导出：${key}` });
      }
      if (usages.length) modules[name] = { compiled: result.compiled, css: css?.value ?? '' };
    } catch (error) {
      diagnostics.push({ severity: 'error', name, line, message: error instanceof Error ? error.message : '编译失败。' });
    }
  }
  const build = { modules, diagnostics };
  if (new TextEncoder().encode(JSON.stringify(build)).length > 1_000_000) {
    return { modules: {}, diagnostics: [{ severity: 'error', line: 1, name: '', message: '组件编译结果过大，请精简源码。' }] };
  }
  return build;
}
