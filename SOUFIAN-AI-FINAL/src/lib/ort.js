// Browser-only helpers: lazy-load ONNX Runtime Web (MIT) and fetch/verify/cache model files.
let ortP;
// The WASM engine file is a normal Vite asset (hashed, served in dev and in the production build): works offline.
// Only the .wasm path is given; the loader code is inside the self-contained 'onnxruntime-web/wasm' bundle.
const WASM_URL = new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href;
const timeout = (ms, msg) => new Promise((_, no) => setTimeout(() => no(new Error(msg)), ms));
export const loadOrt = () => (ortP ||= Promise.race([import('onnxruntime-web/wasm').then((ort) => {
  ort.env.wasm.wasmPaths = { wasm: WASM_URL };
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = true;                                  // inference runs in a Web Worker: the page never freezes
  return ort;
}), timeout(30000, 'The AI engine did not load. Reload the page; if it keeps failing, check your browser console.')]).catch((e) => { ortP = null; throw e; }));

const sessions = new Map();
const hex = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Gets a model file (local copy first, then optional download), verifies SHA-256, caches downloads in the browser.
export async function getModel({ localUrl, remoteUrl, sha256, onProgress, signal }) {
  const ok = (r) => r.ok && !(r.headers.get('content-type') || '').includes('html');
  if (localUrl) { const r = await fetch(localUrl, { signal }).catch(() => null); if (r && ok(r)) { const b = await r.arrayBuffer(); if (await hex(b) !== sha256) throw new Error('Model file failed the SHA-256 check.'); return b; } }
  if (!remoteUrl) throw new Error('Model file not found.');
  const cache = await caches.open('soufian-models');
  const hit = await cache.match(remoteUrl);
  if (hit) return hit.arrayBuffer();
  const r = await fetch(remoteUrl, { signal });
  if (!r.ok) throw new Error(`Model download failed (HTTP ${r.status}).`);
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(total ? got / total : 0); }
  const buf = await new Blob(parts).arrayBuffer();
  if (await hex(buf) !== sha256) throw new Error('The downloaded model failed the SHA-256 check and was discarded.');
  await cache.put(remoteUrl, new Response(buf));
  return buf;
}
export async function getSession(key, modelOpts) {
  if (!sessions.has(key)) {
    const ort = await loadOrt();
    const buf = await getModel(modelOpts);
    sessions.set(key, await Promise.race([ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'] }), timeout(60000, 'The AI model did not start in time. Reload the page and try again.')]));
  }
  return sessions.get(key);
}
export const MODELS = {
  u2netp: { localUrl: '/models/u2netp.onnx', sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8' },
  u2net: { localUrl: '/models/u2net.onnx', sha256: '8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491' },
  esrgan: { localUrl: '/models/realesr-general-x4v3.onnx', sha256: 'ba3e0db279bdc225aff61f0dc031c5111450dd47d6c31a5813e02f928f8f6169' },
};

// Reads an uploaded image into a canvas (validates type/size, optionally downsizes the long side).
export async function fileToCanvas(file, maxSide) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Please choose a JPG, PNG or WebP image.');
  if (file.size > 15 * 1024 * 1024) throw new Error('This image is larger than 15 MB.');
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('This image could not be read.'); }
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
  return { canvas: c, resized: k < 1, original: [bmp.width, bmp.height] };
}
export const toBlobUrl = (canvas, type = 'image/png') => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(URL.createObjectURL(b)) : no(new Error('Could not export the image.'))), type, 0.95));
export const CHECKER = 'bg-[repeating-conic-gradient(#1a1a1c_0%_25%,#141416_0%_50%)] [background-size:20px_20px]';
