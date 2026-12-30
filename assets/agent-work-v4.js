'use strict';

const agentWork = (() => {
  function button(label,run,style='secondary'){
    const node=element('button',label,style);
    node.type='button';
    node.onclick=async()=>{
      node.disabled=true;
      try { await run(); }
      catch(error){
        const issue=node.closest('.work-decisions')?.querySelector('.form-error');
        if(issue) issue.textContent=error.message;
        else notice(error.message,true);
      }
      finally { node.disabled=false; }
    };
    return node;
  }
  function editor(title,description,value,submit,save,settings){
    const dialog=element('dialog',null,'work-editor');
    dialog.setAttribute('aria-label',title);
    const form=element('form');
    const field=element('textarea');
    field.value=value;
    field.rows=settings?10:5;
    field.required=true;
    field.setAttribute('aria-label',title);
    field.maxLength=settings?3000:4000;
    const issue=element('p',null,'form-error');
    issue.setAttribute('role','alert');
    const buttons=element('div',null,'task-actions');
    const confirm=element('button',submit,'primary');
    confirm.type='submit';
    buttons.append(button('Cancel',()=>dialog.close()),confirm);
    form.append(element('h2',title),element('p',description,'muted'),field);
    const toggle=element('input');
    if(settings){
      const label=element('label',null,'work-toggle');
      toggle.type='checkbox';
      toggle.checked=settings.autoReview;
      label.append(toggle,element('span','Automatically review each run and suggest follow-up tasks'));
      form.append(label);
    }
    form.append(issue,buttons);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!field.value.trim()){issue.textContent='Enter a message first.';return;}
      confirm.disabled=true;
      try{await save(field.value.trim(),toggle.checked);dialog.close();}
      catch(error){ issue.textContent=error.message; }
      finally{ confirm.disabled=false; }
    };
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.showModal();
  }
  async function configure(){
    const settings=await request('/api/agent-settings');
    editor('Global agent settings','Shared instructions apply to future assignments across projects. Permissions stay unchanged. Keep passwords and keys out of these instructions.',
      settings.rules,'Save changes',async(rules,autoReview)=>{
        await request('/api/agent-settings',{revision:settings.revision,rules,autoReview});
        await refresh(true);
        notice('Shared instructions saved.');
      },settings);
  }
  async function check(id){
    const task=await request('/api/checks',{id});
    await refresh(true);
    setBoard(true);
    goToTask(task);
  }
  function diffView(patch){
    const pre=element('pre',null,'patch-preview');
    for(const line of patch.split('\n')){
      const type=/^(\+\+\+ |--- |diff --git |index |@@)/.test(line)?'meta':line.startsWith('+')?'added':line.startsWith('-')?'removed':'';
      pre.append(element('span',line+'\n',type));
    }
    return pre;
  }
  function patchResult(task,result,proof,multiple){
    const name=proof.repository.split('/').pop();
    result.append(element('p',proof.repository+' · '+proof.revision.slice(0,8)+' · Preview only','muted'));
    if(proof.environment && proof.verified){
      const v=proof.verified;
      const log=element('details',null,'work-proof');
      const label=!v.ok?'Checks incomplete or failed':v.total?v.passed+' of '+v.total+' tests passed':'Source check passed · No tests run';
      log.open=!v.ok;
      log.append(element('summary',label),element('p','Ran in an isolated VPS workspace without network access.','muted'),
        element('code',v.log||'No automated check was available.'));
      result.append(log);
    }else if(proof.verified){
      const log=element('details',null,'work-proof');
      log.append(element('summary',proof.verified.passed+' of '+proof.verified.total+' offline checks passed'),element('p','The patch was applied to a separate copy. No live accounts were used.','muted'),element('code',proof.verified.log));
      result.append(log);
    }else result.append(element('p','This change has not been run or tested.','muted'));
    result.append(diffView(proof.patch));
    const actions=element('div',null,'work-line');
    actions.append(button(multiple?'Download '+name+' patch':'Download patch',()=>{
      const url=URL.createObjectURL(new Blob([proof.patch],{type:'text/plain;charset=utf-8'}));
      const link=element('a');link.href=url;link.download='task-'+(multiple?name+'-':'')+task.id+'-v'+(task.version||1)+'.patch';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    },'task-link'));
    if(task.ownerReview==='approved'){
      const prompt='Open a draft PR for approved Task Hub task '+task.id+' version '+(task.version||1)+' in '+proof.repository+'. Verify approval and patch SHA-256 '+proof.digest+' against the private Task Hub record. Use only this patch, based on '+proof.revision+'. Stop if the base moved. Create a new task-hub/'+task.id+'-v'+(task.version||1)+' branch only. Never push to main or master, merge, or deploy. Return the draft PR link.';
      actions.append(button(multiple?'Copy request for '+name:'Copy request for Codex',async()=>{
        try{await navigator.clipboard.writeText(prompt);notice('Paste the request into Codex to open a draft PR.');}
        catch{const field=element('textarea');field.value=prompt;field.readOnly=true;result.append(field);field.select();}
      },'secondary'));
    }
    result.append(actions,element('p',task.ownerReview==='approved'?'Paste the request into Codex to open a draft PR. The dashboard has read-only access.':'Approval records your decision here. It does not publish code.','muted'));
  }

  function renderSettings(){
    const area=$('agent-settings');
    area.hidden=!state.workflow;
    if(!state.workflow)return;
    const tools=element('div',null,'work-line');
    const info=element('div');
    info.append(element('h2','Shared instructions'),element('p','Control how agents respond and when they suggest follow-ups.','muted'));
    tools.append(info,button('Global agent settings',configure));
    const checks=element('section',null,'installed-checks');
    checks.append(element('h2','Run QA checks'),element('p','These checks use offline copies and sample data. They do not touch live accounts.','muted'));
    for(const suite of state.workflow.checks){
      const row=element('div',null,'work-line');
      const name=element('div');
      name.append(element('strong',suite.title));
      if(suite.revision)name.append(element('small','Saved version '+suite.revision.slice(0,8)));
      const active=state.tasks.find(t=>t.check===suite.id && ['running','queued'].includes(t.status));
      const run=button(active?'View run':'Run checks',()=>active?goToTask(active):check(suite.id),'primary');
      run.setAttribute('aria-label',run.textContent+' · '+suite.title);
      row.append(name,run);
      checks.append(row);
    }
    area.replaceChildren(tools,checks);
  }
  function evidence(task,result){
    const proof=task.delivery;
    if(!proof)return;
    if(['patch','patches','source'].includes(proof.kind)){
      for(const patch of proof.patches||(proof.patch?[proof]:[]))patchResult(task,result,patch,proof.kind==='patches');
      for(const ref of proof.references||[]){
        const info=element('details',null,'work-proof');
        const v=ref.verified;
        const summary=v?(!v.ok?'Check failed or incomplete':v.total?v.passed+' of '+v.total+' tests passed':'Source check passed'):'Files read';
        info.append(element('summary',summary+' · '+ref.repository),
          element('code',[ref.revision.slice(0,8),...ref.files,v?.log].filter(Boolean).join('\n')));
        info.open=!!v&&!v.ok;
        result.append(info);
      }
      return;
    }
    if(proof.kind==='test'){
      const scope=element('p',proof.environment+(proof.revision?' · Version '+proof.revision.slice(0,8):''),'muted');
      result.append(scope);
      if(proof.analysis){
        result.append(element('p',proof.analysis.summary,'qa-summary'),element('p',proof.analysis.limit,'muted'));
      }
      if(proof.analysisError) result.append(element('p',proof.analysisError,'form-error'));
      const log=element('details',null,'work-proof');
      log.open=!proof.ok;
      log.append(element('summary','Test evidence · '+proof.passed+'/'+proof.total+' passed'));
      const checks=element('ul',null,'qa-record');
      for(const text of proof.checks) checks.append(element('li',text,text.startsWith('not ok')?'qa-fail':''));
      log.append(checks,element('code',[proof.command,'Exit code '+proof.exitCode+' · '+proof.elapsed+' ms',
        proof.startedAt,proof.revision,'Files SHA-256 '+proof.digest].filter(Boolean).join('\n')));
      result.append(log);
    } else if(proof.evidence) {
      const notes=element('details',null,'work-proof');
      notes.append(element('summary','Sources cited by the agent'),element('p',proof.evidence,'plain'));
      result.append(notes);
    }
    const download=button(proof.kind==='test'?'Download evidence':'Save Markdown',()=>{
      const output=proof.kind==='test'?JSON.stringify(proof,null,2):task.result;
      const url=URL.createObjectURL(new Blob([output],{type:proof.kind==='test'?'application/json':'text/markdown'}));
      const link=element('a');
      link.href=url;
      link.download='task-'+task.id+'-v'+(task.version||1)+(proof.kind==='test'?'.json':'.md');
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    },'task-link');
    result.append(download);
  }
  function controls(task,content){
    const endpoint='/api/tasks/'+encodeURIComponent(task.id);
    async function submit(op,text){
      await request(endpoint+'/feedback',{op,text,version:task.version||1,expected:task.ownerReview||task.status});
      await refresh(true);
    }
    const ask=task.status==='needs_input';
    const review=element('div',null,'work-decisions');
    if(task.ownerReview==='approved'){
      review.append(button('Return to review',()=>submit('reopen')));
    }else if(ask||task.status==='done'||task.status==='failed'){
      if(task.status==='done')review.append(button('Approve result',()=>submit('accept'),'primary'));
      if(!task.check)review.append(button(ask?'Reply':'Request changes',()=>{
        editor(ask?'Reply to agent':'Request changes',ask?task.question:'Describe the revision. The agent will receive your original task and previous work.',
          '',ask?'Send reply':'Send changes',text=>submit('revise',text));
      },ask?'primary':'secondary'));
      review.append(button('Reject',()=>{
        if(window.confirm('Reject this version? The task will remain in history.'))return submit('reject');
      },'quiet'));
    }
    if(review.childElementCount) {
      const error=element('p',null,'form-error');
      error.setAttribute('role','alert');
      for(const node of review.children) {
        if(task.workflowReview?.status==='running') node.disabled=true;
      }
      if(task.workflowReview?.status==='running')review.append(element('small','Workflow review in progress'));
      review.append(error);
      content.push(review);
    }
    if(task.version>1){
      const old=element('details',null,'fold-review');
      old.append(element('summary','Version history · current v'+task.version));
      old.ontoggle=async()=>{
        if(!old.open||old.childElementCount>1)return;
        const body=element('div','Loading…');
        old.append(body);
        try{
          const previous=await request(endpoint+'/versions');
          body.replaceChildren();
          for(const item of previous){
            const entry=element('details',null,'work-proof');
            entry.append(element('summary','Version '+item.version+' · '+formatTime(item.finishedAt)),
              renderedResult(item.question||item.result||item.error||'',true),
              element('strong','Your feedback'),element('p',item.feedback,'plain'));
            for(const patch of item.delivery?.patches||(item.delivery?.patch?[item.delivery]:[])){
              entry.append(element('strong',patch.repository),diffView(patch.patch));
            }
            body.append(entry);
          }
        }catch(error){body.textContent=error.message;}
      };
      content.push(old);
    }
  }
  return {renderSettings,evidence,controls};
})();
