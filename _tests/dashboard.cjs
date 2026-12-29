'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
(async () => {
const browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
let page;
try {
  const errors = [], runs = [], chats = [];
  let fail = false, serial = 0;
  page = await browser.newPage({viewport:{width:1440,height:900},timezoneId:'America/New_York'});
  page.on('pageerror',e=>{ console.error(e.stack); errors.push(e.message); });
  page.on('console',msg=>{if(msg.type()==='error'&&!msg.text().includes('status of 422')) console.error(msg.text().slice(0,300));});
  page.setDefaultTimeout(7000);
  const day = '2026-12-23', now = day + 'T15:00:00.000Z';
  await page.clock.setFixedTime(new Date(now));
  const agents = [{id:'coordinator',name:'Coordinator'},{id:'writer',name:'Writer',description:'Write and revise drafts.'},{id:'researcher',name:'Researcher'},{id:'workflow-reviewer',name:'Workflow reviewer',automaticOnly:true}];
  const tasks = [
    {id:'a',title:'Review the launch checklist',agent:'writer',status:'done',finishedAt:now,result:'## Checklist\n- Review details'},
    {id:'b',title:'Compare three onboarding flows',agent:'researcher',status:'running'},
    {id:'c',title:'Outline a product update',agent:'auto',status:'queued'},
    {id:'d',title:'Schedule release notes',agent:'writer',status:'suggested'}
  ].map(t=>({createdAt:'2026-12-22T08:00:00Z',events:[],...t}));
  await page.route('**/*',async r=>{
    const url = new URL(r.request().url());
    const p = url.pathname;
    if (url.host === 'localhost') {
      if (p === '/favicon.ico') return r.fulfill({status:204});
      return r.fulfill({path:path.join(__dirname,'..',p.endsWith('/')? p+'index.html':p)});
    }
    // Fulfill every request locally. Never forward sessions or tasks to a live worker.
    if (!p.startsWith('/api/')) return r.abort();
    const headers = {'access-control-allow-origin':'http://localhost','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
    if (r.request().method()==='OPTIONS') return r.fulfill({status:204,headers});
    const answer = (json,status=200)=>r.fulfill({status,json,headers});
    if (p==='/api/session') return answer({token:'a'.repeat(64)});
    if (p==='/api/state') return answer({tasks,agents,worker:{active:true,running:1,concurrency:3}});
    if (p==='/api/logout') return answer({});
    const data = r.request().postDataJSON();
    if (p==='/api/tasks') {
      if (fail && data.agent==='researcher') return answer({error:'Unavailable'},422);
      const t = {...data,id:'job-'+(++serial),events:[],createdAt:now,status:'queued'};
      tasks.unshift(t); runs.push(data);
      return answer({task:t});
    }
    if (p==='/api/chat') {
      const id = 'thread-'+(++serial);
      const t = {id,agent:'auto',chatId:id,title:'Research steps',description:data.message,status:'queued',events:[],createdAt:now};
      tasks.unshift(t);chats.push(data);return answer(t);
    }
    errors.push('Unexpected request '+p);return answer({},400);
  });
  const $=s=>page.locator(s);
  const click=async s=>$(s).click();
  const nav=name=>click('[data-page="'+name+'"]');
  const snap = async name => {
    if (process.env.SCREENSHOTS) {
      await fs.mkdir(process.env.SCREENSHOTS,{recursive:true});
      await page.screenshot({path:path.join(process.env.SCREENSHOTS,name+'.png'),fullPage:true});
    }
  };
  const login=async (name='test')=>{
    await $('#portal-username').fill(name);
    await $('#portal-password').fill('fixture');
    await click('#portal-login-form button');
    await page.waitForFunction(()=>!document.getElementById('new-task').disabled);
  };
  page.on('dialog',d=>d.accept());
  await page.goto('http://localhost/tasks/');
  await login();
  assert.equal(await $('.kb-card').count(),4);
  await $('.kb-scopes button').filter({hasText:'My work'}).click();
  await click('#new-task');
  assert.equal(await $('#task-agent').inputValue(),'me');
  await $('#task-title').fill('Call the design partner');
  await $('#task-project').fill('Launch');
  await $('#task-due').fill('2026-12-22');
  await $('#task-priority').selectOption('high');
  await $('#task-stage').selectOption('working');
  await click('#save-draft');
  await click('.kb-check');
  assert.equal(await $('.kb-checked').count(),1);
  assert.equal(runs.length,0);
  await click('.kb-check');
  await $('.kb-scopes button').filter({hasText:'All work'}).click();
  await nav('documents');
  await click('#doc-new');
  await $('#doc-title').fill('Design direction');
  await $('#doc-project').fill('Launch');
  await $('#doc-body').fill('**Mobile** first.\n<img src=x onerror=alert(1)>');
  await click('#doc-save');
  await click('#doc-read');
  assert.equal(await $('#doc-preview img').count(),0);
  await snap('docs');
  await click('#doc-task');
  assert.equal(await $('#task-context .doc-chip').count(),1);
  await $('#task-title').fill('Draft the first message');
  await $('#task-description').fill('Write the update');
  await $('#task-agent').selectOption('writer');
  await $('#task-stage').selectOption('ready');
  await click('#save-draft');
  assert.equal(runs.length,0);
  await page.reload();
  await $('.kb-open').filter({hasText:'Draft the first'}).click();
  await click('#queue-task');
  await $('#task-dialog').waitFor({state:'hidden'});
  assert.equal(runs.length,1);
  assert.match(runs[0].attachments[0].text,/Mobile/);
  assert.equal(await $('.kb-open').filter({hasText:'Draft the first'}).count(),1);
  console.log('Personal and agent tasks, notes, save, reload and attachments OK');
  await click('#new-task');
  await $('#task-title').fill('Evaluate the launch plan');
  await $('#task-description').fill('Identify missing steps');
  await $('#task-agent').selectOption('all');
  fail=true;
  await click('#queue-task');
  await $('#task-form-error').waitFor({state:'visible'});
  assert.equal(runs.length,2);
  await page.reload();
  await $('.kb-lane[data-stage=backlog] .kb-open').filter({hasText:'Evaluate the launch plan'}).click();
  assert.match(await $('#partial').innerText(),/Writer/);
  fail=false;
  await click('#queue-task');
  await $('#task-dialog').waitFor({state:'hidden'});
  assert.deepEqual(runs.slice(1).map(r=>r.agent),['writer','researcher']);
  await click('#new-task');
  assert.equal(await $('#task-agent').isEnabled(),true);
  await $('#task-title').fill('Check the final copy');
  await $('#task-priority').selectOption('low');
  await click('#save-draft');
  await $('.kb-open').filter({hasText:'Review the launch'}).click();
  await $('#inspect').waitFor();
  await page.mouse.click(5,350);
  await $('#inspect').waitFor({state:'hidden'});
  assert.equal(new URL(page.url()).hash,'#tasks');
  await $('.kb-open').filter({hasText:'Review the launch'}).click();
  await $('#inspect').getByRole('button',{name:'Organize'}).click();
  await $('#org-project').fill('Launch');
  await $('#org-priority').selectOption('high');
  await click('#organize-form button[type=submit]');
  await $('#inspect').getByRole('button',{name:'Mark reviewed'}).click();
  await page.keyboard.press('Escape');
  await $('.kb-lane[data-stage=done] .kb-open').filter({hasText:'Review the launch'}).waitFor();
  await page.reload();
  await $('.kb-lane[data-stage=done] .kb-open').filter({hasText:'Review the launch'}).waitFor();
  await snap('board');
  await nav('agents');
  const writer = $('.agent-card').filter({hasText:'Write and revise drafts.'});
  await writer.locator('.task-link').click();
  await click('#saved-context input[type=checkbox]');
  await click('#save-context');
  await writer.getByRole('button',{name:'Prompt Writer'}).click();
  assert.equal(await $('#chat-context .doc-chip').count(),1);
  await $('#chat-message').fill('Write a summary');
  await click('#chat-send');
  await $('#inspect').waitFor({state:'visible'});
  assert.equal(runs[3].agent,'writer');
  assert.match(runs[3].attachments[0].text,/Mobile/);
  await click('#inspect .icon-button');
  await $('.kb-open').filter({hasText:'Review the launch'}).click();
  await $('#inspect').getByRole('button',{name:'Follow up'}).click();
  await $('#chat-message').fill('Shorten it');
  await click('#chat-send');
  await $('#inspect').waitFor({state:'visible'});
  assert.deepEqual(runs[4].dependsOn,['a']);
  await page.keyboard.press('Escape');
  await nav('documents');
  await click('#doc-prompt');
  await $('#chat-message').fill('What do you recommend?');
  await click('#chat-split');
  await click('#chat-send');
  await $('.turn').first().waitFor();
  assert.equal(chats.length,1);
  assert.match(chats[0].message,/Mobile/);
  assert.equal(chats[0].split,true);
  console.log('All specialists + partial retry, agent defaults, direct prompts, follow-ups and chat OK');
  await nav('habits');
  await click('#habit-new');
  await $('#habit-title').fill('Walk outside for 20 minutes');
  await $('#habit-start').fill('2026-12-17');
  await click('#habit-save');
  await click('[data-date="'+day+'"]');
  await click('[data-date="2026-12-22"]');
  await click('[data-date="2026-12-21"]');
  await click('#habit-new');
  await $('#habit-title').fill('Read 10 pages');
  await click('#habit-save');
  await snap('habits');
  await nav('analytics');
  await $('#analytics-range').selectOption('7');
  console.log('Task metrics:',await $('#an-metrics').innerText(),'Habits:',await $('#an-breakdown').innerText());
  assert.match(await $('#an-breakdown').innerText(),/3\s*\/\s*8/);
  await snap('analytics');
  await $('#an-owner').selectOption('personal');
  await click('#an-metrics [data-slice=late]');
  await $('#an-list button').filter({hasText:'Call the design partner'}).click();
  await $('#task-stage').selectOption('done');
  await click('#save-draft');
  await nav('analytics');
  assert.equal(await $('#an-metrics [data-slice=delivered] strong').innerText(),'1');
  assert.equal(await $('#an-metrics [data-slice=late] strong').innerText(),'0');
  assert.equal(runs.length,5);
  await nav('tasks');
  await click('#view-list');
  await click('[data-filter="history"]');
  await $('.task-row').filter({hasText:'Review the launch'}).click();
  assert.match(await $('#task-detail').innerText(),/Checklist/);
  await click('#view-board');
  await click('#backup');
  const downloaded = page.waitForEvent('download');
  await click('#backup-save');
  const backup = await downloaded;
  const file = await backup.path();
  const json = JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(json.habits.length,2);
  assert.equal(json.docs.length,1);
  assert.equal(json.plans.length,2);
  assert(!JSON.stringify(json).includes('fixture'));
  await $('#backup-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await click('#backup-restore');
  await $('#backup-error').waitFor({state:'visible'});
  await page.keyboard.press('Escape');
  await Promise.all([page.waitForEvent('load'), click('#logout')]);
  await login('second-user');
  await nav('habits');
  assert.equal(await $('.habit-check').count(),0);
  await click('#backup');
  await $('#backup-file').setInputFiles({name:'archive.json',mimeType:'application/json',buffer:await fs.readFile(file)});
  await Promise.all([page.waitForEvent('load'), click('#backup-restore')]);
  await $('.habit-check').first().waitFor();
  console.log('Habits, analytics, old list, session isolation, backup rejection and restore OK');
  for (const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:844});
    for (const view of ['today','analytics','habits','documents','activity','agents','tasks','chat']) {
      await nav(view);
      const w=await page.evaluate(()=>[document.body.scrollWidth,innerWidth]);
      if (w[0]>w[1]+1)errors.push(view+' at '+width+': '+w.join('/'));
      if (width===390 && ['today','tasks','analytics','habits','chat'].includes(view)) await snap('mobile-'+view);
      if (view==='tasks' && [390,1440].includes(width)) {
        await click('#new-task'); await snap('task-'+width); await page.keyboard.press('Escape');
      }
    }
  }
  await page.goto('http://localhost/');
  await $('#day-panels').waitFor();
  assert.equal(await $('[data-page=today]').getAttribute('aria-current'),'page');
  assert.equal(await $('#day-priorities .day-line').count(),0);
  assert.equal(await $('#day-habit-score').innerText(),'1 / 2');
  await $('#day-habits button').filter({hasText:'Read 10 pages'}).click();
  assert.equal(await $('#day-habit-score').innerText(),'2 / 2');
  await nav('habits');
  assert.equal(await $('#habit-percent').textContent(),'100%');
  await nav('today');
  await click('#day-change');
  for(const title of ['Plan lunch','Book the room','Sign the form']) {
    await $('#day-find').fill(title);
    await click('#day-create');
  }
  assert.equal(await $('#day-find').isDisabled(),true);
  await click('[aria-label="Move up Book the room"]');
  await click('#day-save');
  await page.reload();
  await $('#day-panels').waitFor();
  assert.deepEqual(await $('#day-priorities strong').allInnerTexts(),['Book the room','Plan lunch','Sign the form']);
  await $('#day-priorities .day-tick').first().click();
  assert.equal(await $('#day-priority-score').innerText(),'1 / 3');
  assert.equal(await $('#day-due-count').innerText(),'2');
  await nav('tasks');
  assert.equal(await $('.kb-lane[data-stage=done] .kb-open').filter({hasText:'Book the room'}).count(),1);
  await nav('today');
  await $('#day-due button').filter({hasText:'Sign the form'}).click();
  await $('#task-due').fill('2026-12-20');
  await click('#save-draft');
  assert.equal(await $('#day-overdue').innerText(),'1 overdue');
  await click('#day-new');
  assert.equal(await $('#task-agent').inputValue(),'me');
  assert.equal(await $('#task-due').inputValue(),day);
  await page.keyboard.press('Escape');
  await click('#day-change');
  await click('[aria-label="Remove Plan lunch"]');
  await $('#day-find').fill('plan lunch');
  await click('#day-choices .day-option');
  await click('#day-save');
  assert.deepEqual(await $('#day-priorities strong').allInnerTexts(),['Book the room','Sign the form','Plan lunch']);
  await $('#day-reviews .day-job').filter({hasText:'Schedule release notes'}).click();
  await $('#inspect').waitFor();
  assert.equal(await $('#inspect').getByText('Approve and queue').isVisible(),true);
  await page.mouse.click(4,350);
  await $('#inspect').waitFor({state:'hidden'});
  assert.equal(await $('#today-page').isVisible(),true);
  await click('#day-ask');
  assert.equal(await $('#chat-page').isVisible(),true);
  await page.goto('http://localhost/today/');
  await $('#day-panels').waitFor();
  assert.equal(await $('#day-priority-score').innerText(),'1 / 3');
  await snap('today');
  await page.clock.setFixedTime(new Date('2026-12-24T05:00:01.000Z'));
  await nav('tasks');
  await nav('today');
  assert.equal(await $('#day-priority-score').innerText(),'0 / 2');
  assert.equal(await $('#day-habit-score').innerText(),'0 / 2');
  assert.equal(await $('#day-overdue').innerText(),'2 overdue');
  assert.equal(runs.length,5);
  console.log('Daily plan, habit sync, review, deadlines and local midnight OK');
  assert.deepEqual(errors,[]);
  console.log('All eight views at five viewport widths OK');
} catch(e) {
  console.error(e);
  if(page) {
    console.log((await page.locator('body').innerText()).slice(-1400));

  }
  process.exitCode=1;
} finally { await browser.close(); }
})();
