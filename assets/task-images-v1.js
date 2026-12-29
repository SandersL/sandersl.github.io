'use strict';

(() => {
  // The task list refreshes every few seconds. Share in-flight requests and
  // keep a bounded, in-memory cache of originals for this signed-in page.
  const cache = new Map(), pending = new Map();
  let bytes = 0;
  async function download(key) {
    const match = /^task-image:([\w-]+)\/([a-f0-9-]{36})$/.exec(key);
    if (!match) throw new Error('Invalid image reference.');
    const response = await window.taskHubPortal.fetch('/api/tasks/' + match[1] + '/images/' + match[2]);
    if (response.status === 401) window.taskHubPortal.end();
    if (!response.ok || !/^image\/(png|jpeg|gif|webp)$/i.test(response.headers.get('content-type'))) {
      throw new Error('Image unavailable.');
    }
    const file = await response.blob();
    cache.set(key, file);
    bytes += file.size;
    while (bytes > 32 * 1024 * 1024) {
      const first = cache.keys().next().value;
      bytes -= cache.get(first).size;
      cache.delete(first);
    }
    return file;
  }

  function source(key) {
    if (key.startsWith('data:')) return key;
    if (cache.has(key)) return cache.get(key);
    if (!pending.has(key)) pending.set(key, download(key).finally(() => pending.delete(key)));
    return pending.get(key);
  }

  const url = file => typeof file === 'string' ? file : URL.createObjectURL(file);
  function release(img) {
    if (img?.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
  }

  function openImage(file, thumb) {
    const dialog = document.createElement('dialog');
    dialog.className = 'image-viewer';
    dialog.setAttribute('aria-label', 'Image preview');
    dialog.innerHTML = '<div class="image-controls"><span></span>' +
      '<button class="quiet" type="button">Actual size</button>' +
      '<a class="secondary">Download</a>' +
      '<button class="icon-button" type="button" aria-label="Close image" autofocus>×</button></div>' +
      '<div class="image-canvas"><img></div>';
    const img = dialog.querySelector('img');
    const zoom = dialog.querySelector('.quiet');
    const save = dialog.querySelector('a');
    img.alt = thumb.alt;
    img.src = save.href = url(file);
    const type = typeof file === 'string' ? file.slice(5, file.indexOf(';')) : file.type;
    save.download = 'generated-image.' + type.split('/')[1].toLowerCase();
    dialog.querySelector('span').textContent = thumb.naturalWidth + ' × ' + thumb.naturalHeight;
    img.onclick = zoom.onclick = () => {
      const actual = dialog.classList.toggle('actual');
      zoom.textContent = actual ? 'Fit to screen' : 'Actual size';
    };
    dialog.querySelector('.icon-button').onclick = () => dialog.close();
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    dialog.onclose = () => {
      release(img);
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  async function load(button) {
    const alt = button.dataset.alt;
    button.disabled = true;
    button.textContent = 'Loading image…';
    const img = new Image();
    try {
      const file = await source(button.dataset.image);
      if (!button.isConnected) return;
      img.alt = alt;
      img.src = url(file);
      await img.decode();
      if (!button.isConnected) return release(img);
      button.replaceChildren(img);
      button.title = 'View full image';
      button.setAttribute('aria-label', 'Enlarge ' + alt);
      button.onclick = () => openImage(file, img);
    } catch {
      release(img);
      button.textContent = alt + ' · Image unavailable. Retry';
      button.onclick = () => load(button);
    } finally {
      button.disabled = false;
    }
  }

  // Don't fetch collapsed agent results or offscreen chat history.
  const visible = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      visible.unobserve(target);
      load(target);
    }
  }, { rootMargin: '160px' });
  const cleanup = new MutationObserver(changes => {
    for (const {removedNodes} of changes) for (const node of removedNodes) {
      if (node.isConnected || node.nodeType !== Node.ELEMENT_NODE) continue;
      for (const button of node.querySelectorAll('.result-image')) {
        visible.unobserve(button);
        release(button.querySelector('img'));
      }
    }
  });
  for (const id of ['task-detail', 'messages']) cleanup.observe(document.getElementById(id), {childList:true});

  function mount(content) {
    for (const slot of content.querySelectorAll('.result-image')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'result-image';
      button.dataset.image = slot.dataset.image;
      button.dataset.alt = button.textContent = slot.textContent;
      button.disabled = true;
      (slot.closest('a') || slot).replaceWith(button);
      visible.observe(button);
    }
  }
  window.taskImages = { mount };
})();
