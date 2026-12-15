import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore, useDraft, uid } from '../lib/store.jsx';
import { cloudflareChat } from '../lib/api.js';
import { Card, Err, Field, Ghost, Head, Primary, Spinner, copy, inp } from '../components/ui.jsx';

// field: [key, label, placeholder, type]  (type: 'area' or an array of select options)
const TOOLS = {
  'concept-lab': {
    title: 'Concept Lab', desc: 'Turn a brief into one committed campaign concept with specific visual executions.',
    fields: [['idea', 'Brief / idea', 'Brand, product, audience, goal, or a rough idea', 'area'], ['medium', 'Format', 'e.g. poster, social carousel, film, packaging'], ['audience', 'Audience (optional)', '']],
    temp: 0.85,
    system: 'TASK: CAMPAIGN CONCEPT. Commit to ONE concept; never offer alternatives. Output exactly: 1) CONCEPT: a name and one sentence, built on a real human insight or tension. 2) KEY VISUAL: precise (subject, framing, lens, light, palette, props, what is in focus). 3) COPY: headline, subline, CTA. 4) EXECUTIONS: three specific executions for the requested format, each with a concrete image and placement. 5) KILL LIST: three cliches to avoid for this brief. Do not repeat information between sections.',
  },
  'prompt-studio': {
    title: 'Prompt Studio', desc: 'Detailed, model-specific prompts for image generation.',
    fields: [['idea', 'What should the image show?', 'Any language. e.g. a lone astronaut watering a plant on the moon', 'area'], ['style', 'Style / mood', 'e.g. cinematic, soft light, 35mm film'], ['platform', 'Target model', '', ['Stable Diffusion', 'Midjourney', 'DALL-E / ChatGPT', 'Flux']]],
    temp: 0.7,
    system: 'TASK: IMAGE PROMPT ENGINEERING for the target model. Write all prompts in English even if the user writes another language (explanations in the user\'s language). Output exactly these labeled sections: "MAIN PROMPT:" (one dense paragraph: subject and action, composition and framing, camera/lens/angle, light direction and quality, color palette, materials and textures, atmosphere, style references, focal point and visual hierarchy); "NEGATIVE PROMPT:" (comma separated; write "none" for Midjourney, DALL-E and Flux); "SETTINGS:" (aspect ratio, and steps/CFG for Stable Diffusion or parameters for Midjourney); "VARIATION A:" and "VARIATION B:" (each a different composition or light, one paragraph).',
  },
  'art-direction': {
    title: 'Art Direction', desc: 'One distinctive, coherent visual direction a designer can use.',
    fields: [['brand', 'Brand / project', 'e.g. a specialty coffee roaster in Casablanca'], ['mood', 'Mood & references', 'e.g. warm, editorial, Moroccan modernism'], ['medium', 'Deliverables', 'e.g. logo, packaging, social, website']],
    temp: 0.8,
    system: 'TASK: ART DIRECTION. Commit to ONE distinctive, named direction. Sections: DIRECTION (name, two-sentence thesis, real references: movements, eras, artists); COLOR SYSTEM (5-6 colors with HEX, role and usage ratio, text pairs must have enough contrast); TYPOGRAPHY (real named fonts available on Google Fonts: display, text, fallback; scale and pairing logic); COMPOSITION (grid, spacing, cropping, scale rules); PHOTO / ILLUSTRATION (subject, lens, lighting, grading); TEXTURE AND GRAPHIC DEVICES; DO / DON\'T. All recommendations must agree with each other. No generic "modern and clean".',
  },
  'design-critique': {
    title: 'Design Critique', desc: 'Upload a design for an honest critique based on what is actually visible.',
    image: true,
    fields: [['goal', 'Goal of the design', 'e.g. sell tickets to a jazz festival'], ['audience', 'Audience (optional)', ''], ['notes', 'Extra context / description (optional)', 'Anything the image does not show', 'area']],
    temp: 0.4,
    system: 'TASK: DESIGN CRITIQUE. Be direct; do not flatter. Judge ONLY what is visible in the image (or, if no image is given, only what the description says, and state that clearly at the top). Output: SCORES out of 10 for hierarchy, typography, composition, color, spacing and alignment, contrast, visual balance, concept clarity and overall (honest scale: 5 is average, most work scores 4-7). WHAT I SEE (2-3 sentences proving you looked: layout, text you can read, colors). WHAT WORKS. WHAT FAILS (specific, pointing to locations in the design). TOP 3 FIXES in priority order, each as: problem, exact change, why it helps. If text is too small to read, say so. Never invent elements you cannot see.',
  },
};

// Downscale to max 1024px JPEG so vision analysis stays fast and the saved draft stays small.
const shrink = (file) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onerror = () => no(new Error('Could not read the file.'));
  r.onload = () => {
    const i = new Image();
    i.onerror = () => no(new Error('This is not a valid PNG/JPEG/WebP image.'));
    i.onload = () => {
      const k = Math.min(1, 1024 / Math.max(i.width, i.height)), c = document.createElement('canvas');
      c.width = Math.round(i.width * k); c.height = Math.round(i.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.85);
      c.width = 0;
      ok(url);
    };
    i.src = r.result;
  };
  r.readAsDataURL(file);
});

export default function Tool({ id }) {
  const t = TOOLS[id];
  const { db, update } = useStore();
  const nav = useNavigate();
  const [d, setD] = useDraft('tool:' + id, { v: {}, out: '', img: '' });
  const { v, out, img } = d;
  const [live, setLive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pid, setPid] = useState(db.projects[0]?.id || '');
  const [msg, setMsg] = useState('');
  const ac = useRef(null);
  const first = t.fields[0][0];
  const title = (v[first] || t.title).slice(0, 60);
  const shown = live ?? out;
  const targetPid = db.projects.some((p) => p.id === pid) ? pid : (db.projects[0]?.id || '');

  const run = async (e) => {
    e?.preventDefault();
    if (t.image ? !img && !v.notes?.trim() : !v[first]?.trim()) { setErr(t.image ? 'Upload an image (or describe the design).' : `Please fill in "${t.fields[0][1]}".`); return; }
    setBusy(true); setErr(''); setMsg(''); setLive('');
    ac.current = new AbortController();
    const body = t.fields.map(([k, l, , ty]) => (v[k] ? `${l}: ${v[k]}` : Array.isArray(ty) ? `${l}: ${ty[0]}` : '')).filter(Boolean).join('\n');
    let got = '';
    try {
      got = await cloudflareChat([{ role: 'user', content: body || 'Analyze the attached design.' }], t.system,
        { signal: ac.current.signal, temperature: t.temp, images: img ? [img] : undefined });
    } catch (x) { if (x.name !== 'AbortError') setErr(x.message); }
    if (got.trim()) setD((p) => ({ ...p, out: got }));
    setLive(null); setBusy(false);
  };
  const setField = (k, val) => setD((p) => ({ ...p, v: { ...p.v, [k]: val } }));
  const toProject = () => {
    if (!targetPid) return;
    update((x) => { const pr = x.projects.find((p) => p.id === targetPid); if (pr) pr.items.unshift({ id: uid(), type: t.title, title, content: out, date: Date.now() }); });
    setMsg('Saved to project.');
  };
  const toPrompts = () => { update((x) => { x.prompts.unshift({ id: uid(), title, text: out, tags: [t.title], date: Date.now() }); }); setMsg('Saved to Saved Prompts.'); };
  const toImageGen = () => {
    const m = out.match(/MAIN PROMPT[\s:*\-]*([\s\S]*?)(?=\n[\s*#]*(NEGATIVE PROMPT|SETTINGS|VARIATION)|$)/i);
    update((x) => { x.drafts = x.drafts || {}; const g = x.drafts.imagestudio || {}; x.drafts.imagestudio = { ...g, prompt: (m ? m[1] : out).replace(/\*+/g, '').trim().slice(0, 2000) }; });
    nav('/image-generator');
  };
  const pick = async (f) => { if (!f) return; try { const u = await shrink(f); setD((p) => ({ ...p, img: u })); setErr(''); } catch (x) { setErr(x.message); } };

  return (
    <>
      <Head title={t.title} desc={t.desc} />
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <Card>
          <form onSubmit={run} className="space-y-4">
            {t.image && (
              <Field label="Design image (PNG, JPEG, WebP)">
                <input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => pick(e.target.files[0])} />
                {img && <div className="mt-2"><img src={img} alt="Uploaded design" className="max-h-60 rounded border border-line" /><button type="button" className="mt-1 text-xs text-zinc-400 hover:text-white" onClick={() => setD((p) => ({ ...p, img: '' }))}>Remove image</button></div>}
              </Field>
            )}
            {t.fields.map(([k, label, ph, type]) => (
              <Field key={k} label={label}>
                {Array.isArray(type) ? (
                  <select className={inp} value={v[k] || type[0]} onChange={(e) => setField(k, e.target.value)}>{type.map((o) => <option key={o}>{o}</option>)}</select>
                ) : type === 'area' ? (
                  <textarea rows={5} className={inp} placeholder={ph} value={v[k] || ''} onChange={(e) => setField(k, e.target.value)} />
                ) : (
                  <input className={inp} placeholder={ph} value={v[k] || ''} onChange={(e) => setField(k, e.target.value)} />
                )}
              </Field>
            ))}
            {t.image && <p className="text-xs text-zinc-500">Uses Cloudflare Gemma 4 vision (cloud). Without an image, only your written description is judged.</p>}
            <div className="flex gap-2">
              <Primary type="submit" disabled={busy} className="flex-1">{busy ? <><Spinner /> Generating…</> : 'Generate'}</Primary>
              {busy && <Ghost type="button" onClick={() => ac.current?.abort()}>Stop</Ghost>}
            </div>
          </form>
        </Card>
        <div className="space-y-3">
          <Err>{err}</Err>
          {busy && !live && <Card className="flex items-center gap-3 text-sm text-zinc-300"><Spinner /> Waiting for Cloudflare Gemma 4…</Card>}
          {!shown && !busy && !err && <Card className="text-sm text-zinc-500">Your result will appear here. Results and inputs are saved automatically.</Card>}
          {shown && (
            <Card>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">{shown}</div>
              {!busy && (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <Ghost onClick={() => { copy(out); setMsg('Copied.'); }}>Copy</Ghost>
                  <Ghost onClick={run}>Regenerate</Ghost>
                  <Ghost onClick={toPrompts}>Save to prompts</Ghost>
                  {id === 'prompt-studio' && <Primary onClick={toImageGen}>Send to Image Generator</Primary>}
                  {db.projects.length > 0 ? (
                    <span className="flex gap-2">
                      <select className={inp + ' !w-40'} value={targetPid} onChange={(e) => setPid(e.target.value)}>{db.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                      <Ghost onClick={toProject}>Save to project</Ghost>
                    </span>
                  ) : <span className="text-xs text-zinc-500">Create a project to save results.</span>}
                  {msg && <span className="text-xs text-emerald-400">{msg}</span>}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
