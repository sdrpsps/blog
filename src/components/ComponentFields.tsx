import { useState } from 'react';
import { componentName, componentProps, type Reference } from '../lib/component-markdown';
import { componentChoices, type ArticleComponents } from '../lib/admin/article-components';
import { EditorSelect } from './EditorControls';
import { ComponentIcon } from './ComponentToolbar';

interface Props {
  library: ArticleComponents;
  initial?: Reference;
  apply: (ref: Reference, create: boolean) => void;
  cancel: () => void;
}

// The article is already a form. These fields only edit the local reference.
export function ComponentFields({ library, initial, apply, cancel }: Props) {
  const [choices] = useState(() => {
    const items = componentChoices(library);
    const key = componentProps(initial?.query ?? '').export;
    const current = initial && (key && key !== 'default' ? `${initial.name}/${key}` : initial.name);
    if (current && !items.has(current)) items.set(current, current);
    return { items, current };
  });
  const [create, setCreate] = useState(!choices.items.size);
  const [value, setValue] = useState(choices.current || choices.items.keys().next().value || '');
  const [name, setName] = useState('');
  const [caption, setCaption] = useState(initial?.caption ?? '');
  const [query, setQuery] = useState(() => {
    const params = new URLSearchParams(initial?.query);
    params.delete('export');
    return params.toString();
  });
  const [error, setError] = useState('');
  function submit() {
    const [id, ...path] = create ? [name.trim()] : value.split('/');
    if (!componentName.test(id)) return setError('标识须为 1–49 位小写字母、数字或连字符，不能以连字符开头。');
    if (create && library.sources.has(id)) return setError('该标识已存在，请使用已有组件或换一个标识。');
    const params = new URLSearchParams(query.trim());
    if (params.has('export')) return setError('请直接选择组件，引用参数中无需填写 export。');
    const ref = new URLSearchParams();
    if (path.length) ref.set('export', path.join('/'));
    params.forEach((v, k) => ref.append(k, v));
    apply({ name: id, caption: caption.trim(), query: ref.toString() }, create);
  }
  return <div className="component-fields" role="group" aria-label={initial ? '编辑引用' : '插入 React 组件'} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); cancel(); }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); submit(); }
  }}>
    <div className="component-fields-heading">
      <ComponentIcon />{initial ? '编辑引用' : '插入 React 组件'}
      {choices.items.size > 0 && !initial && <div className="ui-segmented" role="group" aria-label="组件来源">
        <button type="button" aria-pressed={!create} onClick={() => { setCreate(false); setError(''); }}>使用已有</button>
        <button type="button" aria-pressed={create} onClick={() => { setCreate(true); setError(''); }}>新建</button>
      </div>}
    </div>
    <div className="component-field-row">
      {create ? <label>组件标识<input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={49} placeholder="例如 word-counter" /></label> :
        <div className="component-choice">选择组件
          <EditorSelect searchable aria-label="选择组件" value={value} onChange={event => setValue(event.target.value)}>
            {[...choices.items].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </EditorSelect>
        </div>}
      <label>引用参数<input value={query} onChange={e => setQuery(e.target.value)} maxLength={1000} placeholder="例如 text=ABCD" /></label>
      <label>图注<input value={caption} onChange={e => setCaption(e.target.value)} maxLength={200} placeholder="选填" /></label>
    </div>
    <div className="editor-actions">
      {error && <span role="alert" className="tool-danger">{error}</span>}
      <button type="button" className="tool-btn" onClick={cancel}>取消</button>
      <button type="button" className="btn-primary btn-sm" onClick={submit}>{initial ? '更新引用' : create ? '创建并编写' : '插入组件'}</button>
    </div>
  </div>;
}
