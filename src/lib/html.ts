// Rich-text helpers: sanitising contentEditable output and splitting text into animation units.
const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'BR', 'DIV', 'P', 'UL', 'OL', 'LI', 'A', 'SUB', 'SUP', 'MARK']);
const ALLOWED_STYLES = new Set([
  'color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'font-family',
  'font-size', 'letter-spacing', 'text-align',
]);

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent || '');
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as HTMLElement;
  if (!ALLOWED_TAGS.has(el.tagName)) {
    // Unwrap unknown tags but keep their text.
    const frag = doc.createDocumentFragment();
    el.childNodes.forEach((c) => {
      const cc = cleanNode(c, doc);
      if (cc) frag.appendChild(cc);
    });
    return frag;
  }
  const out = doc.createElement(el.tagName.toLowerCase());
  const style = el.getAttribute('style');
  if (style) {
    const kept = style
      .split(';')
      .map((s) => s.trim())
      .filter((s) => {
        const [k, v] = s.split(':').map((x) => x?.trim().toLowerCase());
        return k && v && ALLOWED_STYLES.has(k) && !v.includes('url(') && !v.includes('expression');
      })
      .join('; ');
    if (kept) out.setAttribute('style', kept);
  }
  if (el.tagName === 'FONT') {
    const color = el.getAttribute('color');
    const face = el.getAttribute('face');
    if (color && /^#?[\w]+$/.test(color)) out.setAttribute('color', color);
    if (face) out.setAttribute('face', face.replace(/["<>]/g, ''));
  }
  if (el.tagName === 'A') {
    const href = el.getAttribute('href') || '';
    if (/^(https?:|mailto:|#)/i.test(href)) {
      out.setAttribute('href', href);
      out.setAttribute('target', '_blank');
      out.setAttribute('rel', 'noopener noreferrer');
    }
  }
  el.childNodes.forEach((c) => {
    const cc = cleanNode(c, doc);
    if (cc) out.appendChild(cc);
  });
  return out;
}

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild!;
  const out = doc.createElement('div');
  root.childNodes.forEach((c) => {
    const cc = cleanNode(c, doc);
    if (cc) out.appendChild(cc);
  });
  return out.innerHTML;
}

const splitCache = new Map<string, { html: string; count: number }>();

/**
 * Wraps every letter / word / line of rich text in `<span data-u="i">` so each unit can be animated.
 * Formatting tags are preserved.
 */
export function splitHtml(html: string, mode: 'letter' | 'word' | 'line'): { html: string; count: number } {
  const key = mode + '|' + html;
  const hit = splitCache.get(key);
  if (hit) return hit;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  let i = 0;
  if (mode === 'line') {
    const blocks = [...root.childNodes];
    const hasBlocks = blocks.some((b) => b.nodeType === 1 && /^(DIV|P|LI|UL|OL)$/.test((b as HTMLElement).tagName));
    const wrapInline = (container: HTMLElement) => {
      const span = doc.createElement('span');
      span.setAttribute('data-u', String(i++));
      span.style.display = 'inline-block';
      while (container.firstChild) span.appendChild(container.firstChild);
      container.appendChild(span);
    };
    if (hasBlocks) {
      const visit = (n: HTMLElement) => {
        if (/^(UL|OL)$/.test(n.tagName)) [...n.children].forEach((c) => visit(c as HTMLElement));
        else if ((n.textContent || '').trim()) wrapInline(n);
      };
      blocks.forEach((b) => (b.nodeType === 1 ? visit(b as HTMLElement) : null));
    } else wrapInline(root);
  } else {
    const walk = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) {
        const text = n.textContent || '';
        const frag = doc.createDocumentFragment();
        const parts = text.split(/(\s+)/);
        for (const part of parts) {
          if (!part) continue;
          if (/^\s+$/.test(part)) frag.appendChild(doc.createTextNode(part));
          else if (mode === 'letter') {
            // Keep letters of a word together so lines never break mid-word.
            const word = doc.createElement('span');
            word.style.whiteSpace = 'nowrap';
            word.style.display = 'inline-block';
            for (const ch of part) {
              const span = doc.createElement('span');
              span.setAttribute('data-u', String(i++));
              span.style.display = 'inline-block';
              span.style.whiteSpace = 'pre';
              span.textContent = ch;
              word.appendChild(span);
            }
            frag.appendChild(word);
          } else {
            const span = doc.createElement('span');
            span.setAttribute('data-u', String(i++));
            span.style.display = 'inline-block';
            span.style.whiteSpace = 'pre';
            span.textContent = part;
            frag.appendChild(span);
          }
        }
        n.parentNode!.replaceChild(frag, n);
      } else [...n.childNodes].forEach(walk);
    };
    [...root.childNodes].forEach(walk);
  }
  const res = { html: root.innerHTML, count: i };
  if (splitCache.size > 300) splitCache.clear();
  splitCache.set(key, res);
  return res;
}

// ─────────── render-time sanitising (protects viewers from malicious documents) ───────────
const safeCache = new Map<string, string>();
/** Sanitised rich text, cached by input. */
export function safeHtml(html: string): string {
  let out = safeCache.get(html);
  if (out === undefined) {
    out = sanitizeHtml(html);
    if (safeCache.size > 2000) safeCache.clear();
    safeCache.set(html, out);
  }
  return out;
}

const svgCache = new Map<string, string>();
/** Removes scripts, event handlers and external references from inline SVG markup. */
export function safeSvg(body: string): string {
  let out = svgCache.get(body);
  if (out !== undefined) return out;
  if (!/<script|<foreignObject|\son\w+\s*=|javascript:|<iframe|<embed|<object/i.test(body)) out = body;
  else {
    const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`, 'image/svg+xml');
    const root = doc.documentElement;
    root.querySelectorAll('script, foreignObject, iframe, embed, object').forEach((n) => n.remove());
    root.querySelectorAll('*').forEach((n) => {
      for (const a of [...n.attributes]) {
        if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) n.removeAttribute(a.name);
      }
    });
    out = root.innerHTML;
  }
  if (svgCache.size > 2000) svgCache.clear();
  svgCache.set(body, out);
  return out;
}
