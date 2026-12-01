import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { create } from 'zustand';

// ─────────── toasts ───────────
interface Toast { id: number; text: string; kind: 'info' | 'error' }
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 2800) {
  const id = ++toastId;
  useToasts.setState((s) => ({ list: [...s.list, { id, text, kind }] }));
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) })), ms);
}
export function Toasts() {
  const list = useToasts((s) => s.list);
  return (
    <div className="toast-wrap">
      {list.map((t) => <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>{t.text}</div>)}
    </div>
  );
}

// ─────────── modal ───────────
export function Modal({ title, onClose, children, footer, size, icon }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'wide' | 'xwide'; icon?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size ?? ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          {icon}
          <h3>{title}</h3>
          <button className="ibtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ─────────── popover ───────────
export function Popover({ anchor, onClose, children, placement = 'bottom', className, width }: {
  anchor: HTMLElement | DOMRect | { x: number; y: number } | null;
  onClose: () => void;
  children: ReactNode;
  placement?: 'bottom' | 'top' | 'right' | 'left';
  className?: string;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const r = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : 'width' in anchor ? anchor : { left: anchor.x, top: anchor.y, right: anchor.x, bottom: anchor.y, width: 0, height: 0 };
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = placement === 'right' ? r.right + 8 : placement === 'left' ? r.left - w - 8 : r.left + r.width / 2 - w / 2;
    let top = placement === 'top' ? r.top - h - 8 : placement === 'bottom' ? r.bottom + 8 : r.top;
    if (top + h > window.innerHeight - 8) top = Math.max(8, (placement === 'bottom' ? r.top - h - 8 : window.innerHeight - h - 8));
    if (top < 8) top = 8;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    setPos({ left, top });
  }, [anchor, placement]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t)) return;
      if (anchor instanceof HTMLElement && anchor.contains(t)) return;
      if ((t as HTMLElement).closest?.('.popover')) return;
      onClose();
    };
    // Escape closes only the popover, not also whatever is behind it (e.g. the selection).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
    };
    const id = setTimeout(() => window.addEventListener('mousedown', down), 0);
    window.addEventListener('keydown', key, true);
    return () => {
      clearTimeout(id);
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className={`popover ${className ?? ''}`} style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width }} onMouseDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

export interface MenuItem {
  label?: ReactNode;
  icon?: ReactNode;
  hint?: string;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  sep?: boolean;
}
export function Menu({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return (
    <div className="menu">
      {items.map((it, i) =>
        it.sep ? <div key={i} className="menu-sep" /> : (
          <button key={i} className={`menu-item ${it.danger ? 'danger' : ''}`} disabled={it.disabled} onClick={() => { onClose(); it.onClick?.(); }}>
            {it.icon}
            <span>{it.label}</span>
            {it.hint && <span className="hint">{it.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}

/** Button that opens a popover menu. */
export function MenuButton({ children, items, className = 'btn', title, placement }: { children: ReactNode; items: MenuItem[] | (() => MenuItem[]); className?: string; title?: string; placement?: 'bottom' | 'top' | 'right' | 'left' }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button className={className} title={title} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>{children}</button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} placement={placement} className="menu-pop">
          <Menu items={typeof items === 'function' ? items() : items} onClose={() => setAnchor(null)} />
        </Popover>
      )}
    </>
  );
}

// ─────────── numeric input with scrub-able label ───────────
export function NumberField({ value, onChange, label, unit, step = 1, min, max, precision = 0, onStart, onEnd, title, width }: {
  value: number;
  onChange: (v: number) => void;
  label?: ReactNode;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  precision?: number;
  onStart?: () => void;
  onEnd?: () => void;
  title?: string;
  width?: number | string;
}) {
  const fmt = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10 ** precision) / 10 ** precision) : '');
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
  }, [value]);
  const clampV = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = () => {
    // Allow simple maths: "100+20", "50*2".
    let v = Number(text);
    if (!Number.isFinite(v) && /^[\d+\-*/().\s]+$/.test(text)) {
      try { v = Function(`"use strict";return (${text})`)(); } catch { v = NaN; }
    }
    if (Number.isFinite(v)) onChange(clampV(v));
    else setText(fmt(value));
  };
  const scrub = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = value;
    onStart?.();
    const move = (ev: PointerEvent) => {
      const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      onChange(clampV(Math.round((v0 + (ev.clientX - x0) * step * mult) * 10 ** precision) / 10 ** precision));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onEnd?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="num" title={title} style={{ width }}>
      {label !== undefined && <label onPointerDown={scrub}>{label}</label>}
      <input
        value={text}
        inputMode="decimal"
        onFocus={(e) => { focused.current = true; e.currentTarget.select(); }}
        onBlur={() => { focused.current = false; commit(); }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur(); }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            const v = clampV(Math.round((value + d) * 10 ** precision) / 10 ** precision);
            onChange(v);
            setText(fmt(v));
          }
          e.stopPropagation();
        }}
      />
      {unit && <span className="unit">{unit}</span>}
    </div>
  );
}

export function RangeField({ value, onChange, min, max, step = 1, unit, precision = 0, onStart, onEnd }: {
  value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string; precision?: number; onStart?: () => void; onEnd?: () => void;
}) {
  return (
    <div className="range">
      <input
        type="range" min={min} max={max} step={step} value={value}
        onPointerDown={onStart} onPointerUp={onEnd}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <NumberField value={value} onChange={onChange} step={step} min={min} max={max} unit={unit} precision={precision} />
    </div>
  );
}

export function Toggle({ on, onChange, title }: { on: boolean; onChange: (v: boolean) => void; title?: string }) {
  return <button className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} title={title} role="switch" aria-checked={on} />;
}

export function Seg<T extends string>({ value, options, onChange, block }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; block?: boolean }) {
  return (
    <div className={`seg ${block ? 'block' : ''}`}>
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? 'on' : ''} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <div className="field"><span>{label}</span><div className="row" style={{ minWidth: 0 }}>{children}</div></div>;
}

export function Avatar({ name, color, size = 28 }: { name: string; color: string; size?: number }) {
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return <div className="avatar" title={name} style={{ background: color, width: size, height: size, fontSize: size * 0.4 }}>{initials}</div>;
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <div className="spinner" style={{ width: size, height: size }} />;
}

export function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Calls fn with pointer deltas until the pointer is released. */
export function dragPointer(e: React.PointerEvent | PointerEvent, onMove: (dx: number, dy: number, ev: PointerEvent) => void, onUp?: (ev: PointerEvent) => void) {
  const x0 = e.clientX;
  const y0 = e.clientY;
  const move = (ev: PointerEvent) => onMove(ev.clientX - x0, ev.clientY - y0, ev);
  const up = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    onUp?.(ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}
