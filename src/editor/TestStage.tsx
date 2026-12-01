// Test mode: the canvas runs the design live (buttons, interactions, pauses, click steps)
// without leaving the editor. The panels stay usable, so you can tweak and test again.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, MousePointerClick } from 'lucide-react';
import { useEditor } from '../store/editor';
import { Player, useBoxSize, type PlayerHandle, type PlayerState } from '../render/Player';

export function startTesting() {
  const st = useEditor.getState();
  st.set({ testMode: true, playing: false, heldStop: null, editingTextId: null, cropId: null, tool: 'select' });
}

export function TestStage() {
  const design = useEditor((s) => s.design);
  const [startPage] = useState(() => Math.max(0, design.pages.findIndex((p) => p.id === useEditor.getState().pageId)));
  // Hidden pages are skipped like in a presentation, unless you start testing on one.
  const [skipHidden] = useState(() => !design.pages[startPage]?.hidden);
  const player = useRef<PlayerHandle>(null);
  const [box, size] = useBoxSize<HTMLDivElement>();
  const [state, setState] = useState<PlayerState>({ page: startPage, step: 0, steps: 0, holding: false });

  const onChange = useCallback((s: PlayerState) => {
    setState(s);
    // Follow the page being tested, so the panels show (and edit) that page.
    const st = useEditor.getState();
    const p = st.design.pages[s.page];
    if (p && p.id !== st.pageId) {
      useEditor.setState({ pageId: p.id, selection: [], editingTextId: null, cropId: null, enteredGroup: null, selectedAnimId: null, selectedKf: null, playhead: 0 });
    }
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { e.preventDefault(); useEditor.setState({ testMode: false }); }
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); player.current?.next(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); player.current?.prev(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  return (
    <div className="stage test-stage">
      <div className="test-bar">
        <span className="test-dot" />
        <b>Testing</b>
        <span className="muted test-hint">Click buttons like your audience would · → / Space: next step · Esc: back to editing</span>
        <div className="spacer" />
        <button className="ibtn sm" title="Previous (←)" onClick={() => player.current?.prev()}><ChevronLeft size={16} /></button>
        <span className="small" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          Page {state.page + 1} / {design.pages.length}{state.steps ? ` · step ${state.step}/${state.steps}` : ''}{state.holding ? ' · paused' : ''}
        </span>
        <button className="ibtn sm" title="Next (→)" onClick={() => player.current?.next()}><ChevronRight size={16} /></button>
        <button className="ibtn sm" title="Restart this page" onClick={() => player.current?.restart()}><RotateCcw size={15} /></button>
        <button className="btn primary sm" onClick={() => useEditor.setState({ testMode: false })}>Done testing</button>
      </div>
      <div ref={box} className="test-area">
        <Player
          ref={player}
          design={design}
          mode="steps"
          startPage={startPage}
          skipHidden={skipHidden}
          fit={{ width: Math.max(50, size.width - 48), height: Math.max(50, size.height - 48) }}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

export function TestButton({ label }: { label?: boolean }) {
  const testMode = useEditor((s) => s.testMode);
  return (
    <button
      className={label ? `btn sm ${testMode ? 'active' : ''}` : `ibtn ${testMode ? 'active' : ''}`}
      title="Test buttons and interactions right here (I)"
      onClick={() => (testMode ? useEditor.setState({ testMode: false }) : startTesting())}
    >
      <MousePointerClick size={label ? 14 : 16} />{label && (testMode ? ' Stop testing' : ' Test buttons')}
    </button>
  );
}
