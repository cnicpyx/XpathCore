import { normalizeConfig, parseEndpoint, permissionFor } from './model.js'

const byId = id => document.getElementById(id)
const form = byId('settings')
const fieldset = form.querySelector('fieldset')
const endpoint = byId('endpoint')
const model = byId('model')
const key = byId('apiKey')
const dialog = byId('confirmation')
const hint = byId('endpoint-hint')
const example = hint.textContent
let saved
let keyOrigin

function display(id, text, tone = '') {
  byId(id).textContent = text
  byId(id).dataset.tone = tone
}

function reveal(show) {
  key.type = show ? 'text' : 'password'
  const button = byId('reveal')
  button.title = show ? '隐藏密钥' : '显示密钥'
  button.setAttribute('aria-label', button.title)
  button.setAttribute('aria-pressed', String(show))
}

function showConfig(config) {
  saved = config
  endpoint.value = config?.endpoint ?? ''
  model.value = config?.model ?? ''
  key.value = config?.apiKey ?? ''
  keyOrigin = config ? new URL(config.endpoint).origin : ''
  reveal(false)
  hint.textContent = config ? '请求地址为 ' + config.endpoint : example
  byId('clear').hidden = !config
  if (config) display('state', '已保存', 'success')
  else display('state', '尚未配置')
}

form.addEventListener('input', event => {
  display('state', '未保存', 'warn')
  display('message', '')
  let url
  try { url = parseEndpoint(endpoint.value) } catch { /* The URL can be incomplete during typing. */ }
  hint.textContent = url ? '请求地址为 ' + url.href : example
  if (event.target === endpoint && key.value && keyOrigin && keyOrigin !== url?.origin) {
    key.value = ''
    reveal(false)
    display('message', '服务地址已变更。如新服务需要密钥，请重新填写。')
  }
  keyOrigin = url?.origin
})

byId('reveal').addEventListener('click', () => reveal(key.type === 'password'))

async function releaseIfUnused(config) {
  if (!config) return
  const permission = permissionFor(config)
  if (!saved || permission.origins[0] !== permissionFor(saved).origins[0]) {
    await chrome.permissions.remove(permission)
  }
}

form.addEventListener('submit', event => {
  event.preventDefault()
  applySettings(false)
})
byId('test').addEventListener('click', () => {
  if (form.reportValidity()) applySettings(true)
})

async function applySettings(testing) {
  if (fieldset.disabled) return
  let config
  try {
    config = normalizeConfig({ endpoint: endpoint.value, model: model.value, apiKey: key.value })
  } catch (error) {
    display('message', error.message, 'error')
    return
  }

  fieldset.disabled = true
  reveal(false)
  let granted = false
  try {
    granted = await chrome.permissions.request(permissionFor(config))
    if (!granted) {
      display('message', '需要允许访问该服务地址才能连接模型。', 'error')
      return
    }
    if (testing) {
      display('message', '正在测试连接…')
      const result = await chrome.runtime.sendMessage({ type: 'model:test', config })
      if (result.ok) display('message', '连接成功，已收到模型回复。', 'success')
      else display('message', result.error, 'error')
    } else {
      const previous = saved
      await chrome.storage.local.set({ modelConfig: config })
      showConfig(config)
      await releaseIfUnused(previous)
      display('message', '设置已保存。回到网页，打开「生成代码」即可使用。', 'success')
    }
  } catch {
    display('message', '操作失败，请检查扩展的站点权限后重试。', 'error')
  } finally {
    if (granted) {
      try { await releaseIfUnused(config) } catch {
        display('message', '请在扩展详情中检查未使用的站点权限。', 'error')
      }
    }
    fieldset.disabled = false
  }
}

byId('clear').addEventListener('click', () => {
  dialog.returnValue = ''
  dialog.showModal()
})
dialog.addEventListener('close', async () => {
  if (dialog.returnValue !== 'clear') return
  fieldset.disabled = true
  try {
    const previous = saved
    await chrome.storage.local.remove('modelConfig')
    showConfig(null)
    await releaseIfUnused(previous)
    display('message', '已清除配置。', 'success')
  } catch {
    display('message', '清除操作未完成，请检查本机存储和站点权限。', 'error')
  } finally {
    fieldset.disabled = false
  }
})

async function load() {
  try {
    const { modelConfig } = await chrome.storage.local.get('modelConfig')
    showConfig(modelConfig)
    if (saved && !await chrome.permissions.contains(permissionFor(saved))) {
      display('state', '待授权', 'warn')
      display('message', '站点访问权限已撤销。请重新保存设置以授权。')
    }
  } catch {
    display('message', '读取模型配置失败，请重新保存。', 'error')
  } finally {
    fieldset.disabled = false
  }
}

load()
