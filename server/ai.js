// AI writing tools (auto-write, rewrite / translate, spelling & grammar) and the design assistant.
// People without their own Claude key use free AI services (see freeai.js), the site's optional
// shared Claude key, or on-device AI in the browser. Claude requests are kept cheap: effort is
// low, only plain text is sent, a whole page is proofread in one request, identical
// requests are served from a cache, and every user has a monthly spending cap.
import { Router } from 'express';
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { one, run, now } from './db.js';
import { h, bad, cleanStr, HttpError, rateLimit } from './util.js';
import { requireUser } from './auth.js';
import { freeConfigured, freeUp, freeLabel, runFree, freeAsk, freeAgent, stripMarkers, lastTurnFree } from './freeai.js';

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

// ─────────── shared key: free AI for everyone with an account ───────────
// The site owner can set SHARED_ANTHROPIC_KEY. Users who haven't connected their own key then use it,
// on the cheapest tier, within hard limits: a monthly total for the whole site and a daily amount
// per user. When it isn't set, a limit is reached, or its account can't pay, the browser falls back
// to free on-device AI.
const envNum = (name, def) => {
  const v = process.env[name];
  return v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : def;
};
const SHARED_KEY = (process.env.SHARED_ANTHROPIC_KEY || '').trim();
const SHARED_MONTHLY_MICRO = Math.round(envNum('SHARED_AI_MONTHLY_USD', 2) * 1e6);
const SHARED_DAILY_MICRO = Math.round(envNum('SHARED_AI_USER_DAILY_USD', 0.05) * 1e6);
const SHARED_TIER = TIERS[process.env.SHARED_AI_TIER] ? process.env.SHARED_AI_TIER : 'economy';
let sharedClientObj = null;
let sharedDownUntil = 0; // the shared key's account had a billing / auth problem

const today = () => new Date().toISOString().slice(0, 10);
function sharedSpent(period) {
  return one('SELECT cost_micro_usd FROM ai_shared_usage WHERE period = ?', period)?.cost_micro_usd ?? 0;
}
function addShared(period, micro) {
  run(`INSERT INTO ai_shared_usage (period, cost_micro_usd, requests) VALUES (?, ?, 1)
       ON CONFLICT(period) DO UPDATE SET cost_micro_usd = cost_micro_usd + excluded.cost_micro_usd, requests = requests + 1`, period, micro);
}
/** Why the shared key can't be used right now (null = it can). A design-assistant run that already
 *  started may go a little over the daily allowance so it isn't cut off halfway; the monthly cap is hard. */
function sharedBlock(userId, continuing = false) {
  if (!SHARED_KEY) return { reason: 'none', message: 'Free cloud AI is not set up on this site.' };
  if (Date.now() < sharedDownUntil) return { reason: 'down', message: 'Free cloud AI is unavailable right now.' };
  if (sharedSpent(`m:${month()}`) >= SHARED_MONTHLY_MICRO) return { reason: 'month', message: 'This month\'s free cloud AI allowance is used up.' };
  if (sharedSpent(`u:${userId}:${today()}`) >= SHARED_DAILY_MICRO * (continuing ? 1.5 : 1)) return { reason: 'daily', message: 'You used today\'s free cloud AI allowance.' };
  return null;
}
function unavailable(why) {
  return new HttpError(503, `${why.message} Using free on-device AI instead.`, { code: 'ai_unavailable', reason: why.reason });
}

// Free AI services (Gemini, Groq, ...): a fair share per person per day, counted in requests.
const FREE_DAILY = Math.max(1, Math.round(envNum('FREE_AI_USER_DAILY_REQUESTS', 100)));
const freeUsedToday = (userId) => one('SELECT requests FROM ai_shared_usage WHERE period = ?', `f:${userId}:${today()}`)?.requests ?? 0;
function freeBlock(userId, continuing) {
  if (!freeConfigured()) return { reason: 'none', message: 'Free cloud AI is not set up on this site.' };
  if (!freeUp().length) return { reason: 'down', message: 'The free AI services are busy right now.' };
  // An assistant answer already under way may go a little over, so it isn't cut off halfway.
  if (freeUsedToday(userId) >= FREE_DAILY * (continuing ? 1.5 : 1)) return { reason: 'daily', message: 'You used today\'s free cloud AI allowance.' };
  return null;
}

function ownAI(user, s) {
  if (s.cost_micro_usd >= s.monthly_cap_cents * 1e4) {
    throw new HttpError(402, `You reached your monthly AI budget ($${(s.monthly_cap_cents / 100).toFixed(2)}). Raise it in AI settings.`);
  }
  return { source: 'own', tier: TIERS[s.tier] ? s.tier : 'economy', client: clientFor(user.id, s.key_enc) };
}
function sharedAI() {
  sharedClientObj ??= new Anthropic({ apiKey: SHARED_KEY, maxRetries: 2, timeout: 60_000 });
  return { source: 'shared', tier: SHARED_TIER, client: sharedClientObj };
}

/**
 * Runs an AI request on the best AI this user can use: their own Claude key, then the free AI
 * services, then the site's shared Claude key. When none is available the client is told to use
 * free on-device AI instead (503 ai_unavailable).
 * `run.claude(ai)` and `run.free(provider)` do the request; `opts.continuing` marks a later step of
 * an assistant answer, and `opts.claude === false` rules out the shared Claude key.
 */
async function withAI(user, opts, run) {
  const s = settings(user.id);
  if (s.key_enc) {
    const ai = ownAI(user, s);
    try { return await run.claude(ai); } catch (e) { throw failAI(ai, e); }
  }
  const tryShared = async () => {
    const ai = sharedAI();
    try { return await run.claude(ai); } catch (e) { throw failAI(ai, e); }
  };
  const sharedWhy = opts.claude === false ? { reason: 'none', message: 'Free cloud AI is unavailable right now.' } : sharedBlock(user.id, opts.continuing);
  // A step of an answer that Claude started stays with Claude.
  if (opts.preferClaude && !sharedWhy) return tryShared();
  const freeWhy = freeBlock(user.id, opts.continuing);
  if (!freeWhy) {
    const r = await runFree(run.free);
    if (r) {
      addShared(`f:${user.id}:${today()}`, 0);
      return r.result;
    }
  }
  if (!sharedWhy) return tryShared();
  const why = freeConfigured() ? (freeWhy ?? { reason: 'down', message: 'The free AI services are busy right now.' }) : sharedWhy;
  throw unavailable(why);
}

/** Billing / key problems of the shared key's account make everyone fall back for a while. */
function sharedAccountProblem(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return true;
  if (e instanceof Anthropic.RateLimitError) return e.error?.error?.details?.error_code === 'enforced_spend_limit_reached';
  if (e instanceof Anthropic.APIError && (e.status === 402 || e.error?.error?.type === 'billing_error')) return true;
  return e instanceof Anthropic.BadRequestError && /credit balance/i.test(String(e.message || ''));
}
function failAI(ai, e) {
  if (ai.source === 'shared' && sharedAccountProblem(e)) {
    friendlyError(e); // logs Anthropic's message
    sharedDownUntil = Date.now() + 15 * 60e3;
    return unavailable({ reason: 'down', message: 'Free cloud AI is unavailable right now.' });
  }
  return friendlyError(e);
}

const usageMicro = (tier, usage) => {
  const t = TIERS[tier];
  return Math.ceil((usage.input_tokens || 0) * t.input + (usage.cache_creation_input_tokens || 0) * t.input * 1.25 +
    (usage.cache_read_input_tokens || 0) * t.input * 0.1 + (usage.output_tokens || 0) * t.output);
};
function recordAIUsage(userId, ai, usage) {
  if (ai.source === 'own') return recordUsage(userId, ai.tier, usage);
  const micro = usageMicro(ai.tier, usage);
  addShared(`m:${month()}`, micro);
  addShared(`u:${userId}:${today()}`, micro);
}

function sharedInfo(userId) {
  const why = sharedBlock(userId);
  return {
    configured: !!SHARED_KEY,
    available: !why,
    reason: why?.reason ?? null,
    label: TIERS[SHARED_TIER].label,
    todayLeftPct: SHARED_DAILY_MICRO ? Math.max(0, Math.round(100 - (sharedSpent(`u:${userId}:${today()}`) / SHARED_DAILY_MICRO) * 100)) : 0,
  };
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

const NO_CREDIT = 'Your Anthropic API account has no credit left. API use is billed separately from Claude.ai plans (Free, Pro, Max): add credit at platform.claude.com → Settings → Billing, in the same organization as your API key. New credit can take a few minutes to apply.';

function friendlyError(e) {
  if (e instanceof HttpError) return e;
  if (e instanceof Anthropic.APIError) {
    // Log what Anthropic said (never the key) so problems can be diagnosed from the server logs.
    console.warn(`[ai] Anthropic ${e.status ?? '-'} ${e.error?.error?.type ?? ''}: ${String(e.error?.error?.message ?? e.message ?? '').slice(0, 200)}`);
  }
  if (e instanceof Anthropic.AuthenticationError) return new HttpError(400, 'Your Claude API key was rejected. Reconnect it in AI settings.');
  if (e instanceof Anthropic.PermissionDeniedError) return new HttpError(400, 'Your API key is not allowed to use this model. Try the Economy tier.');
  if (e instanceof Anthropic.NotFoundError) return new HttpError(400, 'This model is not available for your API key. Try another tier.');
  if (e instanceof Anthropic.RateLimitError) {
    if (e.error?.error?.details?.error_code === 'enforced_spend_limit_reached') {
      return new HttpError(402, 'Your Anthropic account reached its monthly spend limit. Raise it at platform.claude.com → Settings → Limits.');
    }
    return new HttpError(429, 'Anthropic rate limit reached. Wait a moment and try again.');
  }
  if (e instanceof Anthropic.APIError && (e.status === 402 || e.error?.error?.type === 'billing_error')) {
    return new HttpError(402, 'Anthropic could not bill your account. Check your payment method and credit at platform.claude.com → Settings → Billing.');
  }
  if (e instanceof Anthropic.BadRequestError) {
    const msg = String(e.message || '');
    if (/credit balance/i.test(msg)) return new HttpError(402, NO_CREDIT);
    return new HttpError(400, 'Claude could not process this request.');
  }
  if (e instanceof Anthropic.APIConnectionError) return new HttpError(502, 'Could not reach Claude. Try again.');
  if (e instanceof Anthropic.APIError) return new HttpError(502, `Claude error (${e.status ?? 'unknown'}). Try again.`);
  return new HttpError(500, 'AI request failed');
}

async function ask(user, q) {
  if (!rateLimit('ai:' + user.id, 30, 60e3)) throw new HttpError(429, 'Too many AI requests. Wait a minute.');
  const s = settings(user.id);
  const cacheKey = crypto.createHash('sha256').update(JSON.stringify([user.id, s.key_enc ? s.tier : 'free', q.system, q.prompt, q.schema ?? null])).digest('hex');
  const cached = cacheGet(cacheKey);
  if (cached !== undefined) return { result: cached, cached: true };
  const result = await withAI(user, {}, { claude: (ai) => askClaude(user, ai, q), free: (p) => freeAsk(p, q) });
  cacheSet(cacheKey, result);
  return { result, cached: false };
}

/**
 * One Messages API call with the cheapest settings for the tier.
 * `schema` switches to structured JSON output.
 */
async function askClaude(user, ai, { system, prompt, maxTokens, schema }) {
  const tier = ai.tier;
  const client = ai.client;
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
  if (tier === 'economy') {
    response = schema ? await client.messages.parse(params) : await client.messages.create(params);
  } else {
    // Sonnet / Opus: if a safety classifier declines, retry server-side on a fallback model.
    const beta = { ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
    response = schema ? await client.beta.messages.parse(beta) : await client.beta.messages.create(beta);
  }
  recordAIUsage(user.id, ai, response.usage);
  if (response.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this request.');
  if (schema) {
    if (response.stop_reason === 'max_tokens' || !response.parsed_output) throw new HttpError(422, 'The text was too long to check in one go. Try fewer elements.');
    return response.parsed_output;
  }
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!text) throw new HttpError(422, 'Claude returned an empty answer. Try rephrasing.');
  return text;
}

const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

// ─────────── routes ───────────
export const aiRouter = Router();
aiRouter.use(requireUser);

function freeInfo(userId) {
  const why = freeBlock(userId, false);
  const used = freeUsedToday(userId);
  return { configured: freeConfigured(), available: !why, reason: why?.reason ?? null, label: freeLabel(), left: Math.max(0, FREE_DAILY - used), limit: FREE_DAILY };
}

function statusFor(userId) {
  const s = settings(userId);
  const shared = sharedInfo(userId);
  const free = freeInfo(userId);
  const mode = s.key_enc ? 'own' : free.available ? 'free' : shared.available ? 'shared' : 'local';
  return { ...publicSettings(s), shared, free, mode };
}

aiRouter.get('/status', (req, res) => res.json(statusFor(req.user.id)));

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
  res.json(statusFor(req.user.id));
}));

aiRouter.delete('/key', h(async (req, res) => {
  settings(req.user.id);
  run('UPDATE ai_settings SET key_enc = NULL, key_hint = NULL, updated_at = ? WHERE user_id = ?', now(), req.user.id);
  clients.delete(req.user.id);
  res.json(statusFor(req.user.id));
}));

aiRouter.patch('/settings', h(async (req, res) => {
  settings(req.user.id);
  if (req.body?.tier && TIERS[req.body.tier]) run('UPDATE ai_settings SET tier = ? WHERE user_id = ?', req.body.tier, req.user.id);
  if (req.body?.monthlyCapUsd !== undefined) {
    const cents = Math.round(Math.min(1000, Math.max(0, Number(req.body.monthlyCapUsd) || 0)) * 100);
    run('UPDATE ai_settings SET monthly_cap_cents = ? WHERE user_id = ?', cents, req.user.id);
  }
  res.json(statusFor(req.user.id));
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

// ─────────── design assistant (Claude builds and edits the design) ───────────
// The browser runs the loop: it sends the conversation here, this route makes one Messages API
// call with the editing tools, and the browser carries out the tool calls on the live design and
// sends the results back. The API key never leaves the server.
const LAYOUTS = ['title', 'titleContent', 'twoContent', 'comparison', 'section', 'imageLeft', 'imageRight', 'fullImage', 'quote', 'bigNumber', 'threeColumns', 'agenda', 'team', 'closing', 'blank'];
const PAGE_STYLES = ['rise', 'fade', 'pan', 'pop', 'blur', 'baseline', 'stomp', 'bounce', 'tumble', 'type', 'neon', 'spring'];
const TRANSITIONS = ['none', 'fade', 'fadeBlack', 'morph', 'slide', 'push', 'cover', 'reveal', 'wipe', 'split', 'zoom', 'zoomOut', 'iris', 'blur', 'flip', 'cube', 'stack', 'rotate', 'glitch'];
const hex = (what) => ({ type: 'string', description: `${what} as a hex colour, e.g. #1e293b` });

const AGENT_SYSTEM = `You are the design assistant inside Vela Studio, an editor for presentations, social posts and other designs. You see the user's design as text and change it with tools; the user watches the canvas update while you work.

How to work:
- Act instead of asking. Make sensible choices and use the tools; ask a question only when a request can't be interpreted at all.
- Each user message starts with the current state of the design: pages, element ids, positions (pixels from the page's top-left), sizes, text and styles. Use those ids. If you need fresh ids after big changes, call get_design.
- Batch your work: many slides in one create_slides call, many changes in one edit_elements call.
- New presentation: call create_slides once with every slide and a theme. Use position "replace_all" when the design is empty (a single blank page) or the user asks for a new presentation, otherwise add slides with "end" or "after_current". Then call animate with a style (unless the user doesn't want animation).
- Editing: change only what the user asked for and keep everything else (text, layout, colours, positions) as it is.
- Good slides: titles under 8 words, at most 5 bullet points of under 12 words each, one idea per slide, varied layouts, speaker notes with what to say. Give every layout that has an image an image_query of 2-4 concrete English words.
- Good themes: a dark background (e.g. #0f172a) with light text, or a light one with a strong accent colour. Font pairs that work: Poppins + Inter, Playfair Display + Source Sans 3, Montserrat + Open Sans, DM Serif Display + DM Sans, Space Grotesk + Inter.
- Keep everything inside the page and don't let elements overlap by accident.
- Write in the language the user writes in, unless they ask for another one.
- If a tool reports an error, fix the input and try again.
- When you're done, reply with one or two short plain sentences saying what you changed. No markdown.`;

const AGENT_TOOLS = [
  {
    name: 'get_design',
    description: 'Returns the current state of the whole design as text: size, pages, every element with its id, position, size, text and style, plus animations. Call this when you need up-to-date ids or positions after making changes.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'create_slides',
    description: 'Creates new, professionally laid out slides from content. Each slide uses a layout and your text is placed into its title / subtitle / body / image slots; image slots get a free stock photo found with image_query. Use this to build a presentation or to add slides.',
    input_schema: {
      type: 'object',
      properties: {
        position: { type: 'string', enum: ['replace_all', 'end', 'after_current'], description: 'replace_all: the new slides replace every page; end: add after the last page; after_current: add after the page the user is on.' },
        theme: {
          type: 'object',
          description: 'Look of the new slides. Leave out to match the existing pages.',
          properties: {
            background: hex('Page background'),
            background2: hex('Optional second background colour for a gradient'),
            accent: hex('Accent colour for highlights and decorations'),
            heading_font: { type: 'string', description: 'Google Font for titles, e.g. Poppins' },
            body_font: { type: 'string', description: 'Google Font for body text, e.g. Inter' },
          },
          additionalProperties: false,
        },
        slides: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              layout: { type: 'string', enum: LAYOUTS, description: 'title: cover. titleContent: title + bullets. twoContent / comparison / threeColumns / team: columns. section: section divider with a number. imageLeft / imageRight / fullImage: photo + text. quote: a quote (body) and its author (caption). bigNumber: a statistic. agenda: numbered list. closing: thank-you slide.' },
              title: { type: 'string' },
              subtitle: { type: 'string' },
              body: { type: 'string', description: 'Main text. For bullet points, one point per line without bullet symbols.' },
              columns: {
                type: 'array',
                description: 'For twoContent, comparison and threeColumns (heading + text per column) and team (heading = name, text = role, image_query = photo).',
                items: {
                  type: 'object',
                  properties: { heading: { type: 'string' }, text: { type: 'string' }, image_query: { type: 'string' } },
                  required: ['heading'],
                  additionalProperties: false,
                },
              },
              number: { type: 'string', description: 'For bigNumber (e.g. "87%") and section (e.g. "02").' },
              caption: { type: 'string', description: 'Quote author, photo caption, or source of a statistic.' },
              image_query: { type: 'string', description: '2-4 concrete English words describing the photo, e.g. "team meeting office".' },
              notes: { type: 'string', description: 'Speaker notes.' },
            },
            required: ['layout', 'title'],
            additionalProperties: false,
          },
        },
      },
      required: ['position', 'slides'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_elements',
    description: 'Changes existing elements by id: text, font, size, colours, alignment, lists, position, size, rotation, opacity, photo, or deletes them. Use this for any edit to what is already on the pages. Only include the fields you want to change.',
    input_schema: {
      type: 'object',
      properties: {
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              delete: { type: 'boolean' },
              text: { type: 'string', description: 'New text; one line per paragraph or bullet point.' },
              font: { type: 'string' },
              font_size: { type: 'number' },
              bold: { type: 'boolean' },
              italic: { type: 'boolean' },
              color: hex('Text colour (or the colour of a line or icon)'),
              align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
              list: { type: 'string', enum: ['none', 'bullet', 'number'] },
              fill: hex('Shape fill'),
              x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
              rotation: { type: 'number', description: 'Degrees' },
              opacity: { type: 'number', description: '0 to 1' },
              image_query: { type: 'string', description: 'For images: replace the photo with a stock photo matching these words.' },
            },
            required: ['id'],
            additionalProperties: false,
          },
        },
      },
      required: ['edits'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_elements',
    description: 'Adds text boxes, shapes, photos or lines to one page at exact positions (pixels from the top-left). Use it for content create_slides layouts don\'t cover.',
    input_schema: {
      type: 'object',
      properties: {
        page: { type: 'integer', description: 'Page number, starting at 1.' },
        elements: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['text', 'shape', 'image', 'line'] },
              x: { type: 'number' }, y: { type: 'number' },
              width: { type: 'number', description: 'Width (for lines: length).' },
              height: { type: 'number' },
              rotation: { type: 'number' },
              text: { type: 'string', description: 'Text, or the label inside a shape.' },
              font: { type: 'string' }, font_size: { type: 'number' }, bold: { type: 'boolean' },
              color: hex('Text or line colour'),
              align: { type: 'string', enum: ['left', 'center', 'right'] },
              list: { type: 'string', enum: ['none', 'bullet', 'number'] },
              shape: { type: 'string', description: 'For shapes: rect, roundRect, ellipse, triangle, diamond, star, hexagon, arrowRight, chevron, speech, heart, blob1, wave, check, …' },
              fill: hex('Shape fill'),
              image_query: { type: 'string', description: 'For images: words describing the stock photo.' },
              arrow: { type: 'boolean', description: 'For lines: put an arrowhead at the end.' },
            },
            required: ['type', 'x', 'y', 'width'],
            additionalProperties: false,
          },
        },
      },
      required: ['page', 'elements'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_pages',
    description: 'Page-level changes: delete, duplicate or move pages, set a background (colour, gradient or photo), speaker notes, transition, layout, duration or name. Page numbers refer to the order before this call.',
    input_schema: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['delete', 'duplicate', 'move', 'background', 'notes', 'transition', 'layout', 'duration', 'rename'] },
              page: { type: 'integer', description: 'Page number, starting at 1.' },
              to: { type: 'integer', description: 'For move: the new position (1 = first).' },
              color: hex('For background'),
              color2: hex('For background: second colour of a gradient'),
              image_query: { type: 'string', description: 'For background: words describing a background photo.' },
              notes: { type: 'string' },
              transition: { type: 'string', enum: TRANSITIONS },
              layout: { type: 'string', enum: LAYOUTS, description: 'Re-arranges the page\'s existing text and images into this layout.' },
              seconds: { type: 'number', description: 'For duration.' },
              name: { type: 'string' },
            },
            required: ['action', 'page'],
            additionalProperties: false,
          },
        },
      },
      required: ['actions'],
      additionalProperties: false,
    },
  },
  {
    name: 'animate',
    description: 'Adds animations. A style animates everything on each chosen page in reading order; element effects target single elements by id. Can also set page transitions. Call it after creating slides, or when the user asks for (less) animation.',
    input_schema: {
      type: 'object',
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers; leave empty for every page.' },
        remove: { type: 'boolean', description: 'Remove the existing animations on those pages first (alone: just remove).' },
        style: { type: 'string', enum: PAGE_STYLES },
        transition: { type: 'string', enum: TRANSITIONS, description: 'Transition into each of those pages.' },
        elements: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              kind: { type: 'string', enum: ['entrance', 'emphasis', 'exit', 'motion'] },
              effect: { type: 'string', description: 'Preset id, e.g. entrance: fade, rise, pan, fly, pop, zoom, bounce, wipe, blur, typewriter, letters, words; emphasis: pulse, shake, wobble, grow, glow, float; exit: fade, sink, zoom, wipe; motion: arc, circle, wave, zigzag.' },
              start: { type: 'string', enum: ['on_click', 'with_previous', 'after_previous'] },
              delay_ms: { type: 'number' },
              duration_ms: { type: 'number' },
            },
            required: ['id', 'effect'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_theme',
    description: 'Restyles pages consistently in one go: background, fonts for headings and body text, text colour and accent colour. Use it for requests like "make it dark", "use a blue theme" or "change the fonts".',
    input_schema: {
      type: 'object',
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers; leave empty for every page.' },
        background: hex('Background'),
        background2: hex('Second background colour for a gradient'),
        text_color: hex('Main text colour'),
        accent: hex('Accent colour (decorations, numbers, highlights)'),
        heading_font: { type: 'string' },
        body_font: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
];

/** Thinking depth per tier: medium keeps decks good without spending much. */
const AGENT_EFFORT = { economy: 'medium', balanced: 'medium', best: 'medium' };

function checkAgentMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 160) throw bad('Invalid conversation.');
  if (JSON.stringify(messages).length > 900_000) throw bad('This conversation is too long. Start a new chat.');
  if (messages[0]?.role !== 'user') throw bad('Invalid conversation.');
  for (const m of messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) throw bad('Invalid conversation.');
    if (typeof m.content !== 'string' && !Array.isArray(m.content)) throw bad('Invalid conversation.');
  }
}

aiRouter.post('/agent', h(async (req, res) => {
  const messages = req.body?.messages;
  checkAgentMessages(messages);
  if (!rateLimit('aiagent:' + req.user.id, 40, 60e3)) throw new HttpError(429, 'Too many AI steps. Wait a minute.');
  // A later step of an answer (tool results going back) rather than a new request.
  const last = messages[messages.length - 1];
  const continuing = Array.isArray(last.content) && last.content.some((b) => b?.type === 'tool_result');
  const fromFree = continuing && lastTurnFree(messages);
  const out = await withAI(req.user, {
    continuing,
    // Claude expects its own thinking before the tool calls it continues, so a free provider's run stays with free providers.
    claude: !fromFree,
    preferClaude: continuing && !fromFree,
  }, {
    claude: (ai) => agentClaude(req.user, ai, stripMarkers(messages)),
    free: (p) => freeAgent(p, AGENT_SYSTEM, AGENT_TOOLS, messages),
  });
  res.json(out);
}));

async function agentClaude(user, ai, messages) {
  const tier = ai.tier;
  const params = {
    model: TIERS[tier].model,
    max_tokens: 16000,
    // Stable system prompt and tools first, so every step reads them (and the conversation so far) from cache.
    system: [{ type: 'text', text: AGENT_SYSTEM, cache_control: { type: 'ephemeral' } }],
    tools: AGENT_TOOLS,
    messages,
    cache_control: { type: 'ephemeral' },
    output_config: { effort: AGENT_EFFORT[tier] },
    // Sonnet / Opus: if a safety classifier declines, the API retries on a fallback model.
    ...(tier === 'economy' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
  };
  const response = await ai.client.beta.messages.create(params, { timeout: 300_000 });
  recordAIUsage(user.id, ai, response.usage);
  if (response.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this request.');
  const t = TIERS[tier];
  const u = response.usage;
  const costUsd = ((u.input_tokens || 0) * t.input + (u.cache_creation_input_tokens || 0) * t.input * 1.25 + (u.cache_read_input_tokens || 0) * t.input * 0.1 + (u.output_tokens || 0) * t.output) / 1e6;
  return { content: response.content, stop_reason: response.stop_reason, model: response.model, costUsd, provider: 'Claude' };
}
