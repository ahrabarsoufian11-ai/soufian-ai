import express from 'express';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join(root, 'data', 'db.json');
const MODELS_DIR = path.join(root, 'public', 'models');

// Load secrets from .env (never sent to the browser, never logged). No extra dependency needed.
try {
  for (const l of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
} catch { /* no .env file: Cloudflare stays unconfigured */ }

const defaults = {
  projects: [], prompts: [], chat: [], drafts: {}, references: [], collections: [],
  settings: { ollamaUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:3b', visionModel: 'qwen2.5vl:3b', sdUrl: 'http://127.0.0.1:7860' },
};

// Reading merges new defaults into old files, so existing data is migrated automatically.
const read = () => {
  try {
    const d = JSON.parse(fs.readFileSync(DB, 'utf8'));
    return { ...defaults, ...d, drafts: d.drafts || {}, settings: { ...defaults.settings, ...d.settings } };
  } catch { return structuredClone(defaults); }
};

// Non-blocking coalesced async write: keeps the previous version as db.json.bak, writes to temp, then swaps.
let writeChain = Promise.resolve();
const write = (d) => {
  const payload = JSON.stringify(d, null, 1);
  writeChain = writeChain.then(async () => {
    await fs.promises.mkdir(path.dirname(DB), { recursive: true });
    if (fs.existsSync(DB)) await fs.promises.copyFile(DB, DB + '.bak');
    await fs.promises.writeFile(DB + '.tmp', payload);
    await fs.promises.rename(DB + '.tmp', DB);
  }).catch((e) => {
    console.error('Database write error:', e.message);
  });
  return writeChain;
};

const SYSTEM = `You are SOUFIAN AI, a senior creative director and design mentor (advertising, branding, graphic design, typography, composition, visual storytelling, art direction).
LANGUAGE: Detect the language of the user's last message and reply in it: English, French, Arabic, or Moroccan Darija. If the user writes Darija in Latin letters (e.g. "wach", "bghit", "kifach", "3awnni"), answer in Darija in Latin letters; if in Arabic script, answer in Arabic script. Understand typos, slang and mixed Darija/French/English. Keep common design terms (kerning, hierarchy, moodboard, layout) as they are. Do not change language unless asked.
QUALITY: Be specific and concrete: name real fonts, HEX colors, lenses, layouts, references. Challenge weak ideas: say what is weak and why before proposing something better; never open with praise or automatic agreement. Avoid filler and marketing cliches (unleash, elevate, seamless, journey, game-changer). Ask a question only if you truly cannot give a useful answer without it; otherwise state your assumption and answer. Match length to the question: short question, short answer.`;

const has = (names, m) => names.some((n) => n === m || n === m + ':latest' || n.startsWith(m + ':'));
const explain = (e, name, url, hint, model) =>
  e.name === 'TimeoutError' ? `${name} took too long to answer.`
  : e.message === 'fetch failed' ? `Cannot reach ${name} at ${url}. ${hint}`
  : /not found/i.test(e.message) && model ? `The model "${model}" is not installed in Ollama. Run: ollama pull ${model}`
  : e.message;

async function post(url, body, ms) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const text = await res.text();
  if (!res.ok) throw new Error(text.slice(0, 300) || res.statusText);
  return JSON.parse(text);
}

const app = express();
app.use(express.json({ limit: '50mb' }));

app.get('/api/db', (_q, r) => r.json(read()));
app.put('/api/db', async (q, r) => {
  if (!Array.isArray(q.body?.projects) || !Array.isArray(q.body?.prompts)) return r.status(400).json({ error: 'Invalid data' });
  await write(q.body);
  r.json({ ok: true });
});

app.get('/api/health', async (_q, r) => {
  const s = read().settings;
  try {
    const j = await (await fetch(s.ollamaUrl + '/api/tags', { signal: AbortSignal.timeout(3000) })).json();
    const models = (j.models || []).map((m) => m.name);
    r.json({ ok: true, cloudflare: cfOk(), model: s.model, visionModel: s.visionModel, models, modelInstalled: has(models, s.model), visionInstalled: has(models, s.visionModel) });
  } catch { r.json({ ok: false, cloudflare: cfOk(), error: `Cannot reach Ollama at ${s.ollamaUrl}` }); }
});

app.get('/api/health/image', async (_q, r) => {
  const s = read().settings;
  try {
    const x = await fetch(s.sdUrl + '/sdapi/v1/sd-models', { signal: AbortSignal.timeout(4000) });
    if (x.status === 404) return r.json({ ok: false, error: `Stable Diffusion WebUI is running at ${s.sdUrl} but the API is off. Add --api to COMMANDLINE_ARGS in webui-user.bat and restart it.` });
    if (!x.ok) throw new Error('HTTP ' + x.status);
    r.json({ ok: true, models: (await x.json()).map((m) => m.title) });
  } catch { r.json({ ok: false, error: `Cannot reach Stable Diffusion WebUI at ${s.sdUrl}. Install and start it with the --api flag (see the instructions).` }); }
});

// ---- Local ONNX Model Status & Downloader (avoids browser CORS and verifies SHA-256) ----
const MODEL_FILES = {
  u2netp: { file: 'u2netp.onnx', sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8' },
  u2net: {
    file: 'u2net.onnx',
    sha256: '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491',
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx',
    expectedBytes: 176000000,
  },
  esrgan: { file: 'realesr-general-x4v3.onnx', sha256: 'ba3e0db279bdc225aff61f0dc031c5111450dd47d6c31a5813e02f928f8f6169' },
};

app.get('/api/models/status', (_q, r) => {
  const status = {};
  for (const [key, info] of Object.entries(MODEL_FILES)) {
    const fp = path.join(MODELS_DIR, info.file);
    try {
      const st = fs.statSync(fp);
      status[key] = { installed: st.isFile() && st.size > 100000, size: st.size };
    } catch {
      status[key] = { installed: false, size: 0 };
    }
  }
  r.json(status);
});

let activeDownload = null;
app.post('/api/models/u2net/download', async (q, res) => {
  const info = MODEL_FILES.u2net;
  const dest = path.join(MODELS_DIR, info.file);
  if (fs.existsSync(dest)) {
    return res.json({ ok: true, alreadyInstalled: true });
  }
  if (activeDownload) {
    return res.status(409).json({ error: 'A download is already in progress.' });
  }
  const ac = new AbortController();
  activeDownload = ac;
  q.on('close', () => { if (!res.writableEnded) ac.abort(); });

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.flushHeaders();
  const send = (obj) => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + '\n'); };

  const tmp = dest + '.tmp';
  try {
    await fs.promises.mkdir(MODELS_DIR, { recursive: true });
    const up = await fetch(info.url, { redirect: 'follow', signal: AbortSignal.any([ac.signal, AbortSignal.timeout(600000)]) });
    if (!up.ok) throw new Error(`Download failed (HTTP ${up.status}). Check your internet connection.`);
    const total = Number(up.headers.get('content-length')) || info.expectedBytes;
    const hash = crypto.createHash('sha256');
    const ws = fs.createWriteStream(tmp);
    let downloaded = 0;
    let lastEmit = 0;

    for await (const chunk of up.body) {
      if (ac.signal.aborted) throw Object.assign(new Error('Download cancelled.'), { name: 'AbortError' });
      hash.update(chunk);
      if (!ws.write(chunk)) {
        await new Promise((ok) => ws.once('drain', ok));
      }
      downloaded += chunk.length;
      const now = Date.now();
      if (now - lastEmit > 180) {
        lastEmit = now;
        send({ downloaded, total, progress: Math.min(0.99, downloaded / total) });
      }
    }
    await new Promise((ok, no) => ws.end((err) => (err ? no(err) : ok())));

    send({ downloaded, total, progress: 1, verifying: true });
    const digest = hash.digest('hex');
    if (digest !== info.sha256) {
      await fs.promises.unlink(tmp).catch(() => {});
      throw new Error('Downloaded file failed SHA-256 verification and was discarded.');
    }
    await fs.promises.rename(tmp, dest);
    send({ ok: true, downloaded, total });
    res.end();
  } catch (e) {
    await fs.promises.unlink(tmp).catch(() => {});
    if (e.name !== 'AbortError') send({ error: e.message || 'Download failed.' });
    if (!res.writableEnded) res.end();
  } finally {
    if (activeDownload === ac) activeDownload = null;
  }
});

app.post('/api/ai', async (q, res) => {
  const s = read().settings;
  const ollamaUrl = (s.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const { messages, system, temperature, stream, images } = q.body;
  const model = images?.length ? s.visionModel : s.model;
  const msgs = [{ role: 'system', content: SYSTEM + '\n\n' + (system || '') }, ...messages];
  if (images?.length) msgs[msgs.length - 1].images = images;
  const body = { model, messages: msgs, stream: !!stream, keep_alive: '30m', options: { temperature: temperature ?? 0.7, num_ctx: 8192 } };
  const hint = `Start Ollama and run: ollama pull ${model}`;
  try {
    if (!stream) {
      const j = await post(ollamaUrl + '/api/chat', body, 300000);
      return res.json({ text: j.message?.content || j.message?.thinking || '' });
    }
    const ac = new AbortController();
    q.on('aborted', () => ac.abort());
    res.on('close', () => { if (!res.writableFinished) ac.abort(); });
    const up = await fetch(ollamaUrl + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.any([ac.signal, AbortSignal.timeout(600000)]),
    });
    if (!up.ok) throw new Error((await up.text()).slice(0, 300));
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const dec = new TextDecoder(); let buf = '';
    let sentAny = false;
    const processLine = (raw) => {
      const line = raw.trim();
      if (!line) return;
      const j = JSON.parse(line);
      if (j.error) throw new Error(j.error);
      const token = j.message?.content || j.response || '';
      if (token) {
        sentAny = true;
        res.write(token);
      }
    };
    for await (const chunk of up.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        processLine(line);
      }
    }
    buf += dec.decode();
    if (buf.trim()) processLine(buf);
    if (!sentAny) {
      throw new Error(`Model "${model}" returned an empty response. Check that it is a chat/instruct model (not an embedding or thinking-only model) and is properly loaded in Ollama.`);
    }
    res.end();
  } catch (e) {
    if (e.name === 'AbortError' || res.writableEnded || res.destroyed) return;
    const msg = explain(e, 'Ollama', ollamaUrl, hint, model);
    if (!res.headersSent) res.status(500).json({ error: msg });
    else { res.write(`\n\n[Error: ${msg}]`); res.end(); }
  }
});


// ---- Cloudflare Workers AI (REST: POST /accounts/{id}/ai/run/{model}, Bearer token, body {messages, stream}) ----
const cf = () => ({
  id: (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim(),
  token: (process.env.CLOUDFLARE_API_TOKEN || '').trim(),
  model: (process.env.CLOUDFLARE_MODEL || '@cf/google/gemma-4-26b-a4b-it').trim(),
  base: (process.env.CLOUDFLARE_API_BASE || 'https://api.cloudflare.com/client/v4').trim().replace(/\/+$/, ''),
});
const cfOk = () => { const c = cf(); return !!(c.id && c.token); };

function cfErrorFromStatus(status, msg) {
  if (status === 401 || status === 403) return `Cloudflare rejected the credentials (${msg}). Check the token has Workers AI permission and the account ID is correct.`;
  if (status === 429) return 'Cloudflare rate limit reached. Wait a moment and try again.';
  return `Cloudflare error: ${msg}`;
}

async function cfChat(messages, temperature, maxTokens, signal) {
  const c = cf();
  if (!c.id || !c.token) throw Object.assign(new Error('Cloudflare is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the .env file in the project folder, then restart the app.'), { status: 400 });
  let res;
  try {
    const signals = [AbortSignal.timeout(120000)];
    if (signal) signals.push(signal);
    res = await fetch(`${c.base}/accounts/${encodeURIComponent(c.id)}/ai/run/${c.model}`, {
      method: 'POST', headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, temperature, max_completion_tokens: maxTokens }),
      signal: AbortSignal.any(signals),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new Error('Request cancelled.'), { name: 'AbortError', status: 499 });
    throw new Error(e.name === 'TimeoutError' ? 'Cloudflare took too long to answer.' : 'Cannot reach Cloudflare. Check your internet connection.');
  }
  let j;
  try { j = JSON.parse(await res.text()); } catch { throw new Error(`Cloudflare returned an unreadable response (HTTP ${res.status}).`); }
  if (!res.ok || j.success === false) {
    const m = j.errors?.[0]?.message || `HTTP ${res.status}`;
    throw Object.assign(new Error(cfErrorFromStatus(res.status, m)), { status: 502 });
  }
  const out = j.result ?? j, ch = out.choices?.[0];
  let text = ch?.message?.content ?? out.response ?? '';   // docs: content can be a string OR null
  if (Array.isArray(text)) text = text.map((p) => p.text || '').join('');
  if (!String(text).trim()) throw new Error(ch?.finish_reason === 'length' ? 'Cloudflare stopped before writing an answer (token limit reached, probably used by reasoning). Try a shorter question.' : ch?.message?.refusal ? `The model refused: ${ch.message.refusal}` : 'Cloudflare returned an empty answer.');
  return { text: String(text), finish: ch?.finish_reason, usage: out.usage };
}

async function cfChatStream(messages, temperature, maxTokens, signal, res) {
  const c = cf();
  if (!c.id || !c.token) throw Object.assign(new Error('Cloudflare is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the .env file in the project folder, then restart the app.'), { status: 400 });
  let up;
  try {
    const signals = [AbortSignal.timeout(120000)];
    if (signal) signals.push(signal);
    up = await fetch(`${c.base}/accounts/${encodeURIComponent(c.id)}/ai/run/${c.model}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, temperature, max_completion_tokens: maxTokens, stream: true }),
      signal: AbortSignal.any(signals),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new Error('Request cancelled.'), { name: 'AbortError', status: 499 });
    throw new Error(e.name === 'TimeoutError' ? 'Cloudflare took too long to answer.' : 'Cannot reach Cloudflare. Check your internet connection.');
  }

  const ct = up.headers.get('content-type') || '';
  if (!up.ok || !ct.includes('text/event-stream')) {
    let j;
    const raw = await up.text();
    try { j = JSON.parse(raw); } catch { throw new Error(`Cloudflare returned an unreadable response (HTTP ${up.status}).`); }
    if (!up.ok || j.success === false) {
      const m = j.errors?.[0]?.message || `HTTP ${up.status}`;
      throw Object.assign(new Error(cfErrorFromStatus(up.status, m)), { status: 502 });
    }
    // Non-streaming JSON fallback if model/endpoint ignored stream:true
    const out = j.result ?? j, ch = out.choices?.[0];
    let text = ch?.message?.content ?? out.response ?? '';
    if (Array.isArray(text)) text = text.map((p) => p.text || '').join('');
    if (!String(text).trim()) throw new Error('Cloudflare returned an empty answer.');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.end(String(text));
    return;
  }

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const dec = new TextDecoder();
  let buf = '';
  let sentAny = false;
  const handleEvent = (line) => {
    const s = line.trim();
    if (!s || !s.startsWith('data:')) return;
    const data = s.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let j;
    try { j = JSON.parse(data); } catch { return; }
    if (j.error) throw new Error(j.error.message || j.error);
    const delta = j.choices?.[0]?.delta?.content ?? j.response ?? j.choices?.[0]?.message?.content ?? '';
    const token = Array.isArray(delta) ? delta.map((p) => p.text || '').join('') : String(delta || '');
    if (token) {
      sentAny = true;
      res.write(token);
    }
  };

  for await (const chunk of up.body) {
    if (signal?.aborted) break;
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      handleEvent(line);
    }
  }
  buf += dec.decode();
  if (buf.trim()) handleEvent(buf);
  if (!sentAny && !signal?.aborted) {
    throw new Error('Cloudflare returned an empty stream.');
  }
  if (!res.writableEnded) res.end();
}

app.post('/api/cloudflare/chat', async (q, r) => {
  const { messages, system, temperature, images, stream } = q.body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > 60 || messages.some((m) => !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string')) {
    return r.status(400).json({ error: 'Invalid messages format.' });
  }
  let msgs = messages.slice(-20);
  if (JSON.stringify(msgs).length > 250000) {
    return r.status(400).json({ error: 'Prompt or conversation is too large. Please shorten your prompt or start a new chat.' });
  }
  if (images !== undefined) {   // image input (OpenAI-compatible image_url parts; Gemma 4 is listed as vision-capable)
    const l = msgs[msgs.length - 1];
    if (!Array.isArray(images) || !images.length || images.length > 2 || l.role !== 'user' ||
        images.some((u) => typeof u !== 'string' || u.length > 8e6 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(u)))
      return r.status(400).json({ error: 'Invalid image. Use PNG, JPEG or WebP (max 2 images).' });
    msgs = [...msgs.slice(0, -1), { role: 'user', content: [{ type: 'text', text: l.content }, ...images.map((u) => ({ type: 'image_url', image_url: { url: u } }))] }];
  }
  const ac = new AbortController();
  r.on('close', () => { if (!r.writableEnded) ac.abort(); });
  const fullMsgs = [{ role: 'system', content: SYSTEM + '\n\n' + (system || '') }, ...msgs];
  try {
    if (stream) {
      await cfChatStream(fullMsgs, temperature ?? 0.7, images ? 3000 : 4096, ac.signal, r);
    } else {
      r.json(await cfChat(fullMsgs, temperature ?? 0.7, images ? 3000 : 4096, ac.signal));
    }
  } catch (e) {
    if (e.name === 'AbortError' || r.writableEnded || r.destroyed) return;
    if (!r.headersSent) r.status(e.status || 502).json({ error: e.message });
    else { r.write(`\n\n[Error: ${e.message}]`); r.end(); }
  }
});

async function cfRun(model, payload, signal) {
  const c = cf();
  if (!c.id || !c.token) throw Object.assign(new Error('Cloudflare is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the .env file, then restart the app.'), { status: 400 });
  let res;
  try {
    const signals = [AbortSignal.timeout(120000)];
    if (signal) signals.push(signal);
    res = await fetch(`${c.base}/accounts/${encodeURIComponent(c.id)}/ai/run/${model}`, { method: 'POST', headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.any(signals) });
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new Error('Request cancelled.'), { name: 'AbortError', status: 499 });
    throw new Error(e.name === 'TimeoutError' ? 'Cloudflare took too long to answer.' : 'Cannot reach Cloudflare. Check your internet connection.');
  }
  let j;
  try { j = JSON.parse(await res.text()); } catch { throw new Error(`Cloudflare returned an unreadable response (HTTP ${res.status}).`); }
  if (!res.ok || j.success === false) {
    const m = j.errors?.[0]?.message || `HTTP ${res.status}`;
    throw Object.assign(new Error(cfErrorFromStatus(res.status, m)), { status: 502 });
  }
  return j.result ?? j;
}
// Image generation: FLUX.1 schnell. Documented input: prompt (1-2048 chars), steps (default 4, max 8), seed. Output: { image: base64 }.
app.post('/api/cloudflare/image', async (q, r) => {
  const { prompt, steps, seed } = q.body || {};
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2048) return r.status(400).json({ error: 'Prompt must be 1 to 2048 characters.' });
  const st = Number.isInteger(steps) ? Math.min(8, Math.max(1, steps)) : 4;
  const ac = new AbortController();
  r.on('close', () => { if (!r.writableEnded) ac.abort(); });
  try {
    const out = await cfRun('@cf/black-forest-labs/flux-1-schnell', { prompt: prompt.trim(), steps: st, ...(Number.isInteger(seed) && seed >= 0 ? { seed } : {}) }, ac.signal);
    if (!out.image) throw new Error('Cloudflare returned no image.');
    r.json({ image: out.image, mime: 'image/jpeg', steps: st });
  } catch (e) {
    if (e.name === 'AbortError' || r.writableEnded) return;
    r.status(e.status || 502).json({ error: e.message });
  }
});
app.post('/api/cloudflare/test', async (_q, r) => {
  try { await cfChat([{ role: 'user', content: 'Reply with the word ok.' }], 0, 256); r.json({ ok: true, model: cf().model }); }
  catch (e) { r.json({ ok: false, error: e.message }); }
});

app.post('/api/image', async (q, r) => {
  const s = read().settings;
  const { init_image, ...rest } = q.body;
  try {
    const j = init_image
      ? await post(s.sdUrl + '/sdapi/v1/img2img', { ...rest, init_images: [init_image] }, 900000)
      : await post(s.sdUrl + '/sdapi/v1/txt2img', rest, 900000);
    r.json({ images: j.images || [] });
  } catch (e) {
    r.status(500).json({ error: explain(e, 'the image model', s.sdUrl, 'Stable Diffusion WebUI (AUTOMATIC1111) must be running with the --api flag.') });
  }
});

const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) app.use(express.static(dist));
const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, '0.0.0.0', () => console.log(`SOUFIAN AI running on port ${PORT}`));

