import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, cp, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { serve, loadExtension } from './browser.mjs';

const example = await readFile('examples/books.html', 'utf8');
async function checkWhenReady(fn) {
  for (let i=0; i<50; i++) {
    try { return await fn(); } catch (e) {
      if (i === 49) throw e;
      await delay(50);
    }
  }
}
async function setup(t,service,folder) {
  const browser = await loadExtension(folder);
  const {context,page} = browser;
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(4000);
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors,[]);
  });
  await context.grantPermissions(['clipboard-read','clipboard-write'], {origin:service.url});
  await page.goto(service.url+'/books.html');
  await browser.trigger();
  const ui = await browser.panel();
  const readValue = sel => ui.read(sel,'el.value');
  const choose = (sel, value) => ui.read(sel, 'el.value='+JSON.stringify(value));
  const download = async selector => {
    const file = page.waitForEvent('download');
    await ui.click(selector);
    return readFile(await (await file).path(),'utf8');
  };
  return {...browser,...ui,readValue,choose,download};
}
async function start(t, handler) {
  const service = await serve((req,res) => {
    if (req.url === '/v1/chat/completions' && handler) return handler(req,res);
    res.setHeader('Content-Type','text/html;charset=utf-8');
    res.setHeader('Content-Security-Policy',"require-trusted-types-for 'script'");
    res.end(example);
  });
  t.after(() => service.server.close());
  return service;
}

test('toolbar, picker, group, XPath editing, dynamic results, clipboard and downloads', async t => {
  const service = await start(t);
  const {page,trigger,read,click,fill,readValue,choose,download} = await setup(t,service);
  const book = page.locator('#books a.title').nth(1);
  const title = await book.innerText();
  await book.hover();
  await checkWhenReady(async () => assert.equal(await read('#hover','el.hidden'),false));
  await book.click();
  assert.equal(await page.locator('dialog').isVisible(),false);
  const path = await readValue('#path');
  assert.match(path,/^\/\/ul.*li\[2\]/);
  await click('#mode');
  assert.match(await readValue('#path'),/^\/html\//);
  await click('#mode');
  assert.equal(await readValue('#path'),path);
  await click('#copy-path');
  await checkWhenReady(async () => assert.equal(await page.evaluate(() => navigator.clipboard.readText()),path));
  await click('#similar');
  assert.equal(await read('#summary'),'8 行 · 2 列');
  await checkWhenReady(async () => assert.ok(await read('#marks','el.childElementCount') >= 4));
  await click('#next');
  assert.match(await read('#count'),/^3 /);
  await click('#prev');
  assert.match(await read('#count'),/^2 /);
  await click('#similar');
  assert.equal(await readValue('#path'),path);
  await click('#similar');
  await page.locator('#more').click();
  await checkWhenReady(async () => assert.equal(await read('#summary'),'12 行 · 2 列'));
  await click('#fields input[value="href"]');
  await click('#fields input[value="xpath"]');
  await click('#affix');
  await fill('#prefix','<');
  await fill('#suffix','>');
  assert.equal(await read('tbody tr:nth-child(2) td:nth-child(2)'),'<' + title + '>');
  await click('#copy');
  await checkWhenReady(async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(text.split('\n').length,12);
    assert.equal(text.split('\n')[1],'<'+title+'>\t<'+path+'>');
  });
  await choose('#format','json');
  const saved = JSON.parse(await download('#export'));
  assert.equal(saved.length,12);
  assert.deepEqual(saved[1],{text:'<'+title+'>',xpath:'<'+path+'>'});
  await choose('#format','csv');
  assert.match(await download('#export'),/^\uFEFFtext,xpath\r\n/);
  await fill('#path','//li[');
  await checkWhenReady(async () => assert.match(await read('#error'),/语法/));
  assert.equal(await read('#copy','el.disabled'),true);
  await checkWhenReady(async () => assert.equal(await read('#marks','el.childElementCount'),0));
  await fill('#path','//missing');
  await checkWhenReady(async () => assert.match(await read('#preview'),/没有匹配/));
  await fill('#path','//li/a | //li/div/a/@data-isbn');
  await checkWhenReady(async () => assert.equal(await read('#summary'),'12 行 · 1 列'));
  await click('#parent');
  assert.match(await readValue('#path'),/\/div\/a$/);
  await click('#history');
  await click('#queries button');
  assert.match(await readValue('#path'),/@data-isbn/);
  await click('#fold');
  assert.equal(await read('#body','el.hidden'),true);
  await click('#fold');
  await trigger();
  await page.waitForSelector('[data-xpathcore-host]',{state:'detached'});
  await book.click();
  await page.waitForSelector('dialog[open]');
});

test('options page, model, opt-in URL, request isolation and generated code download', async t => {
  const requests = [];
  const service = await start(t, async (req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({headers:req.headers, body:JSON.parse(body)});
    res.setHeader('Content-Type','application/json');
    const content = '\x60\x60\x60python\nprint(123)\n\x60\x60\x60';
    res.end(JSON.stringify({choices:[{message:{content}}]}));
  });
  // Pre-grant only our local mock API in a temporary test copy, avoiding
  // native permission dialogs in headless mode.
  const dir = await mkdtemp(join(tmpdir(),'xpathcore-model-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await cp('dist',dir,{recursive:true});
  const manifest = JSON.parse(await readFile('dist/manifest.json','utf8'));
  manifest.host_permissions = [service.url+'/*'];
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));
  const {page,context,read,click,fill,download} = await setup(t,service,dir);
  await page.evaluate(() => history.replaceState(null,'','?token=secret#details'));
  const book = page.locator('#books a.title').first();
  const name = await book.innerText();
  await book.click();
  await click('#similar');
  await click('#code-tab');
  assert.equal(requests.length,0);
  const settings = context.waitForEvent('page',{timeout:5000});
  await click('#configure');
  const options = await settings;
  options.setDefaultTimeout(4000);
  await options.fill('#endpoint', service.url+'/v1');
  await options.fill('#model','mock-1');
  const credential = crypto.randomUUID();
  await options.fill('#apiKey',credential);
  await options.click('#save');
  await checkWhenReady(async () => assert.match(await options.innerText('#message'),/已保存/));
  await options.click('#test');
  await checkWhenReady(async () => assert.match(await options.innerText('#message'),/连接成功/));
  await options.close();
  await page.bringToFront();
  await click('#data-tab');
  await click('#code-tab');
  await checkWhenReady(async () => assert.match(await read('#model'),/mock-1/));
  await fill('#request','CSV');
  await click('#generate');
  await checkWhenReady(async () => assert.equal(await read('#source'),'print(123)'));
  assert.equal(requests.length,2);
  const {headers,body} = requests[1];
  assert.equal(headers.authorization,'Bearer '+credential);
  assert.equal(headers.cookie,undefined);
  assert.equal(headers.referer,undefined);
  assert.equal(body.model,'mock-1');
  const input = JSON.parse(body.messages[0].content);
  assert.deepEqual(input.data.fields,['text','href']);
  assert.equal(input.data.url,undefined);
  assert.ok(!JSON.stringify(body).includes(name));
  assert.ok(!JSON.stringify(body).includes(credential));
  assert.equal(await download('#save-code'),'print(123)');
  await click('#include-url');
  await click('#generate');
  await checkWhenReady(async () => assert.equal(requests.length,3));
  assert.equal(JSON.parse(requests[2].body.messages[0].content).data.url,service.url+'/books.html');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-xpathcore-host]',{state:'detached'});
});

test('additional picks, pagination, matching with hostile page styles and a narrow screen', async t => {
  const service = await start(t);
  const {page,read,click,fill,readValue,download,choose} = await setup(t,service);
  await page.addStyleTag({content:'button {color:red !important} * {--primary:red;--ink:red}'});
  await page.locator('#books a.title').first().click();
  await click('#append');
  await page.locator('h1').click();
  assert.match(await readValue('#path'),/ \| /);
  assert.equal(await read('#summary'),'2 行 · 2 列');
  await click('#append');
  await page.locator('h1').click();
  assert.match(await read('#toast'),/已在/);
  await page.evaluate(() => {
    const list = document.createElement('ol');
    for (let i=1; i<=121; i++) {
      const el = document.createElement('li');
      el.textContent = 'Item '+i;
      list.append(el);
    }
    document.body.append(list);
  });
  await fill('#path','//ol/li');
  await checkWhenReady(async () => assert.equal(await read('#summary'),'1–50 / 121 行 · 1 列'));
  await click('#forward-page');
  assert.equal(await read('#summary'),'51–100 / 121 行 · 1 列');
  await click('#forward-page');
  assert.equal(await read('tbody tr td:nth-child(2)'),'Item 101');
  await choose('#format','json');
  const rows = JSON.parse(await download('#export'));
  assert.equal(rows.length,121);
  assert.deepEqual(rows.at(-1),{text:'Item 121'});
  await page.setViewportSize({width:360,height:520});
  await checkWhenReady(async () => assert.equal(await read('#panel','el.getBoundingClientRect().right < innerWidth'),true));
  assert.equal(await read('#export','el.getBoundingClientRect().right < innerWidth'),true);
  await page.mouse.move(0,0);
  await checkWhenReady(async () => assert.equal(await read('#export','getComputedStyle(el).backgroundColor'),'rgb(101, 70, 232)'));
  assert.ok(await read('#bar','el.offsetHeight') < 64);
  await click('#close');
  await page.waitForSelector('[data-xpathcore-host]',{state:'detached'});
});

test('retains identity and manual fields across dynamic insertion and reload', async t => {
  const service = await start(t);
  const {page,read,click,readValue} = await setup(t,service);
  const row = page.locator('#books a').nth(1);
  const title = await row.textContent();
  await row.evaluate(el => { el.id = 'stable'; });
  await row.click();
  await page.evaluate(() => {
    const list = document.querySelector('#books');
    list.prepend(list.firstElementChild.cloneNode(true));
  });
  await click('#mode');
  assert.match(await readValue('#path'),/li\[3\]/);
  assert.equal(await read('tbody tr td:nth-child(2)'),title);
  await click('#mode');
  assert.match(await readValue('#path'),/stable/);
  await click('#similar');
  await click('#fields input[value="text"]');
  await page.evaluate(() => {
    const list = document.querySelector('#books');
    window.held = [...list.children];
    list.replaceChildren();
  });
  await checkWhenReady(async () => assert.match(await read('#preview'),/没有匹配/));
  await page.evaluate(() => document.querySelector('#books').append(...window.held));
  await checkWhenReady(async () => assert.equal(await read('#summary'),'9 行 · 1 列'));
  assert.equal(await read('thead th:nth-child(2)'),'链接');
});
