// Ignore late completions after a timeout or retry, including third-party iframe events.
export function loadRegion(target: HTMLElement, name: string, load: (signal: AbortSignal, attempt: number) => Promise<void>) {
  const status = document.createElement('div');
  status.className = 'load-status';
  status.setAttribute('role', 'status');
  target.insertAdjacentElement('beforebegin', status);
  let attempt = 0;
  function start() {
    const controller = new AbortController();
    const { signal } = controller;
    target.setAttribute('aria-busy', 'true');
    status.replaceChildren();
    const delay = window.setTimeout(() => {
      status.classList.add('is-loading');
      status.textContent = `正在载入${name}…`;
    }, 250);
    const timeout = window.setTimeout(() => finish(false), 15000);
    function finish(ok: boolean) {
      if (signal.aborted) return;
      clearTimeout(delay);
      clearTimeout(timeout);
      controller.abort();
      target.removeAttribute('aria-busy');
      if (ok) { status.remove(); return; }
      status.classList.remove('is-loading');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn-secondary btn-sm';
      retry.textContent = '重新载入';
      retry.addEventListener('click', start, { once: true });
      status.replaceChildren(`暂时无法载入${name}。`, retry);
    }
    load(signal, attempt++).then(() => finish(true), () => finish(false));
  }
  start();
}
