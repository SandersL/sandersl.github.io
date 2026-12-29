'use strict';

// The workspace and each project have independent filters, scroll positions and drag state.
function createTaskBoard(projectId = '') {
  const stages = projectId ? [
    ['backlog','Backlog','Save ideas as drafts without starting work.'],
    ['ready','Ready','Open a ready draft to queue it.'],
    ['queued','Queued','Submitted tasks wait here for a worker or a dependency.'],
    ['working','In progress','See who’s working on a task as it runs.'],
    ['review','Review','Check results, failed runs and suggestions.'],
    ['done','Done','Reviewed results appear here.'],
  ] : [
    ['backlog', 'Backlog', 'Capture ideas to work on later.'],
    ['ready', 'Ready', 'Keep your next tasks here until you’re ready to start.'],
    ['working', 'In progress', 'Active tasks and queued agent work appear here.'],
    ['review', 'Review', 'Check agent results and suggestions here.'],
    ['done', 'Done', 'Finished work appears here.'],
  ];
  stages.splice(stages.findIndex(([id])=>id==='review'),0,['input','Needs input','Answer an agent’s question to resume work.']);
  const inScope = item => !projectId || (item.task ? item.task.projectId : item.projectId) === projectId;
  const projectInfo = () => projectFor(projectId);
  const nameFor = id => projectId ? projectAgentName(projectInfo(),id) : agentName(id);
  const canDispatch = () => projectInfo()?.status === 'active' && projectInfo().members.some(m=>m.enabled);
  const itemsForView = () => {
    const items = boardItems(listMode);
    if (!projectId) return items;
    return items.filter(inScope).map(item => item.task?.status === 'queued' ? {...item,stage:'queued'} : item);
  };
  const paths = {
    search: 'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Z',
    filters: 'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    add: 'M12 5v14M5 12h14',
    check: 'M5 12l5 5 9-10',
    move: 'M3 7h16m-4-4 4 4-4 4M21 17H5m4-4-4 4 4 4',
    due: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 11h18',
    docs: 'M6 3h8l5 5v13H6ZM14 3v6h5M10 13h5m-5 4h4',
    high: 'M5 12l7-6 7 6M5 18l7-6 7 6',
    low: 'M5 9l7 6 7-6',
  };
  const dateFormat = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'});
  const longDate = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});
  const ranks = { high: 0, normal: 1, low: 2 };
  const lanes = [];
  let scope = 'all';
  const defaultOwner = () => scope === 'me' ? 'me' : 'auto';
  let root, rail, query, project, owner, priority, sort, reset, filterButton, summary;
  let jumps, list, listMode = false;
  let dragged = null;
  let deferredRender = false;

  function icon(key) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', paths[key]);
    svg.append(path);
    return svg;
  }

  function action(label, className, onClick) {
    const button = element('button', label, className);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  }

  function picker(label, choices = []) {
    const node = element('select');
    node.setAttribute('aria-label', label);
    node.append(...choices.map(([value, text]) => new Option(text, value)));
    node.addEventListener('change', render);
    return node;
  }

  function updateChoices(node, choices) {
    const selected = node.value;
    const options = JSON.stringify(choices);
    if (node.lastChoices === options) return;
    node.lastChoices = options;
    node.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
    if (choices.some(([value]) => value === selected)) node.value = selected;
  }

  function setScope(value) {
    scope = value;
    root.classList.toggle('kb-personal', scope === 'me');
    for (const other of root.querySelectorAll('[data-scope]')) {
      other.setAttribute('aria-pressed', String(other.dataset.scope === scope));
    }
    owner.value = '';
    rail.scrollLeft = 0;
  }

  function clearFilters() {
    query.value = owner.value = '';
    if (!projectId) project.value = priority.value = '';
    render();
  }

  function projectToolbar() {
    const bar = element('div', null, 'pr-board-tools');
    const views = element('div', null, 'kb-scopes');
    views.setAttribute('role','group');
    views.setAttribute('aria-label','Project task view');
    for (const mode of ['Board','List']) {
      const button = action(mode,'',()=>{
        listMode = mode === 'List';
        for (const b of views.children) b.setAttribute('aria-pressed',String(b === button));
        render();
      });
      button.setAttribute('aria-pressed',String(mode === 'Board'));
      views.append(button);
    }
    const field = element('label',null,'kb-search');
    query = element('input');
    query.type = 'search';
    query.placeholder = 'Search project tasks…';
    query.setAttribute('aria-label','Search project tasks');
    query.addEventListener('input',render);
    field.append(icon('search'),query);
    owner = picker('Filter by team member');
    summary = element('span','','pr-sub');
    summary.setAttribute('role','status');
    reset = action('Clear filters','task-link',()=>{clearFilters();query.focus();});
    const info = element('div',null,'pr-row');
    info.append(summary,reset);
    bar.append(views,field,owner,info);
    return bar;
  }

  function toolbar() {
    const bar = element('div', null, 'kb-toolbar');
    const scopes = element('div', null, 'kb-scopes');
    scopes.setAttribute('role', 'group');
    scopes.setAttribute('aria-label', 'Board owner');
    for (const [value, label] of [['all','All work'], ['me','My work'], ['agents','Agents']]) {
      const button = action(label, '', () => {
        if (scope === value) return;
        setScope(value);
        render();
      });
      button.setAttribute('aria-pressed', String(value === scope));
      button.append(element('span', '0'));
      button.dataset.scope = value;
      scopes.append(button);
    }
    const field = element('label', null, 'kb-search');
    query = element('input');
    query.type = 'search';
    query.placeholder = 'Search tasks…';
    query.setAttribute('aria-label', 'Search tasks');
    query.addEventListener('input', render);
    field.append(icon('search'), query);
    const filters = element('div', null, 'kb-filters');
    filters.id = 'kb-filters';
    filterButton = action('Filters', 'secondary kb-filter-button', () => {
      const open = filters.classList.toggle('kb-expanded');
      filterButton.setAttribute('aria-expanded', String(open));
    });
    filterButton.prepend(icon('filters'));
    filterButton.setAttribute('aria-expanded', 'false');
    filterButton.setAttribute('aria-controls', filters.id);
    project = picker('Filter by project');
    owner = picker('Filter by agent');
    priority = picker('Filter by priority', [
      ['', 'All priorities'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low'],
    ]);
    sort = picker('Sort within columns', [
      ['priority', 'Priority first'], ['due', 'Due date'], ['recent', 'Newest first'],
    ]);
    filters.append(project, owner, priority, sort);
    summary = element('span', '', 'kb-summary');
    summary.setAttribute('role', 'status');
    reset = action('Clear filters', 'quiet', () => {
      clearFilters();
      query.focus();
    });
    const results = element('div', null, 'kb-results');
    results.append(summary, reset);
    bar.append(scopes, field, filterButton, filters, results);
    return bar;
  }

  function finishDrag() {
    if (!dragged) return;
    dragged.node.classList.remove('kb-dragging');
    dragged = null;
    for (const {lane} of lanes) lane.classList.remove('kb-drop', 'kb-target');
    if (deferredRender) render();
  }

  function move(item, stage) {
    // A worker update can land during a drag. Recheck the current task before acting.
    const fresh = boardItems().find(candidate => candidate.id === item.id && inScope(candidate));
    if (projectId && stage === 'queued') {
      // Dispatch requires explicit confirmation in the task editor.
      if (canDispatch() && fresh && !fresh.task && fresh.agent === item.agent) openBoardItem(fresh);
      return;
    }
    if (fresh && fresh.agent === item.agent && fresh.stage !== stage && canMoveBoardItem(fresh, stage)) moveBoardItem(fresh, stage);
  }

  function createLane([id, label, hint], jumps) {
    const lane = element('section', null, 'kb-lane');
    lane.dataset.stage = id;
    const header = element('header');
    const title = element('h2', label);
    title.id = (projectId ? 'pr-kb-' : 'kb-') + id;
    title.tabIndex = -1;
    lane.setAttribute('aria-labelledby', title.id);
    const count = element('span', '0', 'kb-count');
    header.append(element('i', null, 'kb-dot'), title, count);
    if ((id === 'backlog' || id === 'ready') && (!projectId || canDispatch())) {
      const add = action('', 'kb-add', () => projectId ? openTask('auto','',{stage:id,projectId}) : newBoardItem(id, project.value.slice(1), defaultOwner()));
      add.title = 'Add task to ' + label;
      add.setAttribute('aria-label', add.title);
      add.append(icon('add'));
      header.append(add);
    }
    const list = element('ul', null, 'kb-items');
    lane.append(header, list);
    rail.append(lane);

    const jump = action(id==='input'?'Input':id === 'working' && !projectId ? 'Active' : label, 'kb-jump', () => {
      title.focus({preventScroll: true});
      rail.scrollTo({left: lane.offsetLeft,behavior:'instant'});
    });
    jump.dataset.stage = id;
    const number = element('span', '0');
    jump.append(number);
    jumps.append(jump);

    lane.addEventListener('dragover', event => {
      if (!dragged || !dragged.allowed.includes(id)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      lane.classList.add('kb-drop');
    });
    lane.addEventListener('dragleave', event => {
      if (!lane.contains(event.relatedTarget)) lane.classList.remove('kb-drop');
    });
    lane.addEventListener('drop', event => {
      if (!dragged || !dragged.allowed.includes(id)) return;
      event.preventDefault();
      const item = dragged.item;
      finishDrag();
      move(item, id);
    });
    return {lane, list, count, number, id, hint};
  }

  function addMovement(card, item, title) {
    const allowed = stages.filter(([id]) => {
      if (projectId && id === 'working') return false;
      if (projectId && id === 'queued') return !item.task && canDispatch();
      return id !== item.stage && canMoveBoardItem(item, id);
    });
    if (!allowed.length) return;
    const control = element('label', null, 'kb-move');
    control.title = 'Move task';
    const select = element('select');
    select.setAttribute('aria-label', 'Move ' + title);
    select.append(new Option('Move to…', ''));
    for (const [id, label] of allowed) {
      select.append(new Option((id === 'working' || id === 'queued') && item.agent !== 'me' ? 'Queue task…' : label, id));
    }
    select.addEventListener('change', () => {
      const stage = select.value;
      select.value = '';
      if (stage) move(item, stage);
    });
    control.append(icon('move'), select);
    card.append(control);
    if (listMode) return;
    card.draggable = true;
    card.addEventListener('dragstart', event => {
      if (event.target.closest('.kb-move')) return event.preventDefault();
      dragged = {node: card, item, allowed: allowed.map(([id]) => id)};
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', 'Task Hub card');
      card.classList.add('kb-dragging');
      for (const {lane, id} of lanes) lane.classList.toggle('kb-target', dragged.allowed.includes(id));
    });
    card.addEventListener('dragend', finishDrag);
  }

  function projectPeople(item) {
    const t = item.task;
    const people = element('span',null,'pr-people');
    const names = ids => [...new Set(ids.filter(Boolean))].map(nameFor).join(', ');
    const label = (caption,value,active=false) => {
      if (!value) return;
      const line = element('span',null,active?'pr-live':'');
      line.append(element('small',caption),element('span',value));
      people.append(line);
    };
    if (['suggested','dismissed'].includes(t?.status)) {
      label('Suggested by','Workflow Reviewer');
      return people;
    }
    const children = t?.children || [];
    const childId = c => c.agent || c.agentId;
    const auto = ['auto','coordinator'].includes(item.agent);
    const working = children.filter(c=>c.status==='running').map(childId);
    const agents = children.map(childId);
    const assigned = auto ? (names(agents) || 'Coordinator · auto assign') : names([item.agent,...agents]);
    label('Assigned to',assigned);
    if (t?.status === 'running') {
      // A coordinator selects workers and may summarize their results after all jobs finish.
      const combining = t.events?.at(-1)?.message?.startsWith('The coordinator is combining');
      const current = names(working) || (!children.length ? nameFor(item.agent) :
        auto && combining ? 'Coordinator' : '');
      label('Working now',current,true);
    }
    if (t?.workflowReview?.status === 'running') label('Reviewing now','Workflow Reviewer',true);
    return people;
  }

  function cardFor(item, today) {
    const title = item.title || 'Untitled task';
    const card = element('li', null, 'kb-card');
    card.dataset.id = item.id;
    if (item.agent === 'me') {
      const done = item.stage === 'done';
      const destination = done ? 'ready' : 'done';
      if (canMoveBoardItem(item, destination)) {
        const check = action('', 'kb-check', () => move(item, destination));
        check.classList.toggle('kb-checked', done);
        check.title = done ? 'Reopen in Ready' : 'Mark done';
        check.setAttribute('aria-label', check.title + ' · ' + title);
        check.append(icon('check'));
        card.append(check);
      }
    }
    const open = action('', 'kb-open', () => openBoardItem(item));
    open.title = title;
    if (item.project && !projectId) {
      const projectName = element('span', item.project, 'kb-project');
      projectName.title = item.project;
      open.append(projectName);
    }
    open.append(element('strong', title));
    const details = element('span', null, 'kb-details');
    if (projectId && listMode && item.stage!=='closed') {
      details.append(element('span',stages.find(([key])=>key===item.stage)?.[1],'pr-stage'));
    }
    if (projectId && !item.task) details.append(element('span','Local draft','badge'));
    if (item.task) {
      const state = taskBadge(item.task);
      if (item.stage === 'review' && !item.task.ownerReview && ['done','completed'].includes(item.task.status)) state.textContent = 'Delivered';
      if (!listMode || state.textContent !== details.firstElementChild?.textContent) details.append(state);
    }
    if (['high', 'low'].includes(item.priority)) {
      const flag = element('span', item.priority === 'high' ? 'High' : 'Low', 'kb-' + item.priority);
      flag.prepend(icon(item.priority));
      details.append(flag);
    }
    if (item.due) {
      const date = new Date(item.due + 'T00:00:00');
      if (Number.isFinite(date.getTime())) {
        const late = date < today && item.stage !== 'done' && !['done','completed'].includes(item.task?.status);
        const due = element('time', dateFormat.format(date), late ? 'kb-late' : '');
        due.dateTime = item.due;
        due.title = (late ? 'Overdue · ' : 'Due ') + longDate.format(date);
        due.setAttribute('aria-label', due.title);
        due.prepend(icon('due'));
        details.append(due);
      }
    }
    if (item.docIds?.length) {
      const docs = element('span', item.docIds.length);
      docs.title = item.docIds.length === 1 ? '1 document' : item.docIds.length + ' documents';
      docs.setAttribute('aria-label', docs.title);
      docs.prepend(icon('docs'));
      details.append(docs);
    }
    if (details.childElementCount) open.append(details);
    if (projectId) {
      open.append(projectPeople(item));
      if (listMode) open.append(element('time',formatTime(item.createdAt),'pr-sub'));
      card.append(open);
      addMovement(card,item,title);
      if (item.task?.chatId) card.append(action('Open chat ↗','task-link pr-open-chat',()=>openChat(item.task.chatId)));
      return card;
    }
    const agent = agentName(item.agent);
    const by = element('span', null, 'kb-assignee');
    const initial = element('span', Array.from(agent)[0]?.toUpperCase(), 'kb-avatar');
    initial.setAttribute('aria-hidden', 'true');
    const name = element('span', agent);
    name.title = agent;
    by.append(initial, name);
    open.append(by);
    card.append(open);
    addMovement(card, item, title);
    return card;
  }

  function order(a, b) {
    const rank = (ranks[a.priority] ?? 1) - (ranks[b.priority] ?? 1);
    const deadline = (a.due || 'z').localeCompare(b.due || 'z');
    const recent = (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
    if (listMode || sort?.value === 'recent') return recent;
    if (sort?.value === 'due') return deadline || rank || recent;
    return rank || deadline || recent;
  }

  function assignees(item) {
    if (projectId && ['suggested','dismissed'].includes(item.task?.status)) return ['workflow-reviewer'];
    const ids = [item.agent, ...(item.task?.children || []).map(child => child.agent || child.agentId).filter(Boolean)];
    if (projectId && item.task?.workflowReview?.status === 'running') ids.push('workflow-reviewer');
    return ids.map(id => !id || id === 'auto' ? 'coordinator' : id);
  }

  function render() {
    if (!root) return;
    if (dragged) {
      deferredRender = true;
      return;
    }
    deferredRender = false;
    const all = itemsForView();
    const mine = all.filter(item => item.agent === 'me').length;
    const counts = {all: all.length, me: mine, agents: all.length - mine};
    for (const button of root.querySelectorAll('[data-scope]')) button.lastElementChild.textContent = counts[button.dataset.scope];
    const items = scope === 'all' ? all : all.filter(item => (item.agent === 'me') === (scope === 'me'));
    root.classList.toggle('has-input',items.some(item=>item.stage==='input'));
    owner.hidden = scope === 'me';
    const people = projectId ? (projectInfo()?.members || []).map(m=>m.id) : [];
    const agents = [...new Set([...people,...items.flatMap(assignees)])].filter(id => id !== 'me')
      .map(id => [id, nameFor(id === 'coordinator' ? 'auto' : id)]);
    agents.sort((a,b) => a[1].localeCompare(b[1]));
    if (!projectId) {
      const projects = [...new Set(items.map(item => item.project || ''))].sort((a,b) => a.localeCompare(b));
      updateChoices(project, [['', 'All projects'], ...projects.map(name => ['@' + name, name || 'No project'])]);
    }
    updateChoices(owner, [['',projectId?'All team members':'Any agent'], ...agents]);
    const term = query.value.trim().toLowerCase();
    const visible = items.filter(item =>
      (!project?.value || (item.project || '') === project.value.slice(1)) &&
      (!owner.value || assignees(item).includes(owner.value)) &&
      (!priority?.value || item.priority === priority.value) &&
      (!term || [item.title, item.description, !projectId ? item.project : '', nameFor(item.agent), ...assignees(item).map(nameFor)]
        .some(value => value?.toLowerCase().includes(term)))).sort(order);
    const filtering = Boolean(term || project?.value || owner.value || priority?.value);
    filterButton?.classList.toggle('kb-filtered', Boolean(project?.value || owner.value || priority?.value));
    reset.hidden = !filtering;
    summary.parentElement.hidden = !filtering;
    summary.textContent = filtering ? visible.length + ' of ' + items.length + ' tasks' : '';
    const today = new Date();
    today.setHours(0,0,0,0);
    const active = document.activeElement;
    const focusId = root.contains(active) && active?.closest('.kb-card')?.dataset.id;
    const currentStage = focusId && active.closest('.kb-lane')?.dataset.stage;
    const keyboard = focusId && active.matches(':focus-visible');
    if (projectId) {
      jumps.hidden = rail.hidden = listMode;
      list.hidden = !listMode;
      if (listMode) {
        for (const lane of lanes) lane.list.replaceChildren();
        const cards = visible.map(item=>cardFor(item,today));
        list.replaceChildren(...(cards.length ? cards : [element('li',filtering?'No matching tasks':'No tasks yet. Choose New task to get started.','kb-empty')]));
        cards.find(card=>card.dataset.id===focusId)?.querySelector(active.tagName==='SELECT'?'select':'.kb-open')?.focus({preventScroll:true});
        return;
      }
      list.replaceChildren();
    }
    const personalHints = {working: 'Move tasks here as you work on them.'};
    let focusTarget;
    for (const {id, list, count, number, hint} of lanes) {
      const group = visible.filter(item => item.stage === id);
      count.textContent = number.textContent = String(group.length);
      const cards = group.map(item => cardFor(item, today));
      const scroll = list.scrollTop;
      const empty = filtering ? 'No matches' : (scope === 'me' && personalHints[id]) || hint;
      list.replaceChildren(...(cards.length ? cards : [element('li', empty, 'kb-empty')]));
      list.scrollTop = scroll;
      if (focusId) {
        const card = cards.find(candidate => candidate.dataset.id === focusId);
        if (card) focusTarget = (active.tagName === 'SELECT' && card.querySelector('select')) ||
          (active.classList.contains('kb-check') && card.querySelector('.kb-check')) || card.querySelector('.kb-open');
      }
    }
    focusTarget?.focus({preventScroll: true});
    if (keyboard && focusTarget && currentStage !== focusTarget.closest('.kb-lane').dataset.stage) {
      focusTarget.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }
  }

  function reveal(id) {
    if (!root) return;
    const item = itemsForView().find(row => String(row.id) === String(id));
    if (!item) return;
    const card = () => [...(listMode?list:rail).querySelectorAll('.kb-card')].find(el => el.dataset.id === String(id));
    if (scope !== 'all' && (item.agent === 'me') !== (scope === 'me')) setScope('all');
    render();
    if (!card()) clearFilters();
    const target = card();
    target?.scrollIntoView({block: 'nearest', inline: 'nearest'});
    target?.querySelector('.kb-open')?.focus({preventScroll: true});
  }

  function init(container) {
    if (root) return;
    root = container || $('board');
    if (!root) return;
    rail = element('div', null, 'kb-rail');
    jumps = element('div', null, 'kb-jumps');
    jumps.setAttribute('role', 'group');
    jumps.setAttribute('aria-label', 'Jump to column');
    for (const stage of stages) lanes.push(createLane(stage, jumps));
    root.append(projectId ? projectToolbar() : toolbar(), jumps, rail);
    if (projectId) {
      list = element('ul',null,'pr-task-list');
      root.append(list);
    }
  }

  return {init, render, reveal, owner: defaultOwner};
}
const hubBoard = createTaskBoard();
