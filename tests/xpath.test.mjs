import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

let browser;
let page;
before(async () => {
  browser = await chromium.launch({channel: 'chromium', args: ['--no-sandbox']});
  page = await browser.newPage();
  const source = await readFile(new URL('../src/xpath.js', import.meta.url), 'base64');
  await page.evaluate(async url => { window.engine = await import(url); }, 'data:text/javascript;base64,' + source);
});
after(async () => { await browser?.close(); });

async function inspect(html, selector) {
  await page.setContent(html);
  const result = await page.evaluate(selector => {
    const target = document.querySelector(selector);
    const {inspectElement, evaluateXPath} = window.engine;
    const {path, similar, count} = inspectElement(target);
    const nodes = evaluateXPath(path);
    const matches = similar ? evaluateXPath(similar) : [];
    return {
      path, similar, count,
      unique: nodes.length === 1 && nodes[0] === target,
      matches: matches.map(node => node.textContent),
    };
  }, selector);
  assert.ok(result.unique, result.path);
  assert.ok(result.path.startsWith('//'), result.path);
  assert.equal(result.count, result.matches.length || 1);
  return result;
}

test('list matches stay within a single group despite individual IDs and classes', async () => {
  const result = await inspect(`
    <ul id="results">
      <li class="odd"><a id="first">A</a></li>
      <li class="even"><a id="second">B</a></li>
      <li class="odd"><a id="third">C</a></li>
    </ul>
    <ul><li><a>D</a></li></ul>`, '#second');
  assert.deepEqual(result.matches, ['A', 'B', 'C']);
  assert.match(result.path, /second/);
  assert.match(result.similar, /results/);
});

test('repeating cards retain the correct field across reordered links and skip unrelated blocks', async () => {
  const result = await inspect(`
    <section>
      <div class="card"><a class="title">Book 1</a><a>Save</a></div>
      <div class="feature card"><a>Save</a><a class="title selected">Book 2</a></div>
      <div class="other"><a class="title">Elsewhere</a></div>
    </section>`, 'a.selected');
  assert.deepEqual(result.matches, ['Book 1', 'Book 2']);
});

test('table rows vary while the column index remains fixed', async () => {
  const result = await inspect(`
    <table><thead><tr><th>Name</th><th>City</th></tr></thead><tbody>
      <tr><td>Jack</td><td>Beijing</td></tr>
      <tr><td>Jill</td><td>Shanghai</td></tr>
    </tbody></table>`, 'tbody tr:nth-child(2) td:nth-child(2)');
  assert.deepEqual(result.matches, ['Beijing', 'Shanghai']);
  assert.match(result.similar, /td\[2\]/);
});

test('duplicate IDs, quoted predicates, attribute, comment and text nodes round-trip', async () => {
  await page.setContent(`
    <main id="it's &quot;fine&quot;">
      <p id="duplicate">First</p>
      <p id="duplicate" data-id="2">Second<!--one--><b>!</b>Tail<!--two--></p>
    </main>`);
  const paths = await page.evaluate(() => {
    const {evaluateXPath, createPathWriter, absolutePath} = window.engine;
    const write = createPathWriter();
    const nodes = evaluateXPath('//p | //p/@* | //p/text() | //p/comment()');
    return nodes.map(node => {
      const path = write(node);
      for (const candidate of [path, absolutePath(node)]) {
        const matches = evaluateXPath(candidate);
        if (matches.length !== 1 || matches[0] !== node) throw new Error(candidate);
      }
      return path;
    });
  });
  assert.equal(paths.length, 10);
  assert.ok(paths.every(path => path.includes('concat(')));
});

test('namespace handling supports SVG elements and prefixed attribute queries', async () => {
  const result = await inspect(`
    <div id="scene"><svg><g><path d="M0 1"/><path d="M0 2"/></g>
      <use xlink:href="#shape"/></svg></div>`, 'path:nth-child(2)');
  assert.equal(result.count, 2);
  assert.equal(await page.evaluate(() => {
    const {evaluateXPath, createPathWriter} = window.engine;
    const [attr] = evaluateXPath('//svg:use/@xlink:href');
    return evaluateXPath(createPathWriter()(attr))[0].value;
  }), '#shape');
});

test('errors are localized, empty sets stay valid, and extension nodes are excluded', async () => {
  const result = await inspect(`
    <main><h1>One</h1></main>
    <div data-xpathcore-host><h1 title="skip">Two</h1></div>`, 'h1');
  assert.equal(result.similar, null);
  const values = await page.evaluate(() => {
    const {evaluateXPath, ownerElement} = window.engine;
    const query = expr => {
      try { return evaluateXPath(expr).map(node => ownerElement(node)?.tagName); }
      catch (error) { return error.message; }
    };
    return ['', '//h1[', 'count(//h1)', '//p', '//h1/text()', '//h1/@title'].map(query);
  });
  assert.match(values[0], /请输入/);
  assert.match(values[1], /语法/);
  assert.match(values[2], /返回节点/);
  assert.deepEqual(values.slice(3), [[], ['H1'], []]);
});

test('bulk paths for 3000 rows use the current snapshot after changes', async () => {
  await page.setContent('<ul id="items"></ul>');
  const paths = await page.evaluate(() => {
    const {createPathWriter, evaluateXPath} = window.engine;
    const ul = document.querySelector('ul');
    ul.innerHTML = '<li><a>row</a></li>'.repeat(3000);
    const all = evaluateXPath('//li/a').map(createPathWriter());
    const second = ul.children[1].firstChild;
    ul.firstChild.remove();
    return [new Set(all).size, all[0], createPathWriter()(second)];
  });
  assert.equal(paths[0], 3000);
  assert.equal(paths[1], paths[2]);
});

test('nested lists use the nearest repeating items', async () => {
  const result = await inspect(`
    <ul>
      <li><ul><li>A</li><li>B</li></ul></li>
      <li><ul><li>C</li><li>D</li></ul></li>
    </ul>`, 'li li');
  assert.deepEqual(result.matches, ['A', 'B']);
});

test('choose the repeated links inside a list instead of matching nearby containers', async () => {
  const result = await inspect(`
    <div id="list"><a>A</a><a>B</a><a>C</a></div>
    <div><a>D</a><a>E</a></div>`, 'a');
  assert.deepEqual(result.matches, ['A', 'B', 'C']);
});

test('shared wrapper class excludes a different component inserted later', async () => {
  const result = await inspect(`
    <div id="list">
      <div class="card"><a>A</a></div><div class="card"><a>B</a></div>
    </div>`, 'a');
  const titles = await page.evaluate(expr => {
    document.getElementById('list').insertAdjacentHTML('beforeend', '<div class="ad"><a>Sponsored</a></div>');
    return window.engine.evaluateXPath(expr).map(node => node.textContent);
  }, result.similar);
  assert.deepEqual(titles,['A','B']);
});
