'use strict';

const hubToday = (() => {
  const fullDate = new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric'});
  const shortDate = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
  const rank = {high:0,normal:1,low:2};
  let previous, editingDay, choices, added, chosen;
  const personal = item => item.agent === 'me' && !item.task;
  const checked = item => item.stage === 'done';
  const eligible = (item,day) => personal(item) && (!checked(item) ||
    (item.finishedAt && todayKey(new Date(item.finishedAt)) === day));
  const compare = day => (a,b) =>
    Number(!!b.due && b.due <= day) - Number(!!a.due && a.due <= day) ||
    rank[a.priority] - rank[b.priority] || (a.due || 'z').localeCompare(b.due || 'z') ||
    Number(b.stage === 'working') - Number(a.stage === 'working') || b.createdAt.localeCompare(a.createdAt);
  function priorities(items,day) {
    const mine = items.filter(item => eligible(item,day));
    if (workspace.focus?.date === day) {
      return workspace.focus.ids.map(id => mine.find(item => item.id === id)).filter(Boolean);
    }
    return mine.filter(item => !checked(item)).sort(compare(day)).slice(0,3);
  }
  function action(label,style,onClick) {
    const btn = element('button',label,style);
    btn.type = 'button';
    btn.onclick = onClick;
    return btn;
  }
  function line(title,info) {
    const copy = element('span',undefined,'day-copy');
    copy.append(element('strong',title));
    if (info) copy.append(element('small',info));
    return copy;
  }
  function mark(title,isDone,change) {
    const btn = action('', 'day-tick',change);
    btn.setAttribute('aria-label',title);
    btn.setAttribute('aria-pressed',String(isDone));
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';
    return btn;
  }
  function dueText(item,day) {
    if (!item.due) return '';
    if (item.due === day) return 'Due today';
    const date = shortDate.format(new Date(item.due+'T12:00:00'));
    return item.due < day ? 'Overdue · ' + date : 'Due ' + date;
  }
  function showItem(item) {
    if (item.task) {
      filter = '';
      setBoard(true);
      selectTask(String(item.id));
    } else openTask(item.agent,'',item);
  }
  function priorityRow(item,day,selected) {
    const row = element('div',undefined,'day-line');
    row.classList.toggle('day-finished',checked(item));
    const check = mark(item.title,checked(item),() => {
      if (day !== todayKey()) return render();
      try {
        if (workspace.focus?.date !== day) {
          updateWorkspace(data => { data.focus = {date:day,ids:selected.map(t => t.id)}; });
        }
        moveBoardItem(item,checked(item) ? 'ready' : 'done');
      } catch (error) { notice(error.message,true); }
    });
    check.dataset.key = 'priority-' + item.id;
    const edit = action('','day-open',() => showItem(item));
    edit.append(line(item.title,[item.project,checked(item) ? 'Completed' : dueText(item,day) || personalStages[item.stage]].filter(Boolean).join(' · ')));
    row.append(check,edit);
    if (item.priority === 'high' && !checked(item)) row.append(element('span','High','day-tag day-urgent'));
    return row;
  }
  function habitRow(habit,day) {
    const done = habit.checks.includes(day);
    const button = mark(habit.title,done,() => {
      if (day !== todayKey()) return render();
      hubHabits.toggle(habit.id,day);
      render();
    });
    button.dataset.key = 'habit-' + habit.id;
    button.classList.add('day-habit');
    const streak = hubHabits.streak(habit,day);
    button.append(element('span',habit.title),element('small',streak ? streak + (streak === 1 ? ' day' : ' days') : 'Start today'));
    if (streak) button.lastChild.title = 'Current streak';
    return button;
  }
  function taskRow(item,day,review) {
    const row = action('','day-line day-job',() => showItem(item));
    const status = item.task?.status;
    const owner = status === 'suggested' ? 'Workflow reviewer' : agentName(item.agent);
    const label = review ? status === 'failed' ? 'Failed' : status === 'suggested' ? 'Suggestion' : 'Review' :
      item.due === day ? 'Today' : shortDate.format(new Date(item.due+'T12:00:00'));
    const color = review ? status === 'failed' ? 'day-urgent' : 'day-review' : item.due < day ? 'day-urgent' : '';
    const avatar = element('span',Array.from(owner)[0]?.toUpperCase(),'day-avatar');
    avatar.setAttribute('aria-hidden','true');
    row.append(avatar,line(item.title,[owner,item.project].filter(Boolean).join(' · ')),element('span',label,'day-tag '+color));
    return row;
  }
  function populate(id,rows,empty) {
    const container = $(id);
    const scroll = container.scrollTop;
    container.replaceChildren(...(rows.length ? rows : [element('p',empty,'day-empty')]));
    container.scrollTop = scroll;
  }
  function render() {
    if (!loaded || $('today-page').hidden) return;
    const day = todayKey(), items = boardItems();
    const habits = workspaceHabits().filter(h => !h.archived && hubHabits.scheduled(h,day));
    const key = JSON.stringify([day,workspace.focus,habits,items.map(t =>
      [t.id,t.title,t.agent,t.project,t.stage,t.due,t.priority,t.createdAt,t.finishedAt,t.task?.status,agentName(t.agent)])]);
    if (key === previous) return;
    const active = document.activeElement?.dataset.key;
    const focus = priorities(items,day);
    const reviews = items.filter(t => t.task && t.stage === 'review').sort((a,b)=>
      (Date.parse(b.finishedAt || b.createdAt) || 0) - (Date.parse(a.finishedAt || a.createdAt) || 0));
    const questions=items.filter(t=>t.stage==='input');
    const inbox=$('input-inbox');
    inbox.hidden=!questions.length;
    const header=element('header');
    header.append(element('h2','Needs your input'),element('span',questions.length,'day-count'));
    const messages=element('div',null,'day-list');
    for(const item of questions){
      const ask=action('','day-line day-job',()=>showItem(item));
      ask.append(line(item.title,item.task.question),element('span','Reply →','day-tag day-review'));
      messages.append(ask);
    }
    inbox.replaceChildren(header,messages);
    const due = items.filter(t => !['done','review','input'].includes(t.stage) && t.due && t.due <= day)
      .sort((a,b) => a.due.localeCompare(b.due) || rank[a.priority] - rank[b.priority]);
    const late = due.filter(t => t.due < day).length;
    const completed = focus.filter(checked).length;
    const doneHabits = habits.filter(h => h.checks.includes(day)).length;
    $('day-date').textContent = fullDate.format(new Date());
    $('day-date').dateTime = day;
    $('day-ready').hidden = true;
    $('day-panels').hidden = false;
    $('day-new').disabled = $('day-ask').disabled = false;
    $('day-priority-score').textContent = completed + ' / ' + focus.length;
    $('day-habit-score').textContent = doneHabits + ' / ' + habits.length;
    $('day-priority-info').textContent = !focus.length ? 'Choose up to three personal tasks.' :
      completed === focus.length ? 'All priorities complete.' :
      workspace.focus?.date === day ? 'Your personal plan for today.' : 'Suggested from your open tasks.';
    $('day-habit-info').textContent = !habits.length ? 'No habits scheduled today.' :
      doneHabits === habits.length ? 'All habits complete.' : 'Check off each habit as you go.';
    $('day-reviews-count').textContent = reviews.length;
    $('day-due-count').textContent = due.length;
    $('day-overdue').textContent = late ? late + ' overdue' : '';
    $('day-change').textContent = focus.length ? 'Choose priorities' : 'Plan my day';
    $('day-habit-link').textContent = habits.length ? 'View habits' : 'Manage habits';
    populate('day-priorities',focus.map(t => priorityRow(t,day,focus)),'Add a task or pick one from My work.');
    populate('day-habits',habits.map(h => habitRow(h,day)),'Set a schedule in Habits to see your check-ins here.');
    populate('day-due',due.map(t => taskRow(t,day,false)),'No unfinished tasks due today or overdue.');
    populate('day-reviews',reviews.map(t => taskRow(t,day,true)),'Agent results, suggestions and failed runs will appear here.');
    for (const [id,count,total] of [['priority',completed,focus.length],['habit',doneHabits,habits.length]]) {
      const meter = $('day-'+id+'-progress');
      meter.max = Math.max(1,total);
      meter.value = count;
      meter.hidden = !total;
    }
    if (active) [...$('day-panels').querySelectorAll('[data-key]')].find(el => el.dataset.key === active)?.focus({preventScroll:true});
    previous = key;
  }
  function edit() {
    editingDay = todayKey();
    const items = boardItems();
    choices = items.filter(t => eligible(t,editingDay)).sort(compare(editingDay));
    chosen = priorities(items,editingDay).map(t => t.id);
    added = [];
    $('day-find').value = '';
    $('day-error').hidden = true;
    renderEditor();
    $('day-dialog').showModal();
  }
  function renderEditor() {
    const query = $('day-find').value.trim().toLowerCase();
    const pool = [...choices,...added];
    const selected = chosen.map((id,index) => {
      const item = pool.find(t => t.id === id);
      const row = element('div',null,'day-selected');
      const remove = action('×','icon-button',() => {
        chosen.splice(index,1);
        renderEditor();
        $('day-find').focus();
      });
      remove.setAttribute('aria-label','Remove '+item.title);
      const up = action('↑','icon-button',() => {
        chosen.splice(index-1,0,...chosen.splice(index,1));
        renderEditor();
        $('day-chosen').children[index-1].lastChild.focus();
      });
      up.setAttribute('aria-label','Move up '+item.title);
      up.disabled = !index;
      row.append(element('small',String(index+1)),line(item.title,added.includes(item) ? 'New personal task' : item.project),up,remove);
      return row;
    });
    $('day-chosen').replaceChildren(...selected);
    const full = chosen.length === 3;
    $('day-choice-count').textContent = chosen.length + ' / 3';
    $('day-find').disabled = full;
    $('day-create').disabled = full || !query;
    $('day-editor-hint').textContent = full ? 'Remove a priority to choose another.' : 'Pick a personal task or enter a new title.';
    const options = pool.filter(t => !chosen.includes(t.id) && [t.title,t.project].some(s=>s.toLowerCase().includes(query))).map(item => {
      const button = action('','day-option',() => {
        chosen.push(item.id);
        $('day-find').value = '';
        renderEditor();
        (chosen.length === 3 ? $('day-save') : $('day-find')).focus();
      });
      button.append(line(item.title,[item.project,checked(item) ? 'Completed' : dueText(item,editingDay)].filter(Boolean).join(' · ')),element('span','+'));
      return button;
    });
    $('day-choices').hidden = full;
    populate('day-choices',options,query ? 'No matches. Choose Add to create a task.' : 'No other personal tasks.');
  }
  function create() {
    const title = $('day-find').value.trim();
    if (!title || chosen.length >= 3) return;
    const id = crypto.randomUUID(), now = new Date().toISOString();
    added.push({id,title,agent:'me',stage:'ready',due:editingDay,description:'',priority:'normal',project:'',
      docIds:[],dependsOn:[],createdAt:now,updatedAt:now,finishedAt:''});
    chosen.push(id);
    $('day-find').value = '';
    renderEditor();
    (chosen.length === 3 ? $('day-save') : $('day-find')).focus();
  }
  function save() {
    try {
      if (editingDay !== todayKey()) throw new Error('The day changed. Reopen priorities to plan for today.');
      updateWorkspace(data => {
        data.plans.push(...added.filter(item => chosen.includes(item.id)));
        if (chosen.some(id => !data.plans.some(t => t.id === id && eligible(t,editingDay)))) {
          throw new Error('A selected task changed. Close and reopen this list.');
        }
        data.focus = {date:editingDay,ids:chosen.slice()};
      });
      $('day-dialog').close();
      renderTasks();
    } catch (error) {
      $('day-error').textContent = error.message;
      $('day-error').hidden = false;
    }
  }
  function init() {
    $('day-new').onclick = () => openTask('me','',{stage:'ready',due:todayKey()});
    $('day-ask').onclick = () => openPrompt();
    $('day-change').onclick = edit;
    $('day-habit-link').onclick = () => showPage('habits');
    $('day-tasks-link').onclick = () => {setBoard(true);showPage('tasks');};
    $('day-activity-link').onclick = () => showPage('activity');
    $('day-find').oninput = renderEditor;
    $('day-find').onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault();create(); }
    };
    $('day-create').onclick = create;
    $('day-save').onclick = save;
    document.addEventListener('visibilitychange',() => { if (!document.hidden) render(); });
  }
  return {init,render};
})();
