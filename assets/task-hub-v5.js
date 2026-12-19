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
let activityAgent = '';
let lastMinute = 0;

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
  if (!response.ok) throw Object.assign(new Error(payload.error || payload.message || 'The request did not complete. Please try again.'), { status: response.status });
  return payload;
}

let chatId = '';
let sending = false;
let pending;
let scrollChat = true;
const drafts = new Map();
const message = $('chat-message');
const split = $('chat-split');
const taskById = id => state.tasks.find(task => task.id === id);
const turns = () => state.tasks.filter(task => task.chatId && task.chatId === chatId).reverse();
function prerequisites(task) {
  return [...(task.dependsOn || []), task.replyTo].filter(Boolean).map(taskById).filter(Boolean);
}
function waiting(task) {
  return task.status === 'queued' ? prerequisites(task).filter(item =>
    item.id === task.replyTo ? !isHistory(item) : item.status !== 'done') : [];
}
function taskBadge(task) {
  const items = waiting(task);
  if (!items.length) return badge(task.status);
  const blocked = items.some(item => item.status === 'failed');
  return element('span', blocked ? 'Blocked' : 'Waiting', 'badge ' + (blocked ? 'failed' : 'queued'));
}
function goToTask(task) {
  filter = '';
  selectedId = task.id;
  showPage('tasks');
  renderTasks();
  $('task-detail').scrollIntoView({block:'start'});
}
function taskLink(task, label) {
  const link = element('button', label || task.title, 'task-link');
  link.type = 'button';
  link.addEventListener('click', () => goToTask(task));
  return link;
}
function updateComposer() {
  message.readOnly = split.disabled = sending;
  $('chat-send').disabled = sending || !loaded || !message.value?.trim();
  $('chat-hint').textContent = sending ? 'Queuing task…' : split.checked ?
    'The coordinator will queue up to eight linked steps and combine their results.' :
    chatId ? 'Follow-ups run in order. Start a new chat for independent work.' :
    'Each message creates a task. Start a new chat for independent work.';
  message.rows = Math.min(8, Math.max(2, (message.value || '').split('\n').length));
}
function openChat(id = '', focus = true) {
  if (sending && id !== chatId) return;
  if (id !== chatId) {
    if (message.value) drafts.set(chatId, { value: message.value, split: split.checked });
    else drafts.delete(chatId);
    chatId = id;
    message.value = drafts.get(id)?.value || '';
    split.checked = Boolean(drafts.get(id)?.split);
    $('chat-error').hidden = true;
  }
  scrollChat = true;
  showPage('chat');
  if (focus) message.focus();
}
function renderChats() {
  const threads = new Map();
  for (const task of state.tasks) if (task.chatId && !threads.has(task.chatId)) threads.set(task.chatId, task);
  $('recent-chats').hidden = $('chat-picker').hidden = !threads.size;
  const options = [element('option', 'Recent chats')];
  options[0].value = '';
  const buttons = [];
  for (const [id, last] of threads) {
    const title = taskById(id)?.title || last.title;
    const option = element('option', title);
    option.value = id;
    options.push(option);
    const button = element('button', null, 'recent-chat');
    button.title = title + ' · ' + statusLabel[last.status];
    button.setAttribute('aria-pressed', String(!$('chat-page').hidden && id === chatId));
    button.append(element('i', null, 'dot ' + last.status), element('span', title));
    button.addEventListener('click', () => openChat(id));
    buttons.push(button);
  }
  $('chat-picker').replaceChildren(...options);
  $('chat-picker').value = chatId;
  $('chat-list').replaceChildren(...buttons);
  if ($('chat-page').hidden) return;
  const viewport = $('conversation');
  const atEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 75;
  $('chat-page').classList.toggle('is-new', !chatId);
  viewport.hidden = !chatId;
  message.placeholder = chatId ? 'Ask a follow-up…' : 'Describe a task or ask a question…';
  updateComposer();
  const messages = turns().map(task => {
    const turn = element('article', null, 'turn');
    const header = element('div', null, 'reply-header');
    header.append(element('span','✦','mini-mark'), element('strong','Coordinator'), taskBadge(task),
      taskLink(task, 'View task ↗'));
    turn.append(element('p', task.description, 'question plain'), header);
    const wait = waiting(task);
    if (wait.length) turn.append(element('p', wait.some(item => item.status === 'failed') ?
      'A prerequisite failed. Open it to retry.' : 'Waiting for earlier work to finish.', 'progress'));
    else if (task.status === 'queued') turn.append(element('p', 'Queued for the next available slot.', 'progress'));
    else if (task.status === 'running') turn.append(element('p', task.events.at(-1)?.message || 'In progress', 'progress'));
    if (task.split && task.dependsOn?.length) {
      const list = element('div', null, 'step-list');
      for (const step of prerequisites(task).filter(item => item.id !== task.replyTo)) list.append(relatedTask(step));
      turn.append(list);
    }
    if (task.children?.length) {
      const team = element('div', null, 'team');
      for (const child of task.children) {
        const entry = element('span', agentName(child.agent));
        entry.append(badge(child.status));
        team.append(entry);
      }
      turn.append(team);
    }
    if (task.result) turn.append(renderedResult(task.result));
    if (task.error) turn.append(element('p', task.error, 'form-error'));
    return turn;
  });
  if (chatId && loaded && !messages.length) messages.push(element('p', 'Chat not found. Choose another chat or start a new one.', 'empty'));
  $('messages').replaceChildren(...messages);
  if (scrollChat || atEnd) viewport.scrollTop = viewport.scrollHeight;
  scrollChat = false;
}
$('new-chat').addEventListener('click', () => openChat());
$('chat-picker').addEventListener('change', event => openChat(event.target.value));
for (const button of document.querySelectorAll('[data-prompt]')) button.addEventListener('click', () => {
  if (!message.value) message.value = button.dataset.prompt;
  message.focus();
  updateComposer();
});
message.addEventListener('input', updateComposer);
split.addEventListener('change', updateComposer);
message.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !matchMedia('(pointer: coarse)').matches) {
    event.preventDefault();
    $('chat-form').requestSubmit();
  }
});
$('chat-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || !loaded || !message.value.trim()) return;
  const errorBox = $('chat-error');
  errorBox.hidden = true;
  const last = turns().at(-1);
  if (chatId && !last) return;
  sending = true;
  updateComposer();
  try {
    const text = message.value.trim();
    if (!pending || pending.message !== text || pending.split !== split.checked || pending.thread !== chatId) {
      pending = { message: text, requestId: crypto.randomUUID(), split: split.checked, replyTo: last?.id || null, thread: chatId };
    }
    const task = await request('/api/chat', pending);
    if (!task.chatId) throw new Error('Task confirmation missing. Try sending again.');
    pending = null;
    drafts.delete(chatId);
    message.value = '';
    split.checked = false;
    ++refreshVersion;
    if (!taskById(task.id)) state.tasks.unshift(task);
    chatId = task.chatId;
    scrollChat = true;
    if (!$('chat-page').hidden) showPage('chat');
    renderTasks();
    await refresh(true);
  } catch (error) {
    if (error.status === 409) { pending = null; await refresh(true); }
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    sending = false;
    updateComposer();
    if (!$('chat-page').hidden && !matchMedia('(pointer: coarse)').matches) message.focus();
  }
});
function updateLink(page) {
  const path = page === 'chat' && chatId ? 'chat/' + chatId :
    page === 'tasks' && selectedId ? 'task/' + selectedId : page;
  if (window.history && location.hash !== '#' + path) window.history.replaceState(null, '', '#' + path);
}

function showPage(page, remember = true) {
  $('chat-page').hidden = page !== 'chat';
  if (remember) updateLink(page);
  renderChats();
  $('tasks-page').hidden = page !== 'tasks';
  $('activity-page').hidden = page !== 'activity';
  if (page === 'activity') renderActivity();
  $('agents-page').hidden = page !== 'agents';
  for (const button of document.querySelectorAll('[data-page]')) {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function isHistory(task) {
  return !['queued', 'running', 'suggested'].includes(task.status);
}

function assignments(task) {
  const rows = [];
  function add(agent, job, role) {
    const active = ['queued','running'].includes(job.status);
    const at = job.finishedAt || (!active && task.finishedAt) || job.startedAt || job.queuedAt || task.startedAt || task.createdAt;
    rows.push({agent, task, role, active, status: job.status, at, time: Date.parse(at) || 0});
  }
  if (!['suggested','dismissed'].includes(task.status)) {
    const children = task.children || [];
    if (!task.agent || ['auto','coordinator'].includes(task.agent)) add('coordinator', task, 'Coordination');
    else if (!children.some(c => c.agent === task.agent)) add(task.agent, task, 'Assignment');
    for (const child of children) if (child.agent) add(child.agent, child, 'Assignment');
  }
  if (task.workflowReview) add('workflow-reviewer', task.workflowReview, 'Workflow review');
  return rows;
}

function activityRows(tasks, hours, now = Date.now()) {
  return tasks.flatMap(assignments)
    .filter(row => row.active || !hours || (row.time >= now - hours * 3600000 && row.time <= now))
    .sort((a, b) => Number(b.active) - Number(a.active) || b.time - a.time);
}

function agentIds() {
  return [...new Set([...state.agents.map(agent => agent.id), ...state.tasks.flatMap(assignments).map(row => row.agent)])]
    .sort((a, b) => agentName(a).localeCompare(agentName(b)));
}

function renderActivity() {
  lastMinute = Math.floor(Date.now()/60000);
  const rows = activityRows(state.tasks, Number($('activity-hours').value || 24));
  const groups = new Map([['', rows], ...agentIds().map(id => [id, []])]);
  for (const row of rows) groups.get(row.agent).push(row);
  if (!groups.has(activityAgent)) activityAgent = '';
  const buttons = [...groups].sort(([a,x],[b,y]) => !a ? -1 : !b ? 1 :
      Number(Boolean(y[0]?.active)) - Number(Boolean(x[0]?.active)) || (y[0]?.time || 0) - (x[0]?.time || 0))
    .map(([id, items]) => {
      const button = element('button', null, 'activity-choice');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(activityAgent === id));
      const running = items.filter(item => item.status === 'running').length;
      button.append(element('span', id ? agentName(id) : 'All agents'),
        element('small', running ? running + ' running' : String(items.length), running ? 'live' : ''));
      button.addEventListener('click', () => {
        activityAgent = id;
        renderActivity();
        $('activity-agents').querySelector('[aria-pressed="true"]').focus({preventScroll:true});
        if (matchMedia('(max-width: 750px)').matches) $('activity-owner').scrollIntoView({block:'start'});
      });
      return button;
    });
  $('activity-agents').replaceChildren(...buttons);
  $('activity-owner').textContent = activityAgent ? agentName(activityAgent) : 'All agents';
  const feed = [];
  for (const active of [true,false]) {
    const items = groups.get(activityAgent).filter(row => row.active === active);
    if (!items.length) continue;
    feed.push(element('h3', active ? 'Running and queued' : 'Recently finished', 'activity-label'));
    for (const {task, agent, role, status, at} of items) {
      const button = element('button', null, 'task-row');
      button.type = 'button';
      const text = element('span');
      text.append(element('strong', task.title || 'Untitled task'),
        element('small', [agentName(agent), role, formatTime(at)].filter(Boolean).join(' · ')));
      button.append(text, badge(status));
      button.addEventListener('click', () => {
        filter = '';
        showPage('tasks');
        renderTasks();
        selectTask(String(task.id));
        $('task-detail').scrollIntoView({block:'start'});
      });
      feed.push(button);
    }
  }
  $('activity-feed').replaceChildren(...(feed.length ? feed : [element('p', 'No assignments in this range.', 'empty')]));
}

function selectTask(id, scroll = false) {
  selectedId = id;
  updateLink('tasks');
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
  $('history-controls').hidden = filter !== 'history';
  const agent = $('history-agent').value || '';
  const outcome = $('history-status').value || '';
  if (filter === 'history') {
    const choices = ['', ...agentIds()].map(id => {
      const option = element('option', id ? agentName(id) : 'All agents');
      option.value = id;
      return option;
    });
    $('history-agent').replaceChildren(...choices);
    $('history-agent').value = choices.some(o => o.value === agent) ? agent : '';
  }
  const matches = task => assignments(task).filter(row => !agent || row.agent === agent);
  const historyMatch = task => isHistory(task) && (agent
    ? matches(task).some(row => !row.active && (!outcome || row.status === outcome))
    : !outcome || task.status === outcome);
  const when = task => filter === 'history' ? (agent ? Math.max(0, ...matches(task).map(row => row.time)) :
    Date.parse(task.finishedAt || task.createdAt)) : Date.parse(task.createdAt);

  const list = $('task-list');
  const priorFocus = document.activeElement?.closest('.task-row')?.dataset.task;
  list.setAttribute('aria-busy', 'false');
  const tasks = state.tasks.filter(task => !filter || (filter === 'history' ? historyMatch(task) : task.status === filter))
    .sort((left, right) => when(right) - when(left));
  if (filter === 'history') $('task-list-heading').textContent = 'History · ' + tasks.length;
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
    const selectedJob = filter === 'history' && agent && matches(task).find(item => !item.active && (!outcome || item.status === outcome));
    description.append(element('strong', task.title || 'Untitled task'), element('small', [selectedJob ? agentName(agent) : owner, formatTime(when(task)), progress].filter(Boolean).join(' · ')));
    const links = prerequisites(task);
    if (links.length) {
      const pending = waiting(task);
      const label = pending.length ? 'Waiting for ' : 'After ';
      description.append(element('small', label + (pending.length ? pending : links).map(item => item.title).join(' · '), 'chain-label'));
    }
    if (task.planId) description.append(element('small', 'Part of ' + (taskById(task.planId)?.title || 'a plan'), 'chain-label'));
    row.append(description, selectedJob ? badge(selectedJob.status) : taskBadge(task));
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
      const response = await request('/api/tasks/' + encodeURIComponent(task.id) + '/' + operation, {});
      await refresh(true);
      if (operation === 'retry' && response.id) goToTask(response);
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
  button.append(element('span', task.title), taskBadge(task));
  button.addEventListener('click', () => goToTask(task));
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
  meta.append(taskBadge(task), element('span', [proposed ? 'Workflow Reviewer' : agentName(task.agent), formatTime(task.createdAt)].filter(Boolean).join(' · ')));
  if (task.chatId) {
    const button = element('button', 'Open chat ↗', 'task-link');
    button.addEventListener('click', () => openChat(task.chatId));
    meta.append(button);
  }
  const content = [heading, meta];
  const links = prerequisites(task);
  const next = state.tasks.filter(item => item.dependsOn?.includes(task.id) || item.replyTo === task.id);
  if (links.length) content.push(section(task.split ? 'Plan and prerequisites' : 'Depends on', ...links.map(relatedTask)));
  if (next.length) content.push(section('Next tasks', ...next.map(relatedTask)));
  if (task.retryOf && taskById(task.retryOf)) content.push(section('Retry of', relatedTask(taskById(task.retryOf))));
  const retries = state.tasks.filter(item => item.retryOf === task.id);
  if (retries.length) content.push(section('Subsequent runs', ...retries.map(relatedTask)));
  if (['queued','running','done'].includes(task.status)) {
    const button = element('button', 'Add dependent task', 'task-link');
    button.addEventListener('click', () => openTask('auto', task.id));
    meta.append(button);
  }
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
      if (child.assignment) card.append(element('p', child.assignment, 'plain'));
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
      if (!force && key === fingerprint) {
        if (!$('activity-page').hidden && lastMinute !== Math.floor(Date.now()/60000)) renderActivity();
        return;
      }
      fingerprint = key;
      const prior = taskById(selectedId);
      state = next;
      const current = taskById(selectedId);
      if (prior && current && prior.status !== current.status && filter === prior.status) filter = '';
      loaded = true;
      const active = Boolean(state.worker?.active);
      $('worker-dot').classList.toggle('running', active);
      $('worker-dot').classList.toggle('done', !active);
      $('worker-label').textContent = state.worker?.running ? state.worker.running + ' of ' + state.worker.concurrency + ' running' :
        state.worker?.reviewing ? 'Reviewing workflow' : active ? 'Worker running' : 'Worker idle';
      renderChats();
      renderTasks();
      renderAgents();
      if (!$('activity-page').hidden) renderActivity();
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

function openTask(agent = 'auto', after = '') {
  $('task-form').reset();
  $('task-form-error').hidden = true;
  const options = [new Option('Auto · let the coordinator decide', 'auto')];
  for (const spec of state.agents) if (!spec.automaticOnly && spec.id !== 'auto' && spec.id !== 'coordinator') options.push(new Option(spec.name || spec.id, spec.id));
  $('task-agent').replaceChildren(...options);
  $('task-agent').value = options.some(option => option.value === agent) ? agent : 'auto';
  const choices = state.tasks.filter(task => ['queued','running','done'].includes(task.status)).map(task => {
    const label = element('label');
    const input = element('input');
    input.type = 'checkbox';
    input.name = 'dependsOn';
    input.value = task.id;
    input.checked = task.id === after;
    label.append(input, element('span', task.title), taskBadge(task));
    return label;
  });
  $('dependencies').hidden = !choices.length;
  $('dependencies').open = Boolean(after);
  $('dependency-list').replaceChildren(...choices);
  countDependencies();
  $('task-dialog').showModal();
}

function countDependencies() {
  const count = $('dependency-list').querySelectorAll('input:checked').length;
  $('dependency-count').textContent = count ? '(' + count + ')' : '(optional)';
}
$('dependency-list').addEventListener('change', countDependencies);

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
$('clear-filter').addEventListener('click', () => {
  filter = '';
  $('history-agent').value = $('history-status').value = '';
  renderTasks();
});
$('history-agent').addEventListener('change', renderTasks);
$('history-status').addEventListener('change', renderTasks);
$('activity-hours').addEventListener('change', renderActivity);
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
  dependsOn: data.getAll('dependsOn'),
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

const [route, target] = (location.hash || '').slice(1).split('/');
const linkedView = route || new URLSearchParams(location.search).get('view') || portalSession?.view;
if (linkedView === 'task') selectedId = target || '';
if (linkedView === 'chat') chatId = target || '';
if (Object.hasOwn(filters, linkedView)) filter = linkedView;
showPage(filter || linkedView === 'task' ? 'tasks' : ['tasks', 'activity', 'agents'].includes(linkedView) ? linkedView : 'chat', false);
function startDashboard() {
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
if (portalSession) portalSession.ready.then(startDashboard);
else startDashboard();
