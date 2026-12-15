import { useRef, useState } from 'react';
import { useDraft } from '../lib/store.jsx';
import { cloudflareImage } from '../lib/api.js';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, inp } from '../components/ui.jsx';

const STYLES = { None: '', Photographic: ', photorealistic, natural light, 35mm photo, sharp focus', 'Cinematic': ', cinematic lighting, dramatic composition, film grain, shallow depth of field', Illustration: ', digital illustration, clean shapes, rich color', '3D render': ', 3D render, soft studio lighting, subsurface scattering, octane look', 'Minimal vector': ', minimal flat vector design, limited palette, bold shapes' };
const RATIOS = { 'Original (model default)': 0, '1:1': 1, '4:5': 0.8, '16:9': 16 / 9, '9:16': 9 / 16 };
let last = []; // results stay while you navigate (not saved to disk)

const cropDownload = async (url, ratio, name) => {
  const img = new Image(); img.src = url; await img.decode();
  let w = img.width, h = img.height, x = 0, y = 0;
  if (ratio) { if (w / h > ratio) { const nw = Math.round(h * ratio); x = Math.round((w - nw) / 2); w = nw; } else { const nh = Math.round(w / ratio); y = Math.round((h - nh) / 2); h = nh; } }
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h);
  c.toBlob((blob) => {
    c.width = 0;
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.download = name; a.href = u; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }, 'image/jpeg', 0.95);
};

export default function ImageStudio() {
  const INIT = { prompt: '', style: 'None', steps: 4, ratio: 'Original (model default)' };
  const [raw, setD] = useDraft('imagestudio', INIT);
  const d = { ...INIT, ...raw };
  const set = (k, v) => setD((p) => ({ ...INIT, ...p, [k]: v }));
  const [imgs, setImgs] = useState(last);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ac = useRef(null);

  const go = async (e) => {
    e?.preventDefault();
    if (!d.prompt.trim()) { setErr('Please describe the image.'); return; }
    setBusy(true); setErr(''); ac.current = new AbortController();
    try {
      const url = await cloudflareImage(d.prompt + STYLES[d.style], { steps: Number(d.steps), signal: ac.current.signal });
      last = [{ url, prompt: d.prompt }, ...last].slice(0, 6); setImgs(last);
    } catch (x) { if (x.name !== 'AbortError') setErr(x.message); }
    setBusy(false);
  };

  return (
    <>
      <Head title="Image Generator" desc="Text-to-image with FLUX.1 [schnell] on Cloudflare Workers AI." />
      <div className="mb-4"><Note>Cloud processing, not offline: images are made on Cloudflare using your own account and token. Cloudflare gives a free daily allowance, but it is limited and can change; when it is used up you get an error. Your PC cannot run image models like this locally without a GPU. The model has no documented size or aspect-ratio setting, so the ratio below only crops the downloaded file.</Note></div>
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <Card>
          <form onSubmit={go} className="space-y-4">
            <Field label="Prompt (max 2048 characters)"><textarea rows={6} maxLength={2000} className={inp} value={d.prompt} onChange={(e) => set('prompt', e.target.value)} placeholder="Describe the image in English for the best results." /></Field>
            <Field label="Style"><select className={inp} value={d.style} onChange={(e) => set('style', e.target.value)}>{Object.keys(STYLES).map((s) => <option key={s}>{s}</option>)}</select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Steps (1-8)"><input type="number" min="1" max="8" className={inp} value={d.steps} onChange={(e) => set('steps', e.target.value)} /></Field>
              <Field label="Download crop"><select className={inp} value={d.ratio} onChange={(e) => set('ratio', e.target.value)}>{Object.keys(RATIOS).map((s) => <option key={s}>{s}</option>)}</select></Field>
            </div>
            <div className="flex gap-2"><Primary type="submit" disabled={busy} className="flex-1">{busy ? <><Spinner /> Generating…</> : 'Generate'}</Primary>{busy && <Ghost type="button" onClick={() => ac.current.abort()}>Cancel</Ghost>}</div>
          </form>
        </Card>
        <div className="space-y-3">
          <Err>{err}</Err>
          {busy && <Card className="flex items-center gap-3 text-sm text-zinc-300"><Spinner /> Generating on Cloudflare…</Card>}
          {imgs.map((m, i) => (
            <Card key={m.url.slice(-40) + i}>
              <img src={m.url} alt={m.prompt} className="mx-auto max-h-[70vh] rounded" />
              <div className="mt-3 flex gap-2"><Primary onClick={() => cropDownload(m.url, RATIOS[d.ratio], `soufian-ai-${Date.now()}.jpg`)}>Download JPEG</Primary><Ghost onClick={go} disabled={busy}>Regenerate</Ghost></div>
            </Card>
          ))}
          {!busy && !imgs.length && !err && <Card className="text-sm text-zinc-500">Your image appears here. Recent results are kept until you refresh the page.</Card>}
        </div>
      </div>
    </>
  );
}
