import { useEffect, useRef, useState } from 'react';
import { image } from '../lib/api.js';
import { useDraft } from '../lib/store.jsx';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, inp } from '../components/ui.jsx';

const DEF = { brightness: 100, contrast: 100, saturate: 100, blur: 0, grayscale: 0, sepia: 0 };
const RANGES = { brightness: [0, 200], contrast: [0, 200], saturate: [0, 300], blur: [0, 10], grayscale: [0, 100], sepia: [0, 100] };

export default function ImageEdit() {
  const cv = useRef(null);
  const raf = useRef(0);
  const imgUrl = useRef('');
  const [img, setImg] = useState(null);
  const [f, setF] = useState(DEF);
  const [rot, setRot] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [prompt, setPrompt] = useDraft('edit:prompt', '');
  const [den, setDen] = useState(0.5);
  const [res, setRes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => () => {
    if (raf.current) cancelAnimationFrame(raf.current);
    if (imgUrl.current) URL.revokeObjectURL(imgUrl.current);
  }, []);

  useEffect(() => {
    if (!img || !cv.current) return;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const c = cv.current;
      if (!c) return;
      const sw = rot % 180 !== 0;
      c.width = sw ? img.height : img.width;
      c.height = sw ? img.width : img.height;
      const x = c.getContext('2d');
      x.save();
      x.filter = `brightness(${f.brightness}%) contrast(${f.contrast}%) saturate(${f.saturate}%) blur(${f.blur}px) grayscale(${f.grayscale}%) sepia(${f.sepia}%)`;
      x.translate(c.width / 2, c.height / 2);
      x.rotate((rot * Math.PI) / 180);
      x.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      x.drawImage(img, -img.width / 2, -img.height / 2);
      x.restore();
    });
  }, [img, f, rot, flipH, flipV]);

  const load = (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !file.type.startsWith('image/')) {
      setErr('Please choose a valid image file.');
      return;
    }
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => {
      if (imgUrl.current) URL.revokeObjectURL(imgUrl.current);
      imgUrl.current = url;
      setImg(i); setF(DEF); setRot(0); setFlipH(false); setFlipV(false); setRes([]); setErr('');
    };
    i.onerror = () => {
      URL.revokeObjectURL(url);
      setErr('Could not read this image.');
    };
    i.src = url;
  };

  const download = () => {
    if (!cv.current) return;
    cv.current.toBlob((blob) => {
      if (!blob) { setErr('Could not export the image.'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = 'soufian-ai-edit.png';
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  };

  const aiEdit = async () => {
    if (!prompt.trim()) { setErr('Describe the change you want.'); return; }
    const c = cv.current, k = Math.min(1, 768 / Math.max(c.width, c.height));
    const w = Math.max(64, Math.round((c.width * k) / 8) * 8);
    const h = Math.max(64, Math.round((c.height * k) / 8) * 8);
    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    tmp.getContext('2d').drawImage(c, 0, 0, w, h);
    const b64 = tmp.toDataURL('image/png').split(',')[1];
    tmp.width = 0;

    setBusy(true); setErr(''); setRes([]);
    try {
      setRes(await image({ prompt, init_image: b64, denoising_strength: den, width: w, height: h, steps: 25 }));
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <>
      <Head title="Image Editing" desc="Built-in editor (works offline) plus optional AI editing." />
      <Card className="mb-5"><Field label="Open an image"><input type="file" accept="image/*" className="text-sm" onChange={(e) => load(e.target.files[0])} /></Field></Card>
      <Err>{err}</Err>
      {img && (
        <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_320px]">
          <Card className="grid place-items-center overflow-auto bg-[repeating-conic-gradient(#1a1a1c_0%_25%,#141416_0%_50%)] [background-size:20px_20px]">
            <canvas ref={cv} className="max-h-[70vh] max-w-full" />
          </Card>
          <div className="space-y-4">
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-white">Adjustments</h2>
              {Object.keys(DEF).map((k) => (
                <label key={k} className="block text-xs capitalize text-zinc-400">{k}: {f[k]}
                  <input type="range" className="w-full accent-[#5b8def]" min={RANGES[k][0]} max={RANGES[k][1]} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} />
                </label>
              ))}
              <div className="flex flex-wrap gap-2">
                <Ghost onClick={() => setRot((rot + 90) % 360)}>Rotate 90°</Ghost>
                <Ghost onClick={() => setFlipH(!flipH)}>Flip H</Ghost>
                <Ghost onClick={() => setFlipV(!flipV)}>Flip V</Ghost>
                <Ghost onClick={() => { setF(DEF); setRot(0); setFlipH(false); setFlipV(false); }}>Reset</Ghost>
              </div>
              <Primary onClick={download} className="w-full">Download PNG</Primary>
            </Card>
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-white">AI edit (img2img)</h2>
              <Note>Requires an external image model: Stable Diffusion WebUI with <code>--api</code>. This is img2img: low strength keeps the original, high strength reinvents it. For precise object removal or additions, an inpainting model is better.</Note>
              <textarea rows={3} className={inp} placeholder="Describe the result, e.g. same scene at sunset, warm light" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <label className="block text-xs text-zinc-400">Change strength: {den}
                <input type="range" className="w-full accent-[#5b8def]" min="0.1" max="0.95" step="0.05" value={den} onChange={(e) => setDen(Number(e.target.value))} />
              </label>
              <Primary onClick={aiEdit} disabled={busy} className="w-full">{busy ? <><Spinner /> Working…</> : 'Apply AI edit'}</Primary>
            </Card>
          </div>
        </div>
      )}
      {res.map((b, i) => (
        <Card key={i} className="mt-4">
          <img src={`data:image/png;base64,${b}`} alt="AI edit result" className="mx-auto max-h-[70vh] rounded" />
          <a download="soufian-ai-ai-edit.png" href={`data:image/png;base64,${b}`} className="mt-3 inline-block rounded-md border border-line px-3 py-1.5 text-sm hover:bg-white/5">Download PNG</a>
        </Card>
      ))}
    </>
  );
}
