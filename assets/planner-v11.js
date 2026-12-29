'use strict';

let taskDocs, boardView = true, currentPlan = null, organizing = '', submitting = false;
let batch = null;
const personalStages = { backlog:'Backlog', ready:'Ready', working:'In progress', done:'Done' };
const specialists = () => state.agents.filter(agent => !agent.automaticOnly && !['coordinator','auto','me','all'].includes(agent.id));
function metaFor(id) {
  return workspace.labels.find(meta => meta.id === String(id)) || { id:String(id), project:'', docIds:[], priority:'normal', due:'' };
}
function projectAgentName(project,id) {
  if (project && id==='workflow-reviewer') return 'Workflow Reviewer';
  const name = agentName(id);
  const role = project?.members.find(m=>m.id===id)?.role;
  return role && role !== name ? role+' ('+name+')' : name;
}
function boardItems(includeClosed = false) {
  const labels = new Map(workspace.labels.map(row => [row.id,row]));
  const closed = task => ['canceled','cancelled','dismissed','discarded','rejected'].includes(task.status);
  const runs = state.tasks.filter(t => includeClosed || !closed(t)).map(task => {
    const id = String(task.id);
    const meta = labels.get(id) || {id,project:'',docIds:[],priority:'normal',due:''};
    const delivered = ['done','completed'].includes(task.status);
    const previous = Date.parse(task.finishedAt || task.createdAt) < Date.parse(workspace.since);
    const reviewed = task.ownerReview ? task.ownerReview==='approved' : (meta.reviewed ?? previous);
    const stage = closed(task) ? 'closed' : task.status==='needs_input' ? 'input' :
      ['running','queued'].includes(task.status) ? 'working' : delivered && reviewed ? 'done' : 'review';
    return {...meta, project:projectFor(task.projectId)?.name||meta.project,title:task.title,description:task.description,agent:task.agent || 'auto',stage,task,
      createdAt:task.createdAt, finishedAt:task.finishedAt || ''};
  });
  return [...workspace.plans.map(p => ({...p,project:projectFor(p.projectId)?.name||p.project,task:null})),...runs];
}
function canMoveBoardItem(item,stage) {
  if (stage === item.stage) return false;
  if (stage==='input' || item.task?.ownerReview || (item.task && state.workflow)) return false;
  if (item.task) return ['done','completed'].includes(item.task.status) && ['review','done'].includes(stage);
  return item.agent === 'me' ? Object.hasOwn(personalStages,stage) : ['backlog','ready','working'].includes(stage);
}
function moveBoardItem(item,stage) {
  if (!canMoveBoardItem(item,stage)) return;
  if (stage === 'working' && item.agent !== 'me') return openBoardItem(item);
  try {
    updateWorkspace(data => {
      if (item.task) putRow(data.labels,{...metaFor(item.id),reviewed:stage === 'done'});
      else {
        const row = data.plans.find(p => p.id === item.id);
        if (!row) throw new Error('This task no longer exists.');
        row.stage = stage;
        row.finishedAt = stage === 'done' ? new Date().toISOString() : '';
        row.updatedAt = new Date().toISOString();
      }
    });
    renderTasks();
    if (!$('analytics-page').hidden) hubAnalytics.render();
  } catch (error) { notice(error.message,true); }
}
function openBoardItem(item) {
  if (!item.task) return openTask(item.agent,'',item);
  if (!boardView && !$('analytics-page').hidden) setBoard(true);
  goToTask(item.task);
}
function newBoardItem(stage = 'backlog',project = '',agent = 'auto') {
  openTask(agent,'',{stage,project});
}
function setBoard(value) {
  boardView = value;
  $('board').hidden = !value;
  $('local-hint').hidden = !value;
  $('task-layout').hidden = document.querySelector('.stats').hidden = value;
  $('view-board').setAttribute('aria-pressed',String(value));
  $('view-list').setAttribute('aria-pressed',String(!value));
  if (value) hubBoard.render();
}
function inspectTask() {
  const modal = $('inspect'), panel = $('task-detail');
  if (selectedId && !panel.hidden && ((boardView && (!$('tasks-page').hidden || !$('today-page').hidden)) || hubProjects.inWork(taskById(selectedId)?.projectId))) {
    if (!modal.open) {
      modal.append(panel);
      modal.showModal();
      modal.scrollTop = 0;
    }
  } else {
    if (modal.open) modal.close();
    if (panel.parentElement === modal) $('task-layout').append(panel);
  }
}
function boardDetail(task, meta, content) {
  const label = metaFor(task.id);
  const project=projectFor(task.projectId);
  if(project) {
    const link=element('button',project.name+' ↗','task-link');
    link.onclick=()=>hubProjects.open(project.id,'Work');
    meta.append(link);
    const ctx=task.contextUsed;
    if(ctx) content.push(section('Project context · revision '+ctx.revision,
      element('p',ctx.objective||'No objective set','plain'),
      ...ctx.memory.map(m=>element('p',m.title+' · '+formatTime(m.at),'plain')),
      ...(project.revision!==ctx.revision?[element('p','The project changed after this run started. Check current direction before using this result.','muted')]:[])));
    if(task.libraryUsage?.length) content.push(section('Agent library activity',...task.libraryUsage.map(use=>{
      const detail=element('details');
      detail.append(element('summary',agentName(use.role)+' · '+use.searches+' '+(use.searches===1?'search':'searches')+' · '+use.reads+' '+(use.reads===1?'read':'reads')));
      for(const item of use.sources)detail.append(element('p',(item.opened?'Opened':'Matched')+' · '+item.title+' · '+formatTime(item.at),'plain'));
      if(!use.sources.length)detail.append(element('p','No matches','muted'));
      return detail;
    })));
  }
  const edit = element('button','Organize','task-link');
  edit.onclick = () => {
    organizing = String(task.id);
    refreshPickers();
    $('org-error').hidden = true;
    for (const prop of ['project','priority','due']) $('org-'+prop).value = label[prop];
    $('org-project').disabled=!!project;
    if(project) $('org-project').value=project.name;
    $('organize-dialog').showModal();
  };
  meta.append(edit);
  const info = [!project && label.project,label.priority !== 'normal' && label.priority + ' priority', label.due && 'Due ' + label.due].filter(Boolean);
  if (info.length) meta.append(element('span',info.join(' · '),'meta-line'));
  const item = boardItems().find(row => row.id === String(task.id));
  if (item && ['done','completed'].includes(task.status)) {
    const reviewed = item.stage === 'done';
    const mark = element('button',reviewed ? 'Return to review' : 'Mark reviewed','secondary');
    mark.onclick = () => moveBoardItem(item,reviewed ? 'review' : 'done');
    if (!state.workflow) meta.append(mark);
    if (task.status === 'done') {
      const follow = element('button','Follow up','primary');
      follow.onclick = () => openPrompt(task.agent || 'auto', [], task.id);
      meta.append(follow);
    }
  }
  const linked = label.docIds.map(id => workspace.docs.find(d => d.id === id)).filter(Boolean);
  if (linked.length) content.push(section('Source documents',...linked.map(doc => {
    const link = element('button',doc.title,'task-link doc-source');
    link.onclick = () => {showPage('documents');hubDocs.open(doc.id);};
    return link;
  })));
}
function recordPromptTask(task,docIds,after) {
  const parent = metaFor(after || '');
  const project = parent.project || workspace.docs.find(d => docIds.includes(d.id))?.project || '';
  if (docIds.length || project) updateWorkspace(data => putRow(data.labels,{...metaFor(task.id),docIds,project}));
}
function assignedTo() { return $('task-agent').value; }
function updateTaskFields(stage, resetDocs = false) {
  const owner = assignedTo();
  const mine = owner === 'me';
  const all = owner === 'all';
  const people = specialists().filter(a=>availableFor(a.id,currentPlan?.projectId));
  const choices = Object.entries(personalStages).filter(([value]) => mine || value === 'ready' || value === 'backlog');
  $('task-stage').replaceChildren(...choices.map(([value,label]) => new Option(label,value)));
  $('task-stage').value = choices.some(([v]) => v === stage) ? stage : 'backlog';
  $('stage-label').textContent = mine ? 'Status' : 'Save draft to';
  $('task-dialog-heading').textContent = currentPlan?.id ? (mine ? 'Edit personal task' : 'Edit draft') : 'New task';
  $('save-draft').textContent = mine ? 'Save task' : 'Save draft';
  $('save-draft').className = mine ? 'primary' : 'secondary';
  $('remove-draft').textContent = mine ? 'Delete task' : 'Delete draft';
  $('queue-task').hidden = mine;
  const paused = currentPlan?.projectId && projectFor(currentPlan.projectId)?.status !== 'active';
  $('queue-task').disabled = paused || (all && !people.length);
  $('queue-task').textContent = all ? 'Queue ' + people.length + (people.length === 1 ? ' task' : ' tasks') : 'Queue task';
  $('dependencies').hidden = mine || !$('dependency-list').childElementCount;
  $('task-attachments').closest('details').hidden = mine;
  document.querySelector('.draft-fields small').textContent = mine ? 'Personal tasks stay in this browser.' : 'Saving a draft does not start agent work.';
  $('task-description').placeholder = mine ? 'Notes or next steps (optional)' : 'What should the agent deliver?';
  $('assignment-hint').textContent = paused ? 'Dispatch is paused for this project.' : mine ? 'Only you work on this. Nothing is sent to agents.' :
    all ? people.length ? 'One separate run per specialist. Recipients include ' + people.map(a=>projectAgentName(projectFor(currentPlan?.projectId),a.id)).join(', ') + '. All receive the same selected documents.' : 'No assignable specialists are available.' : '';
  if (resetDocs && !currentPlan?.projectId) {
    // Retain explicit references, never silently carry defaults to a different recipient.
    const explicit = taskDocs.get().filter(id => !defaultDocIds($('task-agent').dataset.previous).includes(id));
    taskDocs.set([...explicit,...defaultDocIds(owner)]);
  }
  $('task-agent').dataset.previous = owner;
}
function openTask(agent = 'auto',after = '',plan = {}) {
  if (submitting || !loaded) return;
  const projectId=taskById(after)?.projectId||plan.projectId;
  const project=projectFor(projectId);
  if(projectId && !project) return notice('This project is unavailable. Refresh before assigning work.',true);
  if(project) plan={...plan,projectId,project:project.name};
  currentPlan = plan;
  batch = plan.sentAgents?.length ? {sent:[...plan.sentAgents], warnings:[]} : null;
  const form = $('task-form');
  form.reset();
  $('task-agent').disabled = Boolean(batch);
  $('task-form-error').hidden = $('partial').hidden = true;
  if (batch) {
    $('partial').hidden = false;
    $('partial').textContent = 'Already queued for ' + batch.sent.map(agentName).join(', ') + '. Only remaining specialists will receive this task. Reattach any files before sending.';
  }
  $('file-count').textContent = '';
  $('task-attachments').closest('details').open = false;
  $('remove-draft').hidden = !plan.id;
  $('task-project').disabled=!!project;
  $('task-project').parentElement.firstChild.textContent=project?'Project':'Local label';
  const scope=$('task-project-scope');
  scope.replaceChildren(new Option('Personal / Unassigned',''),...(state.projects||[]).filter(p=>p.status==='active'||p.id===projectId).map(p=>new Option(p.name,p.id)));
  scope.value=projectId||'';
  scope.parentElement.hidden=!state.projects?.length || !!after || !!plan.id || !!batch;
  scope.onchange=()=>{
    const next=scope.value;
    if((taskDocs.get().length || $('task-attachments').files.length || $('dependency-list').querySelector(':checked')) &&
      !confirm('Switching projects clears attachments, document selections and dependencies. Continue?')){
      scope.value=projectId||'';return;
    }
    const updated={projectId:next,stage:$('task-stage').value};
    for(const key of ['title','description','due','priority'])updated[key]=$('task-'+key).value;
    openTask('auto','',updated);
  };
  const options = [...(project?[]:[new Option('Me · personal task','me')]),new Option('Coordinator · auto assign','auto'),new Option('All specialists','all')];
  for (const spec of specialists().filter(a=>availableFor(a.id,projectId))) options.push(new Option(projectAgentName(project,spec.id),spec.id));
  if (!options.some(o => o.value === agent)) options.push(new Option('Unavailable · '+agent,agent));
  $('task-agent').replaceChildren(...options);
  $('task-agent').value = agent;
  for (const prop of ['title','description','project','due','priority']) $('task-'+prop).value = plan[prop] || (prop === 'priority' ? 'normal' : '');
  const deps = new Set(after ? [after] : plan.dependsOn || []);
  const choices = state.tasks.filter(task => (task.projectId||'')===(projectId||'') && (['queued','running','done'].includes(task.status) || deps.has(task.id))).map(task => {
    const label = element('label'), box = element('input');
    box.type = 'checkbox';
    box.name = 'dependsOn';
    box.value = task.id;
    box.checked = deps.has(task.id);
    label.append(box,element('span',task.title),taskBadge(task));
    return label;
  });
  $('dependency-list').replaceChildren(...choices);
  $('dependencies').open = deps.size > 0;
  countDependencies();
  refreshPickers();
  taskDocs.set([...(plan.docIds || []),...(plan.id || project ? [] : defaultDocIds(agent))]);
  updateTaskFields(plan.stage || 'backlog');
  $('task-dialog').showModal();
  $('task-dialog').scrollTop = 0;
}
function taskError(message) {
  const box = $('task-form-error');
  box.hidden = false;
  box.textContent = message;
  box.scrollIntoView({block:'nearest'});
}
function readPlan() {
  const now = new Date().toISOString();
  const values = new FormData($('task-form'));
  const stage = $('task-stage').value;
  const plan = {
    id:currentPlan.id || crypto.randomUUID(), title:$('task-title').value.trim(), description:$('task-description').value.trim(),
    agent:assignedTo(), docIds:taskDocs.get(), stage, priority:$('task-priority').value, due:$('task-due').value,
    project:$('task-project').value.trim(), ...(currentPlan.projectId?{projectId:currentPlan.projectId}:{}), dependsOn:assignedTo() === 'me' ? [] : values.getAll('dependsOn'),
    createdAt:currentPlan.createdAt || now, updatedAt:now, finishedAt:stage === 'done' ? currentPlan.finishedAt || now : ''
  };
  if (batch?.sent.length) plan.sentAgents = [...batch.sent];
  if (currentPlan.id && workspace.plans.find(p => p.id === currentPlan.id)?.updatedAt !== currentPlan.updatedAt) throw new Error('This task changed in another tab. Reopen it to see the latest version.');
  if (!plan.title) throw new Error('Enter a title.');
  if (plan.dependsOn.length > 8) throw new Error('Choose up to eight dependencies.');
  selectedDocs(plan.docIds);
  return plan;
}
function savePlan(plan) {
  if (plan.agent !== 'me' && $('task-attachments').files.length) throw new Error('Save the file as a document or remove it before saving a draft. Files are only uploaded when you queue work.');
  updateWorkspace(data => putRow(data.plans,plan));
  $('task-dialog').close();
  filter = ''; selectedId = '';
  if (!hubProjects.returnToWork(plan.projectId,plan.id) && $('today-page').hidden) {
    setBoard(true);
    showPage('tasks');
    renderTasks();
    hubBoard.reveal(plan.id);
  } else renderTasks();
  notice(plan.agent === 'me' ? 'Personal task saved.' : 'Draft saved. Queue it when you’re ready.');
}
async function queuePlan(plan) {
  if (!plan.description) throw new Error('Add instructions before queuing work.');
  const people = specialists().filter(a=>availableFor(a.id,plan.projectId));
  const all = plan.agent === 'all';
  const recipients = all ? people.map(a => a.id) : [plan.agent];
  if (!recipients.length || recipients.some(id => id !== 'auto' && !people.some(a => a.id === id))) throw new Error('Choose an available agent.');
  if (plan.dependsOn.some(id => !['queued','running','done'].includes(taskById(id)?.status))) throw new Error('Remove unavailable dependencies before queuing.');
  const files = await attachments();
  const payload = {title:plan.title,description:plan.description,dependsOn:plan.dependsOn,attachments:contextAttachments(plan.docIds,files),...(plan.projectId?{projectId:plan.projectId}:{})};
  const remaining = recipients.filter(id => !batch?.sent.includes(id));
  if (!remaining.length) throw new Error('All available specialists have already received this task.');
  if (all && !confirm('Send this task and its selected references to ' + remaining.map(agentName).join(', ') + '? This queues ' + remaining.length + ' separate runs.')) return;
  batch ??= {sent:[],warnings:[]};
  for (const agent of remaining) {
    let task;
    try {
      const result = await request('/api/tasks',{...payload,agent});
      task = result.task || result;
      if (!task?.id) throw new Error('Missing task confirmation.');
    } catch (error) {
      if (batch.sent.length) {
        $('partial').hidden = false;
        $('partial').textContent = 'Already queued for ' + batch.sent.map(agentName).join(', ') + '. Retrying here skips those agents.';
        $('partial').scrollIntoView({block:'nearest'});
        renderTasks();
      }
      if (!error.status || error.status >= 500) throw new Error('Check the queue before retrying. Could not confirm delivery to ' + agentName(agent) + '.');
      throw new Error(agentName(agent) + ' · ' + error.message);
    }
    batch.sent.push(agent);
    batch.lastId = String(task.id);
    ++refreshVersion;
    const queued = {...payload,agent,status:'queued',createdAt:new Date().toISOString(),...task};
    if (!taskById(task.id)) state.tasks.unshift(queued);
    const pendingGroup = all && agent !== remaining.at(-1);
    const nextPlan = {...plan,sentAgents:[...batch.sent],updatedAt:new Date().toISOString()};
    try {
      updateWorkspace(data => {
        putRow(data.labels,{id:String(task.id),project:plan.project,priority:plan.priority,due:plan.due,docIds:plan.docIds});
        const existing = data.plans.find(row => row.id === plan.id);
        if (currentPlan.id && (!existing || existing.updatedAt !== currentPlan.updatedAt)) throw new Error('Concurrent draft edit.');
        if (pendingGroup) putRow(data.plans,nextPlan);
        else data.plans = data.plans.filter(row => row.id !== plan.id);
      });
      if (pendingGroup) {
        currentPlan = nextPlan;
        $('remove-draft').hidden = false;
      }
    } catch { batch.warnings.push('Could not save board settings. Check local storage and any remaining draft.'); }
  }
  $('task-dialog').close();
  submitting = $('task-form').inert = false;
  selectedId = filter = '';
  if (hubProjects.returnToWork(plan.projectId,batch.lastId)) {
    renderTasks();
  } else {
    setBoard(true);
    showPage('tasks');
    renderTasks();
    hubBoard.reveal(batch.lastId);
  }
  const note = batch.sent.length === 1 ? 'Task queued for ' + agentName(batch.sent[0]) + '.' : batch.sent.length + ' agent tasks queued.';
  notice(note + (batch.warnings.length ? ' ' + batch.warnings[0] : ''),!!batch.warnings.length);
  void refresh(true);
}
function setupPlanner() {
  const scope=element('select');scope.id='task-project-scope';
  const scopeLabel=element('label','Workspace');scopeLabel.append(scope);
  $('task-agent').previousElementSibling.before(scopeLabel);
  taskDocs = createDocPicker($('task-context'));
  $('view-list').onclick = () => {setBoard(false);renderTasks();};
  $('view-board').onclick = () => {selectTask('');setBoard(true);};
  const inspect = $('inspect');
  // Older browsers deliver backdrop events to the dialog itself.
  if (!('closedBy' in inspect)) {
    const outside = event => {
      if (event.target !== inspect) return false;
      const box = inspect.getBoundingClientRect();
      return event.clientX < box.left || event.clientX >= box.right ||
        event.clientY < box.top || event.clientY >= box.bottom;
    };
    let startedOutside = false;
    inspect.addEventListener('pointerdown',event => {
      startedOutside = event.isPrimary && event.button === 0 && outside(event);
    });
    inspect.addEventListener('pointercancel',() => { startedOutside = false; });
    inspect.addEventListener('click',event => {
      if (startedOutside && outside(event)) selectTask('');
      startedOutside = false;
    });
  }
  inspect.addEventListener('cancel',event => {
    event.preventDefault();
    selectTask('');
  });
  inspect.addEventListener('close',() => {
    if (inspect.open) return;
    $('task-layout').append($('task-detail'));
    if (selectedId && (boardView || !$('projects-page').hidden)) {
      selectedId = '';
      if (!$('tasks-page').hidden) updateLink('tasks');
    }
  });
  $('organize-form').onsubmit = e => {
    e.preventDefault();
    try {
      updateWorkspace(data => putRow(data.labels,{...metaFor(organizing),project:$('org-project').value.trim(),priority:$('org-priority').value,due:$('org-due').value}));
      $('organize-dialog').close();
      renderTasks();
    } catch (err) { $('org-error').textContent = err.message; $('org-error').hidden = false; }
  };
  $('task-agent').onchange = () => updateTaskFields($('task-stage').value,true);
  $('task-attachments').onchange = () => {
    const count = $('task-attachments').files.length;
    $('file-count').textContent = count ? '(' + count + ')' : '';
  };
  $('remove-draft').onclick = () => {
    if (!currentPlan.id || !confirm('Delete this local task from the board?')) return;
    try {
      updateWorkspace(data => { data.plans = data.plans.filter(p => p.id !== currentPlan.id); });
      $('task-dialog').close();
      renderTasks();
      if (!$('analytics-page').hidden) hubAnalytics.render();
    } catch (err) { taskError(err.message); }
  };
  $('task-dialog').oncancel = e => { if (submitting) e.preventDefault(); };
  $('task-form').onsubmit = async e => {
    e.preventDefault();
    if (submitting) return;
    $('task-form-error').hidden = true;
    const form = $('task-form');
    try {
      const plan = readPlan();
      if (plan.agent === 'me' || e.submitter !== $('queue-task')) return savePlan(plan);
      submitting = form.inert = true;
      await queuePlan(plan);
    } catch (error) { taskError(error.message); }
    finally {
      submitting = form.inert = false;
      $('task-agent').disabled = !!batch?.sent.length;
    }
  };
}
