import { codeSpec } from './spec.js';

export function createActions({get, root}, signal) {
  let timer;
  const toast = (message) => {
    if (signal.aborted) return;
    const el = get('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => el.hidden = true, 2300);
  };
  signal.addEventListener('abort', () => clearTimeout(timer));
  async function copy(value, feedback) {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
      } else {
        // HTTP pages may not expose the asynchronous Clipboard API.
        const previous = root.activeElement;
        const field = document.createElement('textarea');
        field.value = value;
        field.style.cssText = 'position:fixed;left:-9999px;top:0';
        root.append(field);
        try {
          field.select();
          if (!document.execCommand('copy')) throw new Error('copy');
        } finally {
          field.remove();
          previous?.focus({preventScroll:true});
        }
      }
      toast(feedback);
    } catch {
      toast('复制失败，请检查剪贴板权限或使用导出');
    }
  }
  function download(value, filename, mime='text/plain') {
    const url = URL.createObjectURL(new Blob([value], {type:mime+';charset=utf-8'}));
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    root.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const settings = async () => {
    try {
      const result = await chrome.runtime.sendMessage({ type:'settings:open' });
      if (!result?.ok) throw new Error();
    } catch {
      toast('请从浏览器扩展管理页打开 XpathCore 选项');
    }
  };
  get('settings').onclick = get('configure').onclick = settings;
  return {toast, copy, download};
}

export function enableGenerator({get}, actions, signal, context) {
  let origin = '';
  const canShare = ['http:', 'https:'].includes(location.protocol);
  get('share').hidden = !canShare;
  const payload = () => {
    const data = {
      request: get('request').value.trim(),
      language: get('language').value,
      ...context()
    };
    if (canShare && get('include-url').checked) data.url = location.origin + location.pathname;
    return data;
  };
  const update = () => {
    if (get('code').hidden) return;
    get('payload').textContent = JSON.stringify(codeSpec(payload()), null, 2);
    get('privacy').textContent = '发送需求、采集方式、XPath、字段和前后缀' +
      (get('include-url').checked ? '，以及上方勾选的网址' : '') + '。请先检查是否包含敏感信息。';
  };
  const error = message => {
    get('model-error').textContent = message;
    get('model-error').hidden = !message;
  };
  async function status() {
    if (get('code').hidden || signal.aborted) return;
    try {
      const info = await chrome.runtime.sendMessage({type:'model:status'});
      if (!info?.ok) throw new Error();
      origin = info.configured ? info.origin : '';
      get('model').textContent = info.configured ? info.model + ' · ' + info.origin : '未配置或未授权';
      get('model').title = get('model').textContent;
    } catch {
      origin = '';
      get('model').textContent = '读取失败，请刷新网页';
    }
  }
  window.addEventListener('focus', status, {signal});
  get('code').oninput = update;
  get('disclosure').ontoggle = update;
  let extension;
  get('generate').onclick = async event => {
    if (!event.isTrusted) return;
    const data = payload();
    if (!origin) return error('请先点击「配置 API」保存模型服务并授权访问。');
    if (!data.xpath || !data.fields.length) return error('请先选择有效的 XPath 和提取字段。');
    if (!data.request) return error('请填写采集需求。');
    error('');
    update();
    get('answer').hidden = true;
    get('generate').disabled = true;
    get('generate').querySelector('span').textContent = '正在生成…';
    try {
      const result = await chrome.runtime.sendMessage({type:'model:generate', payload:data, origin});
      if (!result?.ok) return error(result?.error || '未收到模型回复，请重试。');
      if (signal.aborted) return;
      extension = data.language.startsWith('Python') ? 'py' : 'js';
      get('source').textContent = result.code;
      get('answer').hidden = false;
      get('body').scrollTop = get('body').scrollHeight;
    } catch {
      error('扩展连接已中断，请刷新网页后重试。');
    } finally {
      get('generate').disabled = false;
      get('generate').querySelector('span').textContent = '生成采集代码';
    }
  };
  get('copy-code').onclick = () => actions.copy(get('source').textContent, '已复制代码');
  get('save-code').onclick = () => actions.download(get('source').textContent, 'collect.'+extension);
  return {update, status};
}
