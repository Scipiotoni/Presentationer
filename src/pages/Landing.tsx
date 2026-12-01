import { Link } from 'react-router-dom';
import { Sparkles, Layers, Wand2, Share2, Image as ImageIcon, Film, MousePointerClick, Users, Gift } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { TEMPLATES } from '../lib/templates';
import { Player, useBoxSize } from '../render/Player';

const FEATURES = [
  { icon: <Sparkles size={20} />, t: 'Pro-level animation', d: '60+ entrance, emphasis, exit and motion-path effects, keyframes on any property, letter-by-letter text, springs and custom easing curves.' },
  { icon: <Wand2 size={20} />, t: 'Morph & 18 transitions', d: 'PowerPoint-style Morph moves matching elements between pages. Cube, flip, iris, push, glitch and more.' },
  { icon: <MousePointerClick size={20} />, t: 'Interactive designs', d: 'Links, hover effects, show/hide, triggers. Build quizzes, menus and clickable prototypes.' },
  { icon: <ImageIcon size={20} />, t: '50,000+ free assets', d: 'Icons, stickers, illustrations and logos offline, plus millions of free photos and 250+ fonts.' },
  { icon: <Film size={20} />, t: 'Export anything', d: 'PNG, JPG, PDF with links, MP4 video of every animation, or the project file. No watermarks.' },
  { icon: <Share2 size={20} />, t: 'Links for everything', d: 'View, edit, comment, present, template and embed links — with passwords, expiry and view counts.' },
  { icon: <Users size={20} />, t: 'Real-time collaboration', d: 'Edit together with live presence, comments, version history and automatic conflict merging.' },
  { icon: <Layers size={20} />, t: 'Every format', d: 'Slides, posts, stories, reels, posters, resumes, cards and custom sizes — resize any time.' },
  { icon: <Gift size={20} />, t: 'Free. Actually free.', d: 'Brand kit, uploads, background tools, everything. Self-host it and own your data.' },
];

export function Landing() {
  const tpl = useMemo(() => TEMPLATES.find((t) => t.id === 'pitch')!.build(), []);
  const [ref, size] = useBoxSize<HTMLDivElement>();
  const [k, setK] = useState(0);
  useEffect(() => { const i = setInterval(() => setK((x) => x + 1), 30000); return () => clearInterval(i); }, []);
  return (
    <div className="landing">
      <nav className="landing-nav">
        <span className="row" style={{ fontWeight: 800, fontSize: 18 }}><span className="logo-mark">P</span> Presentationer</span>
        <div className="spacer" />
        <Link to="/login" className="btn ghost" style={{ color: '#fff' }}>Log in</Link>
        <Link to="/signup" className="btn grad">Start designing free</Link>
      </nav>
      <section className="landing-hero">
        <div className="chip" style={{ background: 'rgba(255,255,255,.08)', color: '#e9d5ff', marginBottom: 18 }}>Canva × PowerPoint × After Effects — free</div>
        <h1>Design it. <span>Animate it.</span><br />Share it anywhere.</h1>
        <p>The free design studio with real animation controls. Keyframes, motion paths, morph transitions, a giant free asset library, accounts, version history and share links for everything.</p>
        <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
          <Link to="/signup" className="btn grad lg">Create a free account</Link>
          <Link to="/login" className="btn lg" style={{ background: 'transparent', color: '#fff', borderColor: 'rgba(255,255,255,.2)' }}>I have an account</Link>
        </div>
      </section>
      <div ref={ref} style={{ maxWidth: 1000, margin: '20px auto 0', aspectRatio: '16 / 9', borderRadius: 16, overflow: 'hidden', boxShadow: '0 30px 80px rgba(124,58,237,.35)', padding: '0 20px' }}>
        <Player key={k} design={tpl} mode="auto" loop fit={size} />
      </div>
      <section className="features">
        {FEATURES.map((f) => (
          <div key={f.t} className="feature">
            <div className="fi">{f.icon}</div>
            <h3>{f.t}</h3>
            <p>{f.d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
