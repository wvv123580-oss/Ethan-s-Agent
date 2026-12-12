export interface PickedPreviewElement {
  filePath: string
  tag: string
  selector: string
  textSnippet: string
  styles: string
  outerHtml: string
}

export function formatPickedElementPrompt(el: PickedPreviewElement): string {
  const lines = [
    `[可视化点选元素 · 请精准修改以下页面元素]`,
    `- 文件路径: ${el.filePath}`,
    `- CSS 选择器: \`${el.selector}\``,
    `- 标签: \`<${el.tag}>\`${el.textSnippet ? ` · 文本: "${el.textSnippet}"` : ''}`,
    el.styles ? `- 当前样式: ${el.styles}` : '',
    el.outerHtml ? `- HTML 片段: \`${el.outerHtml}\`` : '',
    '',
    '我的修改要求：'
  ].filter((line, idx, arr) => line !== '' || idx === arr.length - 2)
  return lines.join('\n')
}

export function injectElementPickerScript(html: string, filePath: string): string {
  const safePath = JSON.stringify(filePath)
  const script = `<script data-ea-picker="1">
(function(){
  if (window.__eaPickerInstalled) return;
  window.__eaPickerInstalled = true;
  const FILE_PATH = ${safePath};
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #C96442;background:rgba(201,100,66,0.10);border-radius:4px;transition:all 60ms ease;display:none;';
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#1F1E1C;color:#FAF9F5;font:600 11px/1.3 ui-monospace,monospace;padding:3px 7px;border-radius:4px;display:none;white-space:nowrap;';
  document.documentElement.appendChild(overlay);
  document.documentElement.appendChild(badge);
  document.documentElement.style.cursor = 'crosshair';

  function buildSelector(el) {
    if (el.id) return '#' + el.id;
    const parts = [];
    let cur = el;
    for (let i = 0; cur && cur.nodeType === 1 && i < 4; i++) {
      let part = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length) {
        part += '.' + Array.from(cur.classList).slice(0, 2).join('.');
      }
      parts.unshift(part);
      cur = cur.parentElement;
      if (cur && cur.tagName === 'BODY') break;
    }
    return parts.join(' > ');
  }

  document.addEventListener('mousemove', function(e) {
    const el = e.target;
    if (!el || el === overlay || el === badge || el === document.documentElement || el === document.body) return;
    const r = el.getBoundingClientRect();
    overlay.style.display = 'block';
    overlay.style.left = r.left + 'px';
    overlay.style.top = r.top + 'px';
    overlay.style.width = r.width + 'px';
    overlay.style.height = r.height + 'px';
    badge.style.display = 'block';
    badge.textContent = el.tagName.toLowerCase() + (el.classList && el.classList[0] ? '.' + el.classList[0] : '') + ' · ' + Math.round(r.width) + '×' + Math.round(r.height);
    badge.style.left = Math.max(4, r.left) + 'px';
    badge.style.top = Math.max(4, r.top - 24) + 'px';
  }, true);

  document.addEventListener('click', function(e) {
    const el = e.target;
    if (!el || el === overlay || el === badge) return;
    e.preventDefault();
    e.stopPropagation();
    const cs = window.getComputedStyle(el);
    const styles = ['font-size:' + cs.fontSize, 'color:' + cs.color, 'background:' + cs.backgroundColor, 'border-radius:' + cs.borderRadius, 'padding:' + cs.padding].join('; ');
    const payload = {
      filePath: FILE_PATH,
      tag: el.tagName.toLowerCase(),
      selector: buildSelector(el),
      textSnippet: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
      styles: styles,
      outerHtml: (el.outerHTML || '').replace(/\\s+/g, ' ').trim().slice(0, 220)
    };
    window.parent.postMessage({ type: 'ea:element-picked', payload: payload }, '*');
  }, true);
})();
</script>`
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${script}</body>`)
  }
  return `${html}${script}`
}
