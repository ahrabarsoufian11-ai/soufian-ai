import { useState } from 'react';
import { useStore } from '../lib/store.jsx';
import { health, healthImage } from '../lib/api.js';
import { Card, Field, Ghost, Head, Note, Primary, Spinner, inp } from '../components/ui.jsx';

export default function Settings() {
  const { db, update, saveNow } = useStore();
  const [s, setS] = useState(db.settings);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const [timg, setTimg] = useState(null);
  const [cft, setCft] = useState(null);

  const save = async () => {
    await saveNow((d) => { d.settings = s; });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };
  const check = async () => {
    setTesting(true); setTest(null);
    await saveNow((d) => { d.settings = s; });
    const [h, hi] = await Promise.all([health(), healthImage()]);
    setTest(h); setTimg(hi); setTesting(false);
  };
  const exportData = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'soufian-ai-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <Head title="Settings" desc="Connections and data." />
      <Card className="mb-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Optional local engine: Ollama (not needed when you use Cloudflare)</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Ollama URL"><input className={inp} value={s.ollamaUrl} onChange={(e) => setS({ ...s, ollamaUrl: e.target.value })} /></Field>
          <Field label="Text model"><input className={inp} value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })} /></Field>
          <Field label="Vision model (Design Critique with images)"><input className={inp} value={s.visionModel || ''} onChange={(e) => setS({ ...s, visionModel: e.target.value })} /></Field>
        </div>
        <h2 className="pt-2 text-sm font-semibold text-white">Optional local engine: Stable Diffusion WebUI (not needed for the Cloudflare Image Generator)</h2>
        <Field label="Stable Diffusion WebUI URL"><input className={inp} value={s.sdUrl} onChange={(e) => setS({ ...s, sdUrl: e.target.value })} /></Field>
        <Note>Image Generation and AI Image Editing only work if Stable Diffusion WebUI (AUTOMATIC1111) is installed and started with <code>--api</code>. Without it, those two features show an error. The built-in image editor needs nothing.</Note>
        <div className="flex flex-wrap items-center gap-2">
          <Primary onClick={save}>Save settings</Primary>
          <Ghost onClick={check} disabled={testing}>{testing ? <><Spinner /> Testing…</> : 'Test connections'}</Ghost>
          {saved && <span className="text-sm text-emerald-400">Saved.</span>}
        </div>
        {test && <p className={`text-sm ${test.cloudflare ? 'text-emerald-400' : 'text-amber-300'}`}>{test.cloudflare ? 'Cloudflare: credentials found in .env.' : 'Cloudflare: not configured (.env needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN).'}</p>}
        <div><Ghost onClick={async () => { setCft('…'); setCft(await fetch('/api/cloudflare/test', { method: 'POST' }).then((r) => r.json()).catch(() => ({ ok: false, error: 'Backend not reachable.' }))); }}>Test Cloudflare (sends one tiny request)</Ghost>{cft && cft !== '…' && <p className={`mt-2 text-sm ${cft.ok ? 'text-emerald-400' : 'text-red-300'}`}>{cft.ok ? `Cloudflare works (${cft.model}).` : cft.error}</p>}</div>
        {timg && <p className={`text-sm ${timg.ok ? 'text-emerald-400' : 'text-red-300'}`}>{timg.ok ? `Image engine connected (${timg.models.length} model(s) found).` : timg.error}</p>}
        {test && (test.ok
          ? <p className={`text-sm ${test.modelInstalled ? 'text-emerald-400' : 'text-amber-300'}`}>{test.modelInstalled ? `Ollama connected. Text model installed. ${test.visionInstalled ? 'Vision model installed.' : `Vision model "${test.visionModel}" is not installed (needed for image critique): ollama pull ${test.visionModel}`}` : `Connected, but model "${test.model}" is not installed. Installed: ${test.models.join(', ') || 'none'}.`}</p>
          : <p className="text-sm text-amber-300">{test.error} (optional engine)</p>)}
      </Card>
      <Card className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Data</h2>
        <p className="text-sm text-zinc-400">Everything is stored in <code>data/db.json</code> inside the project folder.</p>
        <div className="flex gap-2">
          <Ghost onClick={exportData}>Export backup</Ghost>
          <Ghost onClick={() => { if (confirm('Delete ALL projects, prompts and chat history?')) update((d) => { d.projects = []; d.prompts = []; d.chat = []; }); }}>Delete all data</Ghost>
        </div>
      </Card>
    </>
  );
}
