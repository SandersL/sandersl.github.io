'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
  const page=await browser.newPage({viewport:{width:1400,height:850}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  page.setDefaultTimeout(6500);
  const $=s=>page.locator(s);
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  async function snap(name){
    if(!process.env.SCREENSHOTS)return;
    await fs.mkdir(process.env.SCREENSHOTS,{recursive:true});
    await page.screenshot({path:path.join(process.env.SCREENSHOTS,name+'.png')});
  }
  const now=new Date().toISOString();
  const task={id:'qa',createdAt:now,agent:'qa-lead',title:'Check the new build',description:'Test the signed build.',status:'needs_input',question:'Which build should I check?'};
  const tasks=[task];
  const codeTargets=[{key:'mobile',label:'Mobile app',repository:'owner/example',connected:true,workspace:true,base:'master'},
    {key:'server',label:'Backend',repository:'example/backend',connected:true,workspace:true,base:'main'}];
  const patch='diff --git a/lib/main.dart b/lib/main.dart\n-old\n+<em>new</em>\n';
  const history=[];
  const settings={revision:0,rules:'Give a concise answer.',autoReview:false};
  const checks=[{title:'Example · Account linking',id:'sample',revision:'12345678'}];
  const agents=[{id:'qa-lead',name:'QA Lead',tools:['Installed tests']}];
  try {
    await page.route('**/*',r=>{
      const url=new URL(r.request().url()),p=url.pathname;
      if(url.host==='localhost')return p==='/favicon.ico'?r.fulfill({status:204}):r.fulfill({path:path.join(__dirname,'..',p.endsWith('/')?p+'index.html':p)});
      const headers={'access-control-allow-origin':'http://localhost','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
      if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
      const answer=json=>r.fulfill({json,headers});
      if(p==='/api/session')return answer({token:'a'.repeat(64)});
      if(p==='/api/state')return answer({tasks,agents,workflow:{revision:settings.revision,checks,codeTargets}});
      const data=r.request().postDataJSON();
      if(p==='/api/agent-settings'){
        if(data)Object.assign(settings,data,{revision:settings.revision+1});
        return answer(settings);
      }
      if(p==='/api/tasks/qa/versions')return answer(history);
      if(p==='/api/tasks/qa/feedback'){
        assert.equal(data.version,task.version||1);
        if(data.op==='revise'){
          history.unshift({...task,version:data.version,feedback:data.text});
          Object.assign(task,{version:data.version+1,status:'done',ownerReview:'pending',result:data.version===1?'First answer':'Second answer',question:'',delivery:{kind:'report',evidence:'Build log'}});
        }else if(data.op==='reject')Object.assign(task,{status:'rejected',ownerReview:'rejected'});
        else task.ownerReview=data.op==='accept'?'approved':'pending';
        return answer(task);
      }
      if(p==='/api/tasks/code/feedback'){tasks[0].ownerReview='approved';return answer(tasks[0]);}
      if(p==='/api/checks'){
        const run={id:'test',check:data.id,agent:'qa-lead',createdAt:now,status:'done',title:checks[0].title,ownerReview:'pending',result:'2 of 2 checks passed.',
          delivery:{kind:'test',checks:['ok 1 - New users can link their account','ok 2 - A disconnected account can be linked again'],revision:'12345678',
            command:'node --test sample.test.mjs',startedAt:now,elapsed:327,total:2,passed:2,environment:'Offline · sample data',exitCode:0,ok:true,digest:'a'.repeat(64),
            analysis:{summary:'The sample accounts could connect and reconnect.',limit:'This check did not contact a live service.'}}};
        tasks.unshift(run);
        return answer(run);
      }
      errors.push(p);
      return r.abort();
    });
    await page.goto('http://localhost/today/');
    await $('#portal-username').fill('test');
    await $('#portal-password').fill('sample');
    await $('#portal-login-form button').click();
    await $('#input-inbox .day-job').waitFor();
    await snap('inbox');
    await $('[data-page=tasks]').click();
    await $('.kb-lane[data-stage=input] .kb-open').waitFor();
    await $('[data-page=today]').click();
    await $('#input-inbox .day-job').click();
    await click('Reply');
    await $('.work-editor textarea').fill('Use build 42');
    await click('Send reply');
    await click('Request changes');
    await $('.work-editor textarea').fill('Make it shorter');
    await click('Send changes');
    await $('#inspect').getByText('Second answer').waitFor();
    await $('#inspect summary').filter({hasText:'Version history'}).click();
    await $('#inspect summary').filter({hasText:'Version 2'}).click();
    await $('#inspect').getByText('Make it shorter').waitFor();
    await click('Approve result');
    await click('Return to review');
    await click('Reject');
    await $('#inspect .badge.rejected').waitFor();
    await page.keyboard.press('Escape');
    await $('[data-page=agents]').click();
    await click('Global agent settings');
    await $('.work-editor textarea').fill('Plain language.');
    await click('Save changes');
    await $('.work-editor').waitFor({state:'hidden'});
    assert.equal(settings.rules,'Plain language.');
    await page.setViewportSize({width:390,height:810});
    await snap('agents-phone');
    await $('#agent-settings .primary').click();
    await $('#inspect .work-proof summary').click();
    assert.equal(await $('#inspect .qa-record li').count(),2);
    await snap('qa-phone');
    const file=page.waitForEvent('download');
    await click('Download evidence');
    const result=JSON.parse(await fs.readFile(await (await file).path(),'utf8'));
    assert.equal(result.passed,2);
    assert.ok(await $('#inspect').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    await page.keyboard.press('Escape');
    await $('[data-page=agents]').click();
    assert.equal(await page.getByText('Request change').count(),0);
    const proof={kind:'patch',verify:'Open the weekly review.',verified:{ok:true,log:'Private run'},patch};
    tasks.unshift({id:'code',createdAt:now,agent:'auto',description:'Update the label',title:'Example change',
      result:'The review is easier to read.',ownerReview:'pending',status:'done',delivery:proof,
      publication:{state:'opened',links:{server:{repository:'example/backend',number:8}}}});
    await page.evaluate(async()=>{await refresh(true);goToTask(taskById('code'));});
    await $('#inspect').getByText('Open the weekly review.').waitFor();
    assert.equal(await $('#inspect a').filter({hasText:'Server pull request #8'}).getAttribute('href'),'https://github.com/example/backend/pull/8');
    assert.equal(await $('#inspect .patch-preview').count(),0);
    assert.doesNotMatch(await $('#inspect').innerText(),/Private run|Download patch|Copy request for Codex|Review & deploy/);
    await click('Approve result');
    await $('#inspect').getByText('Review & deploy on GitHub').waitFor();
    assert.ok(await $('#inspect').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    await snap('developer-phone');
    await page.keyboard.press('Escape');
    tasks.unshift({...tasks[0],id:'both',ownerReview:'pending',delivery:{kind:'patches',patches:[proof,proof]},
      publication:{state:'opened',links:{mobile:{repository:'owner/example',number:4},server:{repository:'example/backend',number:9}}}});
    await page.evaluate(async()=>{await refresh(true);goToTask(taskById('both'));});
    await $('#inspect').getByText('App pull request #4').waitFor();
    await $('#inspect').getByText('Server pull request #9').waitFor();
    assert.equal(await $('#inspect .patch-preview').count(),0);
    await page.keyboard.press('Escape');
    tasks.unshift({...tasks[0],id:'plan',status:'needs_input',question:'Change storage?',result:'',delivery:null,planApproval:{text:'Change storage?'}});
    await page.evaluate(async()=>{await refresh(true);goToTask(taskById('plan'));});
    await $('#inspect').getByText('Approve plan').waitFor();
    await page.keyboard.press('Escape');
    tasks.unshift({...tasks[1],id:'read',delivery:{kind:'source',references:[{files:['lib/sample.dart'],revision:'a'.repeat(40),repository:'example/mobile'}]}});
    await page.evaluate(async()=>{await refresh(true);goToTask(taskById('read'));});
    await $('#inspect').getByText('Files read · example/mobile').click();
    await $('#inspect').getByText('lib/sample.dart',{exact:false}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Input inbox, reply, revision, version history, approval, rejection, settings and QA evidence passed.');
  }catch(error){console.log(errors);await snap('work-error');throw error;}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
