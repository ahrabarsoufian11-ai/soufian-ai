import { useState } from 'react';
import { image, healthImage } from '../lib/api.js';
import { useDraft } from '../lib/store.jsx';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, inp } from '../components/ui.jsx';

let lastImgs = []; // keeps the last results while you move between pages (cleared on refresh)

export default function ImageGen() {
  const [d, setD] = useDraft('imagegen', { prompt: '', neg: 'blurry, low quality, deformed, watermark, text', size: '512x512', steps: 25 });
  const set = (k, val) => setD((p) => ({ ...p, [k]: val }));
  const [imgs, setImgs] = useState(lastImgs);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [conn, setConn] = useState(null);

  const go = async (e) => {
    e.preventDefault();
    if (!d.prompt.trim()) { setErr('Please write a prompt.'); return; }
    const [width, height] = d.size.split('x').map(Number);
    setBusy(true); setErr('');
    try { const r = await image({ prompt: d.prompt, negative_prompt: d.neg, width, height, steps: Number(d.steps) }); lastImgs = r; setImgs(r); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <>
      <Head title="Image Generation" desc="Text-to-image using Stable Diffusion WebUI (AUTOMATIC1111).">
        <Ghost onClick={async () => { setConn('…'); setConn(await healthImage()); }}>Test connection</Ghost>
      </Head>
      <div className="mb-4 space-y-2">
        <Note>Requires an external engine: Stable Diffusion WebUI (AUTOMATIC1111) running with <code>--api</code> at the address set in Settings. Without it nothing can be generated.</Note>
        {conn && conn !== '…' && (conn.ok ? <p className="text-sm text-emerald-400">Connected. Checkpoints found: {conn.models.length ? conn.models.join(', ') : 'none (download one into models/Stable-diffusion)'}</p> : <Err>{conn.error}</Err>)}
      </div>
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <Card>
          <form onSubmit={go} className="space-y-4">
            <Field label="Prompt"><textarea rows={7} className={inp} value={d.prompt} onChange={(e) => set('prompt', e.target.value)} placeholder="Describe the image, or send one from Prompt Studio." /></Field>
            <Field label="Negative prompt"><input className={inp} value={d.neg} onChange={(e) => set('neg', e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Size"><select className={inp} value={d.size} onChange={(e) => set('size', e.target.value)}>{['512x512', '512x768', '768x512', '768x768'].map((s) => <option key={s}>{s}</option>)}</select></Field>
              <Field label="Steps"><input type="number" min="5" max="60" className={inp} value={d.steps} onChange={(e) => set('steps', e.target.value)} /></Field>
            </div>
            <Primary type="submit" disabled={busy} className="w-full">{busy ? <><Spinner /> Generating…</> : 'Generate image'}</Primary>
          </form>
        </Card>
        <div className="space-y-3">
          <Err>{err}</Err>
          {busy && <Card className="flex items-center gap-3 text-sm text-zinc-300"><Spinner /> Generating. Seconds on a good GPU, many minutes on CPU.</Card>}
          {imgs.map((b, i) => (
            <Card key={i}>
              <img src={`data:image/png;base64,${b}`} alt="Generated" className="mx-auto max-h-[70vh] rounded" />
              <a download={`soufian-ai-${Date.now()}.png`} href={`data:image/png;base64,${b}`} className="mt-3 inline-block rounded-md border border-line px-3 py-1.5 text-sm hover:bg-white/5">Download PNG</a>
            </Card>
          ))}
          {!busy && !imgs.length && !err && <Card className="text-sm text-zinc-500">Your image will appear here.</Card>}
        </div>
      </div>
    </>
  );
}
