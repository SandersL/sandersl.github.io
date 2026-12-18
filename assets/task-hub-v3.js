'use strict';

const $ = id => document.getElementById(id);
const statusLabel = { queued: 'Queued', running: 'In progress', done: 'Done', completed: 'Done', failed: 'Failed', canceled: 'Canceled', cancelled: 'Canceled' };
const statusClass = { completed: 'done', canceled: 'failed', cancelled: 'failed' };
Object.assign(statusLabel, { suggested: 'Suggested', dismissed: 'Dismissed', discarded: 'Discarded' });
const filters = { queued: 'Queued', running: 'In progress', history: 'History', suggested: 'Suggestions' };
const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const portalSession = window.taskHubPortal;
let state = { tasks: [], agents: [], worker: {} };
let loaded = false;
let fingerprint = '';
let filter = '';
let selectedId = '';
let refreshVersion = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function badge(status) {
  const name = statusLabel[status];
  return element('span', name || status || 'Pending', `badge ${name ? statusClass[status] || status : ''}`);
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : formatter.format(date);
}

function agentName(id) {
  if (!id || id === 'auto') return 'Coordinator';
  return state.agents.find(agent => agent.id === id)?.name || id;
}

function notice(message = '', error = false) {
  const node = $('notice');
  node.hidden = !message;
  node.textContent = message;
  node.classList.toggle('error', error);
}

async function request(path, data) {
  const options = data === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  };
  const response = await (portalSession ? portalSession.fetch(path, options) : fetch(path, options));
  if (response.status === 401 || response.redirected) {
    if (portalSession) portalSession.end();
    else location.assign('/login');
    throw new Error('Please sign in again.');
  }
  const payload = response.headers.get('content-type')?.includes('json') ? await response.json() : {};
  if (!response.ok) throw new Error(payload.error || payload.message || 'The request did not complete. Please try again.');
  return payload;
}

function showPage(page) {
  $('tasks-page').hidden = page !== 'tasks';
  $('agents-page').hidden = page !== 'agents';
  for (const button of document.querySelectorAll('[data-page]')) {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function isHistory(task) {
  return !['queued', 'running', 'suggested'].includes(task.status);
}

function selectTask(id, scroll = false) {
  selectedId = id;
  for (const row of $('task-list').querySelectorAll('.task-row')) row.setAttribute('aria-pressed', String(row.dataset.task === selectedId));
  renderDetail();
  if (scroll && matchMedia('(max-width: 1000px)').matches) $('task-detail').scrollIntoView({ block: 'start' });
}

function renderTasks() {
  const totals = { queued: 0, running: 0, history: 0, suggested: 0 };
  for (const task of state.tasks) totals[isHistory(task) ? 'history' : task.status]++;
  for (const [name, count] of Object.entries(totals)) $(`count-${name}`).textContent = count;
  for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  $('task-list-heading').textContent = filters[filter] || 'All tasks';
  $('clear-filter').hidden = !filter;

  const list = $('task-list');
  const priorFocus = document.activeElement?.closest('.task-row')?.dataset.task;
  list.setAttribute('aria-busy', 'false');
  const tasks = state.tasks.filter(task => !filter || (filter === 'history' ? isHistory(task) : task.status === filter))
    .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
  if (!tasks.find(task => String(task.id) === selectedId)) selectedId = '';
  const rows = tasks.map(task => {
    const id = String(task.id);
    const row = element('button', null, 'task-row');
    row.type = 'button';
    row.dataset.task = id;
    row.setAttribute('aria-pressed', String(id === selectedId));
    const description = element('span');
    const owner = ['suggested', 'dismissed'].includes(task.status) ? 'Workflow Reviewer' : agentName(task.agent);
    const review = task.workflowReview;
    const progress = review ? (review.status === 'done' ? 'Reviewed' : 'Review ' + statusLabel[review.status].toLowerCase()) : '';
    description.append(element('strong', task.title || 'Untitled task'), element('small', [owner, formatTime(task.createdAt), progress].filter(Boolean).join(' · ')));
    row.append(description, badge(task.status));
    row.addEventListener('click', () => selectTask(id === selectedId ? '' : id, id !== selectedId));
    return row;
  });
  const empty = filter === 'suggested' ? 'No suggestions waiting. The Workflow Reviewer will add follow-ups here when it finds a process worth improving.' :
    filter ? 'No tasks in this view.' : 'No tasks yet. Select New task to queue your first one.';
  list.replaceChildren(...(rows.length ? rows : [element('p', empty, 'empty')]));
  if (priorFocus) rows.find(row => row.dataset.task === priorFocus)?.focus({ preventScroll: true });
  renderDetail();
}

function section(heading, ...content) {
  const node = element('section', null, 'detail-section');
  node.append(element('h3', heading), ...content);
  return node;
}

function renderedResult(text) {
  const content = element('div', null, 'rich-text');
  if (typeof window.renderTaskMarkdown === 'function') {
    // The parser escapes raw HTML and restricts links to HTTP and HTTPS.
    content.innerHTML = window.renderTaskMarkdown(text);
  } else {
    content.classList.add('plain');
    content.textContent = text;
  }
  return content;
}

function taskAction(task, operation, label, message) {
  const button = element('button', label, operation === 'approve' ? 'primary' : 'secondary');
  button.type = 'button';
  button.addEventListener('click', async () => {
    if (operation === 'discard' && !window.confirm('Discard this queued task? Its activity will remain in History for review.')) return;
    button.disabled = true;
    try {
      await request('/api/tasks/' + encodeURIComponent(task.id) + '/' + operation, {});
      await refresh(true);
      notice(message);
    } catch (error) {
      notice(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function relatedTask(task) {
  const button = element('button', null, 'secondary related-task');
  button.type = 'button';
  button.append(element('span', task.title), badge(task.status));
  button.addEventListener('click', () => {
    filter = '';
    renderTasks();
    selectTask(task.id, true);
    $('task-detail').scrollIntoView({ block: 'start' });
  });
  return button;
}

function workflowSection(task) {
  const review = task.workflowReview;
  const panel = section('Workflow review');
  if (review) panel.append(badge(review.status));
  if (review?.summary) panel.append(renderedResult(review.summary));
  if (review?.error) panel.append(element('p', review.error, 'plain'));
  if (!review || review.status === 'failed') {
    panel.append(taskAction(task, 'review', review ? 'Retry review' : 'Review workflow', 'Workflow review queued.'));
  }
  for (const id of review?.suggestionIds ?? []) {
    const suggestion = state.tasks.find(item => item.id === id);
    if (suggestion) panel.append(relatedTask(suggestion));
  }
  panel.classList.add('workflow');
  return panel;
}

function renderDetail() {
  const task = state.tasks.find(item => String(item.id) === selectedId);
  const detail = $('task-detail');
  detail.hidden = !task;
  $('task-layout').classList.toggle('has-detail', Boolean(task));
  if (!task) {
    detail.replaceChildren();
    return;
  }
  const openResults = new Set([...detail.querySelectorAll('.child-result[open]')].map(node => node.dataset.result));
  const heading = element('div', null, 'detail-heading');
  const close = element('button', '×', 'icon-button');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close task details');
  close.addEventListener('click', () => {
    const row = [...$('task-list').querySelectorAll('.task-row')].find(item => item.dataset.task === selectedId);
    selectTask('');
    row?.focus();
  });
  heading.append(element('h2', task.title || 'Untitled task'), close);
  const meta = element('div', null, 'detail-meta');
  const proposed = ['suggested', 'dismissed'].includes(task.status);
  meta.append(badge(task.status), element('span', [proposed ? 'Workflow Reviewer' : agentName(task.agent), formatTime(task.createdAt)].filter(Boolean).join(' · ')));
  const content = [heading, meta];
  if (task.description) content.push(section('Instructions', element('p', task.description, 'plain')));
  if (task.sourceTaskId) {
    const source = state.tasks.find(item => item.id === task.sourceTaskId);
    if (source) content.push(section('Suggested after', relatedTask(source)));
  }
  if (task.status === 'suggested') {
    const actions = element('div', null, 'task-actions');
    actions.append(taskAction(task, 'approve', 'Approve and queue', 'Follow-up queued.'),
      taskAction(task, 'dismiss', 'Dismiss', 'Suggestion dismissed.'));
    content.push(section('Your decision', element('p', 'The coordinator will start this follow-up only if you approve it.', 'plain'), actions));
  }
  if (task.status === 'queued') content.push(section('Queue', taskAction(task, 'discard', 'Discard task', 'Task discarded.')));
  if (task.attachments?.length) {
    const names = task.attachments.map(file => typeof file === 'string' ? file : file.name).filter(Boolean);
    if (names.length) content.push(section('Reference files', element('p', names.join(', '), 'plain')));
  }
  if (typeof task.result === 'string' && task.result) content.push(section('Result', renderedResult(task.result)));
  if (task.error) content.push(section('Run error', element('p', task.error, 'plain')));
  if (['done', 'failed', 'discarded'].includes(task.status)) content.push(workflowSection(task));
  if (task.children?.length) {
    const children = task.children.map((child, index) => {
      const card = element('div', null, 'child');
      const header = element('div', null, 'child-header');
      header.append(element('strong', agentName(child.agent || child.agentId)), badge(child.status));
      card.append(header);
      if (child.result) {
        const output = element('details', null, 'child-result');
        output.dataset.result = `${task.id}:${child.id || index}`;
        output.open = openResults.has(output.dataset.result);
        output.append(element('summary', 'View agent result'), renderedResult(child.result));
        card.append(output);
      } else if (child.error) card.append(element('p', child.error, 'plain'));
      return card;
    });
    content.push(section('Assigned agents', ...children));
  }
  if (task.events?.length) {
    const events = element('ol', null, 'steps');
    for (const event of task.events) {
      const item = element('li');
      const time = formatTime(event.at);
      if (time) item.append(element('time', time));
      if (event.message) item.append(element('span', event.message));
      events.append(item);
    }
    content.push(section('Activity', events));
  }
  if (task.status === 'failed' || task.status === 'done') {
    const retry = taskAction(task, 'retry', task.status === 'failed' ? 'Retry task' : 'Run again', 'Task queued again.');
    const retryContainer = element('div', null, 'detail-section');
    retryContainer.append(retry);
    content.push(retryContainer);
  }
  detail.replaceChildren(...content);
}

function addTags(card, label, items) {
  if (!items?.length) return;
  const group = element('div');
  const tags = element('div', null, 'tags');
  for (const item of items) tags.append(element('span', item, 'badge'));
  group.append(element('small', label), tags);
  card.append(group);
}

function renderAgents() {
  const list = $('agent-list');
  list.setAttribute('aria-busy', 'false');
  const cards = state.agents.map(agent => {
    const card = element('article', null, 'panel agent-card');
    card.append(element('h2', agent.name || agent.id));
    if (agent.description) card.append(element('p', agent.description));
    const capabilities = element('div', null, 'capabilities');
    addTags(capabilities, 'Skills', agent.skills);
    addTags(capabilities, 'Tools', agent.tools);
    if (capabilities.childElementCount) card.append(capabilities);
    if (agent.automaticOnly) {
      card.append(element('span', 'Runs automatically', 'badge done'));
      return card;
    }
    const use = element('button', 'Queue a task', 'secondary');
    use.type = 'button';
    use.addEventListener('click', () => openTask(agent.id === 'coordinator' ? 'auto' : agent.id));
    card.append(use);
    return card;
  });
  list.replaceChildren(...(cards.length ? cards : [element('p', 'No agents yet.', 'empty')]));
}

async function refresh(force = false) {
  const version = ++refreshVersion;
  try {
    const next = await request('/api/state');
    if (version !== refreshVersion) return;
    if (Array.isArray(next.tasks) && Array.isArray(next.agents)) {
      const key = JSON.stringify(next);
      if (!force && key === fingerprint) return;
      fingerprint = key;
      state = next;
      loaded = true;
      const active = Boolean(state.worker?.active);
      $('worker-dot').classList.toggle('running', active);
      $('worker-dot').classList.toggle('done', !active);
      $('worker-label').textContent = state.worker?.reviewing ? 'Reviewing workflow' : active ? 'Worker running' : 'Worker idle';
      renderTasks();
      renderAgents();
    } else {
      throw new Error('The dashboard did not receive task data.');
    }
  } catch (error) {
    if (version !== refreshVersion) return;
    notice(error.message, true);
    if (!loaded) {
      $('task-list').setAttribute('aria-busy', 'false');
      $('agent-list').setAttribute('aria-busy', 'false');
      $('task-list').replaceChildren(element('p', 'Could not load tasks. Retrying…', 'empty'));
      $('agent-list').replaceChildren(element('p', 'Could not load agents. Retrying…', 'empty'));
    }
  }
}

function openTask(agent = 'auto') {
  $('task-form').reset();
  $('task-form-error').hidden = true;
  const options = [new Option('Auto · let the coordinator decide', 'auto')];
  for (const spec of state.agents) if (!spec.automaticOnly && spec.id !== 'auto' && spec.id !== 'coordinator') options.push(new Option(spec.name || spec.id, spec.id));
  $('task-agent').replaceChildren(...options);
  $('task-agent').value = options.some(option => option.value === agent) ? agent : 'auto';
  $('task-dialog').showModal();
}

async function attachments() {
  const files = Array.from($('task-attachments').files);
  if (files.length > 4 || files.reduce((size, file) => size + file.size, 0) > 65536) throw new Error('Choose up to four files totaling 64 KiB.');
  if (files.some(file => !/\.(txt|md|csv|json|tsv)$/i.test(file.name))) throw new Error('Use TXT, Markdown, CSV, JSON, or TSV files.');
  return Promise.all(files.map(async file => ({ name: file.name, text: await file.text() })));
}

function handleForm(formId, dialogId, errorId, path, payload, success) {
  const form = $(formId);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const errorBox = $(errorId);
    errorBox.hidden = true;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const result = await request(path, await payload(new FormData(form)));
      $(dialogId).close();
      await refresh(true);
      success(result);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
}

for (const button of document.querySelectorAll('[data-page]')) button.addEventListener('click', () => showPage(button.dataset.page));
for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => {
  filter = filter === button.dataset.filter ? '' : button.dataset.filter;
  renderTasks();
});
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
$('clear-filter').addEventListener('click', () => { filter = ''; renderTasks(); });
$('new-task').addEventListener('click', () => openTask());
$('new-agent').addEventListener('click', () => {
  $('agent-form').reset();
  $('agent-form-error').hidden = true;
  $('agent-dialog').showModal();
});
$('agent-name').addEventListener('input', event => {
  if (!$('agent-id').dataset.custom) $('agent-id').value = event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
});
$('agent-id').addEventListener('input', event => { event.target.dataset.custom = event.target.value; });
$('agent-form').addEventListener('reset', () => { delete $('agent-id').dataset.custom; });
$('logout').addEventListener('click', async () => {
  try {
    await request('/api/logout', {});
    if (portalSession) portalSession.end();
    else location.assign('/login');
  } catch (error) {
    notice(error.message, true);
  }
});

handleForm('task-form', 'task-dialog', 'task-form-error', '/api/tasks', async data => ({
  title: data.get('title').trim(), description: data.get('description').trim(), agent: data.get('agent'), attachments: await attachments(),
}), response => {
  const id = response.task?.id ?? response.id;
  showPage('tasks');
  if (id) { filter = ''; renderTasks(); selectTask(String(id)); }
  notice('Task queued.');
});
handleForm('agent-form', 'agent-dialog', 'agent-form-error', '/api/agents', async data => ({
  id: data.get('id').trim(), name: data.get('name').trim(), description: data.get('description').trim(),
  instructions: data.get('instructions').trim(), skills: data.get('skills').split(',').map(skill => skill.trim()).filter(Boolean),
}), () => notice('Agent created.'));

const linkedView = new URLSearchParams(location.search).get('view') || portalSession?.view;
if (linkedView === 'agents') showPage('agents');
else if (Object.hasOwn(filters, linkedView)) filter = linkedView;
function startDashboard() {
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
if (portalSession) portalSession.ready.then(startDashboard);
else startDashboard();
