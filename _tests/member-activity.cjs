'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
  const page=await browser.newPage({viewport:{width:1400,height:880}});
  const errors=[],calls=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
  page.setDefaultTimeout(5500);
  const $=s=>page.locator(s);
  const snap=async name=>{if(process.env.SCREENSHOTS)await page.screenshot({path:path.join(process.env.SCREENSHOTS,name+'.png')});};
  const now=new Date().toISOString();
  const agents=[{id:'writer',name:'Writer'},{id:'reviewer',name:'Reviewer'},{id:'coordinator',name:'Coordinator'}];
  const members=[{id:'writer',memberId:'one-writer',role:'Editorial lead',department:'Content',duties:'Plan and edit the weekly brief.',enabled:true},
    {id:'reviewer',memberId:'one-reviewer',role:'Copy editor',department:'Content',enabled:false}];
  const one={id:'one',name:'Newsroom',members,revision:1,status:'active',updatedAt:now,events:[],memory:[],seq:3};
  const two={...one,id:'two',name:'Outreach',members:[{...members[0],memberId:'two-writer',role:'Campaign lead'}]};
  const tasks=[
    {id:'a',agent:'writer',memberId:'one-writer',projectId:'one',title:'Draft the launch brief'},
    {id:'delegated',agent:'auto',projectId:'one',title:'Polish the weekly update',children:[{agent:'writer',memberId:'one-writer',status:'done',finishedAt:now}]},
    {id:'b',agent:'writer',memberId:'two-writer',projectId:'two',title:'Other project assignment'},
    {id:'c',agent:'writer',title:'Personal agent task'},
    {id:'old',agent:'writer',projectId:'one',memberId:'previous-writer',title:'Previous member work'}
  ].map(t=>({...t,result:'Final report',status:'done',createdAt:now,finishedAt:now,events:[]}));
  const rows=[
    {task:'a',project:'one',memberId:'one-writer',memberRole:'Editorial lead',label:'node test.mjs',kind:'command',status:'done',expandable:1},
    {task:'delegated',project:'one',memberId:'one-writer',memberRole:'Author',label:'Accepted an assignment',kind:'handoff',status:'done'},
    {task:'b',project:'two',memberId:'two-writer',memberRole:'Campaign lead',label:'Outside campaign',kind:'task'},
    {task:'c',label:'Personal',kind:'task'},
    {task:'old',project:'one',memberId:'previous-writer',label:'Removed member',kind:'task'}
  ].map((r,i)=>({...r,agent:'writer',id:10-i,version:1,at:Date.now()-i*2000}));
  await page.route('**/*',r=>{
    const u=new URL(r.request().url()),p=u.pathname,q=u.searchParams;
    if(u.host==='localhost')return p==='/favicon.ico'?r.fulfill({status:204}):r.fulfill({path:path.join(__dirname,'..',p.endsWith('/')?p+'index.html':p)});
    const headers={'access-control-allow-origin':'http://localhost','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
    const answer=json=>r.fulfill({json,headers});
    if(p==='/api/session')return answer({token:'d'.repeat(64)});
    if(p==='/api/state')return answer({agents,tasks,projects:[one,two],worker:{monitor:true}});
    if(p==='/api/projects/one')return answer(one);
    if(p==='/api/projects/two')return answer(two);
    if(p.startsWith('/api/activity')){
      calls.push(u);
      if(p.endsWith('/10'))return answer({...rows[0],detail:{Output:'Example test output'}});
      const matches=rows.filter(e=>(!q.has('project')||e.project===q.get('project'))&&(!q.has('member')||e.memberId===q.get('member'))&&
        (!q.has('q')||e.label.includes(q.get('q')))&&(!q.has('task')||e.task===q.get('task')));
      const cursor=rows[0].id;
      if(q.get('check')===String(cursor))return answer({cursor,unchanged:true});
      return answer({started:Date.now(),cursor,rows:q.get('order')==='asc'?matches.reverse():matches,
        totals:matches.length?[{agent:'writer',events:matches.length,completed:1,commands:1,reads:0,changes:0,errors:0,revisions:0,ms:250,tokens:42}]:[]});
    }
    errors.push(p);return answer({});
  });
  const dialog=$('#am-member');
  const clickMember=name=>page.getByRole('button',{name:'View activity for '+name,exact:true}).click();
  const text=t=>dialog.getByText(t,{exact:true}).first().waitFor();
  const noLeaks=async()=>{
    assert.doesNotMatch(await dialog.innerText(),/Outside campaign|Personal agent task|Previous member work|Removed member/);
    assert.doesNotMatch(await $('#am-task').innerText(),/Other project assignment|Personal agent task|Previous member work/);
  };
  try{
    await page.goto('http://localhost/#projects/one/Team');
    await $('#portal-username').fill('demo');await $('#portal-password').fill('sample');
    await $('#portal-login-form button').click();
    await page.getByText('Editorial lead',{exact:true}).first().waitFor();
    assert.doesNotMatch(await $('#projects-page').innerText(),/Previous member work|Other project assignment|Personal agent task/);
    await snap('team');
    await clickMember('Editorial lead');
    await text('2 events');await text('Author');await noLeaks();
    await dialog.locator('.am-event-info summary').first().click();
    await text('Example test output');await snap('member');
    await $('#am-search').fill('node');await text('1 event');
    await $('#am-clear').click();await text('2 events');
    await $('#am-replay').click();await text('Step 1 of 2');
    await $('#am-replay').click();await text('2 events');
    const [d]=await Promise.all([page.waitForEvent('download'),$('#am-export').click()]);
    const data=JSON.parse(fs.readFileSync(await d.path(),'utf8'));
    assert.equal(data.length,2);assert(data.every(e=>e.memberId==='one-writer'));
    await $('#am-tabs [data-tab=jobs]').click();
    assert.equal(await dialog.locator('.task-row').count(),2);await noLeaks();
    await $('#am-tabs [data-tab=metrics]').click();await text('42');
    await $('#am-tabs [data-tab=log]').click();await text('2 events');
    rows.unshift({...rows[0],id:11,label:'New milestone',at:Date.now()});
    await text('New milestone');
    assert(calls.every(u=>u.searchParams.get('project')==='one' && u.searchParams.get('member')==='one-writer' && !u.searchParams.has('agent')));
    for(const width of [1024,768,390,320]){
      await page.setViewportSize({width,height:840});
      assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
      if(width===390)await snap('member-phone');
    }
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await clickMember('Copy editor');await text('0 events');await noLeaks();
    await dialog.getByRole('button',{name:'Back to team'}).click();
    await clickMember('Editorial lead');await text('3 events');
    await dialog.locator('.am-links .task-link').first().click();
    await dialog.waitFor({state:'hidden'});await $('#inspect[open]').waitFor();
    await page.keyboard.press('Escape');
    await $('[data-page=activity]').click();
    await $('#activity-feed').getByText('Outside campaign',{exact:true}).waitFor();
    await $('[data-page=projects]').click();
    await $('#projects-page').getByText('← All projects',{exact:true}).click();
    await $('#projects-page').getByText('Outreach',{exact:true}).first().click();
    await $('#projects-page').getByText('Team',{exact:true}).click();
    await clickMember('Campaign lead');await text('Outside campaign');await text('1 event');
    assert.doesNotMatch(await dialog.innerText(),/Draft the launch brief|New milestone/);
    assert.deepEqual(errors,[]);
    console.log('Passed Team isolation, delegation, prior role, paused member, details, filters, replay, export, performance, live update, mobile, task links and global navigation.');
  }catch(e){await snap('team-failure');throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
