import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

export async function serve(handler) {
  const server = createServer(handler);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return { server, url:'http://127.0.0.1:'+server.address().port };
}

export async function loadExtension(folder='dist') {
  const dir = resolve(folder);
  const context = await chromium.launchPersistentContext('', {
    channel:'chromium', headless:!process.env.SHOW_BROWSER,
    viewport:{width:1440,height:900}, locale:'zh-CN',
    args:['--no-sandbox','--disable-gpu','--enable-unsafe-extension-debugging',
      '--disable-extensions-except='+dir, '--load-extension='+dir]
  });
  const page = context.pages()[0];
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:7000});
  if (!await worker.evaluate(() => chrome.action.onClicked.hasListeners())) {
    throw new Error('Missing action listener');
  }
  const id = new URL(worker.url()).hostname;
  const session = await context.newCDPSession(page);
  const browser = await context.browser().newBrowserCDPSession();
  const trigger = async () => {
    const tabs = await browser.send('Target.getTargets',{filter:[{type:'tab'}]});
    const {targetId} = tabs.targetInfos.find(tab => tab.url === page.url());
    return browser.send('Extensions.triggerAction',{id,targetId});
  };
  async function panel() {
    await page.waitForSelector('[data-xpathcore-host]',{state:'attached',timeout:3000});
    const {root} = await session.send('DOM.getDocument',{depth:1,pierce:true});
    const {nodeId} = await session.send('DOM.querySelector',{nodeId:root.nodeId, selector:'[data-xpathcore-host]'});
    const {node} = await session.send('DOM.describeNode',{nodeId,depth:1,pierce:true});
    const {object} = await session.send('DOM.resolveNode',{backendNodeId:node.shadowRoots[0].backendNodeId});
    // Read a closed shadow root via browser automation without exposing it to the page.
    const read = async (selector,expr='el.textContent') => {
      const {result,exceptionDetails} = await session.send('Runtime.callFunctionOn',{
        objectId:object.objectId, returnByValue:true,
        functionDeclaration:'function(selector) {const el = this.querySelector(selector);return ('+expr+');}',
        arguments:[{value:selector}]
      });
      if (exceptionDetails) throw new Error(selector+' '+exceptionDetails.exception.description);
      return result.value;
    };
    async function click(selector) {
      await read(selector,'el.scrollIntoView({block:"nearest"})');
      const [x,y] = await read(selector,'[el.getBoundingClientRect().x + el.offsetWidth / 2, el.getBoundingClientRect().y + el.offsetHeight / 2]');
      await page.mouse.click(x,y);
    }
    async function fill(selector,value) {
      await click(selector);
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(value);
    }
    return {read,click,fill};
  }
  return {context,page,worker,id,trigger,panel,browser};
}
