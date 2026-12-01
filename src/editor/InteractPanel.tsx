import { Plus, Trash2, MousePointerClick } from 'lucide-react';
import { useEditor } from '../store/editor';
import type { DesignElement, HoverEffect, Interaction, InteractionAction } from '../lib/types';
import { findElement, walkElements } from '../lib/animation/engine';
import { elementLabel } from '../lib/defaults';
import { effectLabel } from '../lib/animation/presets';
import { Field, Seg } from '../ui/ui';
import { Sect } from './DesignPanel';
import { uid } from '../lib/util';
import { TestButton } from './TestStage';

const ACTIONS: { v: InteractionAction; label: string; target?: 'page' | 'element' | 'anim' | 'url' | 'media'; hint?: string }[] = [
  { v: 'nextPage', label: 'Next page' },
  { v: 'prevPage', label: 'Previous page' },
  { v: 'firstPage', label: 'First page' },
  { v: 'lastPage', label: 'Last page' },
  { v: 'goToPage', label: 'Go to page…', target: 'page' },
  { v: 'continue', label: 'Continue (after a pause / next click step)', hint: 'Continues from a pause point; otherwise plays the next click animation or goes to the next page.' },
  { v: 'toggleAnimation', label: 'Toggle animation…', target: 'anim', hint: 'First click plays the animation, the next click plays it backwards. Looping animations start and stop.' },
  { v: 'playAnimation', label: 'Play animation…', target: 'anim', hint: 'Plays the animation (again) from the start, after its delay.' },
  { v: 'show', label: 'Show item…', target: 'element' },
  { v: 'hide', label: 'Hide item…', target: 'element' },
  { v: 'toggle', label: 'Show / hide item…', target: 'element' },
  { v: 'openUrl', label: 'Open website…', target: 'url' },
  { v: 'toggleMedia', label: 'Play / pause video…', target: 'media' },
  { v: 'playMedia', label: 'Play video…', target: 'media' },
  { v: 'pauseMedia', label: 'Pause video…', target: 'media' },
  { v: 'restartPage', label: 'Replay page animations' },
];

const QUICK: { v: InteractionAction; label: string }[] = [
  { v: 'goToPage', label: 'Go to page' }, { v: 'nextPage', label: 'Next page' }, { v: 'prevPage', label: 'Back' },
  { v: 'toggleAnimation', label: 'Toggle animation' }, { v: 'playAnimation', label: 'Play animation' }, { v: 'toggle', label: 'Show / hide item' },
  { v: 'continue', label: 'Continue' }, { v: 'openUrl', label: 'Open website' }, { v: 'toggleMedia', label: 'Play / pause video' },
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
  const addAction = (action: InteractionAction) => upd((e) => {
    e.interactions = [...(e.interactions ?? []), { id: uid(), trigger: 'click', action }];
    if (!e.hover || e.hover === 'none') e.hover = 'grow';
  });
  // Items that have animations, for the "toggle / play animation" pickers.
  const animated = allEls.filter((x) => page.animations.some((a) => a.elementId === x.id));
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
      <Sect title="Button actions" action={
        <button className="ibtn sm" title="Add action" onClick={() => addAction('nextPage')}><Plus size={14} /></button>
      }>
        {!(el.interactions?.length) && (
          <>
            <div className="small muted" style={{ marginBottom: 8 }}>Turn this into a button. When it's clicked:</div>
            <div className="action-chips" style={{ marginBottom: 10 }}>
              {QUICK.map((q) => <button key={q.v} className="chip" onClick={() => addAction(q.v)}>{q.label}</button>)}
            </div>
          </>
        )}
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
              {info.target === 'anim' && <AnimTarget it={it} animated={animated} onChange={(target) => updInt(it.id, { target })} />}
              {info.hint && <div className="small muted" style={{ marginTop: 4 }}>{info.hint}</div>}
            </div>
          );
        })}
        <div className="row" style={{ margin: '4px 0 8px' }}><TestButton label /><span className="small muted">or press <b>I</b>. Esc goes back to editing.</span></div>
        <div className="small muted">Buttons also work when you Present, and in view links and embeds. Tip: hide an item and “Show” it on click to build reveals, tooltips and quizzes.</div>
      </Sect>
    </div>
  );
}

/** Picks an item, then one of its animations (or all of them). Stored as an animation id or "el:<item id>". */
function AnimTarget({ it, animated, onChange }: { it: Interaction; animated: DesignElement[]; onChange: (target: string) => void }) {
  const page = useEditor((s) => s.page());
  const st = useEditor.getState();
  const target = it.target ?? '';
  const anim = page.animations.find((a) => a.id === target);
  const itemId = target.startsWith('el:') ? target.slice(3) : anim?.elementId ?? '';
  const anims = page.animations.filter((a) => a.elementId === itemId);
  const ids = target.startsWith('el:') ? anims.map((a) => a.id) : anim ? [anim.id] : [];
  const waiting = ids.length > 0 && ids.every((id) => page.animations.find((a) => a.id === id)?.start === 'onTrigger');
  if (!animated.length) return <div className="small muted">No animations on this page yet. Add one to an item in the Animate tab first.</div>;
  return (
    <>
      <Field label="Item">
        <select className="select" value={itemId} onChange={(e) => onChange(e.target.value ? 'el:' + e.target.value : '')}>
          <option value="">Choose…</option>
          {animated.map((x) => <option key={x.id} value={x.id}>{elementLabel(x)}</option>)}
        </select>
      </Field>
      {itemId && (
        <Field label="Animation">
          <select className="select" value={target} onChange={(e) => onChange(e.target.value)}>
            <option value={'el:' + itemId}>{anims.length > 1 ? `All ${anims.length} animations` : 'Its animation'}</option>
            {anims.length > 1 && anims.map((a) => <option key={a.id} value={a.id}>{effectLabel(a)} ({a.kind})</option>)}
          </select>
        </Field>
      )}
      {ids.length > 0 && !waiting && (
        <div className="small muted" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '2px 0 4px' }}>
          <span style={{ flex: 1 }}>It also plays on its own when the page starts.</span>
          <button className="btn sm" title="Set the animation to start “On interaction”, so it waits for this button" onClick={() => st.updatePage((p) => { p.animations.forEach((a) => { if (ids.includes(a.id)) a.start = 'onTrigger'; }); })}>Wait for button</button>
        </div>
      )}
    </>
  );
}
