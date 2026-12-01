import { useEffect } from 'react';
import { useEditor } from '../store/editor';
import { ApiError, Designs, shareAuth } from '../api';
import { merge3 } from '../lib/merge';
import { normalizeDesign } from '../lib/defaults';
import { makeThumbnail } from '../lib/export';
import { throttle } from '../lib/util';
import type { Design } from '../lib/types';
import { useApp } from '../store/app';
import { create } from 'zustand';

let saving = false;
let again = false;
let lastThumb = 0;

/** Ticks whenever comments change on the server (comments panel re-fetches). */
export const useCommentsTick = create<{ n: number }>(() => ({ n: 0 }));

export async function saveNow(): Promise<boolean> {
  const st = useEditor.getState();
  if (!st.designId || st.readOnly || !st.dirty) return true;
  if (saving) {
    again = true;
    return false;
  }
  saving = true;
  const content = st.design;
  useEditor.setState({ saveState: 'saving' });
  try {
    const r = await Designs.save(st.designId, content, st.version, st.clientId, st.title);
    const now = useEditor.getState();
    const changed = now.design !== content;
    useEditor.setState({ version: r.version, base: content, dirty: changed, saveState: changed ? 'unsaved' : 'saved', lastSavedAt: Date.now() });
    if (Date.now() - lastThumb > 20000 && now.role !== 'view') {
      lastThumb = Date.now();
      makeThumbnail(content).then((thumb) => { if (thumb) Designs.patch(st.designId!, { thumbnail: thumb }).catch(() => undefined); });
    }
    return true;
  } catch (e) {
    const err = e as ApiError;
    if (err.status === 409 && err.data.content) {
      // Someone saved in between: merge their changes with ours and retry.
      const remote = normalizeDesign(err.data.content as Design);
      const cur = useEditor.getState();
      const merged = merge3(cur.base, cur.design, remote) as Design;
      cur.replaceDesign(merged, { markDirty: true });
      useEditor.setState({ base: remote, version: Number(err.data.version) });
      again = true;
    } else if (err.status === 0) {
      useEditor.setState({ saveState: 'offline' });
    } else {
      useEditor.setState({ saveState: 'error' });
    }
    return false;
  } finally {
    saving = false;
    if (again) {
      again = false;
      setTimeout(saveNow, 300);
    }
  }
}

export function useAutosave() {
  const design = useEditor((s) => s.design);
  const dirty = useEditor((s) => s.dirty);
  const gesture = useEditor((s) => s.gestureBase);
  useEffect(() => {
    if (!dirty || gesture) return;
    const t = setTimeout(saveNow, 800);
    return () => clearTimeout(t);
  }, [design, dirty, gesture]);
  useEffect(() => {
    const retry = setInterval(() => {
      const s = useEditor.getState();
      if (s.dirty && (s.saveState === 'offline' || s.saveState === 'error')) saveNow();
    }, 5000);
    const before = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().dirty) {
        saveNow();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', before);
    return () => {
      clearInterval(retry);
      window.removeEventListener('beforeunload', before);
    };
  }, []);
}

/** Live collaboration: server-sent events for updates, presence and comments. */
export function useRealtime(designId: string | null) {
  useEffect(() => {
    if (!designId || typeof EventSource === 'undefined') return;
    const st = useEditor.getState();
    const user = useApp.getState().user;
    const params = new URLSearchParams({ clientId: st.clientId, name: user?.name ?? 'Guest' });
    if (shareAuth.token) params.set('token', shareAuth.token);
    if (shareAuth.password) params.set('pw', shareAuth.password);
    const es = new EventSource(`/api/designs/${designId}/events?${params}`);
    let fetching = false;
    const pull = async () => {
      if (fetching) return;
      fetching = true;
      try {
        const r = await Designs.get(designId);
        const remote = normalizeDesign(r.content);
        const cur = useEditor.getState();
        if (r.design.version <= cur.version) return;
        if (!cur.dirty && !cur.gestureBase) {
          cur.replaceDesign(remote);
          useEditor.setState({ base: remote, version: r.design.version, title: r.design.title, saveState: 'saved' });
        } else {
          const merged = merge3(cur.base, cur.design, remote) as Design;
          cur.replaceDesign(merged, { markDirty: true });
          useEditor.setState({ base: remote, version: r.design.version });
        }
      } catch { /* ignore */ } finally {
        fetching = false;
      }
    };
    es.addEventListener('update', (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      const cur = useEditor.getState();
      if (d.clientId === cur.clientId || d.version <= cur.version) return;
      pull();
    });
    es.addEventListener('presence', (e) => useEditor.setState({ presence: JSON.parse((e as MessageEvent).data).presence }));
    es.addEventListener('hello', (e) => useEditor.setState({ presence: JSON.parse((e as MessageEvent).data).presence }));
    es.addEventListener('meta', (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      if (d.title) useEditor.setState({ title: d.title });
    });
    es.addEventListener('comments', () => useCommentsTick.setState((s) => ({ n: s.n + 1 })));

    const sendPresence = throttle(() => {
      const s = useEditor.getState();
      Designs.presence(designId, s.clientId, s.pageId, s.selection).catch(() => undefined);
    }, 500);
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.pageId !== prev.pageId || s.selection !== prev.selection) sendPresence();
    });
    const t = setTimeout(sendPresence, 800);
    return () => {
      es.close();
      unsub();
      clearTimeout(t);
    };
  }, [designId]);
}
