import { useState } from 'react';
import { useStore, uid } from '../lib/store.jsx';
import { Card, Field, Ghost, Head, Primary, copy, inp } from '../components/ui.jsx';

export default function Projects() {
  const { db, update } = useStore();
  const [sel, setSel] = useState(null);
  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const p = db.projects.find((x) => x.id === sel);

  const create = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = uid();
    update((d) => { d.projects.unshift({ id, name: name.trim(), brief, items: [], date: Date.now() }); });
    setName(''); setBrief(''); setSel(id);
  };

  if (p) {
    return (
      <>
        <Head title={p.name} desc="Project workspace">
          <Ghost onClick={() => setSel(null)}>Back</Ghost>
          <Ghost onClick={() => { if (confirm('Delete this project and all its saved results?')) { update((d) => { d.projects = d.projects.filter((x) => x.id !== p.id); }); setSel(null); } }}>Delete project</Ghost>
        </Head>
        <Card className="mb-4">
          <Field label="Brief">
            <textarea rows={3} className={inp} value={p.brief} placeholder="Describe the project…" onChange={(e) => update((d) => { d.projects.find((x) => x.id === p.id).brief = e.target.value; })} />
          </Field>
        </Card>
        {p.items.length === 0 && <Card className="text-sm text-zinc-500">No saved results yet. Use any AI tool and choose "Save to project".</Card>}
        <div className="space-y-3">
          {p.items.map((i) => (
            <Card key={i.id}>
              <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
                <span className="font-semibold uppercase tracking-wide">{i.type} · {new Date(i.date).toLocaleDateString()}</span>
                <span className="flex gap-2">
                  <button className="hover:text-white" onClick={() => copy(i.content)}>Copy</button>
                  <button className="hover:text-red-400" onClick={() => update((d) => { const pr = d.projects.find((x) => x.id === p.id); pr.items = pr.items.filter((x) => x.id !== i.id); })}>Delete</button>
                </span>
              </div>
              <div className="whitespace-pre-wrap text-sm">{i.content}</div>
            </Card>
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <Head title="Projects" desc="Organize your campaigns and keep AI results together." />
      <Card className="mb-5">
        <form onSubmit={create} className="grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
          <Field label="Project name"><input className={inp} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Atlas Summer Campaign" /></Field>
          <Field label="Brief (optional)"><input className={inp} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="One line about the project" /></Field>
          <Primary type="submit">Create project</Primary>
        </form>
      </Card>
      {db.projects.length === 0 && <p className="text-sm text-zinc-500">No projects yet. Create your first one above.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {db.projects.map((x) => (
          <button key={x.id} onClick={() => setSel(x.id)} className="rounded-lg border border-line bg-panel p-4 text-left hover:border-accent">
            <div className="font-medium text-white">{x.name}</div>
            <div className="mt-1 line-clamp-2 text-sm text-zinc-400">{x.brief || 'No brief'}</div>
            <div className="mt-3 text-xs text-zinc-500">{x.items.length} saved result{x.items.length === 1 ? '' : 's'}</div>
          </button>
        ))}
      </div>
    </>
  );
}
