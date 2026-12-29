'use strict';

const $ = id => document.getElementById(id);
const statusLabel = { queued: 'Queued', running: 'In progress', done: 'Done', completed: 'Done', failed: 'Failed', canceled: 'Canceled', cancelled: 'Canceled' };
const statusClass = { completed: 'done', canceled: 'failed', cancelled: 'failed' };
Object.assign(statusLabel, { suggested: 'Suggested', dismissed: 'Dismissed', discarded: 'Discarded', needs_input:'Needs your input',rejected:'Rejected',pending:'Ready for review',approved:'Approved' });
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
  if (id === 'me') return 'Me';
  if (id === 'all') return 'All specialists';
  if (!id || id === 'auto') return 'Coordinator';
  return state.agents.find(agent => agent.id === id)?.name || id;
}

let noticeTimer;
function notice(message = '', error = false) {
  clearTimeout(noticeTimer);
  if (!error && message) noticeTimer = setTimeout(() => notice(), 5000);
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
let chatProject = '';
const projectFor = id => state.projects?.find(p=>p.id===id);
const availableFor = (agent,id) => !id || projectFor(id)?.members.some(m=>m.id===agent && m.enabled);
const chatDefaults = agent => chatProject?[]:defaultDocIds(agent);
let sending = false;
let pending;
let scrollChat = true;
const drafts = new Map();
const message = $('chat-message');
const split = $('chat-split');
const promptDocs = createDocPicker($('chat-context'));
const recipient = element('select');
recipient.id = 'chat-agent';
const recipientRow = element('label', 'Send to', 'prompt-recipient');
recipientRow.htmlFor = recipient.id;
recipientRow.append(recipient);
const sourceRow = element('div', null, 'prompt-source');
const directLabel = element('span', 'Direct task', 'prompt-label');
split.parentElement.after(directLabel);
message.before(recipientRow, sourceRow);
let promptAgent = 'auto';
let promptAfter = '';
const directPrompt = () => promptAgent !== 'auto' || Boolean(promptAfter);
const promptAvailable = () => promptAgent === 'auto' ||
  state.agents.some(spec => spec.id === promptAgent && !spec.automaticOnly && availableFor(spec.id,chatProject));
const draftKey = () => JSON.stringify([chatId, promptAgent, promptAfter,chatProject]);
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
  if (task.ownerReview) return badge(task.ownerReview);
  const items = waiting(task);
  if (!items.length) return badge(task.status);
  const blocked = items.some(item => item.status === 'failed');
  return element('span', blocked ? 'Blocked' : 'Waiting', 'badge ' + (blocked ? 'failed' : 'queued'));
}
function goToTask(task) {
  filter = '';
  if (hubProjects.inWork(task.projectId)) {
    selectTask(String(task.id));
    return;
  }
  if (!$('today-page').hidden && $('inspect').open) {
    selectedId = '';
    inspectTask();
  }
  selectedId = String(task.id);
  showPage('tasks');
  renderTasks();
  if (!boardView) $('task-detail').scrollIntoView({block:'start'});
}
function taskLink(task, label) {
  const link = element('button', label || task.title, 'task-link');
  link.type = 'button';
  link.addEventListener('click', () => goToTask(task));
  return link;
}
function refreshPromptDocs() {
  promptDocs.refresh();
  promptDocs.disable(sending);
}
function renderRecipient() {
  const p=projectFor(chatProject);
  $('project-chat').hidden=!chatProject;
  $('project-chat-link').textContent='← '+(p?.name||'Projects');
  $('project-chat-link').onclick=()=>hubProjects.open(chatProject,'Work');
  $('project-decision').parentElement.hidden=directPrompt();
  recipientRow.hidden = Boolean(chatId);
  const options = [new Option('Coordinator', 'auto')];
  for (const agent of state.agents) {
    if (!agent.automaticOnly && !['coordinator', 'auto'].includes(agent.id) && availableFor(agent.id,chatProject)) {
      options.push(new Option(agent.name || agent.id, agent.id));
    }
  }
  if (!promptAvailable()) options.push(new Option('Unavailable agent', promptAgent));
  recipient.replaceChildren(...options);
  recipient.value = promptAgent;
  const name = agentName(promptAgent);
  $('chat-heading').textContent = name;
  message.setAttribute('aria-label', 'Message ' + name);
  message.placeholder = chatId || promptAfter ? 'Ask a follow-up…' : 'Describe a task or ask a question…';
  const welcome = $('chat-page').querySelector('.welcome');
  welcome.querySelector('h2').textContent = promptAfter ? 'What should happen next?' : 'What should we work on?';
  welcome.querySelector('p').textContent = directPrompt() ?
    'Send a prompt to ' + name + ' and follow the result in Tasks.' :
    'Choose an agent or let the coordinator assign the work.';
  split.parentElement.hidden = directPrompt();
  directLabel.hidden = !directPrompt();
  directLabel.textContent = promptAfter ? 'Follow-up task' : 'Direct task';
  sourceRow.hidden = !promptAfter;
  sourceRow.replaceChildren();
  if (promptAfter) {
    const source = taskById(promptAfter);
    sourceRow.append(element('span', 'Using result from'), source ? taskLink(source) : 'Unavailable task');
  }
  updateComposer();
}
function updateComposer() {
  $('project-decision').disabled=sending;
  message.readOnly = $('chat-picker').disabled = $('new-chat').disabled = sending;
  split.disabled = sending || directPrompt();
  recipient.disabled = sending || !loaded;
  const unavailable = !promptAvailable() || (promptAfter && taskById(promptAfter)?.status !== 'done');
  $('chat-send').disabled = sending || !loaded || unavailable || !message.value.trim();
  $('chat-hint').textContent = sending ? 'Queuing task…' :
    !promptAvailable() ? 'This agent is unavailable. Choose another agent.' :
    unavailable ? 'The earlier result is unavailable. Start a new chat to continue.' :
    directPrompt() ? 'Your prompt creates a task. Open its result to ask a follow-up.' :
    split.checked ?
    'The coordinator will queue up to eight linked steps and combine their results.' :
    chatId ? 'Follow-ups run in order. Start a new chat for independent work.' :
    'Each message creates a task. Start a new chat for independent work.';
  message.rows = Math.min(8, Math.max(2, (message.value || '').split('\n').length));
}
function restorePromptDraft(docIds = []) {
  const draft = drafts.get(draftKey());
  message.value = draft?.value || '';
  split.checked = Boolean(draft?.split);
  const baseDocs = draft?.docs ?? (chatId ? [] : chatDefaults(promptAgent));
  promptDocs.set([...baseDocs,...docIds]);
  $('chat-error').hidden = true;
}
function switchComposer(id, agent, docIds, after, focus,projectId='') {
  if (sending) return;
  const current = draftKey();
  const docs = promptDocs.get();
  if (message.value || docs.length || split.checked) drafts.set(current, { value: message.value, split: split.checked, docs });
  else drafts.delete(current);
  chatId = id;
  chatProject=taskById(id||after)?.projectId||projectId;
  $('project-decision').checked=false;
  pending=null;
  promptAgent = agent;
  promptAfter = after;
  restorePromptDraft(docIds);
  scrollChat = true;
  showPage('chat');
  if (focus) message.focus();
}
function openChat(id = '', focus = true) {
  switchComposer(id, 'auto', [], '', focus);
}
function openPrompt(agent = 'auto', docIds = [], after = '') {
  switchComposer('', agent === 'coordinator' ? 'auto' : agent, docIds, after, true);
}
recipient.addEventListener('change', () => {
  // Changing the addressee of a draft keeps its text and explicitly selected references.
  const next = recipient.value;
  if (!message.value && !promptDocs.get().length) {
    switchComposer('', next, [], promptAfter, false,chatProject);
    return;
  }
  if (drafts.has(JSON.stringify(['', next, promptAfter,chatProject])) &&
      !window.confirm('Replace the existing draft for this agent with your current message?')) {
    recipient.value = promptAgent;
    return;
  }
  drafts.delete(draftKey());
  const manualDocs = promptDocs.get().filter(id => !chatDefaults(promptAgent).includes(id));
  promptDocs.set([...manualDocs,...chatDefaults(next)]);
  promptAgent = next;
  $('chat-error').hidden = true;
  renderRecipient();
});
function renderChats() {
  const threads = new Map();
  for (const task of state.tasks) if (task.chatId && !threads.has(task.chatId)) threads.set(task.chatId, task);
  $('recent-chats').hidden = $('chat-picker').hidden = !threads.size;
  const options = [element('option', 'Recent chats')];
  options[0].value = '';
  const buttons = [];
  for (const [id, last] of threads) {
    const title = (projectFor(last.projectId)?.name ? projectFor(last.projectId).name+' · ' : '')+(taskById(id)?.title || last.title);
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
  renderRecipient();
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
    if (task.question) turn.append(element('p',task.question,'plain'),taskLink(task,'Reply to agent'));
    if (task.result) turn.append(renderedResult(task.result, true));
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
  if (sending) return;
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
async function sendDirectPrompt(text, docs) {
  if (text.length > 12000) throw new Error('Shorten your prompt to 12,000 characters or attach a document.');
  const firstLine = text.split(/[\r\n]/, 1)[0].replace(/\s+/g, ' ');
  const payload = {
    title: firstLine.length > 140 ? firstLine.slice(0, 139).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…' : firstLine,
    agent: promptAgent, description: text, attachments: contextAttachments(docs), ...(chatProject?{projectId:chatProject}:{}),
    dependsOn: promptAfter ? [promptAfter] : [],
  };
  // Unlike chat, the task endpoint does not guarantee idempotent retries.
  let response;
  try {
    response = await request('/api/tasks', payload);
  } catch (error) {
    if (error.status && error.status < 500) throw error;
    throw new Error('Could not confirm your prompt. Check Tasks before sending again.');
  }
  const task = response?.task || response;
  if (!task?.id) throw new Error('No task ID returned. Check Tasks before sending again.');
  return { ...payload, status: 'queued', createdAt: new Date().toISOString(), ...task };
}
function clearPrompt() {
  $('project-decision').checked=false;
  drafts.delete(draftKey());
  pending = null;
  message.value = '';
  split.checked = false;
  promptDocs.set([]);
}
$('chat-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || !loaded || !message.value.trim() || !promptAvailable() ||
      (promptAfter && taskById(promptAfter)?.status !== 'done')) return;
  const errorBox = $('chat-error');
  errorBox.hidden = true;
  const last = turns().at(-1);
  if (chatId && !last) return;
  sending = true;
  updateComposer();
  try {
    const docs = [...promptDocs.get()];
    promptDocs.disable(true);
    if (directPrompt()) {
      const task = await sendDirectPrompt(message.value.trim(), docs);
      const after = promptAfter;
      clearPrompt();
      promptAfter = '';
      restorePromptDraft();
      ++refreshVersion;
      if (!taskById(task.id)) state.tasks.unshift(task);
      let warning;
      try { recordPromptTask(task, docs, after); }
      catch { warning = 'Task queued. Its document links could not be saved on this device.'; }
      if (!$('chat-page').hidden) goToTask(taskById(task.id));
      else renderTasks();
      notice(warning || 'Prompt queued for ' + agentName(task.agent) + '.', Boolean(warning));
      await refresh(true);
      return;
    }
    const text = contextMessage(message.value.trim(), docs);
    if (last?.status==='needs_input') {
      if (split.checked || $('project-decision').checked) throw new Error('Reply to the pending question first, or start a new chat.');
      if (text.length>4000) throw new Error('Keep this reply under 4,000 characters.');
      await request('/api/tasks/'+encodeURIComponent(last.id)+'/feedback',{
        op:'revise',version:last.version||1,expected:last.status,text
      });
      clearPrompt();
      await refresh(true);
      return;
    }
    if (text.length > 16000) throw new Error('Keep the message and documents under 16,000 characters, or use New task for larger attachments.');
    const decision=Boolean(chatProject && $('project-decision').checked);
    if(decision && docs.length) throw new Error('Remove documents before saving a decision. Only your own message should become policy.');
    if (!pending || pending.message !== text || pending.split !== split.checked || pending.thread !== chatId || !!pending.decision!==decision) {
      pending = { message: text, requestId: crypto.randomUUID(), split: split.checked, replyTo: last?.id || null, thread: chatId,
        ...(chatProject?{projectId:chatProject,decision}:{}) };
    }
    const task = await request('/api/chat', pending);
    if (!task.chatId) throw new Error('Task confirmation missing. Try sending again.');
    clearPrompt();
    ++refreshVersion;
    if (!taskById(task.id)) state.tasks.unshift(task);
    chatId = task.chatId;
    if (docs.length) {
      try { recordPromptTask(task, docs, last?.id); }
      catch { notice('Message sent. Could not save the document links locally.',true); }
    }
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
    promptDocs.disable(false);
    updateComposer();
    if (!$('chat-page').hidden && !matchMedia('(pointer: coarse)').matches) message.focus();
  }
});
function updateLink(page) {
  const path = page==='projects' ? hubProjects.path() : page === 'chat' && chatId ? 'chat/' + chatId :
    page === 'tasks' && selectedId ? 'task/' + selectedId : page;
  if (window.history && location.hash !== '#' + path) window.history.replaceState(null, '', '#' + path);
}

function showPage(page, remember = true) {
  if (remember && !$('notice').classList.contains('error')) notice();
  if ($('inspect').open && (page !== 'tasks' || !$('today-page').hidden)) {
    selectedId = '';
    inspectTask();
  }
  if (page === 'today' || page === 'projects') {
    selectedId = '';
    filter = '';
  }
  $('chat-page').hidden = page !== 'chat';
  if (remember) updateLink(page);
  if (remember && page !== 'tasks') window.scrollTo(0,0);
  renderChats();
  $('tasks-page').hidden = page !== 'tasks';
  $('activity-page').hidden = page !== 'activity';
  if (page === 'activity') renderActivity();
  $('agents-page').hidden = page !== 'agents';
  for (const [name,view] of Object.entries({projects:hubProjects,today:hubToday,documents:hubDocs,habits:hubHabits,analytics:hubAnalytics})) {
    $(name + '-page').hidden = page !== name;
    if (page === name && loaded) view.render();
  }
  if(page==='today' && loaded) hubProjects.today();
  if (page === 'tasks' && loaded && boardView) hubBoard.render();
  for (const button of document.querySelectorAll('[data-page]')) {
    if (button.dataset.page === page) {
      button.setAttribute('aria-current','page');
      const nav = button.parentElement;
      if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = button.offsetLeft - nav.clientWidth/2 + button.offsetWidth/2;
    }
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
  if ($('today-page').hidden && $('projects-page').hidden) updateLink('tasks');
  for (const row of $('task-list').querySelectorAll('.task-row')) row.setAttribute('aria-pressed', String(row.dataset.task === selectedId));
  renderDetail();
  if (scroll && !boardView) {
    const detail = $('task-detail');
    if (matchMedia('(max-width: 1000px)').matches || detail.getBoundingClientRect().top < 0) {
      detail.scrollIntoView({ block: 'start' });
    }
  }
}

function renderTasks() {
  hubToday.render();
  hubProjects.refreshBoard();
  if (boardView) hubBoard.render();
  if (!$('analytics-page').hidden && loaded) hubAnalytics.render();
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
  const empty = filter === 'suggested' ? 'No suggestions waiting. You can request a workflow review from a finished task.' :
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

function renderedResult(text, images = false) {
  const content = element('div', null, 'rich-text');
  if (typeof window.renderTaskMarkdown === 'function') {
    content.innerHTML = window.renderTaskMarkdown(text, { images });
    if (images) window.taskImages.mount(content);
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
      const run = response.task || response;
      let warning = '';
      if (operation === 'retry' && run.id && run.id !== task.id) {
        const original = metaFor(task.id);
        try {
          updateWorkspace(data => putRow(data.labels,{...original,id:String(run.id),reviewed:false}));
        } catch { warning = ' Could not copy local settings.'; }
      }
      await refresh(true);
      if (operation === 'retry' && run.id) goToTask(run);
      notice(message + warning,Boolean(warning));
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
    inspectTask();
    detail.replaceChildren();
    delete detail.dataset.task;
    return;
  }
  const modal = $('inspect');
  const sameTask = detail.dataset.task === selectedId && (modal.open || (!boardView && !$('tasks-page').hidden));
  const outcomes = [];
  if (task.question) outcomes.push(section('Needs your input', element('p',task.question,'plain')));
  if (typeof task.result === 'string' && task.result.trim()) {
    const name=({draft:'Draft',report:'Report',test:'Test results'})[task.delivery?.kind]||'Result';
    const result=section(name, renderedResult(task.result, true));
    agentWork.evidence(task,result);
    outcomes.push(result);
  }
  if (task.error) {
    const error = section('Run error', element('p', task.error, 'plain'));
    error.classList.add('task-error');
    outcomes.push(error);
  }
  for (const outcome of outcomes) outcome.classList.add('task-outcome');
  const justDelivered = outcomes.length > 0 && !detail.querySelector('.task-outcome');
  const previous = sameTask && detail.querySelector('.task-instructions');
  const restoreFocus = previous && previous.contains(document.activeElement);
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
  meta.append(taskBadge(task), element('span', [proposed ? 'Workflow Reviewer' : projectAgentName(projectFor(task.projectId),task.agent), formatTime(task.createdAt)].filter(Boolean).join(' · ')));
  const content = [heading, meta];
  if (task.description) {
    const instructions = element('details', null, 'task-instructions');
    instructions.open = previous && !justDelivered ? previous.open : !outcomes.length;
    instructions.append(element('summary', 'Instructions'), element('p', task.description, 'plain'));
    content.push(instructions);
  }
  content.push(...outcomes);
  if(state.workflow) agentWork.controls(task,content);
  const tools = element('div', null, 'detail-meta detail-tools');
  if (task.chatId) {
    const button = element('button', 'Open chat ↗', 'task-link');
    button.addEventListener('click', () => openChat(task.chatId));
    tools.append(button);
  }
  const context = [];
  boardDetail(task, tools, context);
  if (['queued','running','done'].includes(task.status)) {
    const button = element('button', 'Add dependent task', 'task-link');
    button.addEventListener('click', () => openTask('auto', task.id));
    tools.append(button);
  }
  if (task.status === 'suggested') {
    const actions = element('div', null, 'task-actions');
    actions.append(taskAction(task, 'approve', 'Approve and queue', 'Follow-up queued.'),
      taskAction(task, 'dismiss', 'Dismiss', 'Suggestion dismissed.'));
    content.push(section('Your decision', element('p', 'The coordinator will start this follow-up only if you approve it.', 'plain'), actions));
  }
  if (task.status === 'queued') content.push(section('Queue', taskAction(task, 'discard', 'Discard task', 'Task discarded.')));
  content.push(tools);
  if (task.status === 'failed' || task.status === 'done') {
    tools.append(taskAction(task, 'retry', task.status === 'failed' ? 'Retry task' : 'Run again', 'Task queued again.'));
  }
  if (task.attachments?.length) {
    const names = task.attachments.map(file => typeof file === 'string' ? file : file.name).filter(Boolean);
    if (names.length) content.push(section('Reference files', element('p', names.join(', '), 'plain')));
  }
  if (['done','failed','discarded'].includes(task.status) && !task.check) {
    const review=element('details',null,'fold-review');
    review.append(element('summary','Workflow review'),workflowSection(task));
    content.push(review);
  }
  if (task.children?.length) {
    const children = task.children.map((child, index) => {
      const card = element('div', null, 'child');
      const header = element('div', null, 'child-header');
      header.append(element('strong', projectAgentName(projectFor(task.projectId),child.agent || child.agentId)), badge(child.status));
      card.append(header);
      if (child.assignment) card.append(element('p', child.assignment, 'plain'));
      if (child.result) {
        const output = element('details', null, 'child-result');
        output.dataset.result = `${task.id}:${child.id || index}`;
        output.open = openResults.has(output.dataset.result);
        output.append(element('summary', 'View agent result'), renderedResult(child.result, true));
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
  if (task.sourceTaskId && taskById(task.sourceTaskId)) content.push(section('Suggested after', relatedTask(taskById(task.sourceTaskId))));
  const links = prerequisites(task);
  if (links.length) content.push(section(task.split ? 'Plan and prerequisites' : 'Depends on', ...links.map(relatedTask)));
  if (task.retryOf && taskById(task.retryOf)) content.push(section('Retry of', relatedTask(taskById(task.retryOf))));
  const retries = state.tasks.filter(item => item.retryOf === task.id);
  if (retries.length) content.push(section('Subsequent runs', ...retries.map(relatedTask)));
  content.push(...context);
  const next = state.tasks.filter(item => item.dependsOn?.includes(task.id) || item.replyTo === task.id);
  if (next.length) content.push(section('Next tasks', ...next.map(relatedTask)));
  detail.dataset.task = selectedId;
  detail.replaceChildren(...content);
  inspectTask();
  if (modal.open && (!sameTask || justDelivered)) modal.scrollTop = 0;
  if (restoreFocus) detail.querySelector('.task-instructions > summary')?.focus({preventScroll:true});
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
  agentWork.renderSettings();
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
    const actions = element('div', null, 'agent-actions');
    const ask = element('button', 'Prompt', 'primary');
    ask.type = 'button';
    ask.setAttribute('aria-label', 'Prompt ' + (agent.name || agent.id));
    ask.addEventListener('click', () => openPrompt(agent.id));
    const use = element('button', 'Queue a task', 'secondary');
    use.type = 'button';
    use.addEventListener('click', () => openTask(agent.id === 'coordinator' ? 'auto' : agent.id));
    actions.append(ask, use);
    bindAgentContext(card,agent);
    card.append(actions);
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
      if(chatId && taskById(chatId)) chatProject=taskById(chatId).projectId||'';
      const current = taskById(selectedId);
      if (prior && current && prior.status !== current.status && filter === prior.status) filter = '';
      if (!loaded) {
        loadWorkspace();
        loaded = true;
        refreshPickers();
        if (!chatId && !message.value) promptDocs.set(defaultDocIds('auto'));
        if (!$('documents-page').hidden) hubDocs.render();
        if (!$('habits-page').hidden) hubHabits.render();
        $('new-task').disabled = false;
      }
      const active = Boolean(state.worker?.active);
      $('worker-dot').classList.toggle('running', active);
      $('worker-dot').classList.toggle('done', !active);
      $('worker-label').textContent = state.worker?.running ? state.worker.running + ' of ' + state.worker.concurrency + ' running' :
        state.worker?.reviewing ? 'Reviewing workflow' : active ? 'Worker running' : 'Worker idle';
      renderChats();
      renderTasks();
      renderAgents();
      hubProjects.sync();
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
$('new-task').disabled = true;
$('new-task').addEventListener('click', () => newBoardItem('backlog','',boardView ? hubBoard.owner() : 'auto'));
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

$('agent-id').pattern = '(?!(?:me|all|auto|coordinator)$)[a-z][a-z0-9\\-]+';
handleForm('agent-form', 'agent-dialog', 'agent-form-error', '/api/agents', async data => ({
  id: data.get('id').trim(), name: data.get('name').trim(), description: data.get('description').trim(),
  instructions: data.get('instructions').trim(), skills: data.get('skills').split(',').map(skill => skill.trim()).filter(Boolean),
}), () => notice('Agent created.'));

hubToday.init();
hubBoard.init();
hubDocs.init();
hubHabits.init();
hubAnalytics.init();
setupPlanner();
setupContext();
setupBackups();
const [route, target] = (location.hash || '').slice(1).split('/');
const linkedView = route || new URLSearchParams(location.search).get('view') || portalSession?.view;
if (linkedView === 'task') selectedId = target || '';
if (linkedView === 'chat') chatId = target || '';
if (Object.hasOwn(filters, linkedView)) filter = linkedView;
setBoard(!filter);
showPage(filter || linkedView === 'task' ? 'tasks' : ['projects','chat','tasks','habits','analytics','documents','activity','agents'].includes(linkedView) ? linkedView : 'today', false);
function startDashboard() {
  refresh();
  let day = todayKey();
  setInterval(() => {
    if (document.hidden) return;
    if (day !== todayKey() && loaded) {
      day = todayKey();
      renderTasks();
      if (!$('habits-page').hidden) hubHabits.render();
    }
    refresh();
  }, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
if (portalSession) portalSession.ready.then(startDashboard);
else startDashboard();
