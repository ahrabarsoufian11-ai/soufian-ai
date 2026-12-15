import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore, uid } from '../lib/store.jsx';
import { cloudflareChat } from '../lib/api.js';
import { fileToCanvas } from '../lib/ort.js';
import { Card, Err, Field, Ghost, Head, Note, Primary, Spinner, copy, inp } from '../components/ui.jsx';

const CATS = ['graphic design poster', 'advertising campaign', 'product photography', 'typography layout', 'branding identity', 'editorial layout', 'packaging design', 'social media design'];
const ANALYZE = 'TASK: REFERENCE ANALYSIS of the attached inspiration image. Judge only what is visible. Cover: COMPOSITION (grid, focal point, balance), COLOR PALETTE (5 colors with approximate HEX and role), TYPOGRAPHY (style, weight, hierarchy; say if there is no text), LIGHTING, VISUAL HIERARCHY (reading order), ART DIRECTION (mood, era, references), ADVERTISING CONCEPT (what idea or message it sells and how). End with 3 transferable design principles.';
const CREATE = 'TASK: ORIGINAL DESIGN FROM A REFERENCE. Use the analysis only to learn principles (hierarchy, rhythm, palette logic, lighting). Create an ORIGINAL composition for the brief. Do not recreate the reference\'s subject, layout, text, logo or distinctive elements. Output: CONCEPT; PRINCIPLES BORROWED (3); WHAT WE DELIBERATELY DO DIFFERENTLY; LAYOUT; PALETTE (HEX); TYPOGRAPHY (real Google Fonts); then "MAIN PROMPT:" followed by one English paragraph for an image model (no brand or artist names).';
const pinUrl = (s) => { try { const u = new URL(s.trim()); return u.protocol === 'https:' && /^([a-z0-9-]+\.)?pinterest\.[a-z.]{2,6}$|^pin\.it$/.test(u.hostname) ? u.href : null; } catch { return null; } };

export default function Pinterest() {
  const { db, update } = useStore();
  const nav = useNavigate();
  const refs = db.references || [];
  const cols = [...new Set(['Inbox', ...(db.collections || []), ...refs.map((r) => r.collection)])];
  const [q, setQ] = useState('');
  const [f, setF] = useState({ url: '', title: '', col: 'Inbox', newCol: '', note: '', img: '' });
  const [filter, setFilter] = useState('All');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [brief, setBrief] = useState({});
  const [pid, setPid] = useState(db.projects[0]?.id || '');
  const targetPid = db.projects.some((p) => p.id === pid) ? pid : (db.projects[0]?.id || '');
  const patch = (id, o) => update((d) => { const item = d.references.find((r) => r.id === id); if (item) Object.assign(item, o); });

  const search = (term) => window.open(`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(term)}`, '_blank', 'noopener,noreferrer');
  const pick = async (file) => {
    if (!file) return;
    try { const { canvas } = await fileToCanvas(file, 900); setF((p) => ({ ...p, img: canvas.toDataURL('image/jpeg', 0.82) })); canvas.width = 0; setErr(''); } catch (e) { setErr(e.message); }
  };
  const add = (e) => {
    e.preventDefault();
    if (!f.img) { setErr('Add the reference image (save it from Pinterest and choose the file here).'); return; }
    if (f.url.trim() && !pinUrl(f.url)) { setErr('That is not a Pinterest link. Use a https://www.pinterest.com/pin/… or pin.it link, or leave it empty.'); return; }
    const col = f.newCol.trim() || f.col;
    update((d) => {
      d.references = d.references || []; d.collections = d.collections || [];
      if (!d.collections.includes(col)) d.collections.push(col);
      d.references.unshift({ id: uid(), collection: col, title: f.title.trim() || 'Untitled reference', url: pinUrl(f.url) || '', img: f.img, note: f.note, date: Date.now() });
    });
    setF({ url: '', title: '', col, newCol: '', note: '', img: '' }); setErr('');
  };
  const ai = async (r, kind) => {
    setBusy(r.id + kind); setErr('');
    try {
      const msg = kind === 'a' ? `Reference title: ${r.title}\nUser note: ${r.note || 'none'}\nAnalyze the attached reference.`
        : `Brief: ${brief[r.id]}\n\nAnalysis of the reference (inspiration only):\n${r.analysis}`;
      const out = await cloudflareChat([{ role: 'user', content: msg }], kind === 'a' ? ANALYZE : CREATE, { temperature: kind === 'a' ? 0.4 : 0.85, images: kind === 'a' ? [r.img] : undefined });
      if (out.trim()) patch(r.id, kind === 'a' ? { analysis: out } : { created: out });
    } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const toGenerator = (text) => {
    const m = text.match(/MAIN PROMPT[\s:*\-]*([\s\S]*?)(?=\n[\s*#]*(NEGATIVE PROMPT|SETTINGS|VARIATION)|$)/i);
    update((d) => { d.drafts = d.drafts || {}; d.drafts.imagestudio = { ...(d.drafts.imagestudio || {}), prompt: (m ? m[1] : text).replace(/\*+/g, '').trim().slice(0, 2000) }; });
    nav('/image-generator');
  };
  const toProject = (r) => {
    if (!targetPid) return;
    update((d) => { const pr = d.projects.find((p) => p.id === targetPid); if (pr) pr.items.unshift({ id: uid(), type: 'Pinterest reference', title: r.title, content: `${r.title}\n${r.url || ''}\nNote: ${r.note || '-'}\n\n${r.analysis || ''}\n\n${r.created || ''}`.trim(), date: Date.now() }); });
  };
  const shown = refs.filter((r) => filter === 'All' || r.collection === filter);

  return (
    <>
      <Head title="Pinterest Inspiration Hub" desc="Find inspiration on Pinterest, keep references in collections, analyze them and create original work." />
      <div className="mb-4"><Note>SOUFIAN AI does not scrape Pinterest or log in for you. Search opens Pinterest in a new tab; you add references yourself (pin link + the image you saved). Pinterest's official API needs an approved developer app and OAuth, and I found no generally available public search endpoint, so it is not used. Pins belong to their creators: use references for private inspiration only.</Note></div>
      <Card className="mb-5 space-y-3">
        <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) search(q.trim()); }} className="flex gap-2">
          <input className={inp} placeholder="Search Pinterest, e.g. minimalist perfume poster" value={q} onChange={(e) => setQ(e.target.value)} />
          <Primary type="submit" disabled={!q.trim()}>Search on Pinterest</Primary>
        </form>
        <div className="flex flex-wrap gap-2">{CATS.map((c) => <Ghost key={c} className="!px-2.5 !py-1 text-xs" onClick={() => search(c + ' inspiration')}>{c}</Ghost>)}</div>
      </Card>
      <Card className="mb-5">
        <form onSubmit={add} className="grid gap-3 md:grid-cols-2">
          <Field label="Reference image (required)"><input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => pick(e.target.files[0])} /></Field>
          <Field label="Pinterest link (optional)"><input className={inp} placeholder="https://www.pinterest.com/pin/…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
          <Field label="Title"><input className={inp} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Collection"><div className="flex gap-2"><select className={inp} value={f.col} onChange={(e) => setF({ ...f, col: e.target.value })}>{cols.map((c) => <option key={c}>{c}</option>)}</select><input className={inp} placeholder="or new…" value={f.newCol} onChange={(e) => setF({ ...f, newCol: e.target.value })} /></div></Field>
          <div className="md:col-span-2"><Field label="Note"><textarea rows={2} className={inp} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="What do you like about it?" /></Field></div>
          {f.img && <img src={f.img} alt="Preview" className="max-h-40 rounded border border-line" />}
          <div className="md:col-span-2"><Primary type="submit">Save reference</Primary></div>
        </form>
      </Card>
      <div className="mb-3"><Err>{err}</Err></div>
      <div className="mb-3 flex flex-wrap gap-2">{['All', ...cols].map((c) => <Ghost key={c} className={`!px-2.5 !py-1 text-xs ${filter === c ? '!border-accent text-white' : ''}`} onClick={() => setFilter(c)}>{c}</Ghost>)}</div>
      {!shown.length && <p className="text-sm text-zinc-500">{refs.length ? 'No references in this collection.' : 'No references yet. Search on Pinterest, save an image you like, and add it above.'}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {shown.map((r) => (
          <Card key={r.id} className="space-y-3">
            <img src={r.img} alt={r.title} className="mx-auto max-h-72 rounded" />
            <div className="flex items-center justify-between gap-2"><div className="font-medium text-white">{r.title}</div><span className="rounded bg-white/5 px-2 py-0.5 text-xs text-zinc-400">{r.collection}</span></div>
            {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-sm text-accent hover:underline">Open original pin on Pinterest</a>}
            <textarea rows={2} className={inp} defaultValue={r.note} placeholder="Notes" onBlur={(e) => e.target.value !== r.note && patch(r.id, { note: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              <Primary onClick={() => ai(r, 'a')} disabled={!!busy}>{busy === r.id + 'a' ? <><Spinner /> Analyzing…</> : r.analysis ? 'Re-analyze' : 'Analyze reference'}</Primary>
              <Ghost onClick={() => { if (confirm('Delete this reference?')) update((d) => { d.references = d.references.filter((x) => x.id !== r.id); }); }}>Delete</Ghost>
            </div>
            {r.analysis && <div className="whitespace-pre-wrap rounded border border-line bg-ink p-3 text-sm">{r.analysis}<div className="mt-2"><Ghost onClick={() => copy(r.analysis)}>Copy</Ghost></div></div>}
            {r.analysis && (
              <div className="space-y-2">
                <input className={inp} placeholder="Your brief for an ORIGINAL design (e.g. poster for a jazz festival)" value={brief[r.id] || ''} onChange={(e) => setBrief({ ...brief, [r.id]: e.target.value })} />
                <Primary onClick={() => ai(r, 'c')} disabled={!!busy || !(brief[r.id] || '').trim()}>{busy === r.id + 'c' ? <><Spinner /> Creating…</> : 'Create original from this reference'}</Primary>
              </div>
            )}
            {r.created && <div className="whitespace-pre-wrap rounded border border-line bg-ink p-3 text-sm">{r.created}<div className="mt-2 flex gap-2"><Ghost onClick={() => copy(r.created)}>Copy</Ghost><Primary onClick={() => toGenerator(r.created)}>Send prompt to Image Generator</Primary></div></div>}
            {db.projects.length > 0 && <div className="flex gap-2"><select className={inp + ' !w-44'} value={targetPid} onChange={(e) => setPid(e.target.value)}>{db.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><Ghost onClick={() => toProject(r)}>Save to project</Ghost></div>}
          </Card>
        ))}
      </div>
    </>
  );
}
