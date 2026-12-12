const theme = `
    :root { color-scheme: light dark; --bg-grouped: #FAF6F0; --bg-cell: #FFFFFF; --bg-elevated: #FFFDF9;
      --label: #1F1A17; --label-2: #5C4D44; --label-3: #6B5B51; --accent: #C85A32; --accent-fill: #B84B24;
      --accent-on-fill: #FFFFFF; --accent-text: #A9411D; --separator: rgba(56,44,37,.08); --separator-strong: rgba(56,44,37,.16);
      --scrollbar-thumb: rgba(56, 44, 37, 0.16);
      --scrollbar-thumb-hover: rgba(56, 44, 37, 0.30);
      --scrollbar-thumb-active: rgba(56, 44, 37, 0.44); }
    @media (prefers-color-scheme: dark) {
      :root { --bg-grouped: #141210; --bg-cell: #1E1B18; --bg-elevated: #26221E;
        --label: #F5EFE8; --label-2: #C2B5AA; --label-3: #A39589; --accent: #F08A5D; --accent-fill: #F08A5D;
        --accent-on-fill: #141210; --accent-text: #F49B74; --separator: rgba(245,239,232,.09); --separator-strong: rgba(245,239,232,.18);
        --scrollbar-thumb: rgba(245, 239, 232, 0.16);
        --scrollbar-thumb-hover: rgba(245, 239, 232, 0.30);
        --scrollbar-thumb-active: rgba(245, 239, 232, 0.44); }
    }
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; color: var(--label); background: var(--bg-elevated); overflow-wrap: anywhere;
      font: 1rem/1.55 system-ui, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; }
    #root { display: flow-root; }
    body[data-stage] { background: var(--bg-grouped); }
    body[data-stage] #root { padding: 1rem; }
    #root > p { padding-inline: 1rem; color: var(--label-2); }
    #root .widget-preview-parts { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.75rem; }
    #root .widget-preview-part { display: grid; gap: 0.65rem; min-width: 0; }
    #root .widget-preview-part-head { display: flex; align-items: center; gap: 0.65rem; min-width: 0; }
    #root .widget-preview-part-label {
      padding: 0.2rem 0.6rem; border: 1px solid var(--separator-strong); border-radius: 999px;
      background: var(--bg-cell); color: var(--label-2);
      font: 600 0.75rem/1.4 "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
      min-width: 0; overflow-wrap: anywhere;
    }
    #root .widget-preview-part-rule { flex: 1 0 1rem; height: 1px; background: var(--separator-strong); }
    button, input, select, textarea, summary { font: inherit; color: inherit; min-width: 44px; min-height: 44px; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    @media (hover: hover) and (pointer: fine) {
      @media (prefers-contrast: more) {
        :root {
          --scrollbar-thumb: color-mix(in srgb, var(--label) 55%, transparent);
          --scrollbar-thumb-hover: color-mix(in srgb, var(--label) 68%, transparent);
          --scrollbar-thumb-active: var(--label);
        }
      }
      @media not (forced-colors: active) {
        ::-webkit-scrollbar { width: 10px; height: 10px; }
        ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
        ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
        ::-webkit-scrollbar-thumb {
          background-color: var(--scrollbar-thumb); border-radius: 999px; border: 3px solid transparent;
          background-clip: content-box; min-height: 28px; min-width: 28px;
        }
        ::-webkit-scrollbar-thumb:hover { background-color: var(--scrollbar-thumb-hover); border-width: 2px; }
        ::-webkit-scrollbar-thumb:active { background-color: var(--scrollbar-thumb-active); border-width: 2px; }
        @supports not selector(::-webkit-scrollbar) {
          * { scrollbar-width: thin; scrollbar-color: var(--scrollbar-thumb) transparent; }
        }
      }
    }
  `;

let runtimeSource: Promise<string> | undefined;
function getRuntime() {
  return runtimeSource ??= fetch('/widget-runtime.js').then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }).catch(error => {
    runtimeSource = undefined;
    throw error;
  });
}

interface PreviewPayload {
  code: string;
  css: string;
  exportName?: string;
  separateParts?: boolean;
  props: Record<string, string>;
}
interface PreviewCallbacks {
  stage?: boolean;
  onLoaded?: (exports: string[]) => void;
  onError?: (message: string, exports?: string[]) => void;
  onResize?: (height: number) => void;
}

export function createWidgetPreviewHost(frame: HTMLIFrameElement, callbacks: PreviewCallbacks = {}) {
  const origin = location.origin;
  let current: { token: string; payload: PreviewPayload; sent: boolean } | undefined;
  let revision = 0;
  let destroyed = false;
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';

  function receive(event: MessageEvent) {
    const data = event.data;
    if (!current || event.origin !== 'null' || event.source !== frame.contentWindow || data?.token !== current.token) return;
    if (data.type === 'widget:ready' && !current.sent) {
      current.sent = true;
      frame.contentWindow?.postMessage({ type: 'widget:mount', token: current.token, payload: current.payload }, '*');
      return;
    }
    if (!current.sent) return;
    const exports = Array.isArray(data.exports) ? data.exports.filter((name: unknown): name is string => typeof name === 'string') : undefined;
    if (data.type === 'widget:loaded') callbacks.onLoaded?.(exports ?? []);
    if (data.type === 'widget:error' && typeof data.message === 'string') callbacks.onError?.(data.message, exports);
    if (data.type === 'widget:resize' && Number.isFinite(data.height)) {
      callbacks.onResize?.(Math.min(4000, Math.max(40, Math.ceil(data.height))));
    }
  }
  window.addEventListener('message', receive);

  return {
    async render(payload: PreviewPayload) {
      if (destroyed) return;
      const version = ++revision;
      current = undefined;
      try {
        const code = await getRuntime();
        if (destroyed || revision !== version) return;
        const token = crypto.randomUUID();
        const nonce = crypto.randomUUID();
        const csp = `default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
        current = { token, payload, sent: false };
        frame.srcdoc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${theme}</style></head><body${callbacks.stage ? ' data-stage' : ''}><div id="root"></div><script nonce="${nonce}" data-parent-origin="${origin}" data-token="${token}">${code}</script></body></html>`;
      } catch {
        if (!destroyed && revision === version) callbacks.onError?.('交互组件运行环境载入失败，请重新运行。');
      }
    },
    destroy() {
      destroyed = true;
      current = undefined;
      window.removeEventListener('message', receive);
      frame.removeAttribute('srcdoc');
    },
  };
}
