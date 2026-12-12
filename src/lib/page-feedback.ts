// Let the browser own navigation. Only give slow same-site links a delayed, nonblocking status.
const navigation = (window as Window & { navigation?: EventTarget }).navigation;
navigation?.addEventListener('navigate', event => {
  const { destination, signal, hashChange, downloadRequest, formData } = event as Event & {
    destination: { url: string }; signal: AbortSignal; hashChange: boolean; downloadRequest: string | null; formData: FormData | null;
  };
  if (hashChange || downloadRequest != null || formData || new URL(destination.url).origin !== location.origin) return;
  const status = document.createElement('div');
  status.className = 'page-wait load-status is-loading';
  status.setAttribute('role', 'status');
  status.textContent = '正在打开页面…';
  const show = window.setTimeout(() => document.body.appendChild(status), 500);
  function clear() {
    clearTimeout(show);
    clearTimeout(expire);
    status.remove();
    window.removeEventListener('pagehide', clear);
  }
  const expire = window.setTimeout(clear, 15000);
  window.addEventListener('pagehide', clear);
  signal.addEventListener('abort', clear, { once: true });
});

// Keep decorative thumbnails quiet. Give an article image its own retry with the original alt text.
for (const image of document.querySelectorAll<HTMLImageElement>('main img[src]')) {
  if (image.closest('astro-island')) continue;
  const inArticle = image.matches('.prose img, .post-cover');
  function failed() {
    if (image.hidden) return;
    image.hidden = true;
    if (!inArticle) return;
    const status = document.createElement('span');
    status.className = 'load-status';
    status.setAttribute('role', 'status');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn-secondary btn-sm';
    retry.textContent = '重新载入';
    status.replaceChildren(image.alt ? `图片无法载入：${image.alt}` : '图片无法载入。', retry);
    (image.closest('a') ?? image).insertAdjacentElement('afterend', status);
    retry.onclick = () => {
      status.remove();
      image.hidden = false;
      image.src = image.src;
    };
  }
  image.addEventListener('error', failed);
  if (image.complete && !image.naturalWidth) failed();
}
