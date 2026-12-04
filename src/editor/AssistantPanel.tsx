// Chat panel for the design assistant: describe what you want and Claude builds or edits the design.
import { useEffect, useRef, useState } from 'react';
import { Sparkles, Send, Square, Loader2, Check, AlertTriangle, Undo2, RotateCcw, KeyRound } from 'lucide-react';
import { useAgent } from './aiAgent';
import { useAI } from './ai';
import { useApp } from '../store/app';
import { useEditor } from '../store/editor';
import { AI } from '../api';
import { Seg, toast } from '../ui/ui';
import { localModelLabel } from '../lib/localAI';

const SUGGESTIONS: { label: string; prompt: string; fill?: boolean }[] = [
  { label: 'Create a presentation about…', prompt: 'Create a 7-slide presentation about ', fill: true },
  { label: 'Make this page more visual', prompt: 'Make the page I am on more visual: use a layout with a photo and fewer words.' },
  { label: 'Shorten the text', prompt: 'Make the text on every page shorter and punchier without losing the key points.' },
  { label: 'Dark theme', prompt: 'Give the whole design a modern dark theme with a blue accent colour.' },
  { label: 'Translate', prompt: 'Translate all the text in the design into Spanish.', fill: true },
  { label: 'Animate everything', prompt: 'Add tasteful entrance animations and smooth transitions to every page.' },
  { label: 'Add a closing slide', prompt: 'Add a closing slide at the end with a thank-you message and a call to action.' },
  { label: 'Fix spelling', prompt: 'Fix every spelling and grammar mistake in the design. Change nothing else.' },
];

export function AssistantPanel() {
  const user = useApp((s) => s.user);
  const status = useAI((s) => s.status);
  const { log, busy, activity, costUsd, lastRunChanged, run, stop, reset } = useAgent();
  const designId = useEditor((s) => s.designId);
  const agentDesign = useAgent((s) => s.designId);
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Refresh which AI is in use (and the free allowance left) whenever a request finishes.
  useEffect(() => { if (!busy) useAI.getState().load(); }, [busy]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); }, [log.length, activity]);
  // A prompt handed over from "Create with AI" on the dashboard.
  useEffect(() => {
    const p = sessionStorage.getItem('vela-ai-prompt');
    if (p && status) { sessionStorage.removeItem('vela-ai-prompt'); run(p); }
  }, [status, run]);
  const shown = agentDesign === designId ? log : [];

  if (!user) return <div className="leftpanel-body"><div className="small muted">Log in to use the AI assistant.</div></div>;

  const send = (t = text) => {
    if (!t.trim() || busy) return;
    run(t);
    setText('');
  };
  const tier = status?.tier ?? 'economy';
  const mode = status?.mode ?? (status?.connected ? 'own' : 'local');

  return (
    <div className="assistant-panel">
      {mode !== 'own' && (
        <div className="assistant-mode">
          <Sparkles size={13} />
          {mode === 'free'
            ? <span><b>Free AI</b> · {status?.free?.label} · {status?.free?.left} of {status?.free?.limit} requests left today</span>
            : mode === 'shared'
              ? <span><b>Free AI</b> · {status?.shared?.label.replace(/^\w+ · /, '')} · {status?.shared?.todayLeftPct ?? 100}% of today's allowance left</span>
              : <span><b>Free on-device AI</b> · {localModelLabel().replace(/^\w+ · /, '')} runs in your browser{(status?.free?.configured ? status.free.reason : status?.shared?.reason) === 'daily' ? " (today's cloud allowance is used up)" : ''}</span>}
          <button className="btn sm ghost" title="Use your own Claude API key for the best results without limits" onClick={() => useAI.setState({ settingsOpen: true })}><KeyRound size={12} /> Own key</button>
        </div>
      )}
      <div className="assistant-head" style={mode === 'own' ? undefined : { display: 'none' }}>
        <Seg value={tier} onChange={async (v) => { try { useAI.setState({ status: await AI.settings({ tier: v }) }); } catch (e) { toast((e as Error).message, 'error'); } }} options={[
          { value: 'economy', label: 'Economy', title: 'Claude Haiku 5.5: fastest and cheapest' },
          { value: 'balanced', label: 'Balanced', title: 'Claude Sonnet 5.5: better slides and edits' },
          { value: 'best', label: 'Best', title: 'Claude Opus 5.5: the most thoughtful results' },
        ]} />
        <button className="ibtn sm" title="New chat" onClick={reset} disabled={busy}><RotateCcw size={14} /></button>
      </div>
      <div className="assistant-log" ref={list}>
        {!shown.length && (
          <div className="ai-intro">
            <Sparkles size={22} />
            <b>What should we make?</b>
            <span>Ask for a whole presentation, or for changes to this one. The AI edits the design live; Ctrl+Z undoes a whole answer.</span>
            <div className="action-chips" style={{ justifyContent: 'center', marginTop: 6 }}>
              {SUGGESTIONS.map((s) => (
                <button key={s.label} className="chip" disabled={busy} onClick={() => { if (s.fill) { setText(s.prompt); setTimeout(() => { box.current?.focus(); box.current?.setSelectionRange(s.prompt.length, s.prompt.length); }, 0); } else send(s.prompt); }}>{s.label}</button>
              ))}
            </div>
          </div>
        )}
        {shown.map((m) => (
          <div key={m.id} className={`ai-msg ${m.kind}${m.ok === false ? ' bad' : ''}`}>
            {m.kind === 'tool' && (m.ok ? <Check size={12} /> : <AlertTriangle size={12} />)}
            {m.kind === 'error' && <AlertTriangle size={13} />}
            <span>{m.text}</span>
          </div>
        ))}
        {busy && <div className="ai-msg activity"><Loader2 size={13} className="spin" /> <span>{activity ?? 'Working…'}</span></div>}
        {!busy && lastRunChanged && shown.length > 0 && (
          <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => useEditor.getState().undo()}><Undo2 size={13} /> Undo the AI's changes</button>
        )}
      </div>
      <div className="assistant-input">
        <textarea
          ref={box}
          className="input"
          rows={3}
          placeholder={shown.length ? 'Ask for changes…' : 'e.g. "A 6-slide pitch deck for a coffee subscription startup"'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small muted">{costUsd > 0 ? `This chat: $${costUsd < 0.01 ? costUsd.toFixed(4) : costUsd.toFixed(3)}` : 'Enter to send'}</span>
          {busy
            ? <button className="btn sm" onClick={stop}><Square size={12} /> Stop</button>
            : <button className="btn sm primary" disabled={!text.trim()} onClick={() => send()}><Send size={13} /> Send</button>}
        </div>
      </div>
    </div>
  );
}
