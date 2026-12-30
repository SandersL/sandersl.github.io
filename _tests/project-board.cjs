'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');

// This fixture handles every request locally, including agent dispatch.
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
  const page=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true});
  const errors=[], sent=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  page.setDefaultTimeout(6500);
  const snap=async name=>{
    if(!process.env.SCREENSHOTS)return;
    await fs.mkdir(process.env.SCREENSHOTS,{recursive:true});
    await page.screenshot({path:path.join(process.env.SCREENSHOTS,name+'.png'),fullPage:true});
  };
  try {
    const members=[{id:'general',role:'Head of Product',enabled:true},{id:'qa',role:'QA Lead',enabled:true},{id:'ux',role:'UX Researcher',enabled:true}];
    const agents=[{id:'coordinator',name:'Coordinator'},{id:'general',name:'Generalist'},{id:'qa',name:'QA Lead'},{id:'ux',name:'UX Researcher'}];
    const now=new Date().toISOString();
    const codeTargets=[{key:'mobile',label:'Mobile app',repository:'example/app',connected:true,workspace:true,base:'master'},
      {key:'server',label:'Backend',repository:'example/server',connected:true,workspace:true,base:'main'}];
    const project={id:'one',daily:20,parallel:2,depth:3,zone:'UTC',repositories:['mobile','server'],name:'Training App',members,revision:1,status:'active',updatedAt:now,memory:[],events:[],pending:0,seq:1,mission:'Help people understand their training.'};
    const other={...project,repositories:[],id:'two',name:'Another project'};
    const tasks=[{id:'external',title:'Same agent elsewhere',agent:'qa',projectId:'two',status:'running',createdAt:now},
      {id:'unscoped',title:'Personal assignment',agent:'qa',status:'queued',createdAt:now}];
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url()),p=url.pathname;
      if(url.host==='localhost'){
        if(p==='/favicon.ico')return r.fulfill({status:204});
        return r.fulfill({path:path.join(__dirname,'..',p.endsWith('/')?p+'index.html':p)});
      }
      if(!p.startsWith('/api/'))return r.abort();
      const headers={'access-control-allow-origin':'http://localhost','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
      if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
      const answer=json=>r.fulfill({json,headers});
      if(p==='/api/session')return answer({token:'c'.repeat(64)});
      if(p==='/api/state')return answer({projects:[project,other],tasks,agents,workflow:sent.length?undefined:{codeTargets,checks:[]},worker:{active:true,concurrency:3,running:1}});
      if(p==='/api/projects/one'){
        if(r.request().method()==='POST'){
          const data=r.request().postDataJSON();
          assert.equal(data.op,'edit');
          assert.deepEqual(data.repositories,['mobile']);
          assert.equal(data['repository-mobile'],undefined);
          Object.assign(project,{revision:2,repositories:data.repositories});
        }
        return answer(project);
      }
      if(p==='/api/projects/two')return answer(other);
      if(p==='/api/tasks'){
        const data=r.request().postDataJSON();
        sent.push(data);
        const task={...data,id:'sent',status:'queued',createdAt:now,events:[]};
        tasks.unshift(task);
        return answer({task});
      }
      errors.push(p);
      return r.fulfill({status:400,json:{error:'Unexpected request'},headers});
    });
    const $=s=>page.locator(s),board=$('#pr-board');
    const click=name=>$('#projects-page').getByRole('button',{name,exact:true}).click();
    const lane=key=>board.locator('.kb-lane[data-stage="'+key+'"]');
    const card=id=>board.locator('.kb-card[data-id="'+id+'"]');
    const checkWidth=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await page.goto('http://localhost/#projects/one/Overview');
    await $('#portal-username').fill('test');
    await $('#portal-password').fill('fixture');
    await $('#portal-login-form button').click();
    await click('Settings');
    const links=page.getByRole('group',{name:'Linked repositories'});
    assert.equal(await links.locator(':checked').count(),2);
    await snap('linked-repositories');
    await links.getByLabel(/Backend/).uncheck();
    await $('#project-dialog').getByText('Save changes').click();
    await $('#project-dialog').waitFor({state:'hidden'});
    assert.deepEqual(project.repositories,['mobile']);
    await click('Settings');
    assert.equal(await links.locator(':checked').count(),1);
    await $('#project-dialog').getByText('Cancel').click();
    await click('View task board');
    assert.equal(await page.getByText(/Change app code|Change server code/).count(),0);
    await board.waitFor();
    assert.equal(await board.locator('.kb-lane:visible').count(),6);
    assert.equal(await board.locator('.kb-card').count(),0);
    await snap('empty');
    const draft=async(stage,agent,title)=>{
      await lane(stage).locator('.kb-add').click();
      assert.equal(await $('#task-project-scope').inputValue(),'one');
      assert.equal(await $('#task-stage').inputValue(),stage);
      assert.match(await $('#task-agent').innerText(),/Head of Product \(Generalist\)/);
      await $('#task-title').fill(title);
      await $('#task-description').fill('Outline the smallest useful test.');
      await $('#task-agent').selectOption(agent);
      await $('#save-draft').click();
      await $('#task-dialog').waitFor({state:'hidden'});
      assert.ok(page.url().endsWith('/one/Work'));
    };
    await draft('backlog','general','Prioritize the next improvement');
    await draft('ready','ux','Review the first workout');
    assert.equal(sent.length,0);
    await page.reload();
    await lane('ready').locator('.kb-card').waitFor();
    await lane('ready').locator('select').selectOption('backlog');
    assert.equal(await lane('backlog').locator('.kb-card').count(),2);
    await lane('backlog').locator('.kb-card').filter({hasText:'Review the first workout'}).dragTo(lane('ready'));
    await lane('ready').locator('.kb-card').waitFor();
    await lane('ready').locator('select').selectOption('queued');
    await $('#task-dialog').waitFor();
    assert.equal(sent.length,0);
    await $('#queue-task').click();
    await lane('queued').locator('.kb-card').waitFor();
    assert.equal(sent.length,1);
    assert.equal(sent[0].projectId,'one');
    assert.equal(sent[0].agent,'ux');
    assert.equal(await lane('ready').locator('.kb-card').count(),0);
    await draft('ready','qa','Check offline saves');
    const children=[{agent:'qa',status:'done'},{agent:'ux',status:'running',assignment:'Check session controls.'}];
    tasks.unshift(...[
      {id:'running',title:'Evaluate the first week',agent:'auto',status:'running',children},
      {id:'blocked',title:'Combine findings',agent:'general',status:'queued',dependsOn:['failure']},
      {id:'failure',title:'Verify sync behavior',agent:'qa',status:'failed',description:'Test offline sync.',error:'Example failure'},
      {id:'review',title:'Outline the usability study',agent:'ux',status:'done',finishedAt:new Date().toISOString(),
        description:'Plan a short test with first-time users.\n'.repeat(60),
        result:'## First workout study\nRecruit **five new users** to try the workout timer.\n\n1. Start a workout.\n2. Pause and resume the timer.\n3. Save the session.',
        attachments:['Notes.md'],contextUsed:{revision:1,objective:'Study the first workout.',memory:Array.from({length:60},(_,i)=>({title:'Note '+i,at:now}))},
        libraryUsage:[{role:'ux',searches:2,reads:1,sources:[{title:'Interviews',opened:true,at:now}]}]},
      {id:'suggested',title:'Compare alternatives',agent:'auto',status:'suggested'},
      {id:'done',title:'Define the audience',agent:'general',status:'done',finishedAt:'2020-10-02T10:27:00Z',chatId:'done',
        dependsOn:['review'],description:'Describe the target group.',result:'New members.\n\n'.repeat(60)},
      {id:'closed',title:'Retired proposal',agent:'auto',status:'dismissed'}
    ].map(t=>({projectId:'one',createdAt:now,events:[],...t})));
    await card('running').waitFor();
    assert.equal(await board.locator('.kb-card').count(),9);
    assert.match(await lane('working').innerText(),/QA Lead, UX Researcher/);
    assert.match(await card('running').locator('.pr-live').innerText(),/UX Researcher/);
    assert.doesNotMatch(await card('running').locator('.pr-live').innerText(),/QA Lead/);
    assert.match(await lane('queued').innerText(),/Blocked/);
    assert.match(await lane('done').innerText(),/Open chat/);
    assert.doesNotMatch(await board.innerText(),/Same agent elsewhere|Personal assignment|Retired proposal/);
    await snap('board');
    const member=board.locator('select[aria-label="Filter by team member"]');
    await member.selectOption('qa');
    assert.equal(await board.locator('.kb-card').count(),3);
    const search=board.getByRole('searchbox');
    await search.fill('week');
    assert.equal(await board.locator('.kb-card').count(),1);
    children[0].status='running';
    children[1].status='done';
    await card('running').locator('.pr-live').filter({hasText:'QA Lead'}).waitFor();
    assert.equal(await search.inputValue(),'week');
    assert.equal(await member.inputValue(),'qa');
    await click('Clear filters');
    await card('running').locator('.kb-open').click();
    assert.match(await $('#inspect').innerText(),/Check session controls/);
    await $('#inspect h2').first().click();
    assert.ok(await $('#inspect').isVisible());
    // A drag that starts in the task and ends outside is not a backdrop click.
    await page.mouse.down();
    await page.mouse.move(4,400,{steps:4});
    await page.mouse.up();
    assert.ok(await $('#inspect').isVisible());
    await page.mouse.click(4,400);
    await $('#inspect').waitFor({state:'hidden',timeout:1600});
    assert.ok(page.url().endsWith('/one/Work'));
    await card('running').locator('.kb-open').click();
    await page.keyboard.press('Escape');
    await $('#inspect').waitFor({state:'hidden'});
    assert.ok(page.url().endsWith('/one/Work'));
    const instructions=$('#inspect .task-instructions');
    const checkResult=async()=>{
      assert.equal(await instructions.evaluate(el=>el.open),false);
      const result=$('#inspect .task-instructions + .task-outcome .rich-text');
      assert.equal(await result.locator('strong').innerText(),'five new users');
      assert.ok(await result.evaluate(el=>el.getBoundingClientRect().top < innerHeight / 2));
      assert.equal(await $('#inspect').evaluate(el=>el.scrollTop),0);
      assert.deepEqual((await $('#inspect .detail-section > h3').allTextContents()).slice(-3),
        ['Project context · revision 1','Agent library activity','Next tasks']);
    };
    await card('failure').locator('.kb-open').click();
    assert.equal(await instructions.evaluate(el=>el.open),false);
    assert.match(await $('#inspect .task-outcome').innerText(),/Example failure/);
    await page.keyboard.press('Escape');
    await card('review').locator('.kb-open').click();
    await checkResult();
    await snap('task-result');
    await instructions.locator('summary').click();
    assert.ok(await instructions.locator('p').isVisible());
    await page.keyboard.press('Enter');
    assert.equal(await instructions.evaluate(el=>el.open),false);
    await $('#inspect .related-task').filter({hasText:'Define the audience'}).click();
    assert.equal(await $('#inspect').evaluate(el=>el.scrollTop),0);
    assert.match(await $('#inspect .task-outcome').innerText(),/New members/);
    await page.keyboard.press('Escape');
    await card('review').locator('.kb-open').click();
    await instructions.locator('summary').click();
    await $('#inspect').getByRole('button',{name:'Mark reviewed'}).click();
    assert.equal(await instructions.evaluate(el=>el.open),true);
    await $('#inspect').getByRole('button',{name:'Close task details'}).click();
    assert.equal(await lane('done').locator('.kb-card').count(),2);
    await click('List');
    assert.equal(await board.locator('.pr-task-list .kb-card').count(),10);
    assert.match(await board.innerText(),/Retired proposal/);
    assert.doesNotMatch(await board.innerText(),/Same agent elsewhere|Personal assignment/);
    await snap('list');
    await click('Board');
    for(const width of [1280,1030,768,390,320]){
      await page.setViewportSize({width,height:830});
      await checkWidth();
      if(width===390){
        await board.locator('.kb-jump[data-stage=working]').click();
        await page.waitForFunction(()=>Math.abs(document.querySelector('#pr-board .kb-lane[data-stage=working]').getBoundingClientRect().left-document.querySelector('#pr-board .kb-rail').getBoundingClientRect().left)<2);
        await snap('mobile');
      }
      await click('List'); await checkWidth();
      if(width===390){
        await snap('mobile-list');
        await card('review').locator('.kb-open').tap();
        await $('#inspect').waitFor();
        await checkResult();
        await snap('mobile-result');
        await instructions.locator('summary').tap();
        assert.ok(await instructions.locator('p').isVisible());
        await page.touchscreen.tap(3,415);
        await $('#inspect').waitFor({state:'hidden',timeout:1600});
        assert.ok(await board.locator('.pr-task-list').isVisible());
        assert.equal(sent.length,1);
      }
      await click('Board');
    }
    await click('Overview');
    await click('Work');
    await click('← All projects');
    await $('.pr-card').filter({hasText:'Another project'}).click();
    await click('Work');
    assert.equal(await board.locator('.kb-card').count(),1);
    assert.match(await board.innerText(),/Same agent elsewhere/);
    assert.deepEqual(errors,[]);
    console.log('Passed project isolation, drafts, movement, queue confirmation, multi-agent status, live filters, review, list, mobile and navigation.');
  } catch(error) {
    console.log((await page.locator('body').innerText()).slice(-1500));
    await snap('error');
    throw error;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
