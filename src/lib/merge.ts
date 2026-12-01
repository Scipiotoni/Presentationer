// Three-way JSON merge used for real-time collaboration: combines local edits with
// edits saved by other people since the common base version. Arrays of objects with
// an `id` (pages, elements, animations, keyframes) are merged item by item.

type J = unknown;

export function deepEqual(a: J, b: J): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as J[];
    if (a.length !== bb.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], bb[i])) return false;
    return true;
  }
  const ao = a as Record<string, J>;
  const bo = b as Record<string, J>;
  const ka = Object.keys(ao);
  const kb = Object.keys(bo);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!(k in bo) || !deepEqual(ao[k], bo[k])) return false;
  return true;
}

const isObj = (v: J): v is Record<string, J> => !!v && typeof v === 'object' && !Array.isArray(v);
const isIdArray = (v: J): v is { id: string }[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string');

export function merge3(base: J, local: J, remote: J): J {
  if (deepEqual(local, remote)) return local;
  if (deepEqual(local, base)) return remote;
  if (deepEqual(remote, base)) return local;
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out: Record<string, J> = {};
    const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
    for (const k of keys) {
      const inL = k in local;
      const inR = k in remote;
      if (inL && inR) out[k] = merge3(b[k], local[k], remote[k]);
      else if (inL) {
        // Remote removed it: keep only if local changed it.
        if (!(k in b) || !deepEqual(local[k], b[k])) out[k] = local[k];
      } else if (inR) {
        if (!(k in b) || !deepEqual(remote[k], b[k])) out[k] = remote[k];
      }
    }
    return out;
  }
  const lArr = Array.isArray(local) ? local : null;
  const rArr = Array.isArray(remote) ? remote : null;
  if (lArr && rArr && (isIdArray(lArr) || isIdArray(rArr) || (Array.isArray(base) && isIdArray(base)))) {
    return mergeById((Array.isArray(base) ? base : []) as { id: string }[], lArr as { id: string }[], rArr as { id: string }[]);
  }
  // Primitive conflict: the local edit wins (it is the most recent intent on this client).
  return local;
}

function mergeById(base: { id: string }[], local: { id: string }[], remote: { id: string }[]) {
  const bm = new Map(base.map((x) => [x.id, x]));
  const lm = new Map(local.map((x) => [x.id, x]));
  const rm = new Map(remote.map((x) => [x.id, x]));
  const out: { id: string }[] = [];
  for (const item of local) {
    const r = rm.get(item.id);
    const b = bm.get(item.id);
    if (r) out.push(merge3(b, item, r) as { id: string });
    else if (!b) out.push(item); // added locally
    else if (!deepEqual(item, b)) out.push(item); // remote deleted, but we edited it: keep
  }
  // Items added remotely: insert after their remote predecessor.
  remote.forEach((item, i) => {
    if (lm.has(item.id) || bm.has(item.id)) return;
    let pos = out.length;
    for (let j = i - 1; j >= 0; j--) {
      const idx = out.findIndex((x) => x.id === remote[j].id);
      if (idx >= 0) {
        pos = idx + 1;
        break;
      }
      if (j === 0) pos = 0;
    }
    if (i === 0) pos = 0;
    out.splice(pos, 0, item);
  });
  return out;
}
