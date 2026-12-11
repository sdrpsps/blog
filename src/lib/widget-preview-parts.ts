import React from 'react';

const containers = new Set(['div', 'section', 'article', 'main', 'aside']);
const memo = Symbol.for('react.memo');
const forwardRef = Symbol.for('react.forward_ref');
const isComponent = (type: unknown) => typeof type === 'function' || (typeof type === 'object' && type !== null && '$$typeof' in type && (type.$$typeof === memo || type.$$typeof === forwardRef));

function componentName(type: unknown): string | undefined {
  if (typeof type === 'function') {
    const displayName = 'displayName' in type && type.displayName;
    return (typeof displayName === 'string' && displayName) || type.name || undefined;
  }
  if (!type || typeof type !== 'object') return;
  if ('displayName' in type && typeof type.displayName === 'string' && type.displayName) return type.displayName;
  if ('$$typeof' in type && type.$$typeof === memo && 'type' in type) return componentName(type.type);
  if ('$$typeof' in type && type.$$typeof === forwardRef && 'render' in type) return componentName(type.render);
}

export function separateCompositePreview(rendered: React.ReactNode): React.ReactNode {
  if (!React.isValidElement<{ children?: React.ReactNode; className?: string }>(rendered)) return rendered;
  const fragment = rendered.type === React.Fragment;
  if (!fragment && !(typeof rendered.type === 'string' && containers.has(rendered.type))) return rendered;
  const children = React.Children.toArray(rendered.props.children);
  if (children.length < 2 || !children.every((child): child is React.ReactElement => React.isValidElement(child) && isComponent(child.type))) return rendered;

  const parts = children.map((child, index) => React.createElement('section', { key: child.key ?? index, className: 'widget-preview-part' },
    React.createElement('div', { className: 'widget-preview-part-head' },
      React.createElement('span', { className: 'widget-preview-part-label' }, componentName(child.type) ?? `组件 ${index + 1}`),
      React.createElement('span', { className: 'widget-preview-part-rule', 'aria-hidden': true })),
    child));
  return fragment
    ? React.createElement('div', { className: 'widget-preview-parts' }, parts)
    : React.cloneElement(rendered, { className: [rendered.props.className, 'widget-preview-parts'].filter(Boolean).join(' ') }, parts);
}

export function PreviewParts({ component, props }: { component: React.FC<Record<string, string>>; props: Record<string, string> }) {
  // This function is fixed for the lifetime of the preview frame and renders in the current React fiber.
  return separateCompositePreview(component(props) as React.ReactNode);
}
