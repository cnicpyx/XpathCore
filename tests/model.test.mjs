import { codeSpec } from '../src/spec.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeConfig, parseEndpoint, permissionFor, registerModelHandlers } from '../src/model.js'

const endpoint = 'https://model.example:8443/api/v1/chat/completions'
const config = { endpoint, model: 'example-chat', apiKey: crypto.randomUUID() }
const page = { id: 'abc', frameId: 0, tab: { id: 1 }, url: 'https://reader.example/books?token=1234' }
const payload = {
  request: 'CSV',
  language: 'Python · Playwright',
  xpath: '//li/a',
  fields: ['text', 'href'],
  prefix: '  前 ',
  suffix: ' 后  '
}

function setup(t, { allowed = true, saved = config, reply = 'OK', status = 200 } = {}) {
  let listener
  const getURL = path => 'chrome-extension://abc/' + path
  const calls = []
  globalThis.chrome = {
    runtime: { id: 'abc', getURL, onMessage: { addListener(fn) { listener = fn } } },
    storage: { local: { get: async () => ({ modelConfig: saved }) } },
    permissions: { contains: async () => allowed }
  }
  t.after(() => { delete globalThis.chrome })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init })
    const response = status === 200 ? { choices: [{ message: { content: reply } }] } : { error: reply }
    return Response.json(response, { status })
  })
  registerModelHandlers()
  const send = (message, sender = page) => new Promise(resolve => {
    assert.equal(listener(message, sender, resolve), true)
  })
  return { send, calls, settings: { id: 'abc', url: getURL('options.html') } }
}

test('补全基础地址并按实际端口申请模型权限', () => {
  assert.equal(parseEndpoint('http://localhost:11434').href, 'http://localhost:11434/v1/chat/completions')
  assert.equal(parseEndpoint('https://model.example:8443/api/v1/').href, endpoint)
  assert.equal(parseEndpoint('http://127.0.0.1:8080/api/chat').pathname, '/api/chat')
  assert.deepEqual(permissionFor({ endpoint: 'https://model.example/v1' }), { origins: ['https://model.example:443/*'] })
  assert.deepEqual(permissionFor(config), { origins: ['https://model.example:8443/*'] })
  assert.deepEqual(normalizeConfig({ ...config, model: ' example-chat ', ignored: 'no' }), config)
  assert.equal(normalizeConfig({ endpoint: 'http://localhost', model: 'demo' }).apiKey, '')
  assert.throws(() => normalizeConfig({ ...config, apiKey: 'a\nb' }))
  assert.throws(() => normalizeConfig({ ...config, model: '' }))
})

test('拒绝通配符、远端 HTTP、内嵌账户及带查询参数的接口', () => {
  for (const unsafe of ['http://localhost.example', 'http://example.test', 'https://*.example.test/v1',
    'https://user@example.test', 'file:///examples/key', 'https://example.test/v1?key=abc', 'data:,hi']) {
    assert.throws(() => parseEndpoint(unsafe), { name: 'Error' })
  }
})

test('未配置时不发起请求', async t => {
  const { send, calls } = setup(t, { saved: null })
  assert.deepEqual(await send({ type: 'model:status' }), { ok: true, configured: false, model: '', origin: '' })
  assert.equal((await send({ type: 'model:generate', payload })).ok, false)
  assert.equal(calls.length, 0)
})

test('仅返回模型状态，拒绝无权限的生成请求', async t => {
  const { send, calls } = setup(t, { allowed: false })
  assert.deepEqual(await send({ type: 'model:status' }),
    { ok: true, configured: false, model: config.model, origin: 'https://model.example:8443' })
  assert.equal((await send({ type: 'model:generate', payload })).ok, false)
  assert.equal(calls.length, 0)
})

test('发送明确选定的输入，移除链接中的凭据与参数，限制请求选项', async t => {
  const { send, calls } = setup(t, { reply: '```python\nprint("hi")\n```' })
  const input = { ...payload, url: 'https://user@reader.example/books?token=1234#foo', html: 'private' }
  const response = await send({ type: 'model:generate', origin: new URL(endpoint).origin, payload: input, config: { endpoint: 'https://elsewhere.example' } })
  assert.deepEqual(response, { ok: true, code: 'print("hi")' })
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.url, endpoint)
  assert.equal(call.headers.Authorization, 'Bearer ' + config.apiKey)
  assert.equal(call.credentials, 'omit')
  assert.equal(call.redirect, 'error')
  assert.equal(call.referrerPolicy, 'no-referrer')
  const body = JSON.parse(call.body)
  const { request, language, ...data } = payload
  assert.equal(body.model, config.model)
  assert.deepEqual(JSON.parse(body.messages[0].content), codeSpec({request, language, ...data, url:'https://reader.example/books'}))
  assert.ok(!call.body.includes(config.apiKey))
  assert.doesNotMatch(call.body, /private|token|user@/)
})

test('本地页面可生成代码，默认省略页面地址，无密钥时不发送认证头', async t => {
  const { send, calls } = setup(t, { saved: { ...config, endpoint: 'http://localhost:11434/v1', apiKey: '' } })
  const local = { ...page, url: 'file:///examples/local.html' }
  assert.equal((await send({ type: 'model:generate', payload }, local)).ok, true)
  assert.equal(calls[0].headers.Authorization, undefined)
  assert.doesNotMatch(calls[0].body, /file:|local\.html|"url"/)
  assert.equal((await send({ type: 'model:generate', payload: { ...payload, url: local.url } }, local)).ok, false)
  assert.equal(calls.length, 1)
})

test('测试连接仅接受扩展选项页，生成拒绝异常输入', async t => {
  const { send, calls, settings } = setup(t)
  assert.equal((await send({ type: 'model:test', config })).ok, false)
  for (const sender of [{ ...page, frameId: 2 }, { ...page, id: 'other' }, { ...page, url: 'chrome://extensions' }]) {
    const refused = await send({ type: 'model:generate', payload }, sender)
    assert.equal(refused.ok, false)
    assert.match(refused.error, /来源/)
  }
  const stale = await send({ type: 'model:generate', payload, origin: 'https://previous.example' })
  assert.equal(stale.ok, false)
  assert.match(stale.error, /地址已变更/)
  for (const patch of [{ request: '' }, { fields: [] }, { xpath: 12 }, { prefix: 'a'.repeat(2001) },
    { url: 'https://other.example/' }, { request: 'a'.repeat(6001) }]) {
    assert.equal((await send({ type: 'model:generate', payload: { ...payload, ...patch } })).ok, false)
  }
  assert.equal(calls.length, 0)
  assert.deepEqual(await send({ type: 'model:test', config }, settings), { ok: true })
  assert.equal(JSON.parse(calls[0].body).messages.length, 1)
})

test('服务错误与意外回显均不向页面返回密钥', async t => {
  for (const status of [200, 401]) await t.test(String(status), async sub => {
    const { send } = setup(sub, { reply: 'debug ' + config.apiKey, status })
    const result = await send({ type: 'model:generate', payload })
    assert.equal(result.ok, false)
    assert.ok(!JSON.stringify(result).includes(config.apiKey))
    if (status === 401) assert.match(result.error, /401/)
  })
})
