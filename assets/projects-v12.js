'use strict';
const hubProjects = (() => {
  const tabs=['Overview','Team','Work','Memory','Library','Decisions','Routines','Timeline'];
  const initial=location.hash.slice(1).split('/');
  let id=initial[0]==='projects'?initial[1]||'':'';
  let tab=tabs.includes(initial[2])?initial[2]:tabs[0], detail, stamp='', ticket=0;
  const page=()=> $('projects-page');
  const dialog=()=> $('project-dialog');
  const path=()=>id?'projects/'+id+'/'+tab:'projects';
  const div=(style,...items)=>{const n=element('div',null,style);n.append(...items.filter(Boolean));return n;};
  const row=(...items)=>div('pr-row',...items);
  const copy=(title,sub)=>div('pr-copy',element('strong',title),sub&&element('p',sub,'pr-sub'));
  const note=text=>element('p',text,'pr-sub');
  const tag=(text,color='')=>element('span',text,'pr-tag '+color);
  const line=(...items)=>div('pr-line',...items);
  const title=text=>element('h2',text);
  const btn=(label,fn,style='secondary')=>{
    const b=element('button',label,style); b.type='button';
    b.onclick=async()=>{try{await fn();}catch(e){notice(e.message,true);}};return b;
  };
  const panel=(name,action,...items)=>div('pr-panel',div('pr-top',title(name),action),...items);
  const open=(key='',section='Overview')=>{
    if(key!==id) {detail=null;stamp='';}
    id=key;tab=section;showPage('projects');
  };
  const runs=p=>state.tasks.filter(t=>t.projectId===p.id);
  let board, boardRoot, boardId, boardRevision, boardPending;
  const inWork=key=>!!key && !page().hidden && id===key && tab==='Work';
  function refreshBoard(){
    if(inWork(boardId) && boardRoot?.isConnected)board.render();
  }
  function returnToWork(key,itemId){
    if(!key || page().hidden || id!==key)return false;
    if(tab!=='Work')open(key,'Work');
    if(boardId===key && boardRoot?.isConnected)board.reveal(itemId);
    return true;
  }
  const live=p=>p.status==='active' && p.members.some(x=>x.enabled);
  const active=p=>p.memory.filter(m=>m.status==='active');
  const dueSoon=p=>p.review && p.review<=todayKey();
  const initials=p=>element('span',p.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase(),'pr-icon');
  const status=p=>tag(p.status,p.status==='active'?'green':'');
  const sorted=()=>[...(state.projects||[])].sort((a,b)=>Number(a.status==='archived')-Number(b.status==='archived')||b.updatedAt.localeCompare(a.updatedAt));
  const labelFor=(m)=>m.scope==='project'?'Whole team':m.scope.startsWith('agent:')?agentName(m.scope.slice(6)):m.scope.slice(11);
  const brief='Prepare an internal founder review using the current objective, measurements, recent activity and approved memory. Distinguish evidence from assumptions. Identify blockers and recommend one decision with options, tradeoffs and a next step. Do not invent metrics.';
  function today(){
    let root=$('pr-today');
    if(!root){root=div('pr-today');root.id='pr-today';$('today-page').querySelector('header').after(root);}
    root.replaceChildren();
    for(const p of sorted().filter(p=>p.status!=='archived')){
      const failed=runs(p).filter(t=>t.status==='failed' && t.routineId && !state.tasks.some(x=>x.retryOf===t.id)).length;
      const info=[p.pending&&p.pending+' to review',dueSoon(p)&&'Objective review due',failed&&failed+' failed routines'].filter(Boolean);
      if(info.length)root.append(btn(p.name+' · '+info.join(' · '),()=>open(p.id,p.pending?'Decisions':failed?'Routines':'Overview'),'task-link'));
    }
    root.hidden=!root.childElementCount;
  }
  function sync(){
    if(!$('today-page').hidden)today();
    if(!page().hidden)render(true);
  }
  async function render(boardRefreshed=false){
    const version=++ticket, root=page(), summary=projectFor(id);
    if(!id||!summary){
      if(!state.projects)return root.replaceChildren(note('The server needs the Projects update before you can create a project.'));
      id='';detail=null;stamp='';
      const head=div('page-header',div('',element('h1','Projects'),note('Manage your teams, decisions and work in one place.')),btn('New project',()=>settings(),'primary'));
      const grid=div('pr-grid');
      for(const p of sorted()){
        const card=btn('',()=>open(p.id),'pr-card');
        const tasks=runs(p);
        const working=tasks.filter(t=>t.status==='running').length;
        const queued=tasks.filter(t=>t.status==='queued').length;
        card.append(div('pr-top',initials(p),status(p)),title(p.name),note(p.objective||p.mission||'Set an objective to get started.'),
          row(tag(p.members.length+(p.members.length===1?' member':' members')),queued&&tag(queued+' queued'),tag(working+' in progress'),p.pending&&tag(p.pending+' to review','gold')));
        grid.append(card);
      }
      root.replaceChildren(head,grid);
      if(!grid.childElementCount)root.append(div('pr-welcome',element('div','✦','pr-star'),title('Start your first project'),
        note('Give your team a shared objective and a place to keep decisions. Add agents when you’re ready.'),
        btn('Create project',()=>settings(),'primary')));
      if(projectNames().length) root.append(panel('Existing local labels',null,note('Create a project from a label, then choose what to copy from Memory. Nothing is uploaded automatically.'),
        row(...projectNames().filter(name=>!sorted().some(p=>p.name===name)).map(name=>btn('+ '+name,()=>settings(null,name),'task-link')))));
      return;
    }
    // Task changes do not remount the board while the owner is typing or dragging.
    if(inWork(boardId) && boardRoot?.isConnected && boardRevision===summary.revision && boardPending===summary.pending){
      if(!boardRefreshed)refreshBoard();
      return;
    }
    const token=[id,summary.revision,summary.seq].join('/');
    if(token!==stamp){
      if(!detail)root.replaceChildren(note('Loading project…'));
      try{
        const p=await request('/api/projects/'+id);
        if(version!==ticket||id!==p.id)return;
        detail=p;stamp=token;
      }catch(e){if(version===ticket)root.replaceChildren(note(e.message),btn('Retry',render));return;}
    }
    if(!detail)return;
    const p=detail;
    const head=div('pr-head',div('pr-top',btn('← All projects',()=>open(),'task-link'),row(
      btn('Export',()=>download(p)),p.status!=='archived'&&btn('Settings',()=>settings(p)),
      btn(p.status==='active'?'Pause':p.status==='paused'?'Resume':'Restore',()=>lifecycle(p,p.status==='active'?'paused':'active')))),
      row(initials(p),element('h1',p.name),status(p)),tab!=='Work'&&p.mission&&note(p.mission));
    const nav=div('pr-tabs');
    for(const name of tabs){
      const n=p.memory.filter(m=>m.status==='pending').length;
      const b=btn(name+(name==='Decisions'&&n?' ('+n+')':''),()=>open(id,name),'pr-tab');
      b.setAttribute('aria-pressed',String(tab===name));nav.append(b);
    }
    const q=$('pr-find'),query=q?.value||'',focus=q===document.activeElement;
    const body=div('pr-body');
    root.replaceChildren(head,nav,body);
    if(p.status!=='active')body.append(note('Dispatch is stopped. Running tasks can finish. '+(p.status==='archived'?'Restore to make changes.':'')));
    ({Overview:overview,Team:team,Work:work,Memory:memory,Library:library,Decisions:decisions,Routines:routines,Timeline:timeline})[tab](p,body);
    if($('pr-find') && query){$('pr-find').value=query;$('pr-find').oninput();if(focus)$('pr-find').focus();}
  }
  async function download(p){
    const data=await request('/api/projects/'+p.id+'?export=1');
    const a=element('a');a.download='project-'+p.id+'.json';
    a.href=URL.createObjectURL(new Blob([JSON.stringify({project:data,tasks:runs(p)},null,2)],{type:'application/json'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  async function mutate(p,data){
    const out=await request('/api/projects'+(p?'/'+p.id:''),{...data,revision:p?.revision});
    stamp='';++ticket;
    if(!p){id=out.id;tab='Overview';updateLink('projects');}
    await refresh(true);
    if(!p && !projectFor(out.id))open(out.id);
    return out;
  }
  async function lifecycle(p,status){
    if(status==='archived'&&!confirm('Archive this project and stop future dispatch? You can restore it later.'))return;
    await mutate(p,{op:'status',status});
    if(dialog().open)dialog().close();
  }
  function form(p,name,op,fields,saveLabel='Save',extra={},help='',custom=null){
    const box=dialog(),f=element('form'),heading=title(name);heading.id='project-title';
    const cancel=btn('Cancel',()=>box.close());
    const submit=element('button',saveLabel,'primary');submit.type='submit';
    const error=element('p','','error');error.setAttribute('role','alert');
    const controls=div('dialog-actions',cancel,submit);
    f.append(heading);
    if(help)f.append(note(help));
    const checks=[];
    for(const [key,label,type='text',value='',max=140,required=false] of fields){
      const wrap=element('label',label);
      const c=element(Array.isArray(type)?'select':type==='area'?'textarea':'input');
      c.name=key;
      if(Array.isArray(type))for(const [k,text] of type)c.append(new Option(text,k));
      else if(type==='area')c.rows=4;
      else c.type=type;
      if(type==='checkbox'){wrap.className='pr-check';c.checked=!!value;checks.push(key);wrap.prepend(c);}
      else{c.value=value??'';wrap.append(c);c.required=required;c.maxLength=max;}
      f.append(wrap);
    }
    f.append(error,controls);box.replaceChildren(f);
    f.onsubmit=async e=>{
      e.preventDefault();if(submit.disabled)return;
      error.textContent='';submit.disabled=cancel.disabled=true;
      const data={op,...extra,...Object.fromEntries(new FormData(f))};
      for(const key of checks)data[key]=f.elements.namedItem(key).checked;
      try {
        if(custom)await custom(data,f);else await mutate(p,data);
        box.close();
      }catch(e){error.textContent=e.message;if(e.status===409)void refresh(true);}
      finally{submit.disabled=cancel.disabled=false;}
    };
    if(!box.open)box.showModal();
    box.scrollTop=0;return f;
  }
  function settings(p,name=''){
    const connected=(state.workflow?.codeTargets||[]).filter(t=>t.workspace&&t.connected);
    const selected=p?.repositories||[];
    const available=[...connected,...selected.filter(k=>!connected.some(t=>t.key===k)).map(key=>({key,label:key+' · Disconnected'}))];
    const f=form(p,p?'Project settings':'New project','edit',[
      ['name','Project name','text',p?.name||name,60,true],
      ['mission','Mission','area',p?.mission,2200],
      ['zone','Time zone','text',p?.zone||Intl.DateTimeFormat().resolvedOptions().timeZone,64,true],
      ...p?[['daily','Task starts per day (1–200)','number',p.daily],['parallel','Concurrent tasks (1–12)','number',p.parallel],
        ['depth','Maximum suggested follow-ups in a chain (0–8)','number',p.depth]]:
        [['objective','First objective (optional)','text','',500]]
    ],p?'Save changes':'Create project',{},'',async data=>{
      if(available.length){
        data.repositories=available.filter(t=>f.elements.namedItem('repository-'+t.key).checked).map(t=>t.key);
        for(const t of available)delete data['repository-'+t.key];
      }
      await mutate(p,data);
    });
    if(available.length){
      const group=div('pr-list',element('strong','Linked repositories'),
        note('Project tasks and chats can use these folders on the VPS. Changes stay private until you review them.'));
      group.setAttribute('role','group');
      group.setAttribute('aria-label','Linked repositories');
      for(const t of available){
        const label=element('label',null,'pr-check');
        const input=element('input');
        input.type='checkbox';
        input.name='repository-'+t.key;
        input.checked=selected.includes(t.key);
        label.append(input,copy(t.label,t.repository?[t.repository,t.base].join(' · '):'Uncheck to remove the link'));
        group.append(label);
      }
      f.insertBefore(group,f.querySelector('.error'));
    }
    if(p)f.lastElementChild.prepend(btn('Archive',()=>lifecycle(p,'archived'),'task-link'));
  }
  function objective(p){
    form(p,'Current objective','objective',[
      ['objective','Objective','area',p.objective,500,true],['baseline','Starting point','text',p.baseline,120],
      ['target','Target','text',p.target,120],['deadline','Deadline','date',p.deadline],['measurement','Latest measurement','text',p.measurement,120],
      ['source','Measurement source','text',p.source,300],['period','Reporting period','text',p.period,100],['review','Review on','date',p.review]
    ],'Save objective');
  }
  function overview(p,body){
    const ts=runs(p),n=p.memory.filter(m=>m.status==='pending').length;
    const free=p.status!=='archived';
    const goal=panel('Current objective',free&&btn(p.objective?'Update':'Set objective',()=>objective(p),'task-link'),
      element('h3',p.objective||'Set a measurable goal for your team.','pr-goal'),
      row(p.target&&tag('Target · '+p.target),p.deadline&&tag('Due '+p.deadline),p.review&&tag('Review '+p.review,dueSoon(p)?'gold':'')),
      note([p.baseline&&'Started at '+p.baseline,p.measurement?'Latest · '+p.measurement:'No measurements yet',p.period,p.source].filter(Boolean).join(' · ')));
    const count=p.members.filter(m=>m.enabled).length;
    const next=panel('Needs your attention',null,
      btn(n?n+' pending proposals':'Review decisions',()=>open(id,'Decisions'),'task-link'),
      !p.members.length?btn('Assign your first member',()=>open(id,'Team'),'task-link'):note(count+(count===1?' active team member':' active team members')),
      ...ts.filter(t=>['failed','suggested'].includes(t.status)).slice(0,3).map(t=>line(taskLink(t),taskBadge(t))));
    body.append(div('pr-two',goal,next));
    const drafts=workspace.plans.filter(d=>d.projectId===p.id);
    const totals=[drafts.filter(d=>d.stage==='ready').length+' ready',ts.filter(t=>t.status==='queued').length+' queued',ts.filter(t=>t.status==='running').length+' in progress'];
    body.append(div('pr-top',row(btn('View task board',()=>open(p.id,'Work')),note(totals.join(' · '))),
      live(p)&&row(btn('New task',()=>openTask('auto','',{projectId:p.id}),'primary'),btn('Project chat',()=>switchComposer('','auto',[],'',true,p.id)),btn('Prepare review',()=>openTask('auto','',{projectId:p.id,title:'Founder review',description:brief})))));
    body.append(panel('Recent activity',btn('Full timeline',()=>open(id,'Timeline'),'task-link'),...p.events.slice(0,6).map(eventLine)));
  }
  function editMember(p,m){
    const choices=specialists().filter(a=>m?a.id===m.id:!p.members.some(x=>x.id===a.id)).map(a=>[a.id,a.name]);
    if(!choices.length)return notice('All available profiles have been assigned.');
    form(p,m?'Edit member':'Assign member','member',[
      ['id','Agent profile',choices,m?.id||choices[0][0]],['role','Project role','text',m?.role||choices[0][1],100,true],
      ['department','Department','text',m?.department,72],['duties','Responsibilities','area',m?.duties,1200],
      ['enabled','Available for assignments','checkbox',m?.enabled??true],
      ['propose','Allow memory proposals','checkbox',m?.propose??true],['lead','Prefer for coordination','checkbox',m?.lead]
    ],m?'Save changes':'Assign member',{},'Members work from supplied context and can return reports. Only you can approve policy changes.');
  }
  function team(p,body){
    const free=p.status!=='archived';
    body.append(div('pr-top',title('Project team'),free&&btn('Assign member',()=>editMember(p),'primary')));
    if(!p.members.length)body.append(note('Assign existing profiles here. Their roles and permissions apply only to this project.'));
    for(const dep of new Set(p.members.map(m=>m.department))){
      const grid=div('pr-grid');body.append(title(dep||'General'),grid);
      for(const m of p.members.filter(m=>m.department===dep)){
        const tasks=runs(p).filter(t=>activityMonitor.memberTask(t,p,m));
        const view=btn('View activity',()=>activityMonitor.openMember(p,m),'primary');
        view.setAttribute('aria-label','View activity for '+m.role);
        grid.append(panel(m.role,tag(m.enabled?'Active':'Paused',m.enabled?'green':''),copy(agentName(m.id),m.duties),
          row(m.lead&&tag('Lead'),tag(m.propose?'May propose memory':'Reports only')),
          ...tasks.slice(0,3).map(t=>line(taskLink(t),taskBadge(t))),
          row(state.worker?.monitor && m.memberId && view,free&&btn('Edit',()=>editMember(p,m)),free&&btn('Remove',()=>{if(confirm('Remove this assignment? Previous results will remain.'))return mutate(p,{op:'removeMember',id:m.id});},'task-link'))));
      }
    }
  }
  function work(p,body){
    body.append(div('pr-top',title('Project tasks'),live(p)?row(btn('New chat',()=>switchComposer('','auto',[],'',true,p.id)),btn('New task',()=>openTask('auto','',{projectId:p.id}),'primary')):btn('View team',()=>open(id,'Team'))));
    if(boardId!==p.id || boardRevision!==p.revision){
      boardId=p.id;boardRevision=p.revision;
      board=createTaskBoard(p.id);
      boardRoot=element('section');
      boardRoot.id='pr-board';
      boardRoot.setAttribute('aria-label','Project task board');
      board.init(boardRoot);
    }
    boardPending=projectFor(p.id).pending;
    body.append(boardRoot,note('Drafts and review marks stay in this browser. Queue a task to start agent work. List includes dismissed and discarded tasks.'));
    board.render();
  }
  function editMemory(p,m,kind='knowledge'){
    const pending=m?.status==='pending';
    const audiences=[['project','Whole project'],...Array.from(new Set(p.members.map(x=>x.department).filter(Boolean)),d=>['department:'+d,d]),...p.members.map(x=>['agent:'+x.id,agentName(x.id)])];
    const f=form(p,pending?'Review proposal':m?'Revise record':kind==='decision'?'Record decision':'Add memory',pending?'resolve':'memory',[
      ['kind','Type',(pending?[m.kind]:['knowledge','procedure','direction','decision']).map(k=>[k,k[0].toUpperCase()+k.slice(1)]),m?.kind||kind],
      ['title','Title','text',m?.title,140,true],['body','Details','area',m?.body,6000,true],['reason','Reason or evidence','area',m?.reason,1400],
      ['scope','Audience',audiences,m?.scope||'project'],['review','Review on','date',m?.review],
      ['pinned','Include in every eligible assignment','checkbox',m?.pinned]
    ],pending?'Approve':m?'Save revision':'Save record',{id:m?.id,action:'approve',source:m?.source},'Decisions and direction apply to the whole project. Scoped notes are used on direct assignments only. Results are visible to the owner.');
    const update=()=>{f.elements.scope.parentElement.hidden=pending||['decision','direction'].includes(f.elements.kind.value);};
    f.elements.kind.onchange=update;update();
  }
  function memoryLine(p,m){
    const free=p.status!=='archived',waiting=m.status==='pending';
    const source=taskById(m.source);
    const full=element('details',null,'pr-record');
    const summary=element('summary');
    summary.append(tag(m.kind),element('strong',m.title),tag(m.status,waiting?'gold':m.status==='active'?'green':''));
    full.append(summary,element('p',m.body,'plain'),note([m.actor,formatTime(m.at),labelFor(m),m.pinned&&'Pinned',m.review&&'Review '+m.review].filter(Boolean).join(' · ')));
    if(m.reason)full.append(note(m.reason));
    if(m.resolution)full.append(note(m.resolution));
    if(source)full.append(taskLink(source,'Source · '+source.title));
    if(m.replaces){
      const prior=p.memory.find(x=>x.id===m.replaces);
      if(prior)full.append(copy('Previous version',prior.body));
    }
    if(free&&waiting)full.append(row(btn('Review & approve',()=>editMemory(p,m),'primary'),
      btn('Defer',()=>form(p,'Defer proposal','resolve',[['review','Review on','date',m.review,10,true],['reason','Reason','text','',500]],'Defer',{id:m.id,action:'defer'})),
      btn('Reject',()=>form(p,'Reject proposal','resolve',[['reason','Reason (optional)','text','',500]],'Reject',{id:m.id,action:'reject'}),'task-link')));
    if(free&&m.status==='active')full.append(row(btn('Revise',()=>editMemory(p,m)),btn('Retire',()=>{if(confirm('Remove this record from future context? History will be kept.'))return mutate(p,{op:'retire',id:m.id});},'task-link')));
    return full;
  }
  function importLocal(p){
    const items=[...workspace.docs.map(d=>({key:'doc:'+d.id,title:d.title,body:d.body,label:d.project})),
      ...workspace.plans.map(d=>({key:'draft:'+d.id,title:d.title,body:d.description||d.title,label:d.project}))].filter(d=>!p.imports.includes(d.key));
    if(!items.length)return notice('No new local notes or drafts available.');
    const f=form(p,'Copy into project memory','import',[],'Copy selected',{},'Only selected text is copied as pending knowledge. Original notes and drafts stay in this browser. Entries over 6,000 characters must be shortened first.',async(_,f)=>{
      const keys=new FormData(f).getAll('copy');
      await mutate(p,{op:'import',items:items.filter(x=>keys.includes(x.key))});
    });
    for(const d of items){
      const l=element('label',[d.label||'Unassigned',d.title,d.body.length+' chars'].join(' · '),'pr-check');
      const box=element('input');box.type='checkbox';box.name='copy';box.value=d.key;box.disabled=d.body.length>6000;
      l.prepend(box);f.insertBefore(l,f.lastElementChild.previousElementSibling);
    }
  }
  function memory(p,body){
    body.append(div('pr-top',title('Shared memory'),p.status!=='archived'&&row(btn('Copy local notes',()=>importLocal(p)),btn('Add memory',()=>editMemory(p),'primary'))));
    body.append(row(note('Agents can search active records during work. Pins are always included for their audience.'),btn('Search project library',()=>open(p.id,'Library'),'task-link')));
    const input=element('input');input.type='search';input.id='pr-find';input.placeholder='Search records and earlier versions';input.setAttribute('aria-label','Search memory');
    const items=p.memory.map(m=>memoryLine(p,m));
    const history=element('details');history.append(element('summary','Earlier versions and retired records'));
    const current=div('pr-list');
    p.memory.forEach((m,i)=>(['active','pending'].includes(m.status)?current:history).append(items[i]));
    input.oninput=()=>{items.forEach(n=>n.hidden=!n.textContent.toLowerCase().includes(input.value.toLowerCase()));history.open=!!input.value;};
    body.append(input,current);
    if(!current.childElementCount)body.append(note('Add a procedure or record a decision to guide future assignments.'));
    if(history.childElementCount>1)body.append(history);
  }
  function share(p,one) {
    const docs=one?[one]:workspaceDocs().sort((a,b)=>Number(b.project===p.name)-Number(a.project===p.name)||a.title.localeCompare(b.title));
    if(!docs.length)return notice('Create a note under Documents first.');
    const f=form(p,one?'Update shared copy':'Share documents','shareDocuments',[],
      one?'Update copy':'Share selected',{},'Selected text is copied to '+p.name+' on your private worker. All project agents can search it. Sharing again replaces the shared copy. Local edits stay private until you share again.',
      async (_,form)=>{
        const selected=new Set(new FormData(form).getAll('share'));
        const items=docs.filter(d=>selected.has(d.id)).map(({id,title,body,updatedAt})=>({id,title,body,updatedAt}));
        if(!items.length)throw Error('Select a document to share.');
        if(new Blob([JSON.stringify(items)]).size>510000)throw Error('Share fewer documents at a time.');
        if(items.some(d=>!workspace.docs.some(w=>w.id===d.id&&w.updatedAt===d.updatedAt&&w.body===d.body)))throw Error('A note changed. Reopen this list.');
        await mutate(p,{op:'shareDocuments',items});
        notice('Shared with '+p.name+'. Agents can search the new text on their next assignment.');
      });
    for(const d of docs) {
      const previous=p.documents.find(x=>x.localId===d.id);
      const status=previous?(previous.sourceAt===d.updatedAt?'Shared':'Replaces shared copy'):'Local only';
      const label=element('label',null,'pr-check');
      const box=element('input');box.type='checkbox';box.name='share';box.value=d.id;box.checked=!!one;
      label.append(box,copy(d.title,[d.project||'No local label',status,d.body.length.toLocaleString()+' characters'].join(' · ')));
      f.insertBefore(label,f.lastElementChild.previousElementSibling);
    }
  }
  async function viewSource(p,type,key) {
    const source=type==='document'?await request('/api/projects/'+p.id+'?document='+encodeURIComponent(key)):
      p.memory.find(m=>m.id===key&&m.status==='active');
    if(!source||id!==p.id)return;
    const box=dialog(), heading=title(source.title);heading.id='project-title';
    box.replaceChildren(div('pr-panel pr-reading',heading,note((type==='document'?'Shared document':'Project memory')+' · '+formatTime(source.at)),
      element('p',source.body,'plain'),btn('Close',()=>box.close())));
    box.showModal();box.scrollTop=0;
  }
  function library(p,body) {
    if(!p.documents)return body.append(note('The worker needs the project library update.'));
    const editable=p.status!=='archived';
    const count=active(p).filter(m=>m.scope==='project').length;
    const field=element('input');field.type='search';field.maxLength=300;field.placeholder='Search by keyword';
    field.setAttribute('aria-label','Search memory and documents');
    const results=div('pr-list');results.setAttribute('aria-live','polite');
    const searchForm=element('form',null,'pr-search');
    const submit=element('button','Search','secondary');submit.type='submit';searchForm.append(field,submit);
    let version=0;
    async function find(offset=0) {
      const query=field.value.trim(),v=++version;
      results.replaceChildren(note('Searching…'));
      try{
        const data=await request('/api/projects/'+p.id,{op:'searchLibrary',query,offset});
        if(v!==version)return;
        results.replaceChildren(note(data.total?('Showing '+(offset+1)+'–'+(offset+data.matches.length)+' of '+data.total):'No matches. Try fewer keywords.'));
        for(const m of data.matches) {
          results.append(line(div('pr-copy',btn(m.title,()=>viewSource(p,m.type,m.id.slice(2)),'task-link'),note(m.excerpt||formatTime(m.at))),tag(m.kind||m.type)));
        }
        results.append(row(offset&&btn('Previous',()=>find(offset-6)),data.nextOffset!=null&&btn('Next',()=>find(data.nextOffset)),btn('Clear',()=>{field.value='';results.replaceChildren();field.focus();},'task-link')));
      }catch(e){if(v===version)results.replaceChildren(note(e.message));}
    }
    field.oninput=()=>{version++;results.replaceChildren();};
    searchForm.onsubmit=e=>{e.preventDefault();void find();};
    body.append(panel('Agent search',tag(count+' '+(count===1?'memory':'memories')+' · '+p.documents.length+' document'+(p.documents.length===1?'':'s'),'green'),
      note('Preview what all project agents can search and open while working. Direct assignments can also use memory scoped to the agent or department.'),
      searchForm,results));
    const list=panel('Shared documents',editable&&btn('Share documents',()=>share(p),'primary'),
      note('This library holds copies. After editing a local document, update its shared copy here. Stopping sharing affects future assignments.'));
    if(!p.documents.length)list.append(note('No documents shared yet. Your notes in Documents stay private until selected.'));
    for(const doc of p.documents) {
      const local=workspace.docs.find(d=>d.id===doc.localId);
      const changed=local&&local.updatedAt!==doc.sourceAt;
      list.append(line(copy(doc.title,doc.size.toLocaleString()+' characters · Shared '+formatTime(doc.at)),
        tag(local?(changed?'Local changes':'In sync'):'Shared copy',changed?'gold':'green'),
        row(btn('Open',()=>viewSource(p,'document',doc.id)),
          editable&&changed&&btn('Update',()=>share(p,local),'primary'),
          editable&&btn('Stop sharing',async()=>{
            if(confirm('Stop sharing “'+doc.title+'” with '+p.name+'? The shared copy will be removed. This leaves any local note, existing tasks and their history intact.'))
              await mutate(p,{op:'unshareDocument',id:doc.id});
          },'task-link'))));
    }
    body.append(list);
  }
  function decisions(p,body){
    const proposals=p.memory.filter(m=>m.status==='pending');
    body.append(div('pr-top',title('Decisions'),p.status!=='archived'&&btn('Record decision',()=>editMemory(p,null,'decision'),'primary')),
      panel('Awaiting review',tag(proposals.length),...proposals.map(m=>memoryLine(p,m))));
    if(!proposals.length)body.lastChild.append(note('New proposals from completed work will appear here.'));
    body.append(title('Active decisions'),...active(p).filter(m=>m.kind==='decision').map(m=>memoryLine(p,m)));
  }
  const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  function editRoutine(p,r){
    const people=[['auto','Coordinator'],...p.members.map(m=>[m.id,agentName(m.id)])];
    form(p,r?'Edit routine':'New routine','routine',[
      ['title','Name','text',r?.title||'Weekly founder review',140,true],['prompt','Assignment','area',r?.prompt||brief,4000,true],
      ['agent','Assign to',people,r?.agent||'auto'],['weekday','Repeat',[['-1','Daily'],...days.map((d,i)=>[String(i),d])],r?.weekday??1],
      ['time','Time · '+p.zone,'time',r?.time||'09:00',5,true],['enabled','Enable scheduled runs','checkbox',r?.enabled]
    ],'Save routine',{id:r?.id},'Schedules run on the private worker, including when the dashboard is closed. Missed times can run later the same day.');
  }
  function routines(p,body){
    const free=p.status!=='archived';
    body.append(div('pr-top',title('Scheduled work'),free&&btn('New routine',()=>editRoutine(p),'primary')),
      note(p.zone+' · '+p.daily+' task starts per day · '+p.parallel+' concurrent tasks · '+p.depth+' suggested follow-ups per chain'));
    if(!p.routines.length)body.append(note('No routines configured. You can start with a weekly founder review.'));
    for(const r of p.routines){
      const last=taskById(r.lastTask);
      body.append(panel(r.title,tag(r.enabled?'Enabled':'Off',r.enabled?'green':''),copy((days[r.weekday]||'Daily')+' · '+r.time,agentName(r.agent)),
        note(r.prompt),r.error&&note('Missed run · '+r.error),last&&line(taskLink(last,'Last run'),taskBadge(last)),
        free&&row(btn('Edit',()=>editRoutine(p,r)),live(p)&&btn('Run now',()=>openTask(r.agent,'',{projectId:id,title:r.title,description:r.prompt})),
          btn('Remove',()=>{if(confirm('Remove this routine? Earlier assignments will remain.'))return mutate(p,{op:'removeRoutine',id:r.id});},'task-link'))));
    }
  }
  function eventLine(e){
    const t=taskById(e.source);
    const info=copy(e.summary,e.actor+' · '+formatTime(e.at));
    if(e.detail){
      const more=element('details');more.append(element('summary','Details'));
      for(const [k,v] of Object.entries(e.detail)) {
        if(v==null||v==='')continue;
        const label=k.charAt(0).toUpperCase()+k.slice(1);
        const text=typeof v==='object'?Object.entries(v).filter(([,x])=>x).map(([name,x])=>name+' · '+x).join(' / '):String(v);
        more.append(note(label+' · '+text));
      }
      info.append(more);
    }
    return line(info,t&&taskLink(t,'View task'));
  }
  function timeline(p,body){
    body.append(title('Project timeline'),note('Latest 120 changes. Export the project to see the full history.'),...p.events.map(eventLine));
  }
  return {open,path,sync,render,today,inWork,refreshBoard,returnToWork};
})();
