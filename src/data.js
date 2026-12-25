import { discoverFields, extractRows, serializeRows } from './extract.js';
import { icon } from './icons.js';

const pageSize = 50;

export function createData({get}, actions, navigate, onChange) {
  let nodes = [], fields = [], keys = [], current = 0;
  let automatic = true, expanded = false;
  let previous;
  const affixes = () => ({prefix:get('prefix').value, suffix:get('suffix').value});
  const context = () => ({fields:keys, ...affixes()});
  const column = key => fields.find(field => field.key === key)?.label ?? key;

  function renderFields() {
    const group = get('fields');
    group.replaceChildren();
    const hidden = fields.filter((field,i) => i >= 4 && !keys.includes(field.key)).length;
    fields.forEach(({key,label}, i) => {
      if (!expanded && i >= 4 && !keys.includes(key)) return;
      const chip = document.createElement('label');
      chip.className = 'field';
      chip.title = key === 'xpath' ? '每条结果的唯一路径' : key;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = key;
      input.checked = keys.includes(key);
      const name = document.createElement('span');
      name.textContent = label;
      chip.append(input, name);
      group.append(chip);
    });
    if (hidden || expanded && fields.length > 4) {
      const more = document.createElement('button');
      more.innerHTML = expanded ? '收起' + icon('up',13) : '更多 ' + hidden + icon('down',13);
      more.onclick = () => {
        expanded = !expanded;
        renderFields();
      };
      group.append(more);
    }
    get('auto').title = automatic ? '已根据匹配结果自动选择' : '恢复自动识别的字段';
  }

  function renderPreview() {
    onChange();
    const ready = keys.length && nodes.length;
    get('pages').hidden = !ready || nodes.length <= pageSize;
    get('copy').disabled = get('export').disabled = !ready;
    get('copy').querySelector('span').textContent = ready ? '复制 ' + nodes.length + ' 行' : '复制';
    const preview = get('preview');
    if (!ready) {
      previous = null;
      preview.replaceChildren();
      const p = document.createElement('p');
      p.textContent = nodes.length ? '请至少勾选一个字段' : '当前路径没有匹配项';
      preview.append(p);
      get('summary').textContent = '';
      return;
    }
    const start = Math.floor(current / pageSize) * pageSize;
    const end = Math.min(start + pageSize, nodes.length);
    get('back-page').disabled = start === 0;
    get('forward-page').disabled = end === nodes.length;
    get('summary').textContent = (nodes.length > pageSize ? (start+1)+'–'+end+' / ' : '') +
      nodes.length + ' 行 · ' + keys.length + ' 列';
    const rows = extractRows(nodes.slice(start,end), keys, affixes());
    // A page can update its clock or an unrelated animation many times
    // per second. Keep the preview DOM (and the user's scroll) if unchanged.
    if (previous && previous.keys === keys && previous.current === current &&
        previous.rows.length === rows.length &&
        rows.every((row,i) => row.every((value,j) => value === previous.rows[i][j]))) return;
    previous = {keys, current, rows};
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const label of ['#', ...keys.map(column)]) {
      const th = document.createElement('th');
      th.textContent = label;
      head.append(th);
    }
    const body = table.createTBody();
    rows.forEach((row,i) => {
      const index = start+i;
      const tr = body.insertRow();
      tr.dataset.index = index;
      tr.classList.toggle('active', index === current);
      tr.insertCell().textContent = index + 1;
      for (const [columnIndex,value] of row.entries()) {
        const td = tr.insertCell();
        td.title = value.slice(0, 3000);
        if (['href','src'].includes(keys[columnIndex]) && value) {
          const url = document.createElement('bdi');
          url.dir = 'ltr';
          url.textContent = value.length > 3000 ? '…' + value.slice(-3000) : value;
          td.className = 'address';
          td.append(url);
        } else td.textContent = value.slice(0, 3000) || '—';
        if (!value) td.style.color = '#b3b6c4';
      }
    });
    preview.replaceChildren(table);
  }

  function select(index) {
    current = index;
    const preview = get('preview');
    const selector = 'tr[data-index="' + index + '"]';
    if (!preview.querySelector(selector)) renderPreview();
    const row = preview.querySelector(selector);
    if (!row) return;
    preview.querySelector('.active')?.classList.remove('active');
    row.classList.add('active');
    if (previous) previous.current = current;
    const dy = row.getBoundingClientRect().top - preview.getBoundingClientRect().top;
    if (dy + row.offsetHeight > preview.clientHeight || dy < 32) {
      preview.scrollTop += dy - preview.clientHeight/2;
    }
  }

  function refresh(results, index, reset) {
    nodes = results;
    current = index;
    if (reset) { automatic = true; expanded = false; }
    const nextFields = discoverFields(nodes);
    // Preserve a chosen column when a dynamic list briefly has no such attribute.
    if (!automatic) {
      for (const field of fields) {
        if (keys.includes(field.key) && !nextFields.some(f => f.key === field.key)) nextFields.push(field);
      }
    }
    const nextKeys = automatic
      ? nextFields.filter(f => f.selected).map(f => f.key)
      : nextFields.filter(f => keys.includes(f.key)).map(f => f.key);
    if (reset || JSON.stringify(nextFields) !== JSON.stringify(fields) || JSON.stringify(keys) !== JSON.stringify(nextKeys)) {
      fields = nextFields;
      keys = nextKeys;
      renderFields();
    }
    renderPreview();
  }

  get('preview').onclick = e => {
    const row = e.target.closest('tr[data-index]');
    if (row) navigate(Number(row.dataset.index));
  };
  get('back-page').onclick = () => navigate((Math.floor(current / pageSize) - 1) * pageSize);
  get('forward-page').onclick = () => navigate((Math.floor(current / pageSize) + 1) * pageSize);
  get('fields').onchange = event => {
    automatic = false;
    const checked = new Set([...get('fields').querySelectorAll('input:checked')].map(input => input.value));
    keys = fields.filter(f => checked.has(f.key)).map(f => f.key);
    const key = event.target.value;
    renderFields();
    [...get('fields').querySelectorAll('input')].find(el => el.value === key)?.focus({preventScroll:true});
    renderPreview();
  };
  get('auto').onclick = () => refresh(nodes, current, true);
  get('affix').onclick = () => {
    const show = get('affixes').hidden;
    get('affixes').hidden = !show;
    get('affix').setAttribute('aria-expanded', String(show));
    if (show) get('prefix').focus();
  };
  get('prefix').oninput = get('suffix').oninput = () => {
    get('affix').classList.toggle('configured', !!(affixes().prefix || affixes().suffix));
    renderPreview();
  };
  function output(download) {
    if (!nodes.length || !keys.length) return;
    try {
      const format = get('format').value;
      const text = serializeRows(extractRows(nodes,keys,affixes()), keys, format);
      if (!download) return actions.copy(text, '已复制 ' + nodes.length + ' 行数据');
      const mime = {csv:'text/csv', text:'text/plain', json:'application/json'};
      const ext = format === 'text' ? 'txt' : format;
      actions.download((format === 'csv' ? '\uFEFF' : '') + text,
        'xpath-' + (location.hostname || 'local') + '.' + ext, mime[format]);
    } catch {
      actions.toast('提取失败，请刷新路径或缩小匹配范围后重试');
    }
  }
  get('copy').onclick = () => output(false);
  get('export').onclick = () => output(true);
  return {refresh, context, select};
}
