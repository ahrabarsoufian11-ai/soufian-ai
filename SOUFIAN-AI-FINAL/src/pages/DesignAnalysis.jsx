import { useRef, useState } from 'react';
import { useDraft } from '../lib/store.jsx';
import { cloudflareChat } from '../lib/api.js';
import { fileToCanvas } from '../lib/ort.js';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, copy, inp } from '../components/ui.jsx';

const SYSTEM = 'TASK: DESIGN ANALYSIS of the attached image. Be direct and honest; no flattery. Judge ONLY what is visible; never invent elements. Cover: visual hierarchy, composition, typography (if any text), color theory, lighting, contrast, balance, negative space, visual storytelling, advertising effectiveness, professional execution. Output: 1) WHAT I SEE (3 sentences proving you looked: layout, readable text, colors). 2) SCORES out of 10 for each criterion above, then OVERALL = the average rounded; honest scale (5 is average, most work scores 4-7). 3) MAIN PROBLEMS (specific, pointing to locations in the image) and why each matters. 4) TOP 3 FIXES in priority order: problem, exact change, why it helps. 5) ART DIRECTION: three concrete suggestions. If something cannot be judged (tiny text, no copy), say so.';

export default function DesignAnalysis() {
  const [d, setD] = useDraft('analysis', { goal: '', notes: '', img: '', out: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ac = useRef(null);
  const set = (k, v) => setD((p) => ({ ...p, [k]: v }));

  const pick = async (f) => {
    if (!f) return;
    try { const { canvas } = await fileToCanvas(f, 1280); setD((p) => ({ ...p, img: canvas.toDataURL('image/jpeg', 0.85), out: '' })); setErr(''); }
    catch (e) { setErr(e.message); }
  };
  const run = async () => {
    setBusy(true); setErr(''); ac.current = new AbortController();
    try {
      const msg = `Goal of the design: ${d.goal || 'not given'}\nContext: ${d.notes || 'none'}\nAnalyze the attached design.`;
      const out = await cloudflareChat([{ role: 'user', content: msg }], SYSTEM, { signal: ac.current.signal, temperature: 0.4, images: [d.img] });
      if (out.trim()) set('out', out);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <>
      <Head title="Design Analysis" desc="Upload a design and get an honest critique from a vision AI." />
      <div className="mb-4"><Note>Cloud processing: your image is sent to Cloudflare Workers AI (Gemma 4) through your own backend and API token. Cloudflare's free allowance applies; this is not unlimited. If the model cannot read the image you get an error, never a made-up analysis.</Note></div>
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <Card className="space-y-4">
          <Field label="Design image (JPG, PNG, WebP)"><input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => pick(e.target.files[0])} /></Field>
          {d.img && <img src={d.img} alt="Uploaded design" className="max-h-64 rounded border border-line" />}
          <Field label="Goal of the design"><input className={inp} value={d.goal} onChange={(e) => set('goal', e.target.value)} placeholder="e.g. sell tickets to a jazz festival" /></Field>
          <Field label="Extra context (optional)"><textarea rows={3} className={inp} value={d.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          <div className="flex gap-2"><Primary onClick={run} disabled={busy || !d.img} className="flex-1">{busy ? <><Spinner /> Analyzing…</> : 'Analyze design'}</Primary>{busy && <Ghost onClick={() => ac.current.abort()}>Stop</Ghost>}</div>
        </Card>
        <div className="space-y-3">
          <Err>{err}</Err>
          {d.out ? <Card><div className="whitespace-pre-wrap text-sm leading-relaxed">{d.out}</div><div className="mt-3 border-t border-line pt-3"><Ghost onClick={() => copy(d.out)}>Copy</Ghost></div></Card>
            : !busy && !err && <Card className="text-sm text-zinc-500">The analysis appears here.</Card>}
        </div>
      </div>
    </>
  );
}
