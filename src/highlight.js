import { ownerElement } from './xpath.js';

// Paint in a separate layer. The target page keeps its own classes and styles.
export function createHighlights({get}, signal) {
  const layer = get('marks');
  const hover = get('hover');
  const label = hover.firstElementChild;
  const visible = new Set();
  let focus, target, frame;
  const locate = (mark, box) => {
    mark.style.left = box.left + 'px';
    mark.style.top = box.top + 'px';
    mark.style.width = box.width + 'px';
    mark.style.height = box.height + 'px';
  };
  function paint() {
    frame = 0;
    const boxes = [];
    for (const el of visible) {
      for (const rect of el.getClientRects()) {
        if (rect.width && rect.height && rect.bottom >= 0 && rect.top <= innerHeight &&
            rect.right >= 0 && rect.left <= innerWidth) boxes.push([rect, el === focus]);
      }
    }
    const underMouse = target?.getBoundingClientRect();
    boxes.forEach(([rect, active], i) => {
      const mark = layer.children[i] || layer.appendChild(document.createElement('div'));
      mark.classList.toggle('current', active);
      locate(mark, rect);
    });
    while (layer.childElementCount > boxes.length) layer.lastChild.remove();
    hover.hidden = !underMouse;
    if (underMouse) {
      locate(hover, underMouse);
      label.style.top = underMouse.top < 30 ? '3px' : '-28px';
      label.style.left = Math.max(4 - underMouse.left, Math.min(-2, innerWidth - underMouse.left - label.offsetWidth - 5)) + 'px';
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  const resize = new ResizeObserver(schedule);
  const observer = new IntersectionObserver(entries => {
    for (const {target: element, isIntersecting} of entries) {
      if (isIntersecting) {
        visible.add(element);
        resize.observe(element);
      } else {
        visible.delete(element);
        resize.unobserve(element);
      }
    }
    schedule();
  });
  window.addEventListener('scroll', schedule, {passive:true, capture:true, signal});
  window.addEventListener('resize', schedule, {signal});
  signal.addEventListener('abort', () => {
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(frame);
  });
  let elements = new Set();
  return {
    change(nodes, current) {
      focus = ownerElement(current);
      const next = new Set(nodes.map(ownerElement).filter(Boolean));
      for (const el of elements) {
        if (!next.has(el)) {
          observer.unobserve(el);
          resize.unobserve(el);
          visible.delete(el);
        }
      }
      for (const el of next) if (!elements.has(el)) observer.observe(el);
      elements = next;
      schedule();
    },
    focus(node) {
      focus = ownerElement(node);
      focus?.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
      schedule();
    },
    hover(element) {
      target = element;
      if (target) {
        const id = target.id ? '#' + target.id : '';
        const classes = [...target.classList].slice(0, 2).map(c => '.' + c).join('');
        label.textContent = target.localName + id + classes;
      }
      schedule();
    }
  };
}

export function createPicker(ui, highlights, signal, inspect) {
  const {host, get} = ui;
  let active = false, adding = false;
  const onPage = event => active && event.target instanceof Element && !event.composedPath().includes(host);
  const listen = (type, handler) => window.addEventListener(type, handler, {capture:true, signal});
  function set(next, append = false) {
    active = next;
    adding = next && append;
    get('pick').setAttribute('aria-pressed', String(active && !adding));
    get('append').setAttribute('aria-pressed', String(adding));
    const idle = get('append').hidden ? '点选元素' : '重选';
    get('pick').querySelector('span').textContent = active && !adding ? '点选中' : idle;
    get('pick').title = active && !adding ? '点击目标元素，或按 Esc 取消' : '重新点选页面元素';
    get('welcome').querySelector('strong').textContent = active ? '点击网页上的目标元素' : '点击「点选元素」或输入 XPath';
    if (!active) highlights.hover(null);
  }
  listen('pointermove', event => {
    if (active) highlights.hover(onPage(event) ? event.target : null);
  });
  listen('pointerout', event => {
    if (active && !event.relatedTarget) highlights.hover(null);
  });
  for (const type of ['pointerdown','pointerup','mousedown','mouseup','click']) {
    listen(type, event => {
      if (!onPage(event) || event.button !== 0 || !event.isTrusted) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === 'click') {
        const append = adding;
        set(false);
        if (get('body').hidden) get('fold').click();
        inspect(event.target, append);
      }
    });
  }
  get('pick').onclick = () => set(!active || adding);
  get('append').onclick = () => set(!adding, true);
  set(true);
  return {set, active: () => active};
}
