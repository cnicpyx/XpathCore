import { icon, logo } from './icons.js';
import css from './panel.css';

const tool = (id, glyph, label) =>
  `<button class="tool" id="${id}" title="${label}" aria-label="${label}">${icon(glyph,17)}</button>`;

// Only static markup and our own SVGs go into the template. DOM content,
// user inputs and model output always use textContent/value.
const markup = `
  <div id="marks" aria-hidden="true"></div>
  <div id="hover" hidden><span></span></div>
  <section id="panel" aria-label="XpathCore" lang="zh-CN" dir="ltr">
    <header id="bar">
      <div class="brand">${logo}XpathCore</div>
      <button id="pick" class="small">${icon('pick')}<span>点选元素</span></button>
      <button id="append" class="small" title="追加点选，合并不同位置的元素" hidden>${icon('unfold',14)}追加</button>
      <div class="spacer"></div>
      ${tool('settings','settings','模型设置')}
      ${tool('fold','fold','收起浮窗')}
      ${tool('close','close','关闭 XpathCore (Esc)')}
    </header>
    <div id="body">
      <div id="query">
        <div class="line path-head">
          <label for="path">XPath</label>
          <button id="mode" class="link" title="切换相对路径与完整路径" hidden>相对路径</button>
          <div class="spacer"></div>
          <button id="parent" class="link" title="选取当前高亮项的父元素">${icon('parent',14)}上一级</button>
          <button id="history" class="link" aria-expanded="false">${icon('history',14)}常用与最近</button>
        </div>
        <div class="editor">
          <textarea id="path" rows="2" aria-label="XPath 表达式" placeholder="点选页面元素，或输入 XPath" spellcheck="false" autocapitalize="off"></textarea>
          ${tool('copy-path','copy','复制当前 XPath')}
        </div>
        <div id="queries" hidden></div>
        <div class="line matches">
          <label class="similar"><input type="checkbox" id="similar"><span>显示相似元素</span><em id="suggestion"></em></label>
          <div class="spacer"></div>
          <span id="count" aria-live="polite"></span>
          ${tool('prev','prev','上一个匹配项')}${tool('next','next','下一个匹配项')}
        </div>
        <div id="error" role="alert" hidden></div>
      </div>
      <nav>
        <button id="data-tab" aria-pressed="true">${icon('table')}提取数据</button>
        <button id="code-tab" aria-pressed="false">${icon('code',18)}生成代码</button>
      </nav>
      <section id="data">
        <div id="welcome">
          <div class="illustration">${icon('pick',25)}</div>
          <strong>点击网页上的目标元素</strong>
          <p>试试标题、图片或链接，点选后在这里预览数据</p>
          <div class="shortcuts"><button data-query="//a[@href]">所有链接</button><button data-query="//img[@src]">所有图片</button><button data-query="//table//tr">表格行</button></div>
        </div>
        <div id="results" hidden>
          <div class="line">
            <strong>提取字段</strong>
            <button class="link" id="auto" title="恢复自动识别的字段">自动选择</button>
            <div class="spacer"></div>
            <button class="link" id="affix" aria-expanded="false">${icon('tune',15)}前缀与后缀</button>
          </div>
          <div id="fields"></div>
          <div id="affixes" hidden>
            <label>前缀<input id="prefix" type="text" placeholder="添加到每个值之前" maxlength="2000"></label>
            <label>后缀<input id="suffix" type="text" placeholder="添加到每个值之后" maxlength="2000"></label>
          </div>
          <div class="line preview-head">
            <strong>数据预览</strong><div class="spacer"></div><span id="summary"></span>
            <div id="pages" hidden>${tool('back-page','prev','上一页预览')}${tool('forward-page','next','下一页预览')}</div>
          </div>
          <div id="preview" tabindex="0" aria-label="提取数据预览"></div>
          <footer>
            <select id="format" aria-label="导出格式">
              <option value="text">纯文本</option>
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
            <div class="spacer"></div>
            <button id="copy" class="btn">${icon('copy')}<span>复制</span></button>
            <button id="export" class="btn primary">${icon('download')}导出</button>
          </footer>
        </div>
      </section>
      <section id="code" hidden>
        <div class="line">
          <strong>模型服务</strong><span id="model"></span><div class="spacer"></div>
          <button class="link" id="configure">配置 API</button>
        </div>
        <label class="line language">采集方式
          <select id="language">
            <option>Python · Playwright</option>
            <option>Python · requests + lxml</option>
            <option>JavaScript · Playwright</option>
            <option>JavaScript · 浏览器控制台</option>
          </select>
        </label>
        <label for="request">采集需求</label>
        <textarea id="request" rows="3" maxlength="6000" placeholder="填写采集范围、翻页方式和输出格式"></textarea>
        <label id="share"><input type="checkbox" id="include-url">附上当前网址（去掉查询参数和片段）</label>
        <details id="disclosure"><summary>查看将发送的内容</summary><pre id="payload"></pre></details>
        <p id="privacy">只发送需求、采集方式、XPath、字段与前后缀。请先检查路径中的敏感信息。</p>
        <button id="generate" class="primary btn">${icon('spark')}<span>生成采集代码</span></button>
        <p id="model-error" role="alert" hidden></p>
        <div id="answer" hidden>
          <div class="line"><strong>生成结果</strong><div class="spacer"></div><button id="copy-code" class="link">${icon('copy',14)}复制</button><button id="save-code" class="link">${icon('download',14)}保存</button></div>
          <pre id="source" tabindex="0"></pre>
          <p>请在运行前检查代码。扩展不会执行生成结果。</p>
        </div>
      </section>
    </div>
    <div id="toast" role="status" hidden></div>
  </section>`;

export function createPanel() {
  const host = document.createElement('div');
  host.setAttribute('data-xpathcore-host','');
  host.setAttribute('translate','no');
  // The fixed host takes no layout space and doesn't block the page.
  for (const [name,value] of Object.entries({
    all:'initial', display:'block', position:'fixed', inset:'0', 'pointer-events':'none',
    'z-index':'2147483647', 'color-scheme':'light', 'text-align':'left', direction:'ltr',
  })) host.style.setProperty(name, value, 'important');
  const root = host.attachShadow({mode:'closed'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  root.innerHTML = markup;
  document.documentElement.append(host);
  return { host, root, get: id => root.getElementById(id) };
}

export function enableDragging({get}, signal) {
  const bar = get('bar');
  const panel = get('panel');
  let drag;
  const move = (x,y) => {
    panel.style.left = Math.max(6, Math.min(x, innerWidth - panel.offsetWidth - 6)) + 'px';
    panel.style.top = Math.max(6, Math.min(y, innerHeight - panel.offsetHeight - 6)) + 'px';
    panel.style.right = 'auto';
  };
  bar.onpointerdown = event => {
    if (event.button || event.target.closest('button')) return;
    drag = {x: event.clientX - panel.offsetLeft, y: event.clientY - panel.offsetTop};
    bar.setPointerCapture(event.pointerId);
  };
  bar.onpointermove = event => {
    if (drag) move(event.clientX-drag.x, event.clientY-drag.y);
  };
  bar.onlostpointercapture = () => { drag = null; };
  const fit = () => {
    if (panel.offsetTop + panel.offsetHeight > innerHeight - 5 ||
        panel.offsetLeft + panel.offsetWidth > innerWidth - 5 || panel.offsetLeft < 5) {
      move(panel.offsetLeft, panel.offsetTop);
    }
  };
  const resize = new ResizeObserver(fit);
  resize.observe(panel);
  window.addEventListener('resize', fit, {signal});
  signal.addEventListener('abort', () => resize.disconnect());
  get('fold').onclick = () => {
    const collapsed = get('body').hidden = !get('body').hidden;
    const label = collapsed ? '展开浮窗' : '收起浮窗';
    get('fold').title = label;
    get('fold').setAttribute('aria-label', label);
    get('fold').innerHTML = icon(collapsed ? 'unfold' : 'fold', 17);
  };
}
