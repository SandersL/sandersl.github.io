'use strict';
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
  const page = await browser.newPage({viewport:{width:1360,height:850}});
  const errors = [], requests = [];
  page.on('pageerror',e => errors.push(e.message));
  page.setDefaultTimeout(5500);
  const $ = s => page.locator(s);
  const snap = async name => {
    if (process.env.SCREENSHOTS) await page.screenshot({path:path.join(process.env.SCREENSHOTS, name + '.png')});
  };
  try {
    // Large non-square fixture makes any cropping or upscaling visible.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 900;
      const ctx = canvas.getContext('2d');
      const fill = ctx.createLinearGradient(0,0,1600,900);
      fill.addColorStop(0,'#37547b');
      fill.addColorStop(1,'#98edd5');
      ctx.fillStyle = fill;
      ctx.fillRect(0,0,1600,900);
      ctx.fillStyle = '#ffe5a6';
      ctx.beginPath();
      ctx.arc(1110,440,240,0,Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f8f9fe';
      ctx.lineWidth = 5;
      ctx.strokeRect(25,25,1550,850);
      return canvas.toDataURL();
    });
    const bytes = Buffer.from(png.split(',')[1],'base64');
    const id = randomUUID(), first = randomUUID(), second = randomUUID(), missing = randomUUID();
    const ref = image => 'task-image:' + id + '/' + image;
    const now = new Date().toISOString();
    const result = '## Morning light\n\n![Concept one](' + ref(first) + ')\n\n**Variation**\n\n![Concept two](' + ref(second) + ')';
    const task = {id,chatId:id,agent:'auto',createdAt:now,finishedAt:now,status:'done',title:'Explore two color palettes',
      description:'Make two landscape concepts.',events:[],result,
      children:[{id:'child',agent:'writer',status:'done',result:'![Detail](' + ref(first) + ')\n\n![Retry](' + ref(missing) + ')'}]};
    let retry = false;
    const token = 'c'.repeat(64);
    await page.route('**/*',async route => {
      const req = route.request(), url = new URL(req.url()), p = url.pathname;
      if (url.host === 'localhost') {
        if (p === '/favicon.ico') return route.fulfill({status:204});
        return route.fulfill({path:path.join(__dirname,'..',p.endsWith('/')?p+'index.html':p)});
      }
      const headers = {'access-control-allow-origin':'http://localhost','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
      if (req.method()==='OPTIONS') return route.fulfill({status:204,headers});
      if (p==='/api/session') return route.fulfill({json:{token},headers});
      if (p==='/api/state') return route.fulfill({json:{tasks:[task],agents:[{id:'writer',name:'Writer'}],worker:{}},headers});
      if (p.startsWith('/api/tasks/'+id+'/images/')) {
        const image = p.split('/').at(-1);
        if (req.headers().authorization !== 'Bearer '+token || url.search) errors.push('Invalid image request');
        requests.push(image);
        if (image===missing && !retry) return route.fulfill({status:404,headers});
        return route.fulfill({body:bytes,contentType:'image/png',headers});
      }
      errors.push('Unexpected request '+url.host+p);
      await route.abort();
    });
    await page.goto('http://localhost/tasks/');
    await $('#portal-username').fill('test');
    await $('#portal-password').fill('fixture');
    await $('#portal-login-form button').click();
    await $('.kb-open').first().waitFor();
    assert.equal(requests.length,0);
    await $('.kb-open').first().click();
    const thumb = $('#inspect img[alt="Concept one"]');
    await thumb.waitFor();
    await $('#inspect img[alt="Concept two"]').waitFor({state:'attached'});
    await snap('task-with-images');
    assert.equal(requests.includes(missing),false);
    assert.match(await $('#inspect').innerText(),/Variation/);
    const fits = async () => {
      assert.ok(await thumb.evaluate(img => img.naturalWidth===1600 && img.width<=img.closest('.rich-text').clientWidth+1 &&
        Math.abs(img.width/img.height - 1600/900)<.02 && img.closest('dialog').scrollWidth<=img.closest('dialog').clientWidth+1));
    };
    await fits();
    await thumb.click();
    await $('.image-viewer[open] img').waitFor();
    const download = page.waitForEvent('download');
    await $('.image-viewer a').click();
    const file = await download;
    assert.deepEqual(await fs.readFile(await file.path()), bytes);
    await page.keyboard.press('Escape');
    assert.ok(await $('#inspect').isVisible());
    await page.setViewportSize({width:375,height:760});
    await fits();
    await snap('task-with-images-phone');
    await thumb.click();
    await $('.image-viewer img').evaluate(img => img.decode());
    await snap('image-viewer-phone');
    assert.ok(await $('.image-viewer img').evaluate(img => img.width>300 && img.width<=innerWidth && img.height<=innerHeight));
    await $('.image-viewer .quiet').click();
    assert.equal(await $('.image-viewer img').evaluate(img=>img.width),1600);
    await $('.image-viewer .icon-button').click();
    await $('#inspect .child-result summary').click();
    await $('#inspect .child-result .result-image').first().scrollIntoViewIfNeeded();
    await $('#inspect img[alt="Detail"]').waitFor();
    await $('#inspect .child-result .result-image').last().scrollIntoViewIfNeeded();
    await $('#inspect .result-image').filter({hasText:'unavailable'}).waitFor();
    retry = true;
    await $('#inspect .result-image').filter({hasText:'unavailable'}).click();
    await $('#inspect img[alt="Retry"]').waitFor();
    await $('#inspect .task-link').filter({hasText:'Open chat'}).click();
    await $('#messages img[alt="Concept one"]').waitFor();
    assert.equal(requests.filter(i=>i===first).length,1);
    assert.equal(requests.filter(i=>i===second).length,1);
    const safe = await page.evaluate(({png,ref}) => {
      const html = window.renderTaskMarkdown('![a](' + png + ')\n![tracker](https://example.com/tracker.png)\n' +
        '![bad](javascript:alert(1))\n![bad](data:image/svg+xml;base64,AAAA)\n' +
        '<img src=x onerror=alert(1)>\n' + '![bad](task-image:../../other)\n' +
        '[unsafe](' + ref + ')\n' + '![a " onload="bad](' + ref + ')', {images:true});
      const container = document.createElement('div');
      container.innerHTML = html;
      return [container.querySelectorAll('.result-image').length,
        container.querySelectorAll('img,script,[onload],[onerror],a:not([href^="https:"])[href]').length,
        container.querySelectorAll('a[href^="https://example.com/"]').length];
    }, {png,ref:ref(first)});
    assert.deepEqual(safe,[2,0,1]);
    assert.deepEqual(errors, []);
    console.log('Passed private image loading, layout, preview, download, retry, agent, chat and Markdown safety checks.');
  } catch (error) {
    await snap('image-failure');
    console.error({errors,requests:requests.length});
    throw error;
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
