'use strict';

const activityMonitor=(()=>{
  const names={task:'Task',handoff:'Assignment',run:'Agent run',command:'Command',file:'File change',
    read:'Read',search:'Search',tool:'Tool',progress:'Progress',review:'Review',control:'Owner action',
    approval:'Approval',delivery:'Delivery',usage:'Tokens',error:'Error'};
  const icons={command:'M4 6l6 6-6 6m9 0h7',error:'M12 7v6m0 4v.2M3 20L12 3l9 17z',
    file:'M6 3h8l4 4v14H6zM9 12h6m-6 4h4',search:'M16 16l5 5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
    handoff:'M4 8h16l-5-5m5 13H4l5 5',delivery:'M4 12l5 5L20 6',usage:'M4 18v-4m8 4V5m8 13V9',
    run:'M7 4l12 8-12 8z',control:'M4 8h16M4 16h16M9 5v6m6 2v6',task:'M6 5h12v15H6zM9 3h6v4H9zM9 12h6m-6 4h4'};
  let tab='log', live=true, replay=false, position=0, busy=false, generation=0, timer;
  let result, rows=[], key='', lastCheck=0, nextRefresh=0, detailPanel;
  let team=null, memberDialog, anchor;
  const fmt=new Intl.NumberFormat();
  const clock=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const calendar=new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});
  const button=(text,handler,cls='secondary')=>{
    const b=element('button',text,cls);
    b.type='button';b.onclick=handler;return b;
  };
  const pressed=(el,on)=>el.setAttribute('aria-pressed',String(on));
  const time=ms=>ms==null?'—':ms<1000?ms+' ms':ms<60000?(ms/1000).toFixed(1)+'s':
    ms<3600000?Math.floor(ms/60000)+'m '+Math.floor(ms/1000%60)+'s':Math.floor(ms/3600000)+'h '+Math.floor(ms/60000%60)+'m';
  const idName=id=>id?agentName(id):'All agents';
  const visible=()=>loaded && !$('activity-page').hidden && !document.hidden;
  function memberTask(task,project,member){
    if(task.projectId!==project.id)return false;
    return [task,...(task.children||[])].some(job=>{
      if(job.memberId)return job.memberId===member.memberId;
      if(job.agent!==member.id)return false;
      if(!member.joinedAt)return true;
      return Date.parse(job.startedAt||task.startedAt||task.createdAt)>=Date.parse(member.joinedAt);
    });
  }
  function closeMember(){
    if(!team)return;
    if(memberDialog.open)memberDialog.close();
    const saved=team.saved;
    team=null;
    const page=$('activity-page');
    page.hidden=true;
    anchor.after(page);
    $('activity-heading').textContent='Agent Activity Monitor';
    $('am-project').disabled=false;
    $('am-project').hidden=false;
    activityAgent=saved.agent;
    tab=saved.tab;
    live=true;replay=false;
    $('activity-hours').value=saved.hours;
    $('am-date').value=saved.day;
    clearFilters();
    fillFilters();
    $('am-project').value=saved.project;
    fillFilters();
    for(const [id,value] of Object.entries(saved.filters))$('am-'+id).value=value;
    pressed($('am-errors'),saved.errors);
    resetState();
  }
  function openMember(project,member){
    if(!member.memberId || team)return;
    const page=$('activity-page');
    const saved={agent:activityAgent,tab,hours:$('activity-hours').value,day:$('am-date').value,project:$('am-project').value,
      filters:Object.fromEntries(['task','kind','mode','search'].map(id=>[id,$('am-'+id).value])),
      errors:$('am-errors').getAttribute('aria-pressed')==='true'};
    team={project,member,saved};
    memberDialog.append(page);
    page.hidden=false;
    activityAgent=member.id;
    tab='log';
    clearFilters();
    $('activity-hours').value='0';
    $('am-filters').classList.remove('am-expanded');
    $('am-compact').setAttribute('aria-expanded','false');
    $('activity-heading').textContent='Member activity';
    $('am-project').disabled=true;
    $('am-project').hidden=true;
    memberDialog.showModal();
    memberDialog.scrollTop=0;
    reset();
  }
  function viewTask(task) {
    closeMember();
    goToTask(task);
  }
  const taskButton=(task,label)=>button(label||task.title,()=>viewTask(task),'task-link');
  function memberHeader(){
    const p=projectFor(team.project.id);
    const m=p?.members.find(x=>x.memberId===team.member.memberId);
    if(!m){
      closeMember();
      notice('This assignment has ended. Select a current team member.',true);
      return false;
    }
    team.project=p;team.member=m;
    activityAgent=m.id;
    $('am-team-name').textContent=p.name+' / Team';
    $('activity-owner').textContent=m.role;
    $('am-desc').textContent=[m.department,agentName(m.id),m.enabled?'Active':'Paused'].filter(Boolean).join(' · ');
    return true;
  }
  const warn=message=>{$('am-warning').hidden=!message;$('am-warning').textContent=message||'';};
  function options(id,pairs) {
    const select=$(id), value=select.value;
    if(select.dataset.list===JSON.stringify(pairs))return;
    select.dataset.list=JSON.stringify(pairs);
    select.replaceChildren(...pairs.map(([val,label])=>new Option(label,val)));
    select.value=pairs.some(([val])=>val===value)?value:'';
  }
  function assignmentsForView() {
    const task=$('am-task').value, project=$('am-project').value;
    const {start,end}=dateRange();
    return activityRows(state.tasks,Number($('activity-hours').value)).filter(row=>
      (!team || memberTask(row.task,team.project,team.member)) &&
      (row.active || (row.time>=start && row.time<=end)) &&
      (!activityAgent || row.agent===activityAgent) && (!project || row.task.projectId===project) &&
      (!task || row.task.id===task || row.task.planId===task));
  }
  function selectAgent(id) {
    if(team)return;
    activityAgent=id;
    $('am-task').value='';
    updateLink('activity');
    reset();
  }
  function openLog(agent,task) {
    tab='log';
    activityAgent=agent;
    clearFilters();
    $('activity-hours').value=task?'0':'24';
    fillFilters();
    $('am-task').value=task?.id||'';
    resetState();
    showPage('activity');
  }
  function profileButton(agent) {
    const b=button('View activity',()=>openLog(agent.id));
    b.setAttribute('aria-label','View activity for '+agent.name);
    return b;
  }
  function directory() {
    const jobs=state.tasks.flatMap(assignments);
    const recent=new Map();
    for(const job of jobs)recent.set(job.agent,Math.max(recent.get(job.agent)||0,job.active?Infinity:job.time));
    const ids=agentIds().sort((a,b)=>(recent.get(b)||0)-(recent.get(a)||0));
    if(!ids.includes(activityAgent))activityAgent='';
    $('am-count').textContent=ids.length;
    $('activity-agents').replaceChildren(...['',...ids].map(id=>{
      const b=button('',()=>selectAgent(id),'activity-choice');
      const active=jobs.filter(j=>(!id||j.agent===id)&&j.active);
      const running=active.filter(j=>j.status==='running').length;
      const initials=id?idName(id).split(/[\s-]+/).slice(0,2).map(s=>s[0]).join('').toUpperCase():'✦';
      const avatar=element('span',initials,'am-initial');
      avatar.setAttribute('aria-hidden','true');
      b.append(avatar,element('span',idName(id)));
      if(running || active.length)b.append(element('small',running?running+' live':active.length+' queued',running?'live':''));
      pressed(b,id===activityAgent);
      return b;
    }));
    options('am-mobile',['',...ids].map(id=>[id,idName(id)]));
    $('am-mobile').value=activityAgent;
    $('activity-owner').textContent=idName(activityAgent);
    const profile=state.agents.find(a=>a.id===activityAgent);
    $('am-desc').textContent=profile?.description || (activityAgent?'Individual agent history':'Work across your team, including delegated steps and reviews.');
  }
  async function control(t,op,b) {
    const data={op,version:t.version||1,status:t.status,paused:!!t.paused,startedAt:t.startedAt};
    if(op==='redirect') {
      data.text=window.prompt('Add direction for this task. The worker will start a new attempt with the updated instructions.','')?.trim();
      if(!data.text)return;
    }
    const explanation={pause:'Interrupt this attempt? Resuming will restart the task from the beginning.',
      stop:'Stop this task and its current specialists? This will not undo completed work.',
      redirect:'Interrupt this attempt and restart with your new direction?'};
    if((op==='stop'||t.status==='running') && explanation[op] && !window.confirm(explanation[op]+'\n\n'+t.title))return;
    b.disabled=true;
    try {
      await request('/api/tasks/'+t.id+'/control',data);
      await refresh(true);
      setTimeout(()=>refresh(true),650);
    } catch(e) {window.alert(e.message);}
    finally {b.disabled=false;}
  }
  function actions(t) {
    const node=element('div',null,'am-line am-controls');
    if(!state.worker?.monitor || !['running','queued'].includes(t.status))return node;
    for(const op of [t.paused?'resume':'pause',...(!t.check?['redirect']:[]),'stop']){
      const b=button(op[0].toUpperCase()+op.slice(1),()=>control(t,op,b),'quiet');
      b.title='Applies to the entire task';
      node.append(b);
    }
    return node;
  }
  function current() {
    const active=assignmentsForView().filter(j=>j.active);
    const tasks=new Map(active.map(j=>[j.task.id,j]));
    const nodes=[];
    for(const {task,role,status,agent} of tasks.values()) {
      const box=element('div',null,'am-current'),info=element('div');
      info.append(element('small',role==='Workflow review'?agentName(agent)+' · '+status:
        task.paused?'Paused · resumes from the beginning':status==='running'?'In progress':'Queued'),taskButton(task));
      box.append(info,actions(task));
      nodes.push(box);
    }
    if(nodes.length>3){
      const more=element('details');
      more.append(element('summary','Show '+(nodes.length-2)+' more active tasks'),...nodes.splice(2));
      nodes.push(more);
    }
    $('am-now').replaceChildren(...nodes);
  }
  function fillFilters() {
    if(team){
      options('am-project',[[team.project.id,team.project.name]]);
      $('am-project').value=team.project.id;
      options('am-task',[['','All member tasks'],...state.tasks.filter(t=>memberTask(t,team.project,team.member)).map(t=>[t.id,t.title])]);
      return;
    }
    options('am-project',[['','All projects'],...(state.projects||[]).map(p=>[p.id,p.name])]);
    const project=$('am-project').value;
    options('am-task',[['','All tasks'],...state.tasks.filter(t=>!project||t.projectId===project).map(t=>[t.id,t.title])]);
  }
  function dateRange(){
    if($('activity-hours').value!=='custom')return {start:0,end:Infinity};
    const day=$('am-date').value;
    const date=new Date(day+'T00:00:00');
    const start=date.valueOf();
    date.setDate(date.getDate()+1);
    return {start,end:date.valueOf()-1};
  }
  function filters() {
    const params=new URLSearchParams();
    const hours=Number($('activity-hours').value);
    if(hours)params.set('from',Math.floor(Date.now()/60000)*60000-hours*3600000);
    const {start,end}=dateRange();
    if(start){params.set('from',start);params.set('to',end);}
    if(activityAgent && !team)params.set('agent',activityAgent);
    for(const [name,id] of [['project','project'],['task','task'],['kind','kind'],['q','search'],['summary','mode']]){
      const value=$('am-'+id).value.trim();
      if(value && (['task','project'].includes(name)||tab==='log'))params.set(name,value);
    }
    if(team){
      params.set('project',team.project.id);
      params.set('member',team.member.memberId);
    }
    if(tab==='log' && $('am-errors').getAttribute('aria-pressed')==='true')params.set('errors',1);
    if(replay)params.set('order','asc');
    return params;
  }
  function icon(kind){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',icons[kind]||icons.task);
    svg.append(path);return svg;
  }
  function line(row,compact=false) {
    const entry=element('article',null,'am-event');
    entry.dataset.id=row.id;
    entry.dataset.kind=row.kind;entry.dataset.status=row.status;
    const stamp=element('time',clock.format(row.at));
    stamp.dateTime=new Date(row.at).toISOString();stamp.title=formatTime(row.at);
    const marker=element('span',null,'am-icon');
    marker.append(icon(row.kind));
    const box=element('div',null,'am-body');
    const title=element('div',null,'am-line am-meta');
    const task=taskById(row.task);
    const status={running:'Started',failed:'Failed',done:'Completed',interrupted:'Interrupted',needs_input:'Needs input'}[row.status];
    const membership=team&&!compact?new URLSearchParams({project:team.project.id,member:team.member.memberId}):null;
    title.append(membership?element('strong',row.memberRole||team.member.role):compact?element('strong',agentName(row.agent)):
      button(agentName(row.agent),()=>selectAgent(row.agent),'am-owner-link'),element('span',names[row.kind]||row.kind));
    if(status) title.append(element('span',status,'am-status'));
    if(row.ms!=null)title.append(element('span',time(row.ms)));
    if(row.tokens!=null)title.append(element('span',fmt.format(row.tokens)+' tokens'));
    if(row.legacy)title.append(element('span','Historical'));
    box.append(title);
    const detail=element('details',null,'am-event-info');
    const label=element('summary',row.label);
    const body=element('div');
    detail.append(label,body);
    detail.ontoggle=async()=>{
      if(!detail.open || body.dataset.loaded)return;
      body.dataset.loaded='1';
      body.textContent='Loading…';
      try {
        const full=row.expandable?await request('/api/activity/'+row.id+(membership?'?'+membership:'')):row;
        body.replaceChildren(element('small','Event '+row.id+' · '+formatTime(row.at)+' · Task version '+row.version+(row.run?' · Run '+row.run.slice(0,8):'')));
        if(row.memberId)body.append(element('p',[row.memberRole,row.memberDepartment,agentName(row.agent)].filter(Boolean).join(' · ')));
        if(!full.detail && row.at<Date.now()-90*86400000)body.append(element('p','Technical details have expired.'));
        for(const [k,v] of Object.entries(full.detail||{})){
          body.append(element('h3',k),element('pre',v));
        }
      } catch(e){body.textContent=e.message;delete body.dataset.loaded;}
    };
    box.append(detail);
    if(task && !compact) {
      const links=element('div',null,'am-line am-links');
      links.append(taskButton(task,task.title+' ↗'));
      if(task.projectId&&!membership)links.append(element('small',[projectFor(task.projectId)?.name,row.memberRole].filter(Boolean).join(' · ')));
      box.append(links);
    }else if(compact && row.parent && task) box.append(element('small',task.title));
    entry.append(stamp,marker,box);
    return entry;
  }
  function timeline(container,entries,compact=false) {
    const existing=new Map([...container.querySelectorAll('.am-event')].map(el=>[+el.dataset.id,el]));
    const fragment=document.createDocumentFragment();
    let last='';
    for(const row of entries){
      const d=calendar.format(row.at);
      if(last!==d)fragment.append(element('h3',d,'am-date'));
      last=d;
      fragment.append(existing.get(row.id)||line(row,compact));
    }
    if(!entries.length)fragment.append(element('p',compact?'No recorded events yet.':'No matching events. Try a wider time range or reset the filters.','empty'));
    container.replaceChildren(fragment);
  }
  function performance(totals) {
    const elements=[];
    for(const item of totals) {
      const block=element('section',null,'am-metric');
      const heading=element('div',null,'am-line');
      heading.append(element('h3',team?team.member.role:idName(item.agent)),element('small',fmt.format(item.events)+' events'));
      const grid=element('div',null,'am-values');
      for(const [label,value] of [['Completed tasks',item.completed],['Commands',item.commands],['Failed events',item.errors],
        ['Revisions',item.revisions],['Recorded reads',item.reads],['File changes',item.changes],
        ['Agent time',time(item.ms)],['Tokens',item.tokens??'—']]){
        const valueBox=element('div');
        valueBox.append(element('strong',typeof value==='number'?fmt.format(value):value),element('small',label));
        grid.append(valueBox);
      }
      block.append(heading,grid);
      elements.push(block);
    }
    elements.push(element('p',totals.length?'Agent time adds up individual runs, including parallel work. Reads and changes count explicit file and tool events. Token counts appear when reported. The worker does not report billing rates.':'No recorded events for this period.','am-note'));
    $('activity-feed').replaceChildren(...elements);
  }
  function showAssignments(){
    const nodes=[];
    for(const j of assignmentsForView()){
      const item=button('',()=>viewTask(j.task),'task-row');
      const info=element('span');
      info.append(element('strong',j.task.title),element('small',[team?team.member.role:idName(j.agent),j.role,formatTime(j.at)].join(' · ')));
      item.append(info,j.task.paused||j.task.stopped?taskBadge(j.task):badge(j.status));
      nodes.push(item);
    }
    $('activity-feed').replaceChildren(...(nodes.length?nodes:[element('p','No assignments in this range.','empty')]));
  }
  function paint() {
    const count=result.totals.reduce((n,v)=>n+v.events,0);
    $('am-total').textContent=fmt.format(count)+(count===1?' event':' events');
    const stats=$('am-overview');
    stats.replaceChildren();
    if(activityAgent && tab==='log' && result.totals.length && !$('am-search').value && !$('am-kind').value && !$('am-mode').value && $('am-errors').getAttribute('aria-pressed')!=='true'){
      const t=result.totals[0];
      for(const [label,value] of [['completed',t.completed],[t.commands===1?'command':'commands',t.commands],[t.errors===1?'failed event':'failed events',t.errors],['agent time',time(t.ms)]]){
        const item=element('span');
        item.append(element('strong',value),' '+label);
        stats.append(item);
      }
    }
    $('am-more').hidden=!result.more||replay||tab!=='log';
    $('am-steps').hidden=!replay;
    if(tab==='metrics')performance(result.totals);
    else if(replay) {
      const back=button('Previous',()=>{position--;paint();});
      const next=button('Next step',async()=>{
        const version=generation;
        if(position===rows.length-1){next.disabled=true;await loadMore();}
        if(version!==generation)return;
        if(position<rows.length-1)position++;
        paint();
      },'primary');
      back.disabled=!position;
      next.disabled=position+1>=count;
      $('am-steps').replaceChildren(back,element('strong',count?'Step '+(position+1)+' of '+count:'No steps'),next);
      timeline($('activity-feed'),rows.slice(position,position+1));
      const d=$('activity-feed').querySelector('.am-event-info');
      if(d)d.open=true;
    } else timeline($('activity-feed'),rows);
    $('am-retention').textContent='Detailed logging began '+formatTime(result.started)+'. Earlier entries show saved milestones. Technical details expire after 90 days. Summaries stay available.';
    warn(result.missed?'Some activity could not be saved by the worker.':'');
  }
  function sync(message) {
    $('am-sync').textContent=message||((replay?'Replay':live?'Live updates':'Updates paused')+' · Last synced '+clock.format(lastCheck||Date.now()));
    $('am-sync').classList.toggle('am-on',live&&!message&&!replay);
  }
  async function loadMore() {
    if(!result?.more || busy || !rows.length)return;
    const version=generation;
    const params=new URLSearchParams(key);
    params.set('through',result.cursor);
    params.set(replay?'after':'before',rows.at(-1).id);
    busy=true;
    try {
      const page=await request('/api/activity?'+params);
      if(version!==generation)return;
      rows.push(...page.rows);result.more=page.more;
      if(!replay){live=false;liveButton();sync();paint();}
    }catch(e){warn(e.message);}
    finally{if(version===generation)busy=false;}
  }
  async function load(force=false) {
    if(!visible()||busy||timer||tab==='jobs'||!state.worker?.monitor||(!force&&(!live||replay)))return;
    const params=filters(), query=params.toString(),version=generation;
    if(query===key && result && !force)params.set('check',result.cursor);
    busy=true;
    try {
      const data=await request('/api/activity?'+params);
      if(version!==generation || !visible())return;
      lastCheck=Date.now();
      sync();
      if(!data.unchanged){
        key=query;result=data;rows=data.rows;paint();
      }else if(!result.missed)warn('');
    }catch(e){
      if(version===generation){sync('Connection interrupted');warn(e.message);}
    }finally{if(version===generation)busy=false;}
  }
  async function download() {
    const b=$('am-export'),params=new URLSearchParams(key);
    if(!result || tab==='jobs' || !result.cursor)return;
    params.set('through',result.cursor);
    params.set('details','1');
    params.set('order','asc');
    params.set('limit',40);
    const parts=['[\n'];
    b.disabled=true;
    let total=0;
    try {
      for(;;) {
        const page=await request('/api/activity?'+params);
        for(const item of page.rows){
          const entry={...item,timestamp:new Date(item.at).toISOString(),agentName:agentName(item.agent)};
          parts.push((total?',\n':'')+JSON.stringify(entry));
          total++;
        }
        b.textContent='Exporting '+total;
        if(!page.more)break;
        params.set('after',page.rows.at(-1).id);
      }
      parts.push('\n]');
      const url=URL.createObjectURL(new Blob(parts,{type:'application/json'}));
      const a=element('a');
      a.href=url;a.download='agent-activity-'+new Date().toISOString().slice(0,10)+'.json';
      a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){warn('Export failed. '+e.message);}
    finally{b.disabled=false;b.textContent='Export JSON';}
  }
  function liveButton() {
    const b=$('am-live');
    pressed(b,live&&!replay);
    b.textContent=replay?'Go live':live?'Live':'Resume live';
    b.title=live?'Freeze activity updates':'Resume activity updates';
    $('am-replay').textContent=replay?'Exit replay':'Replay';
  }
  function render() {
    if(!loaded || $('activity-page').hidden)return;
    $('am-date').hidden=$('activity-hours').value!=='custom';
    if(team){if(!memberHeader())return;}
    else directory();
    fillFilters();
    current();
    if(!state.worker?.monitor)tab='jobs';
    for(const b of $('am-tabs').children) {
      pressed(b,b.dataset.tab===tab);
      b.disabled=b.dataset.tab!=='jobs'&&!state.worker?.monitor;
    }
    $('am-filters').hidden=tab==='jobs';
    $('am-compact').hidden=tab==='jobs';
    $('am-compact').textContent=['am-task',...(!team?['am-project']:[]),...(tab==='log'?['am-search','am-kind']:[])].some(id=>$(id).value)
      || (tab==='log' && $('am-errors').getAttribute('aria-pressed')==='true')?'Filters applied':'Search and filters';
    $('am-strip').hidden=tab!=='log';
    $('am-export').hidden=tab==='jobs';
    $('am-live').hidden=tab==='jobs';
    $('am-steps').hidden=!replay;
    $('am-view').classList.toggle('am-metrics',tab==='metrics');
    liveButton();
    if(tab==='jobs'){
      $('am-more').hidden=true;
      $('am-retention').textContent='';
      sync(state.worker?.monitor?'Active assignments stay visible in every time range.':'Showing saved assignments. Detailed logging is unavailable on this worker.');
      showAssignments();return;
    }
    if(!result)load(true);
    else if(live&&!replay)load();
  }
  function resetState() {
    clearTimeout(timer);timer=null;
    ++generation;
    busy=false;result=null;rows=[];key='';position=0;
    $('am-more').hidden=true;
    $('am-overview').replaceChildren();
    $('am-total').textContent='Loading…';
    $('activity-feed').replaceChildren();
    warn('');
  }
  function reset(keepReplay=false) {
    if(!keepReplay)replay=false;
    live=!replay;
    resetState();render();
  }
  function clearFilters(){
    for(const id of ['search','project','mode','task','kind'])$('am-'+id).value='';
    pressed($('am-errors'),false);
  }
  function taskPanel(task,previous) {
    const panel=previous||element('details',null,'am-task-panel');
    const controls=actions(task);
    if(previous) {
      previous.querySelector('.am-controls').replaceWith(controls);
      return previous;
    }
    const body=element('div',null,'am-mini');
    const open=button('Open full activity log ↗',()=>openLog('',task),'quiet');
    let cursor=null,fetching=false;
    async function update(){
      if(fetching||!panel.isConnected||!panel.open||document.hidden || !panel.getClientRects().length)return;
      fetching=true;
      const params=new URLSearchParams({task:task.id,limit:12});
      if(cursor!==null)params.set('check',cursor);
      try {
        const data=await request('/api/activity?'+params);
        if(!data.unchanged){cursor=data.cursor;timeline(body,data.rows,true);}
      }catch(e){cursor=null;body.textContent=e.message;}
      finally{fetching=false;}
    }
    panel.ontoggle=()=>{if(panel.open){detailPanel=update;update();}};
    panel.append(element('summary','Agent Activity Monitor'),controls,body,open);
    return panel;
  }
  function init() {
    anchor=document.createComment('Activity monitor home');
    $('activity-page').before(anchor);
    memberDialog=element('dialog');
    memberDialog.id='am-member';
    memberDialog.setAttribute('aria-labelledby','activity-heading activity-owner');
    const bar=element('div',null,'am-line am-member-bar');
    const name=element('span');name.id='am-team-name';
    const close=button('Back to team',closeMember,'secondary');
    bar.append(name,close);
    memberDialog.append(bar);
    document.body.append(memberDialog);
    memberDialog.addEventListener('cancel',e=>{e.preventDefault();closeMember();});
    memberDialog.addEventListener('close',()=>{if(!memberDialog.open)closeMember();});
    memberDialog.addEventListener('click',event=>{
      if(event.target!==memberDialog)return;
      const b=memberDialog.getBoundingClientRect();
      if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)closeMember();
    });
    const overview=element('div',null,'am-line');
    overview.id='am-overview';
    $('am-desc').after(overview);
    const date=element('input');
    date.id='am-date';date.type='date';date.hidden=true;
    date.setAttribute('aria-label','Activity date');
    const today=new Date();
    date.value=date.max=new Date(+today-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    date.onchange=()=>{if(!date.value)date.value=date.max;reset();};
    $('activity-hours').append(new Option('Specific date','custom'));
    $('activity-hours').after(date);
    const compact=button('Search and filters',()=>{
      const active=$('am-filters').classList.toggle('am-expanded');
      compact.setAttribute('aria-expanded',String(active));
    },'quiet');
    compact.id='am-compact';
    compact.setAttribute('aria-controls','am-filters');
    compact.setAttribute('aria-expanded','false');
    $('am-filters').before(compact);
    options('am-kind',[['','All event types'],...Object.entries(names)]);
    $('am-mobile').onchange=e=>selectAgent(e.target.value);
    for(const b of $('am-tabs').children)b.onclick=()=>{tab=b.dataset.tab;reset();};
    for(const id of ['activity-hours','am-task','am-project','am-mode','am-kind'])$(id).onchange=()=>reset();
    $('am-search').oninput=()=>{
      clearTimeout(timer);
      generation++;busy=false;
      timer=setTimeout(()=>reset(),280);
    };
    $('am-errors').onclick=e=>{pressed(e.target,e.target.getAttribute('aria-pressed')!=='true');reset();};
    $('am-clear').onclick=()=>{clearFilters();reset();};
    $('am-replay').onclick=()=>{replay=!replay;reset(true);};
    $('am-more').onclick=loadMore;
    $('am-live').onclick=()=>{
      if(replay || !live){reset();return;}
      generation++;busy=false;live=false;liveButton();sync();
    };
    $('am-export').onclick=download;
    setInterval(()=>{
      if(document.hidden)return;
      detailPanel?.();
      if(visible() && Date.now()>=nextRefresh) {nextRefresh=Date.now()+1900;load();}
    },2000);
    document.addEventListener('visibilitychange',()=>{if(visible())load();});
  }
  return {render,init,taskPanel,profileButton,memberTask,openMember};
})();
