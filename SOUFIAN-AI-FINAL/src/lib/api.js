const H = { 'Content-Type': 'application/json' };
const DOWN = 'Backend server is not running. Start the app with start.bat.';
async function call(url, body) {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: H, body: JSON.stringify(body) }); } catch { throw new Error(DOWN); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
export const ai = async (messages, system = '', temperature) => (await call('/api/ai', { messages, system, temperature })).text;
export const image = async (body) => (await call('/api/image', body)).images;
export const health = () => fetch('/api/health').then((r) => r.json()).catch(() => ({ ok: false, error: DOWN }));
export const healthImage = () => fetch('/api/health/image').then((r) => r.json()).catch(() => ({ ok: false, error: DOWN }));

async function readTextStream(url, payload, onToken, signal, emptyErr) {
  const tStart = performance.now();
  let r;
  try { r = await fetch(url, { method: 'POST', headers: H, signal, body: JSON.stringify(payload) }); }
  catch (e) { if (e.name === 'AbortError') return { text: '', metrics: null }; throw new Error(DOWN); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Request failed'); }

  const rd = r.body.getReader(), dec = new TextDecoder();
  let all = '', firstAt = 0, lastAt = 0, chunks = 0, gapSum = 0;
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      const chunkText = dec.decode(value, { stream: true });
      if (chunkText) {
        const now = performance.now();
        if (!firstAt) firstAt = now;
        else { gapSum += now - lastAt; chunks++; }
        lastAt = now;
        all += chunkText;
        onToken(all);
      }
    }
    const tail = dec.decode();
    if (tail) { all += tail; onToken(all); }
  } catch (e) { if (e.name !== 'AbortError') throw e; }

  const m = all.match(/(?:^|\n\n)\[Error: ([\s\S]*)\]$/);
  if (m) throw new Error(m[1]);
  if (!all.trim() && !signal?.aborted) throw new Error(emptyErr);

  const tEnd = performance.now();
  const metrics = {
    ttftMs: firstAt ? Math.round(firstAt - tStart) : Math.round(tEnd - tStart),
    streamMs: firstAt ? Math.round(tEnd - firstAt) : 0,
    avgGapMs: chunks ? Math.round(gapSum / chunks) : 0,
    totalMs: Math.round(tEnd - tStart),
  };
  return { text: all, metrics };
}

// Streams Ollama answer with timing metrics.
export async function aiStream(messages, system, onToken, { signal, temperature, images } = {}) {
  return readTextStream(
    '/api/ai',
    { messages, system, temperature, images, stream: true },
    onToken,
    signal,
    'The AI model returned an empty response. Check Settings and verify your Ollama model.'
  );
}

// Streams Cloudflare Workers AI answer through the backend (API token stays on server).
export async function cloudflareChatStream(messages, system, onToken, { signal, temperature, images } = {}) {
  return readTextStream(
    '/api/cloudflare/chat',
    { messages, system, temperature, images, stream: true },
    onToken,
    signal,
    'Cloudflare returned an empty response.'
  );
}

// Non-streaming Cloudflare helper (used by single-shot tools like Concept Lab / Design Analysis).
export async function cloudflareChat(messages, system = '', { signal, temperature, images } = {}) {
  let r;
  try { r = await fetch('/api/cloudflare/chat', { method: 'POST', headers: H, signal, body: JSON.stringify({ messages, system, temperature, images }) }); }
  catch (e) { if (e.name === 'AbortError') return ''; throw new Error(DOWN); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j.text || '';
}

export async function cloudflareImage(prompt, { steps = 4, seed, signal } = {}) {
  let r;
  try { r = await fetch('/api/cloudflare/image', { method: 'POST', headers: H, signal, body: JSON.stringify({ prompt, steps, seed }) }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error(DOWN); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return `data:${j.mime};base64,${j.image}`;
}
