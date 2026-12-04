// Sends AI requests to the cloud (your key or the site's free allowance) and falls back to
// free on-device AI when cloud AI isn't available.
import { AI, ApiError } from '../api';
import { getLocalLLM, parseJsonLoose } from '../lib/localAI';

export const isUnavailable = (e: unknown) => e instanceof ApiError && e.data?.code === 'ai_unavailable';

async function routed<T extends object>(server: () => Promise<T>, local: () => Promise<T>): Promise<T & { local?: boolean }> {
  try {
    return await server();
  } catch (e) {
    if (!isUnavailable(e)) throw e;
    return { ...(await local()), local: true };
  }
}

const STYLE = 'Reply with only the requested text: no preamble, no quotes around it, no markdown.';
const KINDS: Record<string, string> = {
  heading: 'a short, punchy heading (max 8 words)',
  subheading: 'a one-line subheading (max 16 words)',
  paragraph: 'one short paragraph (40-70 words)',
  bullets: '3 to 5 concise bullet points, one per line, without bullet symbols',
  caption: 'a social media caption with 2-3 relevant hashtags',
  cta: 'a short call to action for a button (max 5 words)',
  quote: 'an inspiring one-sentence quote',
};
const MODES: Record<string, string> = {
  shorter: 'Make it noticeably shorter while keeping the key message.',
  longer: 'Expand it a little with useful detail (about 1.5x the length).',
  formal: 'Make the tone more formal and professional.',
  casual: 'Make the tone more casual and conversational.',
  fun: 'Make it more playful and fun, adding at most one emoji.',
  simpler: 'Rewrite it in simpler words that a 12-year-old understands.',
  persuasive: 'Make it more persuasive and compelling.',
  continue: 'Continue the text with one or two more sentences in the same style. Return the full text including the original.',
};
const clean = (s: string) => s.trim().replace(/^["“]|["”]$/g, '').trim();

export function aiWrite(body: { prompt: string; kind: string; tone?: string; context?: string }) {
  return routed(() => AI.write(body), async () => {
    const llm = await getLocalLLM();
    const tone = body.tone || 'friendly and professional';
    const ctx = body.context ? `\nOther text in the design for context:\n${body.context.slice(0, 600)}` : '';
    if (body.kind === 'slide') {
      const out = await llm.complete({
        system: `You write presentation slide copy. Tone: ${tone}. Write in the language of the user's brief.`,
        prompt: `Write a slide about: ${body.prompt}\nGive a title (max 8 words) and 3-5 short bullet points (max 12 words each).${ctx}`,
        schema: { type: 'object', properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } }, required: ['title', 'bullets'] },
        maxTokens: 400,
      });
      const r = parseJsonLoose<{ title: string; bullets: string[] }>(out);
      return { title: r.title, bullets: (r.bullets ?? []).slice(0, 6), cached: false };
    }
    const text = await llm.complete({
      system: `You write copy for designs and presentations. Tone: ${tone}. Write in the language of the user's brief. ${STYLE}`,
      prompt: `Write ${KINDS[body.kind] ?? KINDS.paragraph} about: ${body.prompt}${ctx}`,
      maxTokens: 400,
    });
    return { text: clean(text), cached: false };
  });
}

export function aiRewrite(text: string, mode: string, language?: string) {
  return routed(() => AI.rewrite(text, mode, language), async () => {
    const llm = await getLocalLLM();
    const instruction = mode === 'translate' ? `Translate it into ${language}. Keep line breaks.` : MODES[mode] ?? MODES.shorter;
    const out = await llm.complete({
      system: `You edit short texts in a design app. Keep line breaks and the original language unless asked to translate. ${STYLE}`,
      prompt: `${instruction}\n\nText:\n${text.slice(0, 3000)}`,
      maxTokens: Math.min(1500, Math.ceil(text.length / 2) + 200),
    });
    return { text: clean(out), cached: false };
  });
}

export function aiProofread(items: { id: string; text: string }[]) {
  return routed(() => AI.proofread(items), async () => {
    const llm = await getLocalLLM();
    const list = items.filter((it) => it.text.trim()).slice(0, 40);
    const numbered = list.map((it, i) => `[${i}] ${it.text.slice(0, 600)}`).join('\n');
    const out = await llm.complete({
      system: 'You are a meticulous proofreader. Fix only spelling, grammar and punctuation mistakes. Keep wording, meaning, tone, language and line breaks.',
      prompt: `Proofread each numbered text. Return only the texts you changed, with their number and the full corrected text.\n\n${numbered}`,
      schema: { type: 'object', properties: { fixes: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, text: { type: 'string' } }, required: ['n', 'text'] } } }, required: ['fixes'] },
      maxTokens: 1500,
    });
    const r = parseJsonLoose<{ fixes: { n: number; text: string }[] }>(out);
    const fixes = (r.fixes ?? [])
      .filter((f) => list[f.n] && f.text && f.text !== list[f.n].text)
      .map((f) => ({ id: list[f.n].id, before: list[f.n].text, text: f.text }));
    return { fixes, cached: false };
  });
}
