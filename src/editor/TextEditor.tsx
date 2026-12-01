import { useEffect, useRef } from 'react';
import type { ShapeElement, TextElement } from '../lib/types';
import { textCss } from '../render/content';
import { useEditor } from '../store/editor';
import { sanitizeHtml } from '../lib/html';
import { shapeGeometry } from '../lib/shapes';

/** In-place rich text editor that replaces a text (or shape text) element while editing. */
export function TextEditor({ el }: { el: TextElement | ShapeElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const isShape = el.type === 'shape';
  const style = isShape ? el.text!.style : el.style;
  const html = isShape ? el.text?.html ?? '' : el.html;

  useEffect(() => {
    const n = ref.current!;
    n.innerHTML = sanitizeHtml(html || '');
    n.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(n);
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.execCommand('styleWithCSS', false, 'true');
    return () => {
      const st = useEditor.getState();
      const clean = sanitizeHtml(n.innerHTML);
      st.updateEl(el.id, (e) => {
        if (e.type === 'text') e.html = clean;
        if (e.type === 'shape' && e.text) e.text.html = clean;
      }, 'text-' + el.id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el.id]);

  const onInput = () => {
    const n = ref.current!;
    const st = useEditor.getState();
    st.updateEl(el.id, (e) => {
      if (e.type === 'text') {
        e.html = n.innerHTML;
        if (e.autoHeight !== false && !e.style.curve) {
          const pad = e.style.background ? e.style.background.padding * 2 : 0;
          const h = Math.ceil(n.scrollHeight + pad);
          if (Math.abs(h - e.height) > 0.5) e.height = h;
        }
      }
      if (e.type === 'shape' && e.text) e.text.html = n.innerHTML;
    }, 'text-' + el.id);
  };

  const s = style;
  const bg = !isShape ? (el as TextElement).style.background : null;
  const box = isShape ? shapeGeometry(el.shape, el.width, el.height, el.params).textBox ?? [0.08, 0.08, 0.84, 0.84] : null;
  const css = textCss(s);
  // Gradient text is hard to edit visually: show the base colour while editing.
  if (css.WebkitTextFillColor === 'transparent') {
    delete css.WebkitTextFillColor;
    css.color = s.color;
    css.background = undefined;
  }
  return (
    <div
      className="text-editing"
      style={{
        position: 'absolute',
        left: box ? `${box[0] * 100}%` : 0,
        top: box ? `${box[1] * 100}%` : 0,
        width: box ? `${box[2] * 100}%` : '100%',
        height: box ? `${box[3] * 100}%` : '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: s.vAlign === 'middle' || (isShape && !s.vAlign) ? 'center' : s.vAlign === 'bottom' ? 'flex-end' : 'flex-start',
        background: bg?.color,
        padding: bg?.padding,
        borderRadius: bg?.radius,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        ref={ref}
        className={`txt${s.list && s.list !== 'none' ? ` list-${s.list}` : ''}`}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        onInput={onInput}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            useEditor.getState().set({ editingTextId: null });
            return;
          }
          const mod = e.metaKey || e.ctrlKey;
          if (mod && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
            e.preventDefault();
            document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]!);
            onInput();
          }
          e.stopPropagation();
        }}
        onPaste={(e) => {
          // Paste as plain text to keep formatting consistent.
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          document.execCommand('insertText', false, text);
        }}
        style={{ ...css, outline: 'none', minHeight: '1em', width: '100%' }}
      />
    </div>
  );
}

/** Applies an inline formatting command to the current text selection while editing. */
export function execOnSelection(cmd: string, value?: string) {
  document.execCommand('styleWithCSS', false, 'true');
  document.execCommand(cmd, false, value);
  const active = document.activeElement as HTMLElement | null;
  active?.dispatchEvent(new Event('input', { bubbles: true }));
}
