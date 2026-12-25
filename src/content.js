import { createPanel, enableDragging } from './panel.js';
import { createActions, enableGenerator } from './actions.js';
import { createData } from './data.js';
import { createPicker, createHighlights } from './highlight.js';
import { evaluateXPath, inspectElement, absolutePath, ownerElement } from './xpath.js';

const presets = [
  ['所有链接', '//a[@href]'], ['所有图片', '//img[@src]'],
  ['表格行', '//table//tr'], ['页面标题', '//h1 | //h2 | //h3']
];

function start() {
  const controller = new AbortController();
  const {signal} = controller;
  const ui = createPanel();
  const {get,host} = ui;
  const input = get('path');
  const actions = createActions(ui, signal);
  const marks = createHighlights(ui, signal);
  const picker = createPicker(ui, marks, signal, inspect);
  const data = createData(ui, actions, navigate, () => generator.update());
  const generator = enableGenerator(ui, actions, signal, () => ({
    xpath: nodes.length ? expression() : '', ...data.context()
  }));
  enableDragging(ui, signal);

  let nodes = [], current = 0, suggestion, single, grouped = false;
  let editTimer, mutationTimer, lastQuery = '', history = [];
  const expression = () => input.value.trim();
  const activeNode = () => nodes[current];
  const parent = () => {
    const node = activeNode();
    if (!node || node.nodeType === Node.DOCUMENT_NODE) return null;
    return node instanceof Element ? node.parentElement : ownerElement(node);
  };

  function remember(query) {
    if (!query) return;
    history = [query, ...history.filter(item => item !== query)].slice(0,10);
  }
  function menu(open) {
    const list = get('queries');
    list.hidden = !open;
    get('history').setAttribute('aria-expanded',String(open));
    if (!open) return;
    list.replaceChildren();
    const recent = history.filter(item => item !== expression()).map(item => ['最近',item]);
    for (const [label, query] of [...recent, ...presets]) {
      const button = document.createElement('button');
      const tag = document.createElement('b');
      tag.textContent = label;
      button.title = query;
      button.append(tag,query);
      button.onclick = () => use(query);
      list.append(button);
    }
  }
  function status() {
    const total = nodes.length;
    get('count').textContent = total > 1 ? (current+1) + ' / ' + total + ' 项' : total + ' 项匹配';
    get('prev').disabled = get('next').disabled = total < 2;
    get('parent').disabled = !parent();
    get('copy-path').disabled = !expression();
    get('append').hidden = !total;
    if (!picker.active()) get('pick').querySelector('span').textContent = total ? '重选' : '点选元素';
    get('similar').checked = grouped;
    get('similar').disabled = !grouped && !suggestion?.similar;
    get('suggestion').textContent = suggestion?.similar && !grouped ? '共 ' + suggestion.count + ' 项' : '';
    get('mode').hidden = grouped || !suggestion || nodes.length !== 1;
    get('mode').textContent = /^\/(?!\/)/.test(expression()) ? '完整路径' : '相对路径';
  }

  // Re-evaluate the current document after edits or page mutations. Keep a
  // manual choice of fields when only the result set or group size changes.
  function refresh({reset=false, edited=false, prefer, inspection}={}) {
    clearTimeout(editTimer);
    clearTimeout(mutationTimer);
    editTimer = mutationTimer = null;
    const query = expression();
    const previous = prefer || (!reset && activeNode());
    let error = '';
    nodes = [];
    try {
      if (query) nodes = evaluateXPath(query);
    } catch (e) { error = e.message; }
    current = Math.max(0, nodes.indexOf(previous));
    if (edited) {
      grouped = false;
      suggestion = single = null;
    }
    if (!grouped && nodes.length === 1 && nodes[0] instanceof Element) {
      suggestion = inspection || inspectElement(nodes[0]);
    } else if (!grouped) {
      suggestion = null;
    }
    if (!error && query) lastQuery = query;
    input.setAttribute('aria-invalid', String(!!error));
    get('error').textContent = error;
    get('error').hidden = !error;
    get('welcome').hidden = !!query;
    get('results').hidden = !query;
    status();
    marks.change(nodes,activeNode());
    data.refresh(nodes, current, reset);
  }

  function use(query, options = {}) {
    remember(lastQuery);
    picker.set(false);
    menu(false);
    input.value = query;
    refresh({edited:true,reset:true,...options});
  }
  function inspect(element, append = false) {
    try {
      if (append && nodes.includes(element)) return actions.toast('该元素已在匹配结果中');
      const inspection = inspectElement(element);
      if (append && nodes.length) {
        use(expression() + ' | ' + inspection.path, {prefer:element, reset:false});
        return;
      }
      use(inspection.path, {prefer:element,inspection});
    } catch (error) {
      actions.toast(error.message);
    }
  }
  function navigate(index) {
    if (!nodes.length) return;
    current = (index + nodes.length) % nodes.length;
    marks.focus(activeNode());
    data.select(current);
    status();
  }
  input.onfocus = () => { picker.set(false); menu(false); remember(lastQuery); };
  input.oninput = () => {
    clearTimeout(editTimer);
    get('copy').disabled = get('export').disabled = get('similar').disabled = true;
    editTimer = setTimeout(() => refresh({edited:true,reset:true}),120);
  };
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && !event.shiftKey) {
      event.preventDefault();
      refresh({edited:true,reset:true});
      if (nodes.length) navigate(0);
    }
  };
  get('copy-path').onclick = () => {
    remember(expression());
    actions.copy(expression(),'已复制当前 XPath');
  };
  get('history').onclick = () => menu(get('queries').hidden);
  get('parent').onclick = () => { if (parent()) inspect(parent()); };
  get('prev').onclick = () => navigate(current-1);
  get('next').onclick = () => navigate(current+1);
  get('similar').onchange = event => {
    grouped = event.target.checked;
    if (grouped) single = expression();
    use(grouped ? suggestion.similar : single, {edited:false, reset:false});
  };
  get('mode').onclick = () => {
    // Resolve against the live node. Inserting a row can change every index.
    const node = activeNode();
    if (!node?.isConnected) return refresh();
    const inspection = inspectElement(node);
    const path = /^\/(?!\/)/.test(expression()) ? inspection.path : absolutePath(node);
    use(path, {reset:false,inspection});
  };
  for (const shortcut of ui.root.querySelectorAll('[data-query]')) {
    shortcut.onclick = () => use(shortcut.dataset.query);
  }

  function tab(code) {
    get('data').hidden = code;
    get('code').hidden = !code;
    get('data-tab').setAttribute('aria-pressed', String(!code));
    get('code-tab').setAttribute('aria-pressed', String(code));
    if (code) {
      generator.update();
      generator.status();
    }
  }
  get('data-tab').onclick = () => tab(false);
  get('code-tab').onclick = () => tab(true);

  const observer = new MutationObserver(() => {
    if (!host.isConnected) return close();
    if (!expression() || mutationTimer || editTimer) return;
    mutationTimer = setTimeout(() => {
      mutationTimer = null;
      if (!editTimer) refresh();
    }, 220);
  });
  observer.observe(document, {subtree:true,childList:true,attributes:true,characterData:true});
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!get('queries').hidden) menu(false);
    else if (picker.active() && expression()) picker.set(false);
    else close();
  }, {capture:true, signal});
  // Keep page shortcuts from firing while the user types in the panel.
  for (const name of ['keydown','keyup','keypress','paste','copy','cut','click','mousedown','pointerdown']) {
    ui.root.addEventListener(name, event => event.stopPropagation(), {signal});
  }
  function close() {
    controller.abort();
    observer.disconnect();
    clearTimeout(editTimer);
    clearTimeout(mutationTimer);
    host.remove();
    delete globalThis.__xpathcoreClose;
  }
  get('close').onclick = close;
  status();
  return close;
}

// An isolated-world singleton makes successive toolbar invocations reversible.
if (globalThis.__xpathcoreClose) globalThis.__xpathcoreClose();
else globalThis.__xpathcoreClose = start();
