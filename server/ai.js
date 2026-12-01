// Claude-powered writing tools (auto-write, rewrite / translate, spelling & grammar).
// Each user connects their own Anthropic API key, stored encrypted. Requests are kept
// cheap: the economy tier (Claude Haiku 5.5) is the default, thinking is off / effort is
// low, only plain text is sent, a whole page is proofread in one request, identical
// requests are served from a cache, and every user has a monthly spending cap.
import { Router } from 'express';
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { one, run, now } from './db.js';
import { h, bad, cleanStr, HttpError, rateLimit } from './util.js';
import { requireUser } from './auth.js';

// Prices in USD per million tokens (input / output).
export const TIERS = {
  economy: { model: 'claude-haiku-5-5', label: 'Economy · Claude Haiku 5.5', input: 0.1, output: 0.5 },
  balanced: { model: 'claude-sonnet-5-5', label: 'Balanced · Claude Sonnet 5.5', input: 2, output: 10 },
  best: { model: 'claude-opus-5-5', label: 'Best · Claude Opus 5.5', input: 4, output: 20 },
};

// ─────────── key encryption (AES-256-GCM) ───────────
function encryptionKey() {
  let secret = process.env.APP_SECRET;
  if (!secret) {
    // Fallback: a random secret kept in the database (set APP_SECRET in production).
    const row = one("SELECT value FROM app_secrets WHERE name = 'ai'");
    if (row) secret = row.value;
    else {
      secret = crypto.randomBytes(32).toString('base64');
      run("INSERT INTO app_secrets (name, value) VALUES ('ai', ?)", secret);
    }
  }
  return crypto.createHash('sha256').update(secret).digest();
}
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}
function decrypt(blob) {
  const [iv, tag, data] = blob.split('.').map((x) => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

// ─────────── settings & usage ───────────
const month = () => new Date().toISOString().slice(0, 7);

function settings(userId) {
  let row = one('SELECT * FROM ai_settings WHERE user_id = ?', userId);
  if (!row) {
    run('INSERT INTO ai_settings (user_id, updated_at) VALUES (?, ?)', userId, now());
    row = one('SELECT * FROM ai_settings WHERE user_id = ?', userId);
  }
  if (row.usage_month !== month()) {
    run('UPDATE ai_settings SET usage_month = ?, requests = 0, input_tokens = 0, output_tokens = 0, cost_micro_usd = 0 WHERE user_id = ?', month(), userId);
    row = one('SELECT * FROM ai_settings WHERE user_id = ?', userId);
  }
  return row;
}

function publicSettings(row) {
  return {
    connected: !!row.key_enc,
    keyHint: row.key_hint,
    tier: row.tier,
    tiers: Object.fromEntries(Object.entries(TIERS).map(([k, t]) => [k, { label: t.label, input: t.input, output: t.output }])),
    monthlyCapUsd: row.monthly_cap_cents / 100,
    usage: {
      month: row.usage_month,
      requests: row.requests,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      costUsd: row.cost_micro_usd / 1e6,
    },
  };
}

function recordUsage(userId, tier, usage) {
  const t = TIERS[tier];
  const input = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
  const output = usage.output_tokens || 0;
  const micro = Math.ceil(((usage.input_tokens || 0) * t.input + (usage.cache_creation_input_tokens || 0) * t.input * 1.25 +
    (usage.cache_read_input_tokens || 0) * t.input * 0.1 + output * t.output));
  run('UPDATE ai_settings SET requests = requests + 1, input_tokens = input_tokens + ?, output_tokens = output_tokens + ?, cost_micro_usd = cost_micro_usd + ?, updated_at = ? WHERE user_id = ?',
    input, output, micro, now(), userId);
}

// ─────────── response cache (identical requests are free) ───────────
const cache = new Map();
const CACHE_TTL = 24 * 3600e3;
function cacheGet(k) {
  const e = cache.get(k);
  if (!e || e.at + CACHE_TTL < Date.now()) return undefined;
  return e.value;
}
function cacheSet(k, value) {
  cache.set(k, { value, at: Date.now() });
  if (cache.size > 1000) cache.delete(cache.keys().next().value);
}

// ─────────── calling Claude ───────────
const clients = new Map();
function clientFor(userId, keyEnc) {
  const hit = clients.get(userId);
  if (hit && hit.keyEnc === keyEnc) return hit.client;
  const client = new Anthropic({ apiKey: decrypt(keyEnc), maxRetries: 2, timeout: 60_000 });
  clients.set(userId, { keyEnc, client });
  return client;
}

function friendlyError(e) {
  if (e instanceof HttpError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new HttpError(400, 'Your Claude API key was rejected. Reconnect it in AI settings.');
  if (e instanceof Anthropic.PermissionDeniedError) return new HttpError(400, 'Your API key is not allowed to use this model. Try the Economy tier.');
  if (e instanceof Anthropic.NotFoundError) return new HttpError(400, 'This model is not available for your API key. Try another tier.');
  if (e instanceof Anthropic.RateLimitError) return new HttpError(429, 'Anthropic rate limit reached. Wait a moment and try again.');
  if (e instanceof Anthropic.BadRequestError) {
    const msg = String(e.message || '');
    if (/credit balance/i.test(msg)) return new HttpError(402, 'Your Anthropic account is out of credits. Add credits at platform.claude.com.');
    return new HttpError(400, 'Claude could not process this request.');
  }
  if (e instanceof Anthropic.APIConnectionError) return new HttpError(502, 'Could not reach Claude. Try again.');
  if (e instanceof Anthropic.APIError) return new HttpError(502, `Claude error (${e.status ?? 'unknown'}). Try again.`);
  return new HttpError(500, 'AI request failed');
}

/**
 * One Messages API call with the cheapest settings for the tier.
 * `schema` switches to structured JSON output.
 */
async function ask(user, { system, prompt, maxTokens, schema }) {
  const s = settings(user.id);
  if (!s.key_enc) throw new HttpError(400, 'Connect your Claude account in AI settings first.');
  if (s.cost_micro_usd >= s.monthly_cap_cents * 1e4) {
    throw new HttpError(402, `You reached your monthly AI budget ($${(s.monthly_cap_cents / 100).toFixed(2)}). Raise it in AI settings.`);
  }
  if (!rateLimit('ai:' + user.id, 30, 60e3)) throw new HttpError(429, 'Too many AI requests. Wait a minute.');
  const tier = TIERS[s.tier] ? s.tier : 'economy';
  const cacheKey = crypto.createHash('sha256').update(JSON.stringify([user.id, tier, system, prompt, schema ?? null])).digest('hex');
  const cached = cacheGet(cacheKey);
  if (cached !== undefined) return { result: cached, cached: true };

  const client = clientFor(user.id, s.key_enc);
  const params = {
    model: TIERS[tier].model,
    // max_tokens only caps the reply; you pay for the tokens actually generated.
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: prompt }],
    // Low effort for short copy-editing tasks; Haiku also runs with thinking off.
    output_config: { effort: 'low', ...(schema ? { format: jsonSchemaOutputFormat(schema) } : {}) },
    ...(tier === 'economy' ? { thinking: { type: 'disabled' } } : {}),
  };
  let response;
  try {
    if (tier === 'economy') {
      response = schema ? await client.messages.parse(params) : await client.messages.create(params);
    } else {
      // Sonnet / Opus: if a safety classifier declines, retry server-side on a fallback model.
      const beta = { ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
      response = schema ? await client.beta.messages.parse(beta) : await client.beta.messages.create(beta);
    }
  } catch (e) {
    throw friendlyError(e);
  }
  recordUsage(user.id, tier, response.usage);
  if (response.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this request.');
  let result;
  if (schema) {
    if (response.stop_reason === 'max_tokens' || !response.parsed_output) throw new HttpError(422, 'The text was too long to check in one go. Try fewer elements.');
    result = response.parsed_output;
  } else {
    result = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (!result) throw new HttpError(422, 'Claude returned an empty answer. Try rephrasing.');
  }
  cacheSet(cacheKey, result);
  return { result, cached: false };
}

const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

// ─────────── routes ───────────
export const aiRouter = Router();
aiRouter.use(requireUser);

aiRouter.get('/status', (req, res) => res.json(publicSettings(settings(req.user.id))));

aiRouter.post('/key', h(async (req, res) => {
  const apiKey = cleanStr(req.body?.apiKey, 300);
  if (!/^sk-ant-[\w-]{20,}$/.test(apiKey)) throw bad('That does not look like an Anthropic API key (it starts with sk-ant-).');
  if (!rateLimit('aikey:' + req.user.id, 10, 3600e3)) throw new HttpError(429, 'Too many attempts. Try again later.');
  // Verify the key with a free Models API call (no tokens are spent).
  try {
    await new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000 }).models.retrieve(TIERS.economy.model);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw bad('Anthropic rejected that key. Check it and try again.');
    throw friendlyError(e);
  }
  settings(req.user.id);
  run('UPDATE ai_settings SET key_enc = ?, key_hint = ?, updated_at = ? WHERE user_id = ?',
    encrypt(apiKey), `${apiKey.slice(0, 10)}…${apiKey.slice(-4)}`, now(), req.user.id);
  clients.delete(req.user.id);
  res.json(publicSettings(settings(req.user.id)));
}));

aiRouter.delete('/key', h(async (req, res) => {
  settings(req.user.id);
  run('UPDATE ai_settings SET key_enc = NULL, key_hint = NULL, updated_at = ? WHERE user_id = ?', now(), req.user.id);
  clients.delete(req.user.id);
  res.json(publicSettings(settings(req.user.id)));
}));

aiRouter.patch('/settings', h(async (req, res) => {
  settings(req.user.id);
  if (req.body?.tier && TIERS[req.body.tier]) run('UPDATE ai_settings SET tier = ? WHERE user_id = ?', req.body.tier, req.user.id);
  if (req.body?.monthlyCapUsd !== undefined) {
    const cents = Math.round(Math.min(1000, Math.max(0, Number(req.body.monthlyCapUsd) || 0)) * 100);
    run('UPDATE ai_settings SET monthly_cap_cents = ? WHERE user_id = ?', cents, req.user.id);
  }
  res.json(publicSettings(settings(req.user.id)));
}));

const STYLE = 'Reply with only the requested text: no preamble, no quotes around it, no markdown.';

const WRITE_KINDS = {
  heading: { brief: 'a short, punchy heading (max 8 words)', tokens: 60 },
  subheading: { brief: 'a one-line subheading (max 16 words)', tokens: 80 },
  paragraph: { brief: 'one short paragraph (40-70 words)', tokens: 220 },
  bullets: { brief: '3 to 5 concise bullet points, one per line, without bullet symbols', tokens: 250 },
  caption: { brief: 'a social media caption with 2-3 relevant hashtags', tokens: 160 },
  cta: { brief: 'a short call to action for a button (max 5 words)', tokens: 30 },
  quote: { brief: 'an inspiring one-sentence quote', tokens: 80 },
};

aiRouter.post('/write', h(async (req, res) => {
  const brief = cleanStr(req.body?.prompt, 1000);
  if (!brief) throw bad('Describe what to write.');
  const tone = cleanStr(req.body?.tone, 40) || 'friendly and professional';
  const context = clip(cleanStr(req.body?.context, 1500), 1500);
  if (req.body?.kind === 'slide') {
    const { result, cached } = await ask(req.user, {
      system: `You write presentation slide copy. Tone: ${tone}. Write in the language of the user's brief.`,
      prompt: `Write a slide about: ${brief}\nGive a title (max 8 words) and 3-5 short bullet points (max 12 words each).${context ? `\nOther text on the slide for context:\n${context}` : ''}`,
      maxTokens: 400,
      schema: {
        type: 'object',
        properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } },
        required: ['title', 'bullets'],
        additionalProperties: false,
      },
    });
    return res.json({ ...result, cached });
  }
  const k = WRITE_KINDS[req.body?.kind] ?? WRITE_KINDS.paragraph;
  const { result, cached } = await ask(req.user, {
    system: `You write copy for designs and presentations. Tone: ${tone}. Write in the language of the user's brief. ${STYLE}`,
    prompt: `Write ${k.brief} about: ${brief}${context ? `\nOther text in the design for context:\n${context}` : ''}`,
    maxTokens: k.tokens * 4,
  });
  res.json({ text: result, cached });
}));

const REWRITE_MODES = {
  shorter: 'Make it noticeably shorter while keeping the key message.',
  longer: 'Expand it a little with useful detail (about 1.5x the length).',
  formal: 'Make the tone more formal and professional.',
  casual: 'Make the tone more casual and conversational.',
  fun: 'Make it more playful and fun, adding at most one emoji.',
  simpler: 'Rewrite it in simpler words that a 12-year-old understands.',
  persuasive: 'Make it more persuasive and compelling.',
  continue: 'Continue the text with one or two more sentences in the same style. Return the full text including the original.',
};

aiRouter.post('/rewrite', h(async (req, res) => {
  const text = cleanStr(req.body?.text, 6000);
  if (!text) throw bad('Nothing to rewrite.');
  const mode = String(req.body?.mode || '');
  const lang = cleanStr(req.body?.language, 40);
  let instruction = REWRITE_MODES[mode];
  if (mode === 'translate') {
    if (!lang) throw bad('Choose a language.');
    instruction = `Translate it into ${lang}. Keep line breaks.`;
  }
  if (!instruction) throw bad('Unknown rewrite mode.');
  const { result, cached } = await ask(req.user, {
    system: `You edit short texts in a design app. Keep line breaks and the original language unless asked to translate. ${STYLE}`,
    prompt: `${instruction}\n\nText:\n${text}`,
    maxTokens: Math.min(4000, Math.ceil(text.length / 2) + 300),
  });
  res.json({ text: result, cached });
}));

aiRouter.post('/proofread', h(async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 200) : [];
  const clean = items
    .map((it) => ({ id: cleanStr(it?.id, 64), text: typeof it?.text === 'string' ? it.text.slice(0, 4000) : '' }))
    .filter((it) => it.id && it.text.trim());
  if (!clean.length) return res.json({ fixes: [], cached: true });
  const total = clean.reduce((a, it) => a + it.text.length, 0);
  if (total > 20000) throw bad('Too much text to check at once. Check one page at a time.');
  // One request for the whole page, with compact numbered input.
  const numbered = clean.map((it, i) => `[${i}] ${it.text}`).join('\n');
  const { result, cached } = await ask(req.user, {
    system: 'You are a meticulous proofreader. Fix only spelling, grammar and punctuation mistakes. Keep wording, meaning, tone, language, capitalisation style and line breaks. Do not rephrase correct text.',
    prompt: `Proofread each numbered text. Return only the texts you changed, with their number and the full corrected text.\n\n${numbered}`,
    maxTokens: Math.min(16000, Math.ceil(total / 2) + 500),
    schema: {
      type: 'object',
      properties: {
        fixes: {
          type: 'array',
          items: {
            type: 'object',
            properties: { n: { type: 'integer' }, text: { type: 'string' } },
            required: ['n', 'text'],
            additionalProperties: false,
          },
        },
      },
      required: ['fixes'],
      additionalProperties: false,
    },
  });
  const fixes = (result.fixes || [])
    .filter((f) => clean[f.n] && f.text && f.text !== clean[f.n].text)
    .map((f) => ({ id: clean[f.n].id, before: clean[f.n].text, text: f.text }));
  res.json({ fixes, cached });
}));
