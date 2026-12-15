import { useCallback, useEffect, useRef, useState } from 'react';
import { loadOrt, getSession, fileToCanvas, toBlobUrl, MODELS, CHECKER } from '../lib/ort.js';
import {
  bgTensorData, bgMask, letterboxDims, replicatePadRgba, flipHorizontalRgba,
  combineFlipMasks, cropMask, resizeMaskBilinear, refineAlphaGuided,
  decontaminateEdges, paintMaskBrush, BG_SIZE,
} from '../lib/imaging.js';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, inp } from '../components/ui.jsx';

const THRESHOLDS = {
  preserve: { low: 0.03, high: 0.38 },
  balanced: { low: 0.05, high: 0.50 },
  tight: { low: 0.12, high: 0.65 },
};

export default function BgRemover() {
  const [src, setSrc] = useState(null);       // { canvas, url, name, rgba }
  const [hasMask, setHasMask] = useState(false);
  const [stage, setStage] = useState('');
  const [procMs, setProcMs] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('u2netp');
  const [mode, setMode] = useState('preserve');
  const [refine, setRefine] = useState(true);
  const [tta, setTta] = useState(true);
  const [hqInstalled, setHqInstalled] = useState(null);
  const [dlState, setDlState] = useState(null);

  // Manual mask editor state
  const [tool, setTool] = useState('restore'); // 'restore' | 'remove' | 'pan'
  const [brush, setBrush] = useState(28);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showBefore, setShowBefore] = useState(false);
  const [histLen, setHistLen] = useState({ undo: 0, redo: 0 });

  const ac = useRef(null);
  const dlAc = useRef(null);
  const srcUrlRef = useRef('');
  const editCanvasRef = useRef(null);
  const wrapRef = useRef(null);
  const alphaRef = useRef(null);     // Uint8ClampedArray (W * H) - actual editable alpha mask
  const srcRgbaRef = useRef(null);   // Uint8ClampedArray (W * H * 4) - untouched original RGB
  const workCanvasRef = useRef(null); // offscreen W x H canvas for fast compositing
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const dragRef = useRef(null);      // { kind: 'paint'|'pan', lastX, lastY }

  const busy = !!stage;
  const downloading = !!dlState;

  useEffect(() => {
    fetch('/api/models/status').then((r) => r.json()).then((s) => setHqInstalled(!!s?.u2net?.installed)).catch(() => setHqInstalled(false));
    return () => {
      if (srcUrlRef.current) URL.revokeObjectURL(srcUrlRef.current);
      dlAc.current?.abort();
      ac.current?.abort();
    };
  }, []);

  const syncHist = () => setHistLen({ undo: undoRef.current.length, redo: redoRef.current.length });

  const renderPreview = useCallback(() => {
    const cv = editCanvasRef.current;
    const work = workCanvasRef.current;
    if (!cv || !work || !srcRgbaRef.current || !alphaRef.current) return;
    const W = work.width, H = work.height;
    const wx = work.getContext('2d', { willReadFrequently: true });
    const imgData = wx.createImageData(W, H);
    const dst = imgData.data;
    const orig = srcRgbaRef.current;
    const alpha = alphaRef.current;

    if (showBefore) {
      dst.set(orig);
    } else {
      dst.set(orig);
      for (let i = 0; i < W * H; i++) dst[i * 4 + 3] = alpha[i];
    }
    wx.putImageData(imgData, 0, 0);

    cv.width = W;
    cv.height = H;
    const cx = cv.getContext('2d');
    cx.clearRect(0, 0, W, H);
    cx.drawImage(work, 0, 0);
  }, [showBefore]);

  useEffect(() => {
    if (hasMask) renderPreview();
  }, [hasMask, showBefore, renderPreview]);

  const undo = useCallback(() => {
    if (!undoRef.current.length || !alphaRef.current) return;
    redoRef.current.push(new Uint8ClampedArray(alphaRef.current));
    alphaRef.current = undoRef.current.pop();
    syncHist();
    renderPreview();
  }, [renderPreview]);

  const redo = useCallback(() => {
    if (!redoRef.current.length || !alphaRef.current) return;
    undoRef.current.push(new Uint8ClampedArray(alphaRef.current));
    alphaRef.current = redoRef.current.pop();
    syncHist();
    renderPreview();
  }, [renderPreview]);

  useEffect(() => {
    const onKey = (e) => {
      if (!hasMask) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasMask, undo, redo]);

  const pick = async (f) => {
    if (!f) return;
    setErr(''); setHasMask(false); setProcMs(null);
    undoRef.current = []; redoRef.current = []; syncHist();
    alphaRef.current = null; srcRgbaRef.current = null;
    try {
      const { canvas } = await fileToCanvas(f, 2000);
      const url = await toBlobUrl(canvas);
      if (srcUrlRef.current) URL.revokeObjectURL(srcUrlRef.current);
      srcUrlRef.current = url;
      const rgba = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
      srcRgbaRef.current = new Uint8ClampedArray(rgba);
      setSrc({ canvas, url, name: f.name.replace(/\.\w+$/, '') });
      setZoom(1); setPan({ x: 0, y: 0 }); setShowBefore(false);
    } catch (e) { setErr(e.message); }
  };

  const downloadHq = async () => {
    setErr('');
    dlAc.current = new AbortController();
    setDlState({ progress: 0, downloaded: 0, total: 176000000, verifying: false });
    try {
      const r = await fetch('/api/models/u2net/download', { method: 'POST', signal: dlAc.current.signal });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || `Download failed (HTTP ${r.status}).`);
      }
      const ct = r.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const j = await r.json();
        if (j.error) throw new Error(j.error);
        setHqInstalled(true);
        setDlState(null);
        return;
      }
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          if (msg.error) throw new Error(msg.error);
          if (msg.ok) { setHqInstalled(true); setDlState(null); return; }
          setDlState({ progress: msg.progress || 0, downloaded: msg.downloaded || 0, total: msg.total || 176000000, verifying: !!msg.verifying });
        }
      }
      setHqInstalled(true);
    } catch (e) {
      if (e.name !== 'AbortError') setErr(e.message || 'Model download failed.');
    } finally {
      setDlState(null);
    }
  };

  const run = async () => {
    if (q === 'u2net' && hqInstalled === false) {
      setErr('The high-quality model (u2net.onnx) is not installed yet. Click "Download High-Quality Model (176 MB)" below or run download-models.bat. Fast mode was NOT used.');
      return;
    }
    ac.current = new AbortController();
    const stop = () => { if (ac.current.signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' }); };
    setErr(''); setHasMask(false); setProcMs(null);
    undoRef.current = []; redoRef.current = []; syncHist();
    const t0 = performance.now();

    try {
      setStage(q === 'u2net' ? 'Loading high-quality model…' : 'Loading fast model…');
      const ort = await loadOrt();
      const sess = await getSession(q, { ...MODELS[q], signal: ac.current.signal });
      stop();

      setStage('Preparing aspect-safe input…');
      await new Promise((r) => setTimeout(r, 0));
      const { canvas: c } = src, W = c.width, H = c.height;
      const { nw, nh, ox, oy } = letterboxDims(W, H, BG_SIZE);

      // Resize cleanly to nw x nh, then pad with edge-pixel replication (never gray bars!)
      const fit = document.createElement('canvas');
      fit.width = nw; fit.height = nh;
      const fx = fit.getContext('2d', { willReadFrequently: true });
      fx.imageSmoothingQuality = 'high';
      fx.drawImage(c, 0, 0, nw, nh);
      const fitRgba = fx.getImageData(0, 0, nw, nh).data;
      fit.width = 0;

      const paddedRgba = replicatePadRgba(fitRgba, nw, nh, ox, oy, BG_SIZE);

      setStage('Detecting subject…');
      const input1 = new ort.Tensor('float32', bgTensorData(paddedRgba, BG_SIZE), [1, 3, BG_SIZE, BG_SIZE]);
      const out1 = await sess.run({ [sess.inputNames[0]]: input1 });
      stop();
      let prob = out1[sess.outputNames[0]].data;

      if (tta) {
        setStage('Verifying flipped pass…');
        const flippedRgba = flipHorizontalRgba(paddedRgba, BG_SIZE, BG_SIZE);
        const input2 = new ort.Tensor('float32', bgTensorData(flippedRgba, BG_SIZE), [1, 3, BG_SIZE, BG_SIZE]);
        const out2 = await sess.run({ [sess.inputNames[0]]: input2 });
        stop();
        prob = combineFlipMasks(prob, out2[sess.outputNames[0]].data, BG_SIZE, BG_SIZE);
      }

      setStage('Refining edges & hair…');
      await new Promise((r) => setTimeout(r, 0));
      const mask320 = bgMask(prob, THRESHOLDS[mode]);
      const cropped = cropMask(mask320, ox, oy, nw, nh, BG_SIZE);
      let alpha = resizeMaskBilinear(cropped, nw, nh, W, H);

      if (refine) {
        alpha = refineAlphaGuided(srcRgbaRef.current, alpha, W, H, { preserveSubject: mode !== 'tight' });
        stop();
      }

      alphaRef.current = alpha;
      const work = document.createElement('canvas');
      work.width = W; work.height = H;
      workCanvasRef.current = work;
      setZoom(1); setPan({ x: 0, y: 0 }); setShowBefore(false);
      setProcMs(Math.round(performance.now() - t0));
      setHasMask(true);
    } catch (e) {
      if (e.name !== 'AbortError') {
        setErr(
          e.message === 'Model file not found.'
            ? 'The high-quality model (u2net.onnx) is not installed yet. Click "Download High-Quality Model (176 MB)" or run download-models.bat. Fast mode was NOT used.'
            : e.message
        );
      }
    }
    setStage('');
  };

  // Convert pointer event to image pixel coordinates
  const toImgCoords = (e) => {
    const cv = editCanvasRef.current;
    if (!cv) return { x: 0, y: 0 };
    const rect = cv.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * cv.width;
    const y = ((e.clientY - rect.top) / rect.height) * cv.height;
    return { x, y };
  };

  const onPointerDown = (e) => {
    if (!hasMask || !alphaRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'pan' || e.button === 1 || e.shiftKey) {
      dragRef.current = { kind: 'pan', startX: e.clientX - pan.x, startY: e.clientY - pan.y };
      return;
    }
    undoRef.current = [...undoRef.current.slice(-19), new Uint8ClampedArray(alphaRef.current)];
    redoRef.current = [];
    syncHist();
    const pt = toImgCoords(e);
    const val = tool === 'restore' ? 255 : 0;
    const scaleFactor = src.canvas.width / (editCanvasRef.current?.clientWidth || src.canvas.width);
    paintMaskBrush(alphaRef.current, src.canvas.width, src.canvas.height, pt.x, pt.y, (brush / 2) * scaleFactor, val);
    renderPreview();
    dragRef.current = { kind: 'paint', lastX: pt.x, lastY: pt.y, val, scaleFactor };
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === 'pan') {
      setPan({ x: e.clientX - d.startX, y: e.clientY - d.startY });
      return;
    }
    const pt = toImgCoords(e);
    const dx = pt.x - d.lastX, dy = pt.y - d.lastY;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(2, (brush * d.scaleFactor) / 4)));
    for (let s = 1; s <= steps; s++) {
      const ix = d.lastX + (dx * s) / steps;
      const iy = d.lastY + (dy * s) / steps;
      paintMaskBrush(alphaRef.current, src.canvas.width, src.canvas.height, ix, iy, (brush / 2) * d.scaleFactor, d.val);
    }
    d.lastX = pt.x; d.lastY = pt.y;
    renderPreview();
  };

  const onPointerUp = () => { dragRef.current = null; };

  const exportPng = async () => {
    if (!src || !alphaRef.current || !srcRgbaRef.current) return;
    const W = src.canvas.width, H = src.canvas.height;
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ox = out.getContext('2d');
    const imgData = ox.createImageData(W, H);
    imgData.data.set(srcRgbaRef.current);
    if (refine) decontaminateEdges(imgData.data, alphaRef.current, W, H);
    for (let i = 0; i < W * H; i++) imgData.data[i * 4 + 3] = alphaRef.current[i];
    ox.putImageData(imgData, 0, 0);
    out.toBlob((blob) => {
      out.width = 0;
      if (!blob) return;
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = `${src.name}-no-bg.png`;
      a.href = u;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
    }, 'image/png');
  };

  return (
    <>
      <Head title="Background Remover" desc="Removes the background and exports a transparent PNG. Runs in your browser." />
      <div className="mb-4"><Note>Free, no account, no daily limit, no watermark. Your image never leaves your computer. Uses edge-replicated padding, dual-pass flip verification, edge refinement, and a full manual alpha brush editor so you can restore or remove any detail.</Note></div>
      <Card className="mb-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Image"><input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => pick(e.target.files[0])} disabled={busy} /></Field>
          <Field label="Quality model">
            <select className={inp + ' !w-64'} value={q} onChange={(e) => setQ(e.target.value)} disabled={busy}>
              <option value="u2netp">Fast (built in, small model)</option>
              <option value="u2net">High quality (u2net, 176 MB{hqInstalled ? ' — installed' : ' — not installed'})</option>
            </select>
          </Field>
          <Field label="Subject preservation">
            <select className={inp + ' !w-44'} value={mode} onChange={(e) => setMode(e.target.value)} disabled={busy}>
              <option value="preserve">Preserve more subject</option>
              <option value="balanced">Balanced</option>
              <option value="tight">Tighter cutout</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 pb-2 text-sm text-zinc-300">
            <input type="checkbox" checked={refine} onChange={(e) => setRefine(e.target.checked)} disabled={busy} className="accent-[#5b8def]" />
            Refine hair & edges
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm text-zinc-300">
            <input type="checkbox" checked={tta} onChange={(e) => setTta(e.target.checked)} disabled={busy} className="accent-[#5b8def]" />
            Dual-pass limbs/details
          </label>
          <Primary onClick={run} disabled={!src || busy || downloading}>{busy ? <><Spinner /> {stage}</> : 'Remove background'}</Primary>
          {busy && <Ghost onClick={() => ac.current?.abort()}>Cancel</Ghost>}
        </div>

        {q === 'u2net' && hqInstalled === false && (
          <div className="rounded-md border border-amber-900/60 bg-amber-950/30 p-3 text-sm text-amber-200">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>High-quality model (<code>u2net.onnx</code>, 176 MB, Apache-2.0) is not installed yet.</span>
              <div className="flex gap-2">
                <Primary onClick={downloadHq} disabled={downloading || busy}>
                  {downloading ? <><Spinner /> {dlState.verifying ? 'Verifying SHA-256…' : `Downloading ${Math.round(dlState.downloaded / 1e6)} / ${Math.round(dlState.total / 1e6)} MB`}</> : 'Download High-Quality Model (176 MB)'}
                </Primary>
                {downloading && <Ghost onClick={() => dlAc.current?.abort()}>Cancel</Ghost>}
              </div>
            </div>
            {downloading && (
              <div className="mt-2 h-2 rounded bg-white/10">
                <div className="h-2 rounded bg-accent transition-all" style={{ width: `${Math.round(dlState.progress * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        {q === 'u2net' && hqInstalled === true && (
          <div className="text-xs text-emerald-400">High-quality model (u2net.onnx) is installed and ready.</div>
        )}
      </Card>
      <Err>{err}</Err>

      {src && (
        <div className="mt-4 space-y-4">
          {hasMask && (
            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Manual Mask Editor:</span>
                  <Ghost className={tool === 'restore' ? '!border-accent bg-accent/20 text-white' : ''} onClick={() => setTool('restore')}>Restore Brush</Ghost>
                  <Ghost className={tool === 'remove' ? '!border-accent bg-accent/20 text-white' : ''} onClick={() => setTool('remove')}>Remove Brush</Ghost>
                  <Ghost className={tool === 'pan' ? '!border-accent bg-accent/20 text-white' : ''} onClick={() => setTool('pan')}>Pan</Ghost>
                  <label className="ml-2 flex items-center gap-2 text-xs text-zinc-400">
                    Size: {brush}px
                    <input type="range" min="4" max="140" value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="w-24 accent-[#5b8def]" />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Ghost onClick={undo} disabled={!histLen.undo}>Undo</Ghost>
                  <Ghost onClick={redo} disabled={!histLen.redo}>Redo</Ghost>
                  <Ghost onClick={() => setShowBefore((v) => !v)}>{showBefore ? 'Show Cutout' : 'Before / After'}</Ghost>
                  <Ghost onClick={() => { setZoom((z) => Math.max(0.5, +(z - 0.5).toFixed(1))); }}>-</Ghost>
                  <span className="text-xs text-zinc-400">{Math.round(zoom * 100)}%</span>
                  <Ghost onClick={() => { setZoom((z) => Math.min(5, +(z + 0.5).toFixed(1))); }}>+</Ghost>
                  <Ghost onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Reset view</Ghost>
                  <Primary onClick={exportPng}>Export Transparent PNG</Primary>
                </div>
              </div>
              <div className="text-xs text-zinc-500">
                Paint directly on the result to restore missed arms/hair/details or erase leftover background. Hold Shift or use Pan to drag when zoomed.{procMs !== null ? ` · Auto time: ${(procMs / 1000).toFixed(2)}s` : ''}
              </div>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <div className="mb-2 text-xs uppercase tracking-wide text-zinc-400">Original ({src.canvas.width}x{src.canvas.height})</div>
              <img src={src.url} alt="Original" className="mx-auto max-h-[60vh] rounded" />
            </Card>
            <Card>
              <div className="mb-2 text-xs uppercase tracking-wide text-zinc-400">
                {hasMask ? (showBefore ? 'Before (original)' : 'After (transparent PNG — editable)') : 'After (transparent PNG)'}
              </div>
              {hasMask ? (
                <div
                  ref={wrapRef}
                  onWheel={(e) => { e.preventDefault(); setZoom((z) => Math.min(5, Math.max(0.5, +(z + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2)))); }}
                  className={`relative flex max-h-[60vh] min-h-[260px] items-center justify-center overflow-hidden rounded p-2 ${CHECKER}`}
                >
                  <canvas
                    ref={editCanvasRef}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                      transformOrigin: 'center center',
                      cursor: tool === 'pan' ? 'grab' : 'crosshair',
                      touchAction: 'none',
                    }}
                    className="max-h-[56vh] max-w-full select-none"
                  />
                </div>
              ) : (
                <p className="text-sm text-zinc-500">{busy ? stage : 'The result appears here.'}</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
