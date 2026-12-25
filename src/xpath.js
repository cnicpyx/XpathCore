const HOST = '[data-xpathcore-host]';
const HTML = 'http://www.w3.org/1999/xhtml';
const namespaces = {
  html: HTML,
  svg: 'http://www.w3.org/2000/svg',
  math: 'http://www.w3.org/1998/Math/MathML',
  xlink: 'http://www.w3.org/1999/xlink',
};

export function ownerElement(node) {
  if (node?.nodeType === 1) return node;
  return node?.ownerElement ?? node?.documentElement ?? node?.parentElement ?? null;
}

export function evaluateXPath(expression, doc = document) {
  const xpath = String(expression ?? '').trim();
  if (!xpath) throw new Error('请输入 XPath 表达式');
  let result;
  try {
    const resolve = prefix => Object.hasOwn(namespaces, prefix) ? namespaces[prefix] : doc.lookupNamespaceURI(prefix);
    result = doc.evaluate(xpath, doc, resolve, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
  } catch (error) {
    if (error.name === 'TypeError' || error.code === 52) {
      throw new Error('XPath 需要返回节点，请选择元素、属性或文本');
    }
    throw new Error('XPath 语法有误，请检查路径、括号和引号');
  }
  const nodes = [];
  for (let i = 0; i < result.snapshotLength; i++) {
    const node = result.snapshotItem(i);
    if (!ownerElement(node)?.closest(HOST)) nodes.push(node);
  }
  return nodes;
}

function literal(text) {
  if (!text.includes("'")) return `'${text}'`;
  if (!text.includes('"')) return `"${text}"`;
  return `concat('${text.split("'").join(`',"'",'`)}')`;
}

function elementTest(element) {
  const {localName, namespaceURI} = element;
  if (namespaceURI === HTML && /^[a-z_][\w.-]*$/.test(localName)) return localName;
  return `*[local-name()=${literal(localName)} and namespace-uri()=${literal(namespaceURI || '')}]`;
}

function nodeTest(node) {
  switch (node.nodeType) {
    case 1: return elementTest(node);
    case 3:
    case 4: return 'text()';
    case 7: return 'processing-instruction()';
    case 8: return 'comment()';
    default: return '';
  }
}

// Cache one sibling scan per parent for the lifetime of one inspection or export.
function siblingIndex() {
  const parents = new WeakMap();
  const positions = new WeakMap();
  function children(parent, test) {
    if (!parents.has(parent)) {
      const groups = new Map();
      for (const node of parent.childNodes) {
        const key = nodeTest(node);
        if (!groups.has(key)) groups.set(key, []);
        positions.set(node, groups.get(key).push(node));
      }
      parents.set(parent, groups);
    }
    return parents.get(parent).get(test) ?? [];
  }
  function step(node) {
    const test = nodeTest(node);
    const count = children(node.parentNode, test).length;
    return count > 1 ? `${test}[${positions.get(node)}]` : test;
  }
  return {children, positions, step};
}

const anchorAttributes = ['id', 'data-testid', 'data-test', 'data-qa', 'name'];

function findAnchors(doc) {
  const unique = new Map();
  for (const el of doc.querySelectorAll(anchorAttributes.map(key => `[${key}]`).join(','))) {
    for (const key of anchorAttributes) {
      const value = el.getAttribute(key);
      if (!value || value.length > 128) continue;
      const predicate = `[@${key}=${literal(value)}]`;
      unique.set(predicate, unique.has(predicate) ? null : el);
    }
  }
  const anchors = new WeakMap();
  for (const [predicate, el] of unique) {
    if (el && !anchors.has(el)) anchors.set(el, `//${elementTest(el)}${predicate}`);
  }
  return anchors;
}

function attributeTest(attr) {
  return /^[a-z_][\w.-]*$/.test(attr.name)
    ? `@${attr.name}`
    : `@*[name()=${literal(attr.name)}]`;
}

// Reuse the returned function only for a single snapshot of the page.
export function createPathWriter(doc = document, index = siblingIndex()) {
  const paths = findAnchors(doc);
  const uniqueTags = new Map();
  function write(node) {
    if (paths.has(node)) return paths.get(node);
    if (node.nodeType === 9) return '/';
    if (node.nodeType === 2) return `${write(node.ownerElement)}/${attributeTest(node)}`;
    const parent = node.parentNode;
    let path = parent === doc ? '' : write(parent);
    const step = index.step(node);
    if (node.nodeType === 1 && !path.includes('[@') && !step.includes('[')) {
      if (!uniqueTags.has(step)) uniqueTags.set(step, doc.getElementsByTagName(step).length === 1);
      if (uniqueTags.get(step)) path = '/';
    }
    path += '/' + step;
    paths.set(node, path);
    return path;
  }
  return write;
}

export function absolutePath(node) {
  const index = siblingIndex();
  const steps = [];
  if (node.nodeType === 2) {
    steps.push(attributeTest(node));
    node = node.ownerElement;
  }
  while (node && node.nodeType !== 9) {
    steps.push(index.step(node));
    node = node.parentNode;
  }
  return '/' + steps.reverse().join('/');
}

// A role or class can identify a field even when its position varies by row.
function markers(element) {
  const result = [];
  for (const key of ['role', 'itemprop']) {
    const value = element.getAttribute(key);
    if (value) result.push({
      test: el => el.getAttribute(key) === value,
      predicate: `[@${key}=${literal(value)}]`,
    });
  }
  for (const token of element.classList) {
    if (/^(?:is-)?(?:active|current|selected|odd|even|first|last|hidden|disabled|hover|focus)$/i.test(token)) continue;
    result.push({
      test: el => el.classList.contains(token),
      predicate: `[contains(concat(' ',normalize-space(@class),' '),${literal(' ' + token + ' ')})]`,
    });
    if (result.length >= 8) break;
  }
  return result;
}

function fieldPath(rows, tail, index) {
  let path = '';
  for (const field of tail) {
    const test = elementTest(field);
    const groups = rows.map(row => index.children(row, test));
    path += '/' + test;
    if (groups.every(group => group.length <= 1)) {
      rows = groups.flat();
      continue;
    }
    // Preserve column numbers in tables. Elsewhere prefer a shared field
    // marker only if it picks one unambiguous element in each populated row.
    const marker = !['td', 'th'].includes(field.localName) && markers(field).find(rule =>
      groups.every(group => !group.length || group.filter(rule.test).length === 1));
    if (marker) {
      path += marker.predicate;
      rows = groups.flatMap(group => group.filter(marker.test));
    } else {
      const pos = index.positions.get(field);
      path += `[${pos}]`;
      rows = groups.map(group => group[pos - 1]).filter(Boolean);
    }
  }
  return {path, count: rows.length};
}

function similarPath(element, write, index) {
  let best = null;
  const tail = [];
  for (let item = element; item.parentElement; item = item.parentElement) {
    const parent = item.parentElement;
    const test = elementTest(item);
    const peers = index.children(parent, test).filter(el => !el.matches(HOST));
    if (peers.length > 1) {
      const shared = markers(item).map(rule => ({...rule, rows: peers.filter(rule.test)}))
        .filter(rule => rule.rows.length > 1)
        .sort((a, b) => b.rows.length - a.rows.length)[0];
      const rows = shared?.rows || peers;
      const field = fieldPath(rows, tail, index);
      if (field.count >= 2) {
        // Repeated rows take precedence over side-by-side cells or actions.
        // Equal scores prefer the nearest group, keeping nested lists local.
        const semantic = /^(li|tr|article|option|dd|dt)$/.test(item.localName) ||
          /^(listitem|row|menuitem|option)$/.test(item.getAttribute('role'));
        const score = (shared ? 3 : 0) + (field.count > 2 ? 2 : 0) + (tail.length ? 1 : 0)
          - (/^(td|th)$/.test(item.localName) ? 4 : 0);
        if (semantic || !best || score > best.score) {
          // Keep a marker for generic wrappers, so a newly inserted block
          // such as an advert cannot silently become another result row.
          const predicate = shared && (rows.length < peers.length || !semantic) ? shared.predicate : '';
          best = {score, path: `${write(parent)}/${test}${predicate}${field.path}`};
          if (semantic) return best.path;
        }
      }
    }
    tail.unshift(item);
  }
  return best?.path;
}

export function inspectElement(element) {
  const doc = element?.ownerDocument;
  if (element?.nodeType !== 1 || element.getRootNode() !== doc || element.closest(HOST)) {
    throw new Error('请在当前页面重新选取元素');
  }
  const index = siblingIndex();
  const write = createPathWriter(doc, index);
  const path = write(element);
  const similar = similarPath(element, write, index);
  if (similar) {
    const nodes = evaluateXPath(similar, doc);
    if (nodes.length > 1 && nodes.includes(element)) return {path, similar, count: nodes.length};
  }
  return {path, similar: null, count: 1};
}
