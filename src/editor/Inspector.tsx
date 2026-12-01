import { Palette, Sparkles, MousePointerClick, FileText } from 'lucide-react';
import { useEditor } from '../store/editor';
import { DesignPanel } from './DesignPanel';
import { AnimatePanel } from './AnimatePanel';
import { InteractPanel } from './InteractPanel';
import { PagePanel } from './PagePanel';

export function Inspector() {
  const tab = useEditor((s) => s.rightTab);
  const hasSel = useEditor((s) => s.selection.length > 0);
  const readOnly = useEditor((s) => s.readOnly);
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
      </div>
      <div className="inspector-body">
        {active === 'design' && hasSel && <DesignPanel />}
        {(active === 'page' || (active === 'design' && !hasSel)) && <PagePanel />}
        {active === 'animate' && <AnimatePanel />}
        {active === 'interact' && <InteractPanel />}
      </div>
    </aside>
  );
}
