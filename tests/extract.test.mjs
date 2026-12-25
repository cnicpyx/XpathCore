import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { serializeRows } from '../src/extract.js'

test('TSV flattens line breaks, CSV quotes fields and JSON preserves exact cells', () => {
  const rows = [['A, "B"', '1\n2'], ['你好', 'a\tb']]
  const keys = ['text', 'title']
  assert.equal(serializeRows(rows, keys, 'text'), 'A, "B"\t1 2\n你好\ta b')
  assert.equal(serializeRows(rows, keys, 'csv'), 'text,title\r\n"A, ""B""","1\n2"\r\n你好,a\tb')
  assert.deepEqual(JSON.parse(serializeRows(rows, keys, 'json')), [
    { text: 'A, "B"', title: '1\n2' },
    { text: '你好', title: 'a\tb' },
  ])
  assert.throws(() => serializeRows(rows, keys, 'yaml'))
})

test('spreadsheet formats escape formula cells, leaving signed numbers intact', () => {
  const rows = [['=1+2', ' @x', '+cmd', '-cmd', '-1.25']]
  const keys = ['a', 'b', 'c', 'd', 'e']
  assert.equal(serializeRows(rows, keys, 'text'), "'=1+2\t' @x\t'+cmd\t'-cmd\t-1.25")
  assert.equal(serializeRows(rows, keys, 'csv'), "a,b,c,d,e\r\n'=1+2,' @x,'+cmd,'-cmd,-1.25")
  assert.equal(JSON.parse(serializeRows(rows, keys, 'json'))[0].a, '=1+2')
})

test('browser field detection, extraction and per-node XPath', async t => {
  const bundle = await build({
    entryPoints: ['src/extract.js'], write: false, bundle: true, globalName: 'extraction',
  })
  const browser = await chromium.launch({ channel: 'chromium', args: ['--no-sandbox'] })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`
    <base href="https://example.org/books/">
    <ul id="books">
      <li><a href="one" title="第一本书"><span>Book     One</span></a><img data-src="/cover.jpg" alt="封面"></li>
      <li data-isbn="123"><a href="../two"><span>书二</span></a></li>
    </ul>
    <input type="password" value="private" name="password">
    <div onclick="event.preventDefault()" data-token="private" text="custom" xpath="test"></div>
  `)
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await t.test('fields include every row and choose usable defaults', async () => {
    const fields = await page.evaluate(() => extraction.discoverFields(document.querySelectorAll('li')))
    assert.deepEqual(fields.filter(f => f.selected).map(f => f.key), ['text', 'href', 'src'])
    assert.deepEqual(fields.map(f => f.key), ['text', 'href', 'src', 'xpath', 'alt', 'title', 'data-isbn'])
  })
  await t.test('resolves descendant images, nearest links and missing values', async () => {
    const data = await page.evaluate(() => {
      const { extractRows } = extraction
      return {
        items: extractRows(document.querySelectorAll('li'), ['text', 'href', 'src', 'alt', 'title', 'data-isbn']),
        links: extractRows([...document.querySelectorAll('span')], ['href'], { prefix: '<', suffix: '>' }),
        codes: extractRows(document.querySelectorAll('li'), ['data-isbn'], { prefix: '#', suffix: '!' }),
      }
    })
    assert.deepEqual(data.items, [
      ['Book One', 'https://example.org/books/one', 'https://example.org/cover.jpg', '封面', '第一本书', ''],
      ['书二', 'https://example.org/two', '', '', '', '123'],
    ])
    assert.deepEqual(data.links, [['<https://example.org/books/one>'], ['<https://example.org/two>']])
    assert.deepEqual(data.codes, [[''], ['#123!']])
  })
  await t.test('attribute and text matches preserve raw values and XPath identity', async () => {
    const results = await page.evaluate(() => {
      const links = [...document.querySelectorAll('a')]
      const nodes = [...links.map(a => a.getAttributeNode('href')), ...links.map(a => a.firstChild.firstChild), ...links]
      const fields = extraction.discoverFields(nodes.slice(0, 2))
      const rows = extraction.extractRows(nodes, ['text', 'xpath'])
      return {
        selected: fields.filter(f => f.selected).map(f => f.key),
        values: rows.map(row => row[0]),
        unique: rows.every(([, path], i) => {
          const matches = document.evaluate(path, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE)
          return matches.snapshotLength === 1 && matches.snapshotItem(0) === nodes[i]
        }),
      }
    })
    assert.deepEqual(results.selected, ['text'])
    assert.deepEqual(results.values, ['one', '../two', 'Book     One', '书二', 'Book One', '书二'])
    assert.ok(results.unique)
  })
  await t.test('skips sensitive attributes and keeps colliding names accessible', async () => {
    const result = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('input, div')]
      const fields = extraction.discoverFields(nodes)
      return {
        keys: fields.map(f => f.key),
        rows: extraction.extractRows(nodes, ['value', 'data-token', 'onclick', '@text', '@xpath']),
        direct: extraction.extractRows([nodes[0].getAttributeNode('value')], ['text']),
      }
    })
    assert.deepEqual(result.keys, ['text', 'xpath', 'type', 'name', '@text', '@xpath'])
    assert.deepEqual(result.rows, [['', '', '', '', ''], ['', '', '', 'custom', 'test']])
    assert.deepEqual(result.direct, [['']])
  })
})
