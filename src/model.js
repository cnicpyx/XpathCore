import { codeSpec } from './spec.js'

// Only the options page and the extension's service worker import this module.
class ModelError extends Error {}

function checkedText(value, label, limit, required = true) {
  if (typeof value !== 'string' || (required && !value.trim())) {
    throw new ModelError(`请填写${label}。`)
  }
  if (value.length > limit) throw new ModelError(`${label}不能超过 ${limit} 个字符。`)
  return required ? value.trim() : value
}

export function parseEndpoint(input) {
  let url
  try {
    url = new URL(checkedText(input, '接口地址', 2048))
  } catch {
    throw new ModelError('请填写完整的接口地址，包含 https:// 或本机的 http://。')
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new ModelError('请使用 HTTPS。本机服务可用 http://localhost 或 http://127.0.0.1。')
  }
  if (url.hostname.includes('*') || url.username || url.password || url.search || url.hash) {
    throw new ModelError('请使用具体的接口地址，去掉通配符、账号、查询参数和片段。')
  }
  const base = url.pathname.replace(/\/+$/, '')
  if (!base) url.pathname = '/v1/chat/completions'
  else if (/\/v\d+(?:beta\d*)?$/i.test(base)) url.pathname = base + '/chat/completions'
  return url
}

export function normalizeConfig(raw) {
  const endpoint = parseEndpoint(raw?.endpoint)
  const model = checkedText(raw?.model, '模型名称', 256)
  const apiKey = checkedText(raw?.apiKey ?? '', 'API 密钥', 4096, false).trim()
  if (apiKey && !/^[\x21-\x7e]+$/.test(apiKey)) {
    throw new ModelError('请检查 API 密钥中是否包含空格或特殊字符。')
  }
  return { endpoint: endpoint.href, model, apiKey }
}

export function permissionFor(config) {
  const url = new URL(config.endpoint)
  // Chrome treats an omitted port as a wildcard, even for HTTPS.
  const port = url.port || (url.protocol === 'https:' ? '443' : '80')
  return { origins: [url.protocol + '//' + url.hostname + ':' + port + '/*'] }
}

function collectionMessages(payload, senderUrl) {
  const request = checkedText(payload?.request, '采集需求', 6000)
  const language = checkedText(payload.language, '目标语言', 100)
  const xpath = checkedText(payload.xpath, 'XPath', 8192)
  if (!Array.isArray(payload.fields) || !payload.fields.length || payload.fields.length > 200) {
    throw new ModelError('请选择 1 到 200 个提取字段。')
  }
  const fields = payload.fields.map(field => checkedText(field, '字段名称', 256))
  const prefix = checkedText(payload.prefix ?? '', '前缀', 2000, false)
  const suffix = checkedText(payload.suffix ?? '', '后缀', 2000, false)
  const data = { xpath, fields, prefix, suffix }
  if (payload.url) {
    const raw = checkedText(payload.url, '页面地址', 4096)
    let url
    try { url = new URL(raw) } catch { throw new ModelError('页面地址无效。') }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== new URL(senderUrl).origin) {
      throw new ModelError('只能附加当前网站的 HTTP 或 HTTPS 地址。')
    }
    data.url = url.origin + url.pathname
  }
  return [{ role: 'user', content: JSON.stringify(codeSpec({ request, language, ...data })) }]
}

function httpError(status) {
  const hint = {
    400: '请检查模型名称和接口格式。',
    401: '请检查 API 密钥。',
    403: '请检查密钥权限和模型访问权限。',
    404: '请检查接口完整路径和模型名称。',
    429: '请求过多或额度不足，请稍后重试。'
  }[status] || '请检查服务状态后重试。'
  // Some servers echo the Authorization header in error details.
  return new ModelError(`模型服务返回 HTTP ${status}。${hint}`)
}

async function complete(config, messages) {
  if (!await chrome.permissions.contains(permissionFor(config))) {
    throw new ModelError('尚未授权访问此模型服务，请到设置页重新保存。')
  }
  const headers = { 'Content-Type': 'application/json' }
  if (config.apiKey) headers.Authorization = 'Bearer ' + config.apiKey
  // Leave time to reply before Chrome's 30 s service worker fetch deadline.
  const signal = AbortSignal.timeout(28_000)
  let body
  try {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: config.model, messages, stream: false }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal
    })
    if (!response.ok) throw httpError(response.status)
    body = await response.json()
  } catch (error) {
    if (error instanceof ModelError) throw error
    if (signal.aborted) throw new ModelError('等待回复超过 28 秒。请简化需求或更换响应较快的模型。')
    if (error instanceof SyntaxError) throw new ModelError('回复格式有误，请使用兼容 Chat Completions 的接口。')
    throw new ModelError('连接失败，请检查网络和接口地址。请直接填写最终地址，扩展会拦截重定向。')
  }
  const choice = body?.choices?.[0]
  const content = choice?.message?.content
  if (choice?.finish_reason === 'length') throw new ModelError('模型回复被截断，请简化需求或更换模型。')
  if (typeof content !== 'string' || !content.trim() || content.length > 500_000) {
    throw new ModelError('未收到有效回复，请确认模型支持 Chat Completions。')
  }
  if (config.apiKey && content.includes(config.apiKey)) throw new ModelError('回复中包含密钥，已拦截。')
  return content.trim()
}

async function handleMessage(message, sender) {
  const settings = sender.url === chrome.runtime.getURL('options.html')
  const page = sender.tab && sender.frameId === 0 && /^(https?|file):\/\//.test(sender.url)
  if (sender.id !== chrome.runtime.id || (!page && !settings)) throw new ModelError('请求来源无效。')
  if (message.type === 'model:test') {
    if (!settings) throw new ModelError('请在模型设置页测试连接。')
    await complete(normalizeConfig(message.config), [{ role: 'user', content: 'ping' }])
    return { ok: true }
  }
  const { modelConfig } = await chrome.storage.local.get('modelConfig')
  const config = modelConfig && normalizeConfig(modelConfig)
  if (message.type === 'model:status') {
    const configured = Boolean(config && await chrome.permissions.contains(permissionFor(config)))
    return { ok: true, configured, model: config?.model ?? '', origin: config ? new URL(config.endpoint).origin : '' }
  }
  if (!page || !config) throw new ModelError('请先在设置页保存模型配置，再回到网页生成代码。')
  if (message.origin !== undefined && message.origin !== new URL(config.endpoint).origin) {
    throw new ModelError('模型服务地址已变更。请重新打开「生成代码」并确认服务地址。')
  }
  const response = await complete(config, collectionMessages(message.payload, sender.url))
  const block = response.match(/```[^\r\n]*\r?\n([\s\S]*?)\r?\n?```/)
  return { ok: true, code: block ? block[1].trim() : response }
}

export function registerModelHandlers() {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!['model:status', 'model:generate', 'model:test'].includes(message?.type)) return false
    handleMessage(message, sender).then(respond, error => {
      respond({ ok: false, error: error instanceof ModelError ? error.message : '无法读取模型设置，请重新保存后重试。' })
    })
    return true
  })
}
