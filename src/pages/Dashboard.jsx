import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../lib/store.jsx';
import { health } from '../lib/api.js';
import { Card, Head } from '../components/ui.jsx';

export default function Dashboard() {
  const { db } = useStore();
  const [h, setH] = useState(null);
  useEffect(() => { health().then(setH); }, []);
  const items = db.projects.flatMap((p) => p.items.map((i) => ({ ...i, project: p.name }))).sort((a, b) => b.date - a.date);
  const stats = [['Projects', db.projects.length], ['Saved results', items.length], ['Saved prompts', db.prompts.length], ['Pinterest references', (db.references || []).length]];
  const quick = [['/chat', 'AI Chat'], ['/image-generator', 'Image Generator'], ['/design-analysis', 'Design Analysis'], ['/background-remover', 'Background Remover'], ['/image-upscaler', 'Image Upscaler'], ['/pinterest', 'Pinterest Hub'], ['/prompt-studio', 'Prompt Studio'], ['/art-direction', 'Art Direction']];
  const row = (label, ok, okText, noText) => <li className="flex items-center justify-between py-1.5 text-sm"><span>{label}</span><span className={ok ? 'text-emerald-400' : 'text-amber-300'}>{ok ? okText : noText}</span></li>;

  return (
    <>
      <Head title="Dashboard" desc="Your creative workspace at a glance." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(([l, n]) => <Card key={l}><div className="text-3xl font-semibold text-white">{n}</div><div className="text-sm text-zinc-400">{l}</div></Card>)}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-2 text-sm font-semibold text-white">Engines</h2>
          <ul className="divide-y divide-line">
            {row('Cloudflare Workers AI (Chat, Image Generator, Design Analysis, Pinterest Hub)', h?.cloudflare, 'credentials found in .env', h ? 'not configured: add the keys to .env' : 'checking…')}
            {row('Background Remover, Image Upscaler', true, 'run in your browser, offline', '')}
            {row('Ollama (optional local chat)', h?.ok, 'connected', 'not running (optional)')}
          </ul>
          <p className="mt-3 text-xs text-zinc-500">Cloud features use your Cloudflare free allowance, which is limited. Local Stable Diffusion is optional and needs a GPU.</p>
        </Card>
        <Card>
          <h2 className="mb-2 text-sm font-semibold text-white">Quick start</h2>
          <div className="flex flex-wrap gap-2">{quick.map(([to, l]) => <Link key={to} to={to} className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-white/5">{l}</Link>)}</div>
        </Card>
      </div>
      <Card className="mt-4">
        <h2 className="mb-3 text-sm font-semibold text-white">Recent saved results</h2>
        {items.length === 0 ? <p className="text-sm text-zinc-400">Nothing saved yet. Generate something and save it to a project.</p> : (
          <ul className="divide-y divide-line">
            {items.slice(0, 6).map((i) => (
              <li key={i.id} className="flex items-center justify-between py-2 text-sm"><span className="truncate"><span className="text-zinc-400">{i.type}:</span> {i.title}</span><span className="ml-3 shrink-0 text-xs text-zinc-500">{i.project}</span></li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
