// Properties of an embed (website, map, video…), used in the properties panel and the floating toolbar.
import { useEffect, useState } from 'react';
import { ExternalLink, MousePointerClick, RefreshCw, Map as MapIcon } from 'lucide-react';
import { useEditor } from '../store/editor';
import type { EmbedElement } from '../lib/types';
import { Field, RangeField, Seg } from '../ui/ui';
import { Sect, useGesture } from './DesignPanel';
import { updateEmbedLink, setMap } from './embedInsert';
import { PROVIDER_LABEL, hostOf } from '../lib/embeds';

export function EmbedSection({ el }: { el: EmbedElement }) {
  const st = useEditor.getState();
  const g = useGesture();
  const active = useEditor((s) => s.embedActive === el.id);
  const [link, setLink] = useState(el.sourceUrl);
  const [place, setPlace] = useState(el.map?.q ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setLink(el.sourceUrl), [el.sourceUrl]);
  useEffect(() => setPlace(el.map?.q ?? ''), [el.map?.q]);
  const upd = (r: (e: EmbedElement) => void, merge?: string) => st.updateEl(el.id, (e) => { if (e.type === 'embed') r(e as never); }, merge);
  const relink = async () => {
    if (!link.trim() || link === el.sourceUrl) return;
    setBusy(true);
    try { await updateEmbedLink(el.id, link); } finally { setBusy(false); }
  };
  const isMap = el.provider === 'map' && !!el.map && !el.url.includes('/maps/embed');
  return (
    <Sect title={`Embed · ${PROVIDER_LABEL[el.provider]}`} keywords="embed website map google maps youtube link iframe">
      <Field label="Link">
        <input className="input" value={link} onChange={(e) => setLink(e.target.value)} onBlur={relink}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} placeholder="https://…" />
      </Field>
      {busy && <div className="small muted" style={{ marginBottom: 6 }}><RefreshCw size={12} className="spin" /> Checking the link…</div>}
      {isMap && (
        <>
          <Field label="Place">
            <input className="input" value={place} placeholder="Address or place name" onChange={(e) => setPlace(e.target.value)}
              onBlur={() => place.trim() && place !== el.map?.q && setMap(el.id, { q: place.trim(), ll: undefined, saddr: undefined, daddr: undefined })}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          </Field>
          <Field label="Zoom"><RangeField value={el.map?.z ?? 14} min={2} max={21} onChange={(z) => setMap(el.id, { z })} {...g} /></Field>
          {!el.map?.osm && (
            <Field label="View">
              <Seg value={el.map?.t === 'k' ? 'k' : 'm'} onChange={(t) => setMap(el.id, { t })} options={[{ value: 'm', label: <><MapIcon size={12} /> Map</> }, { value: 'k', label: 'Satellite' }]} />
            </Field>
          )}
        </>
      )}
      <Field label="Show as">
        <Seg value={el.card ? 'card' : 'live'} onChange={(v) => upd((e) => { e.card = v === 'card'; })} options={[
          { value: 'live', label: 'Live', title: el.blocked ? 'This site refuses to be shown inside other sites' : 'The real page, usable when presenting' },
          { value: 'card', label: 'Link card', title: 'A preview card that opens the link' },
        ]} />
      </Field>
      {el.blocked && !el.card && <div className="small" style={{ color: 'var(--warn)', marginBottom: 6 }}>{hostOf(el.sourceUrl)} doesn't allow being shown inside other sites, so the live view will probably stay blank. A link card works everywhere.</div>}
      <Field label="Corners"><RangeField value={Math.round(el.radius ?? 0)} min={0} max={Math.round(Math.min(el.width, el.height) / 2)} onChange={(radius) => upd((e) => { e.radius = radius; }, 'erad')} {...g} /></Field>
      <div className="row" style={{ gap: 6, marginTop: 4 }}>
        {!el.card && (
          <button className={`btn sm ${active ? 'active' : ''}`} onClick={() => st.set({ embedActive: active ? null : el.id })} title="Use the embed on the canvas (or double-click it)">
            <MousePointerClick size={13} /> {active ? 'Stop using' : 'Use it'}
          </button>
        )}
        <a className="btn sm" href={el.sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Open</a>
      </div>
      <div className="small muted" style={{ marginTop: 8, lineHeight: 1.4 }}>Live when presenting and in share links. Downloads (PNG, PDF, video) show a link card; in PDFs it's clickable.</div>
    </Sect>
  );
}
