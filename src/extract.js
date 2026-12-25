import { createPathWriter, ownerElement } from './xpath.js'

const labels = new Map([
  ['text', '文本'], ['href', '链接'], ['src', '资源地址'], ['xpath', 'XPath'],
  ['alt', '图片说明'], ['title', '标题'],
])

// Avoid collecting form values, page credentials and executable attributes.
const privateName = /(?:^|[-_:])(?:nonce|password|passwd|secret|token|accessToken|api[-_]?key|auth|authorization|csrf|xsrf|session(?:id)?)(?:$|[-_:])/i
function readable(element, name) {
  if (/^(?:on|srcdoc$)/i.test(name) || privateName.test(name)) return false
  if (name === 'value' && element.matches('input, textarea')) return false
  if (name === 'content' && element.localName === 'meta') {
    return !privateName.test(element.getAttribute('name') || '')
  }
  return true
}

function readText(node, element) {
  if (node.nodeType === Node.ATTRIBUTE_NODE) {
    return readable(element, node.name) ? node.value : ''
  }
  if (element?.closest('script, style, noscript, textarea')) return ''
  if (node.nodeType !== Node.ELEMENT_NODE) return node.nodeValue ?? ''
  const text = node.innerText ?? node.textContent
  return text.replace(/\s+/g, ' ').trim()
}

function linkTarget(element) {
  return element.closest('[href]') ?? element.querySelector('a[href], area[href]')
}

function mediaTarget(element) {
  return element.matches('[src], img[srcset], img[data-src]')
    ? element
    : element.querySelector('img[src], img[srcset], img[data-src], video[src], audio[src], source[src]')
}

function absoluteUrl(target, key) {
  if (!target) return ''
  const raw = key === 'src'
    ? target.currentSrc || target.getAttribute('src') || target.getAttribute('data-src')
    : target.getAttribute('href')
  if (!raw) return ''
  try {
    return new URL(raw, target.baseURI).href
  } catch {
    return raw
  }
}

// Include the union of attributes, even those only present on later rows.
export function discoverFields(nodes) {
  const available = new Set(['text', 'xpath'])
  const selected = new Set()
  for (const node of nodes) {
    const element = ownerElement(node)
    if (node !== element || (!selected.has('text') && readText(node, element))) selected.add('text')
    if (!element) continue

    for (const { name } of element.attributes) {
      if (!readable(element, name)) continue
      // Keep literal attributes with names that collide with computed columns.
      available.add(name === 'text' || name === 'xpath' ? '@' + name : name)
    }
    const link = linkTarget(element)
    const media = mediaTarget(element)
    if (link) available.add('href')
    if (link?.hasAttribute('title') || media?.hasAttribute('title')) available.add('title')
    if (media) {
      available.add('src')
      if (media.hasAttribute('alt')) available.add('alt')
    }
    if (node === element) {
      if (link) selected.add('href')
      if (media) selected.add('src')
    }
  }
  if (!selected.size) selected.add('text')
  return [...new Set([...labels.keys(), ...available])]
    .filter(key => available.has(key))
    .map(key => ({ key, label: labels.get(key) ?? key, selected: selected.has(key) }))
}

function fieldValue(node, element, key, path) {
  if (key === 'xpath') return path(node)
  if (key === 'text') return readText(node, element)
  if (!element) return ''
  if (key === 'href') return absoluteUrl(linkTarget(element), 'href')
  if (key === 'src') return absoluteUrl(mediaTarget(element), 'src')
  if (key === 'alt') return element.getAttribute('alt') ?? mediaTarget(element)?.getAttribute('alt') ?? ''
  if (key === 'title') {
    return element.getAttribute('title') ?? linkTarget(element)?.getAttribute('title')
      ?? mediaTarget(element)?.getAttribute('title') ?? ''
  }
  const attr = key === '@text' || key === '@xpath' ? key.slice(1) : key
  return readable(element, attr) ? element.getAttribute(attr) ?? '' : ''
}

export function extractRows(nodes, keys, { prefix = '', suffix = '' } = {}) {
  if (!nodes.length) return []
  const path = keys.includes('xpath') && createPathWriter(nodes[0].ownerDocument ?? nodes[0])
  return Array.from(nodes, node => {
    const element = ownerElement(node)
    return keys.map(key => {
      const value = fieldValue(node, element, key, path)
      return value === '' ? '' : prefix + value + suffix
    })
  })
}

// Protect spreadsheet cells after adding user prefixes. Keep signed numbers numeric.
function spreadsheetValue(value) {
  const formula = /^[\s\u0000-\u001f]*[=+@＝＋－＠-]/u.test(value)
  const number = /^\s*[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?\s*$/i.test(value)
  return formula && !number ? "'" + value : value
}

function csvCell(value) {
  const safe = spreadsheetValue(value)
  return /[,"\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

function textCell(value) {
  // A pasted row always occupies exactly one spreadsheet row.
  return spreadsheetValue(value.replace(/[\t\r\n]+/g, ' '))
}

export function serializeRows(rows, keys, format) {
  switch (format) {
    case 'text':
      return rows.map(row => row.map(textCell).join('\t')).join('\n')
    case 'csv':
      return [keys, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
    case 'json':
      return JSON.stringify(rows.map(row => Object.fromEntries(keys.map((key, i) => [key, row[i]]))), null, 2)
    default:
      throw new Error('请选择文本、CSV 或 JSON 格式')
  }
}
