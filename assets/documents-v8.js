'use strict';

const hubDocs = (() => {
  const limit = 60000;
  let current, timer, dirty = false, writing = false, initialized = false, previousList;
  const order = (a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

  function init() {
    if (initialized) return;
    initialized = true;
    // Only static markup goes here. Document content is inserted as text or through the shared Markdown renderer.
    $('documents-page').innerHTML = `
      <header class="page-header">
        <div><h1 id="documents-heading">Documents</h1><p>Collect ideas and give agents context for their work.</p></div>
        <button type="button" class="primary" id="doc-new"><span aria-hidden="true">＋</span> New document</button>
      </header>
      <div class="docs-layout">
        <aside class="panel docs-library" aria-label="Document library">
          <button type="button" id="doc-library-toggle" aria-controls="doc-library" aria-expanded="true">Library
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div id="doc-library">
            <div class="docs-filters">
              <label><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
                <input id="doc-search" type="search" aria-label="Search documents" placeholder="Search documents" autocomplete="off">
              </label>
              <select id="doc-filter" aria-label="Filter documents by project"></select>
            </div>
            <div id="doc-list"></div>
          </div>
        </aside>
        <section class="panel docs-editor" aria-label="Document editor">
          <div class="docs-controls">
            <label><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19V5h7l2 3h9v11H3z"/></svg>
              <input id="doc-project" aria-label="Document project" placeholder="Add a project" list="doc-projects" maxlength="60" autocomplete="off">
            </label>
            <datalist id="doc-projects"></datalist>
            <button type="button" id="doc-pin" class="icon-button" title="Pin document" aria-label="Pin document" aria-pressed="false">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3l7 7m-2-2-5 6-1 5-8-8 5-1 6-5M9 15l-6 6"/></svg>
            </button>
            <button type="button" id="doc-download" class="icon-button" title="Download Markdown" aria-label="Download Markdown">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
            </button>
            <button type="button" id="doc-delete" class="icon-button" title="Delete document" aria-label="Delete document">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 5v5m4-5v5"/></svg>
            </button>
          </div>
          <input id="doc-title" aria-label="Document title" maxlength="120" placeholder="Untitled document" autocomplete="off">
          <div class="docs-mode">
            <button type="button" id="doc-write" aria-pressed="true">Write</button>
            <button type="button" id="doc-read" aria-pressed="false">Preview</button>
            <small id="doc-count"></small>
          </div>
          <textarea id="doc-body" aria-label="Document body" placeholder="Write a note, paste a brief or outline your idea…&#10;&#10;You can use Markdown for headings, lists and links."></textarea>
          <div id="doc-preview" role="region" aria-label="Document preview" tabindex="0" hidden></div>
          <p id="doc-error" class="form-error" role="alert" hidden></p>
          <div class="docs-save">
            <span id="doc-status" role="status"></span>
            <button type="button" class="quiet" id="doc-save" aria-keyshortcuts="Control+s Meta+s">Save</button>
          </div>
          <div class="docs-use">
            <button type="button" class="secondary" id="doc-task">Use in task</button>
            <button type="button" class="primary" id="doc-prompt">Prompt agent</button>
          </div>
        </section>
      </div>
      <p class="docs-footnote">Notes stay in this browser. Attach one to a task or use Projects → Library → Share documents to make a copy searchable by project agents. Share again after editing. <button type="button" class="task-link" id="doc-library-link" hidden>Open project library</button></p>`;

    $('doc-new').onclick = () => open('');
    $('doc-library-link').onclick = () => {
      const project=matchingProject();
      if(project && (!dirty || save()))hubProjects.open(project.id,'Library');
    };
    $('doc-search').oninput = $('doc-filter').onchange = list;
    $('doc-library-toggle').onclick = () => expandLibrary($('doc-library-toggle').getAttribute('aria-expanded') !== 'true');
    $('doc-write').onclick = () => { preview(false); $('doc-body').focus(); };
    $('doc-read').onclick = () => preview(true);
    for (const id of ['doc-project','doc-title','doc-body']) $(id).oninput = changed;
    $('doc-pin').onclick = () => {
      setPin($('doc-pin').getAttribute('aria-pressed') !== 'true');
      changed();
      if (current?.id) save();
    };
    $('doc-save').onclick = () => save();
    $('doc-task').onclick = () => { if (save()) taskWithDoc(current.id); };
    $('doc-prompt').onclick = () => { if (save()) promptWithDoc(current.id); };
    $('doc-delete').onclick = remove;
    $('doc-download').onclick = download;
    window.addEventListener('keydown', event => {
      if (!$('documents-page').hidden && $('doc-title').getClientRects().length && !document.querySelector('dialog[open]') &&
          (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        save();
      }
    });
    window.addEventListener('beforeunload', event => {
      if (dirty) { event.preventDefault(); event.returnValue = true; }
    });
  }

  function expandLibrary(expand) {
    $('doc-library-toggle').setAttribute('aria-expanded', String(expand));
  }

  function list() {
    const docs = [...workspaceDocs()].sort(order);
    const filter = $('doc-filter');
    const prior = filter.value;
    const names = projectNames();
    const query = $('doc-search').value.trim().toLowerCase();
    const key = JSON.stringify([current?.id, query, prior, names, docs.map(d => [d.id, d.updatedAt])]);
    if (key === previousList) return;
    previousList = key;
    const projects = [...new Set(docs.map(d => d.project).filter(Boolean))].sort((a,b) => a.localeCompare(b));
    filter.replaceChildren(new Option('All projects', ''), ...projects.map(p => new Option(p, p)));
    if (projects.includes(prior)) filter.value = prior;
    $('doc-projects').replaceChildren(...names.map(p => new Option(p, p)));
    const matches = docs.filter(d => (!filter.value || d.project === filter.value) &&
      (!query || [d.title, d.project, d.body].some(text => text?.toLowerCase().includes(query))));
    const rows = [];
    const groups = new Map([null, ...projects, ''].map(p => [p, []]));
    for (const doc of matches) groups.get(doc.pinned ? null : doc.project || '').push(doc);
    for (const [project, items] of groups) {
      if (!items.length) continue;
      const heading = element('h2', project === null ? 'Pinned' : project || 'No project');
      heading.append(element('span', items.length));
      rows.push(heading);
      for (const doc of items) {
        const button = element('button');
        button.type = 'button';
        button.setAttribute('aria-pressed', String(doc.id === current?.id));
        button.append(element('strong', doc.title), element('span', doc.body.trim().slice(0,160)),
          element('small', [doc.pinned && doc.project, formatTime(doc.updatedAt)].filter(Boolean).join(' · ')));
        button.onclick = () => open(doc.id);
        rows.push(button);
      }
    }
    if (!rows.length) rows.push(element('p', docs.length ? 'No matching documents.' : 'Your first note will appear here. Pin your favorites to keep them at the top.', 'empty'));
    $('doc-list').replaceChildren(...rows);
  }

  function preview(show) {
    $('doc-read').setAttribute('aria-pressed', String(show));
    $('doc-write').setAttribute('aria-pressed', String(!show));
    $('doc-body').hidden = show;
    $('doc-preview').hidden = !show;
    $('doc-preview').replaceChildren();
    if (show) {
      const body = $('doc-body').value;
      $('doc-preview').append(body.length > limit ? element('p', 'Shorten this document to preview it.', 'muted') :
        body.trim() ? renderedResult(body) : element('p', 'Write something to see the preview.', 'muted'));
      $('doc-preview').scrollTop = 0;
    }
  }

  function setPin(value) {
    $('doc-pin').setAttribute('aria-pressed', String(value));
    $('doc-pin').title = value ? 'Unpin document' : 'Pin document';
  }

  function error(message = '') {
    $('doc-error').textContent = message;
    $('doc-error').hidden = !message;
  }

  function matchingProject() {
    const matches=state.projects?.filter(p=>p.name===$('doc-project').value.trim())||[];
    return matches.length===1 ? matches[0] : null;
  }
  function update() {
    $('doc-library-link').hidden=!matchingProject();
    const body = $('doc-body').value;
    const words = body.match(/\S+/g)?.length || 0;
    $('doc-count').textContent = words === 1 ? '1 word' : words.toLocaleString() + ' words';
    $('doc-delete').hidden = !current?.id;
    $('doc-save').disabled = !dirty;
    $('doc-download').disabled = !body;
    $('doc-task').disabled = $('doc-prompt').disabled = !words || body.length > limit;
    $('doc-status').textContent = dirty ? 'Unsaved changes' : current?.id ? 'Saved · ' + formatTime(current.updatedAt) : 'Autosaves with a title and text';
  }

  function changed() {
    clearTimeout(timer);
    dirty = true;
    update();
    const body = $('doc-body').value;
    error(body.length > limit ? 'This note is ' + (body.length-limit).toLocaleString() + ' characters over the 60,000 character limit. Shorten it to save.' : '');
    if (body.length <= limit && body.trim() && $('doc-title').value.trim()) timer = setTimeout(() => save(true), 850);
  }

  function load(doc) {
    clearTimeout(timer);
    dirty = false;
    current = doc || {};
    $('doc-title').value = doc?.title || '';
    $('doc-project').value = doc ? doc.project || '' : $('doc-filter').value;
    $('doc-body').value = doc?.body || '';
    $('doc-body').scrollTop = 0;
    setPin(Boolean(doc?.pinned));
    preview(false);
    error();
    update();
  }

  function save(automatic = false) {
    clearTimeout(timer);
    const latest = current?.id && workspaceDocs().find(d => d.id === current.id);
    if (!dirty && current?.id) {
      if (latest?.updatedAt === current.updatedAt) return true;
      render();
      error('This document changed elsewhere. Review the latest version before using it.');
      return false;
    }
    const title = $('doc-title').value.trim();
    const body = $('doc-body').value;
    if (body.length > limit) { changed(); return false; }
    if (!title || !body.trim()) {
      error(!title ? 'Add a title to save this document.' : 'Write a note before saving.');
      if (!title) $('doc-title').focus();
      else { preview(false); $('doc-body').focus(); }
      return false;
    }
    let id = current?.id;
    if (id && latest?.updatedAt !== current.updatedAt) {
      if (automatic) { error('This document changed elsewhere. Choose Save to keep your edits in a separate copy.'); return false; }
      if (!window.confirm('This document changed elsewhere. Save your edits as a separate copy?')) return false;
      id = undefined;
    }
    writing = true;
    try {
      current = saveWorkspaceDoc({id, title, body, project: $('doc-project').value.trim(),
        pinned: $('doc-pin').getAttribute('aria-pressed') === 'true'});
      if ($('doc-filter').value !== current.project) $('doc-filter').value = '';
      dirty = false;
      error();
      update();
      list();
      return true;
    } catch (failure) {
      error(failure.message);
      return false;
    } finally { writing = false; }
  }

  function remove() {
    if (!current?.id || !window.confirm('Delete “' + current.title + '” and its unsaved edits? This removes local links. Stop sharing separately in each project’s Library.')) return;
    writing = true;
    try {
      removeWorkspaceDoc(current.id);
      load([...workspaceDocs()].sort(order)[0]);
      list();
      expandLibrary(true);
    } catch (failure) { error(failure.message); }
    finally { writing = false; }
  }

  function download() {
    const file = new Blob([$('doc-body').value], {type: 'text/markdown;charset=utf-8'});
    const link = element('a');
    link.href = URL.createObjectURL(file);
    link.download = ($('doc-title').value.trim().replace(/[\\/:*?"<>|]/g, '-') || 'Untitled') + '.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function open(id) {
    init();
    if (!id || current?.id !== id) {
      if (dirty && !save() && !window.confirm('Discard unsaved changes to this document?')) return;
      const doc = id && workspaceDocs().find(d => d.id === id);
      if (id && !doc) { notice('Document unavailable in this browser.', true); return; }
      $('doc-search').value = '';
      if (id && $('doc-filter').value !== doc.project) $('doc-filter').value = '';
      load(doc);
      list();
    }
    expandLibrary(false);
    $('doc-title').focus();
  }

  function render() {
    init();
    if (writing) return;
    const docs = [...workspaceDocs()].sort(order);
    if (!current) load(docs[0]);
    else if (!dirty && current.id) {
      const latest = docs.find(d => d.id === current.id);
      if (!latest || latest.updatedAt !== current.updatedAt) load(latest || docs[0]);
    }
    list();
  }

  function reset() {
    if (!initialized) return;
    load();
    previousList = undefined;
    current = undefined;
    $('doc-search').value = $('doc-project').value = '';
    for (const id of ['doc-filter','doc-projects','doc-list']) $(id).replaceChildren();
    expandLibrary(true);
  }
  return {init, render, open, reset};
})();
