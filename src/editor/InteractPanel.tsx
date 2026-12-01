import { Plus, Trash2, MousePointerClick } from 'lucide-react';
import { useEditor } from '../store/editor';
import type { DesignElement, HoverEffect, Interaction, InteractionAction } from '../lib/types';
import { findElement, walkElements } from '../lib/animation/engine';
import { elementLabel } from '../lib/defaults';
import { effectLabel } from '../lib/animation/presets';
import { Field, Seg } from '../ui/ui';
import { Sect } from './DesignPanel';
import { uid } from '../lib/util';

const ACTIONS: { v: InteractionAction; label: string; target?: 'page' | 'element' | 'anim' | 'url' | 'media' }[] = [
  { v: 'nextPage', label: 'Next page' },
  { v: 'prevPage', label: 'Previous page' },
  { v: 'firstPage', label: 'First page' },
  { v: 'goToPage', label: 'Go to page…', target: 'page' },
  { v: 'openUrl', label: 'Open website…', target: 'url' },
  { v: 'playAnimation', label: 'Play animation…', target: 'anim' },
  { v: 'show', label: 'Show element…', target: 'element' },
  { v: 'hide', label: 'Hide element…', target: 'element' },
  { v: 'toggle', label: 'Toggle element…', target: 'element' },
  { v: 'playMedia', label: 'Play video…', target: 'media' },
  { v: 'pauseMedia', label: 'Pause video…', target: 'media' },
  { v: 'restartPage', label: 'Replay page animations' },
];

const HOVERS: { v: HoverEffect; label: string }[] = [
  { v: 'none', label: 'None' }, { v: 'grow', label: 'Grow' }, { v: 'shrink', label: 'Shrink' }, { v: 'lift', label: 'Lift' },
  { v: 'glow', label: 'Glow' }, { v: 'dim', label: 'Dim' }, { v: 'tilt', label: 'Tilt' }, { v: 'brighten', label: 'Brighten' }, { v: 'pulse', label: 'Pulse' },
];

export function InteractPanel() {
  const selection = useEditor((s) => s.selection);
  const design = useEditor((s) => s.design);
  const page = useEditor((s) => s.page());
  const st = useEditor.getState();
  const el = selection.length === 1 ? findElement(page.elements, selection[0]) : null;
  if (!el) {
    return (
      <div className="empty">
        <MousePointerClick size={36} />
        <div>Select one element to add links, hover effects and interactive actions.</div>
        <div className="small" style={{ marginTop: 8 }}>Interactions work in view links, embeds and presentation mode — build clickable prototypes, quizzes and menus.</div>
      </div>
    );
  }
  const upd = (r: (e: DesignElement) => void, merge?: string) => st.updateEl(el.id, r as never, merge);
  const allEls: DesignElement[] = [];
  walkElements(page.elements, (e) => allEls.push(e));
  const link = el.link;
  const updInt = (id: string, patch: Partial<Interaction>) => upd((e) => {
    const it = e.interactions?.find((i) => i.id === id);
    if (it) Object.assign(it, patch);
  });
  return (
    <div>
      <Sect title="Link">
        <Seg block value={link ? link.type : 'none'} onChange={(v) => upd((e) => { e.link = v === 'none' ? null : { type: v as 'url' | 'page', value: v === 'page' ? design.pages[0].id : 'https://' }; })} options={[
          { value: 'none', label: 'None' }, { value: 'url', label: 'Website' }, { value: 'page', label: 'Page' },
        ]} />
        {link?.type === 'url' && (
          <input className="input" style={{ marginTop: 8 }} value={link.value} placeholder="https://…" onChange={(e) => upd((x) => { if (x.link) x.link.value = e.target.value; }, 'link')} onKeyDown={(e) => e.stopPropagation()} />
        )}
        {link?.type === 'page' && (
          <select className="select" style={{ marginTop: 8 }} value={link.value} onChange={(e) => upd((x) => { if (x.link) x.link.value = e.target.value; })}>
            {design.pages.map((p, i) => <option key={p.id} value={p.id}>Page {i + 1}{p.name ? ` · ${p.name}` : ''}</option>)}
          </select>
        )}
      </Sect>
      <Sect title="Hover effect">
        <div className="grid3">
          {HOVERS.map((h) => (
            <button key={h.v} className={`btn sm ${(el.hover ?? 'none') === h.v ? 'active' : ''}`} onClick={() => upd((e) => { e.hover = h.v; })}>{h.label}</button>
          ))}
        </div>
      </Sect>
      <Sect title="Interactions" action={
        <button className="ibtn sm" title="Add interaction" onClick={() => upd((e) => { e.interactions = [...(e.interactions ?? []), { id: uid(), trigger: 'click', action: 'nextPage' }]; })}><Plus size={14} /></button>
      }>
        {!(el.interactions?.length) && <div className="small muted">Add actions like “on click → go to page 3” or “on hover → show tooltip”.</div>}
        {el.interactions?.map((it) => {
          const info = ACTIONS.find((a) => a.v === it.action)!;
          return (
            <div key={it.id} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 9, marginBottom: 8 }}>
              <Field label="When">
                <select className="select" value={it.trigger} onChange={(e) => updInt(it.id, { trigger: e.target.value as Interaction['trigger'] })}>
                  <option value="click">Clicked</option><option value="doubleClick">Double-clicked</option>
                  <option value="hover">Mouse enters</option><option value="hoverEnd">Mouse leaves</option>
                </select>
                <button className="ibtn sm" onClick={() => upd((e) => { e.interactions = e.interactions?.filter((x) => x.id !== it.id); })}><Trash2 size={13} /></button>
              </Field>
              <Field label="Do">
                <select className="select" value={it.action} onChange={(e) => updInt(it.id, { action: e.target.value as InteractionAction, target: undefined })}>
                  {ACTIONS.map((a) => <option key={a.v} value={a.v}>{a.label}</option>)}
                </select>
              </Field>
              {info.target === 'page' && (
                <Field label="Page">
                  <select className="select" value={it.target ?? ''} onChange={(e) => updInt(it.id, { target: e.target.value })}>
                    <option value="">Choose…</option>
                    {design.pages.map((p, i) => <option key={p.id} value={p.id}>Page {i + 1}{p.name ? ` · ${p.name}` : ''}</option>)}
                  </select>
                </Field>
              )}
              {info.target === 'url' && (
                <Field label="URL"><input className="input" value={it.target ?? ''} placeholder="https://…" onChange={(e) => updInt(it.id, { target: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></Field>
              )}
              {(info.target === 'element' || info.target === 'media') && (
                <Field label="Element">
                  <select className="select" value={it.target ?? ''} onChange={(e) => updInt(it.id, { target: e.target.value })}>
                    <option value="">Choose…</option>
                    {allEls.filter((x) => info.target !== 'media' || x.type === 'video').map((x) => <option key={x.id} value={x.id}>{elementLabel(x)}</option>)}
                  </select>
                </Field>
              )}
              {info.target === 'anim' && (
                <Field label="Animation">
                  <select className="select" value={it.target ?? ''} onChange={(e) => updInt(it.id, { target: e.target.value })}>
                    <option value="">Choose…</option>
                    {page.animations.map((a) => {
                      const t = findElement(page.elements, a.elementId);
                      return <option key={a.id} value={a.id}>{effectLabel(a)} · {t ? elementLabel(t) : ''}{a.start === 'onTrigger' ? ' (trigger)' : ''}</option>;
                    })}
                  </select>
                </Field>
              )}
              {info.target === 'anim' && it.target && page.animations.find((a) => a.id === it.target)?.start !== 'onTrigger' && (
                <div className="small muted">Tip: set that animation's start to “On interaction” so it only plays when triggered.</div>
              )}
            </div>
          );
        })}
        <div className="small muted">Tip: hide an element (eye icon in Layers) and “Show” it on click to build reveals, tooltips and quizzes.</div>
      </Sect>
    </div>
  );
}
