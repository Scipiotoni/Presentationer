// Free cloud AI through the official free tiers of OpenAI-compatible APIs: Google Gemini,
// Groq, Cerebras and OpenRouter. The site owner adds free API keys as environment variables.
// Each request tries the providers in order and skips one that is out of quota for a while,
// so their free allowances add up. The design assistant's conversation is kept in the Claude
// Messages format and translated here, so a chat can move between providers.
import crypto from 'node:crypto';
import { HttpError } from './util.js';

const env = (k) => (process.env[k] || '').trim();

const DEFS = [
  { id: 'gemini', name: 'Google Gemini', keyVar: 'GEMINI_API_KEY', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest' },
  { id: 'groq', name: 'Groq', keyVar: 'GROQ_API_KEY', base: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b' },
  { id: 'cerebras', name: 'Cerebras', keyVar: 'CEREBRAS_API_KEY', base: 'https://api.cerebras.ai/v1', model: 'gpt-oss-120b' },
  { id: 'openrouter', name: 'OpenRouter', keyVar: 'OPENROUTER_API_KEY', base: 'https://openrouter.ai/api/v1', model: 'openrouter/free' },
];

const ORDER = env('FREE_AI_ORDER').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
export const FREE_PROVIDERS = DEFS
  .map((d) => {
    const ID = d.id.toUpperCase();
    return { ...d, apiKey: env(d.keyVar), base: (env(`${ID}_BASE_URL`) || d.base).replace(/\/+$/, ''), model: env(`${ID}_MODEL`) || d.model };
  })
  .filter((p) => p.apiKey)
  .sort((a, b) => (ORDER.includes(a.id) ? ORDER.indexOf(a.id) : 99) - (ORDER.includes(b.id) ? ORDER.indexOf(b.id) : 99));

// ─────────── provider health ───────────
const downUntil = new Map(); // provider id → time it can be tried again
const isUp = (p) => (downUntil.get(p.id) ?? 0) <= Date.now();
export const freeConfigured = () => FREE_PROVIDERS.length > 0;
export const freeUp = () => FREE_PROVIDERS.filter(isUp);
/** Name of the provider that will answer next (for the UI). */
export const freeLabel = () => (freeUp()[0] ?? FREE_PROVIDERS[0])?.name ?? '';

class ProviderError extends Error {
  constructor(message, { status = 0, cooldown = 0, retryPlain = false } = {}) {
    super(message);
    this.status = status;
    this.cooldown = cooldown; // ms to skip this provider
    this.retryPlain = retryPlain; // try again once without optional parameters
  }
}

async function post(p, body, timeoutMs) {
  let r;
  try {
    r = await fetch(`${p.base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify({ model: p.model, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new ProviderError(`network: ${e.message}`, { cooldown: 30e3 });
  }
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  if (r.ok && data) {
    // Some providers report errors with a 200 status.
    if (data.error && !data.choices) throw new ProviderError(`error: ${String(data.error.message ?? '').slice(0, 200)}`, { cooldown: 60e3 });
    return data;
  }
  const detail = String((Array.isArray(data) ? data[0] : data)?.error?.message ?? text).slice(0, 240);
  const s = r.status;
  if (s === 429) {
    const after = Number(r.headers.get('retry-after'));
    const daily = /per.?day|daily|RPD|TPD|quota/i.test(detail);
    const ms = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 3600e3) : daily ? 30 * 60e3 : 60e3;
    throw new ProviderError(`${s} ${detail}`, { status: s, cooldown: ms });
  }
  if (s === 401 || s === 403 || s === 402 || s === 404) throw new ProviderError(`${s} ${detail}`, { status: s, cooldown: 3600e3 });
  if (s === 400 || s === 422) throw new ProviderError(`${s} ${detail}`, { status: s, retryPlain: true });
  throw new ProviderError(`${s} ${detail}`, { status: s, cooldown: 30e3 });
}

/** Sends a request, retrying once without optional parameters a provider may not support. */
async function complete(p, body, optional, timeoutMs) {
  try {
    return await post(p, { ...body, ...optional }, timeoutMs);
  } catch (e) {
    if (!(e instanceof ProviderError) || !e.retryPlain || !Object.keys(optional).length) throw e;
    return post(p, body, timeoutMs);
  }
}

/**
 * Runs `fn(provider)` on each free provider that is up, in order, until one succeeds.
 * Returns null when none could answer (they are out of quota, down, or misconfigured).
 */
export async function runFree(fn) {
  for (const p of freeUp()) {
    try {
      return { provider: p, result: await fn(p) };
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof ProviderError && e.cooldown) downUntil.set(p.id, Date.now() + e.cooldown);
      console.warn(`[ai] free ${p.id} failed: ${String(e.message).slice(0, 260)}`);
    }
  }
  return null;
}

// ─────────── single answers (write, rewrite, proofread) ───────────
function parseJsonLoose(s) {
  const t = String(s ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return JSON.parse(t); } catch {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } }
  }
  return undefined;
}

export async function freeAsk(p, { system, prompt, maxTokens, schema }) {
  const sys = schema
    ? `${system}\n\nReply with only a JSON object that matches this JSON schema, nothing else:\n${JSON.stringify(schema)}`
    : system;
  const body = {
    messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }],
    // Room for the hidden reasoning some free models do before answering.
    max_tokens: Math.min(16000, Math.max(1500, maxTokens * 3)),
  };
  const optional = {
    reasoning_effort: 'low',
    ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } } } : {}),
  };
  const data = await complete(p, body, optional, 90_000);
  const text = String(data.choices?.[0]?.message?.content ?? '').trim();
  if (!schema) {
    if (!text) throw new ProviderError('empty answer');
    return text;
  }
  const parsed = parseJsonLoose(text);
  if (!parsed || typeof parsed !== 'object') throw new ProviderError('answer was not valid JSON');
  return parsed;
}

// ─────────── the design assistant (tool use) ───────────
/** Tool schemas in the function-calling format, without keywords some providers reject. */
function cleanSchema(s) {
  if (Array.isArray(s)) return s.map(cleanSchema);
  if (!s || typeof s !== 'object') return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'additionalProperties' || k === '$schema') continue;
    out[k] = k === 'properties' ? Object.fromEntries(Object.entries(v).map(([n, d]) => [n, cleanSchema(d)])) : cleanSchema(v);
  }
  return out;
}
const toolsCache = new WeakMap();
function toFunctions(tools) {
  if (!toolsCache.has(tools)) {
    toolsCache.set(tools, tools.map((t) => {
      const params = cleanSchema(t.input_schema);
      const hasParams = params && Object.keys(params.properties ?? {}).length > 0;
      return { type: 'function', function: { name: t.name, description: t.description, ...(hasParams ? { parameters: params } : {}) } };
    }));
  }
  return toolsCache.get(tools);
}

const SKIP_SIGNATURE = 'skip_thought_signature_validator';
const textOf = (content) => content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n').trim();

/** Claude-format conversation → chat-completions messages. */
function toChat(system, messages, p) {
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
    if (m.role === 'assistant') {
      const uses = m.content.filter((b) => b?.type === 'tool_use');
      // Gemini 3+ needs its thought signatures back; turns written by another model get the documented placeholder.
      const signed = uses.some((b) => b.vela?.sig);
      const calls = uses.map((b, i) => {
        const sig = signed ? b.vela?.sig : i === 0 ? SKIP_SIGNATURE : undefined;
        return {
          id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
          ...(p.id === 'gemini' && sig ? { extra_content: { google: { thought_signature: sig } } } : {}),
        };
      });
      const text = textOf(m.content);
      out.push({ role: 'assistant', content: text || (calls.length ? null : '…'), ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      for (const b of m.content) {
        if (b?.type !== 'tool_result') continue;
        const c = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? textOf(b.content) : JSON.stringify(b.content ?? '');
        out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: (b.is_error ? 'Error: ' : '') + (c || 'Done.') });
      }
      const text = textOf(m.content);
      if (text) out.push({ role: 'user', content: text });
    }
  }
  return out;
}

const safeId = (id) => {
  const s = String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  return s.length >= 6 ? s.slice(0, 64) : `call_${crypto.randomBytes(9).toString('hex')}`;
};

/** One assistant step on a free provider, answered in the Claude Messages format. */
export async function freeAgent(p, system, tools, messages) {
  const body = { messages: toChat(system, messages, p), tools: toFunctions(tools), max_tokens: 16000 };
  const data = await complete(p, body, { tool_choice: 'auto' }, 240_000);
  const choice = data.choices?.[0];
  const msg = choice?.message;
  if (!msg) throw new ProviderError('no answer');
  const content = [];
  const text = typeof msg.content === 'string' ? msg.content.trim() : Array.isArray(msg.content) ? textOf(msg.content) : '';
  // `vela` marks blocks written by a free provider (stripped before anything goes to Claude).
  if (text) content.push({ type: 'text', text, vela: { p: p.id } });
  const seen = new Set();
  for (const c of msg.tool_calls ?? []) {
    let input = {};
    try { input = JSON.parse(c.function?.arguments || '{}') ?? {}; } catch { input = {}; }
    if (typeof input !== 'object' || Array.isArray(input)) input = {};
    let id = safeId(c.id);
    while (seen.has(id)) id = safeId('');
    seen.add(id);
    const sig = c.extra_content?.google?.thought_signature;
    content.push({ type: 'tool_use', id, name: String(c.function?.name ?? ''), input, vela: { p: p.id, ...(sig ? { sig } : {}) } });
  }
  if (!content.length) throw new ProviderError('empty answer');
  const usedTools = content.some((b) => b.type === 'tool_use');
  return {
    content,
    stop_reason: usedTools ? 'tool_use' : choice.finish_reason === 'length' ? 'max_tokens' : 'end_turn',
    model: data.model || p.model,
    provider: p.name,
    costUsd: 0,
  };
}

/** Removes the free-provider markers so a conversation can be sent to Claude. */
export function stripMarkers(messages) {
  return messages.map((m) => {
    if (m.role !== 'assistant' || !Array.isArray(m.content) || !m.content.some((b) => b?.vela)) return m;
    return { ...m, content: m.content.map((b) => { if (!b?.vela) return b; const { vela, ...rest } = b; return rest; }) };
  });
}
/** Whether the latest assistant turn was written by a free provider. */
export function lastTurnFree(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant') return Array.isArray(m.content) && m.content.some((b) => b?.vela);
  }
  return false;
}
