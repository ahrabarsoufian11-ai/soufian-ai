import { useEffect, useRef, useState } from 'react';
import { loadOrt, getSession, fileToCanvas, toBlobUrl, MODELS } from '../lib/ort.js';
import { upscaleRGBA } from '../lib/imaging.js';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, inp } from '../components/ui.jsx';

const MAX = 1024; // longest input side (4x output is up to 4096 px) keeps memory safe
export default function Upscaler() {
  const [src, setSrc] = useState(null);
  const [res, setRes] = useState(null);
  const [scale, setScale] = useState(4);
  const [stage, setStage] = useState('');
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const ac = useRef(null);
  const srcUrlRef = useRef('');
  const resUrlRef = useRef('');
  const busy = !!stage;

  useEffect(() => () => {
    if (srcUrlRef.current) URL.revokeObjectURL(srcUrlRef.current);
    if (resUrlRef.current) URL.revokeObjectURL(resUrlRef.current);
  }, []);

  const setNewSrc = (next) => {
    if (srcUrlRef.current) URL.revokeObjectURL(srcUrlRef.current);
    srcUrlRef.current = next?.url || '';
    setSrc(next);
  };
  const setNewRes = (next) => {
    if (resUrlRef.current) URL.revokeObjectURL(resUrlRef.current);
    resUrlRef.current = next?.url || '';
    setRes(next);
  };

  const pick = async (f) => {
    if (!f) return;
    setErr(''); setNewRes(null); setNote('');
    try {
      const r = await fileToCanvas(f, MAX);
      setNewSrc({ canvas: r.canvas, url: await toBlobUrl(r.canvas), name: f.name.replace(/\.\w+$/, '') });
      if (r.resized) setNote(`The image was reduced to ${r.canvas.width}x${r.canvas.height} first (maximum ${MAX}px on the long side) so it fits in memory.`);
    } catch (e) { setErr(e.message); }
  };

  const run = async () => {
    ac.current = new AbortController(); setErr(''); setNewRes(null); setPct(0);
    try {
      setStage('Loading Real-ESRGAN model…');
      const ort = await loadOrt();
      const sess = await getSession('esrgan', { ...MODELS.esrgan, signal: ac.current.signal, onProgress: (p) => setPct(p) });
      setStage('Upscaling…'); setPct(0);
      const c = src.canvas, d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const r = await upscaleRGBA(ort, sess, d, { scale: 4, signal: ac.current.signal, onProgress: setPct });
      const o = document.createElement('canvas'); o.width = r.width; o.height = r.height;
      o.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
      let fin = o;
      if (scale === 2) {
        fin = document.createElement('canvas');
        fin.width = Math.round(r.width / 2);
        fin.height = Math.round(r.height / 2);
        const x = fin.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(o, 0, 0, fin.width, fin.height);
        o.width = 0;
      }
      const url = await toBlobUrl(fin);
      fin.width = 0;
      setNewRes({ url, w: scale === 2 ? Math.round(r.width / 2) : r.width, h: scale === 2 ? Math.round(r.height / 2) : r.height });
    } catch (e) { if (e.name !== 'AbortError') setErr(e.message); }
    setStage('');
  };

  return (
    <>
      <Head title="Image Upscaler" desc="AI super-resolution with Real-ESRGAN, running in your browser." />
      <div className="mb-4"><Note>Free, no account, no limits, private, works offline. Uses the bundled Real-ESRGAN general-x4v3 model (BSD-3-Clause); 2x is the 4x result supersampled down for crisp edges, and transparent PNG alpha is preserved. On CPU expect roughly a minute for a large image.</Note></div>
      <Card className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Image"><input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => pick(e.target.files[0])} disabled={busy} /></Field>
        <Field label="Enlargement"><select className={inp + ' !w-24'} value={scale} onChange={(e) => setScale(+e.target.value)} disabled={busy}><option value={2}>2x</option><option value={4}>4x</option></select></Field>
        <Primary onClick={run} disabled={!src || busy}>{busy ? <><Spinner /> Working…</> : 'Upscale'}</Primary>
        {busy && <Ghost onClick={() => ac.current?.abort()}>Cancel</Ghost>}
      </Card>
      {busy && <Card className="mb-4 text-sm text-zinc-300">{stage}<div className="mt-2 h-2 rounded bg-white/10"><div className="h-2 rounded bg-accent transition-all" style={{ width: `${Math.round(pct * 100)}%` }} /></div></Card>}
      {note && <p className="mb-3 text-xs text-amber-300">{note}</p>}
      <Err>{err}</Err>
      {src && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Card><div className="mb-2 text-xs uppercase tracking-wide text-zinc-400">Before ({src.canvas.width}x{src.canvas.height})</div><img src={src.url} alt="Original" className="mx-auto max-h-[60vh] rounded" style={{ imageRendering: 'pixelated' }} /></Card>
          <Card><div className="mb-2 text-xs uppercase tracking-wide text-zinc-400">After{res ? ` (${res.w}x${res.h})` : ''}</div>
            {res ? <><img src={res.url} alt="Upscaled" className="mx-auto max-h-[60vh] rounded" />
              <a download={`${src.name}-${scale}x.png`} href={res.url} className="mt-3 inline-block rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-white">Download PNG</a></>
              : <p className="text-sm text-zinc-500">The result appears here.</p>}
          </Card>
        </div>
      )}
    </>
  );
}
