// Pause points ("stops") on page timelines.
import type { Page, PageStop } from './types';

export const sortedStops = (page: Page): PageStop[] =>
  [...(page.stops ?? [])].filter((s) => s.t >= 0 && s.t <= page.duration).sort((a, b) => a.t - b.t);

/** First stop crossed when page time moves from `from` (exclusive) to `to` (inclusive). */
export function stopCrossed(page: Page, from: number, to: number): PageStop | null {
  if (!page.stops?.length || to <= from) return null;
  return sortedStops(page).find((s) => s.t > from && s.t <= to) ?? null;
}

/** Length of a page in an exported video, including frozen frames at stops with a hold. */
export function exportPageDuration(page: Page) {
  return page.duration + sortedStops(page).reduce((a, s) => a + Math.max(0, s.hold ?? 0), 0);
}

/** Maps time in the exported video (within a page) to the page's own timeline time. */
export function exportPageTime(page: Page, e: number) {
  let t = e;
  for (const s of sortedStops(page)) {
    const hold = Math.max(0, s.hold ?? 0);
    if (t < s.t) return t;
    if (t < s.t + hold) return s.t;
    t -= hold;
  }
  return t;
}

/** Start offset of each page on the whole-design ("video") timeline. */
export function pageOffsets(pages: Page[]) {
  const out: number[] = [];
  let acc = 0;
  for (const p of pages) {
    out.push(acc);
    acc += p.duration;
  }
  return { offsets: out, total: acc };
}
