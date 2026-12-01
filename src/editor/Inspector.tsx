import { useEffect, useRef, useState } from 'react';
import { Palette, Sparkles, MousePointerClick, FileText, Search, X, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useEditor } from '../store/editor';
import { useLayout } from '../store/layout';
import { DesignPanel } from './DesignPanel';
import { AnimatePanel } from './AnimatePanel';
import { InteractPanel } from './InteractPanel';
import { PagePanel } from './PagePanel';
import { InspectorProvider, useInspector } from './inspectorCtx';

export function Inspector() {
  return (
    <InspectorProvider>
      <InspectorInner />
    </InspectorProvider>
  );
}

function InspectorInner() {
  const tab = useEditor((s) => s.rightTab);
  const hasSel = useEditor((s) => s.selection.length > 0);
  const readOnly = useEditor((s) => s.readOnly);
  const onDemand = useLayout((s) => s.layout.floatingToolbar);
  const st = useEditor.getState();
  if (readOnly) return null;
  const active = !hasSel && tab === 'design' ? 'page' : tab;
  return (
    <aside className="inspector">
      <div className="inspector-tabs">
        {hasSel ? (
          <button className={active === 'design' ? 'on' : ''} onClick={() => st.set({ rightTab: 'design' })}><Palette size={14} /> Design</button>
        ) : (
          <button className={active === 'page' ? 'on' : ''} onClick={() => st.set({ rightTab: 'page' })}><FileText size={14} /> Page</button>
        )}
        <button className={active === 'animate' ? 'on' : ''} onClick={() => st.set({ rightTab: 'animate' })}><Sparkles size={14} /> Animate</button>
        <button className={active === 'interact' ? 'on' : ''} onClick={() => st.set({ rightTab: 'interact' })}><MousePointerClick size={14} /> Interact</button>
        {onDemand && <button className="insp-close" title="Close the properties panel" onClick={() => st.set({ inspectorOpen: false })}><X size={15} /></button>}
      </div>
      <InspectorNav tabKey={`${active}-${hasSel}`} />
    </aside>
  );
}

/** Search box, collapse / expand all, and chips that jump to each section. */
function InspectorNav({ tabKey }: { tabKey: string }) {
  const ctx = useInspector()!;
  const body = useRef<HTMLDivElement>(null);
  const [sections, setSections] = useState<string[]>([]);
  const tab = useEditor((s) => s.rightTab);
  const hasSel = useEditor((s) => s.selection.length > 0);
  const active = !hasSel && tab === 'design' ? 'page' : tab;

  // Track which sections the current panel shows.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    let raf = 0;
    const scan = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const keys = [...el.querySelectorAll<HTMLElement>('.sect[data-sect]')].filter((x) => x.style.display !== 'none').map((x) => x.dataset.sect!);
        setSections((old) => (old.join('|') === keys.join('|') ? old : keys));
      });
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, [tabKey]);

  const jump = (key: string) => {
    ctx.setCollapsed(key, false);
    requestAnimationFrame(() => {
      const target = body.current?.querySelector<HTMLElement>(`.sect[data-sect="${CSS.escape(key)}"]`);
      const scroller = body.current;
      if (target && scroller) scroller.scrollTo({ top: target.offsetTop - 4, behavior: 'smooth' });
      target?.classList.add('flash');
      setTimeout(() => target?.classList.remove('flash'), 700);
    });
  };
  const anyOpen = sections.some((k) => !ctx.isCollapsed(k));

  return (
    <>
      <div className="insp-nav">
        <div className="insp-search">
          <Search size={13} />
          <input
            placeholder="Find a setting… (e.g. spacing, shadow)"
            value={ctx.query}
            onChange={(e) => ctx.setQuery(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') ctx.setQuery(''); }}
          />
          {ctx.query && <button className="ibtn sm" title="Clear" onClick={() => ctx.setQuery('')}><X size={13} /></button>}
          <button className="ibtn sm" title={anyOpen ? 'Collapse all sections' : 'Expand all sections'} onClick={() => ctx.setAll(sections, anyOpen)}>
            {anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
          </button>
        </div>
        {sections.length > 2 && !ctx.query && (
          <div className="insp-chips">
            {sections.map((k) => (
              <button key={k} className={`insp-chip ${ctx.isCollapsed(k) ? 'closed' : ''}`} onClick={() => jump(k)} title={`Go to ${k}`}>{k === 'element' ? 'Arrange' : k}</button>
            ))}
          </div>
        )}
      </div>
      <div className="inspector-body" ref={body}>
        {active === 'design' && hasSel && <DesignPanel />}
        {(active === 'page' || (active === 'design' && !hasSel)) && <PagePanel />}
        {active === 'animate' && <AnimatePanel />}
        {active === 'interact' && <InteractPanel />}
        {ctx.query && sections.length === 0 && <div className="small muted" style={{ padding: '16px 4px' }}>No settings match “{ctx.query}” on this tab.</div>}
      </div>
    </>
  );
}
