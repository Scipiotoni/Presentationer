import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { FONTS, FONT_CATEGORIES, fontStack, loadGoogleFont, SYSTEM_FONTS } from '../lib/fonts';
import { Popover } from '../ui/ui';
import { useEditor } from '../store/editor';
import { useApp } from '../store/app';

function LazyFontRow({ family, selected, onPick }: { family: string; selected: boolean; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver((ents) => {
      if (ents.some((e) => e.isIntersecting)) {
        loadGoogleFont(family);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [family]);
  return (
    <button ref={ref} className={`menu-item ${selected ? 'active' : ''}`} onClick={onPick} style={{ fontFamily: fontStack(family), fontSize: 16, background: selected ? 'var(--accent-soft)' : undefined }}>
      {family}
    </button>
  );
}

export function FontPicker({ value, onChange }: { value: string; onChange: (f: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const custom = useEditor((s) => s.design.fonts);
  const brand = useApp((s) => s.brand);
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let fonts = FONTS.filter((f) => cat === 'all' || f.category === cat).map((f) => f.family);
    if (cat === 'all') fonts = [...fonts, ...SYSTEM_FONTS];
    if (ql) fonts = fonts.filter((f) => f.toLowerCase().includes(ql));
    return fonts;
  }, [q, cat]);
  const googleCandidate = q.trim() && !list.some((f) => f.toLowerCase() === q.trim().toLowerCase()) ? q.trim().replace(/\b\w/g, (c) => c.toUpperCase()) : null;
  useEffect(() => { loadGoogleFont(value); }, [value]);
  return (
    <>
      <button className="btn" style={{ width: '100%', justifyContent: 'space-between', fontFamily: fontStack(value) }} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</span>
        <ChevronDown size={14} />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} placement="left" width={290}>
          <div className="search" style={{ marginBottom: 8 }}>
            <Search size={15} />
            <input className="input" autoFocus placeholder="Search 250+ free fonts" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          </div>
          <div className="row wrap" style={{ gap: 4, marginBottom: 8 }}>
            {FONT_CATEGORIES.map((c) => (
              <button key={c.id} className={`chip ${cat === c.id ? 'accent' : ''}`} style={{ border: 0, cursor: 'pointer' }} onClick={() => setCat(c.id)}>{c.label}</button>
            ))}
          </div>
          <div style={{ maxHeight: 380, overflowY: 'auto' }}>
            {(custom.length > 0 || brand) && !q && (
              <>
                {brand && <div className="label">Brand fonts</div>}
                {brand && [brand.fonts.heading, brand.fonts.body].filter(Boolean).map((f) => (
                  <LazyFontRow key={'b' + f} family={f} selected={f === value} onPick={() => { onChange(f); setAnchor(null); }} />
                ))}
                {custom.length > 0 && <div className="label" style={{ marginTop: 6 }}>Uploaded fonts</div>}
                {custom.map((f) => (
                  <button key={f.family} className="menu-item" style={{ fontFamily: `"${f.family}"`, fontSize: 16 }} onClick={() => { onChange(f.family); setAnchor(null); }}>{f.family}</button>
                ))}
                <div className="label" style={{ marginTop: 6 }}>All fonts</div>
              </>
            )}
            {googleCandidate && (
              <button className="menu-item" onClick={() => { loadGoogleFont(googleCandidate); onChange(googleCandidate); setAnchor(null); }}>
                Use “{googleCandidate}” from Google Fonts
              </button>
            )}
            {list.map((f) => (
              <LazyFontRow key={f} family={f} selected={f === value} onPick={() => { onChange(f); setAnchor(null); }} />
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 8 }}>All fonts are free & open-licensed. Upload your own .ttf/.otf/.woff in Uploads.</div>
        </Popover>
      )}
    </>
  );
}
