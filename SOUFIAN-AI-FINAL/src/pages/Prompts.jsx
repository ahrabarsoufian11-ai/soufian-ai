import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore, uid } from '../lib/store.jsx';
import { Card, Field, Ghost, Head, Primary, copy, inp } from '../components/ui.jsx';

export default function Prompts() {
  const { db, update } = useStore();
  const nav = useNavigate();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [tags, setTags] = useState('');
  const [q, setQ] = useState('');
  const list = db.prompts.filter((p) => (p.title + p.text + p.tags.join(' ')).toLowerCase().includes(q.toLowerCase()));

  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    update((d) => { d.prompts.unshift({ id: uid(), title: title.trim() || text.slice(0, 40), text, tags: tags.split(',').map((t) => t.trim()).filter(Boolean), date: Date.now() }); });
    setTitle(''); setText(''); setTags('');
  };

  return (
    <>
      <Head title="Saved Prompts" desc="Your personal prompt library." />
      <Card className="mb-5">
        <form onSubmit={add} className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Title"><input className={inp} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Tags (comma separated)"><input className={inp} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="poster, cinematic" /></Field>
          </div>
          <Field label="Prompt"><textarea rows={3} className={inp} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Primary type="submit">Save prompt</Primary>
        </form>
      </Card>
      <input className={inp + ' mb-4'} placeholder="Search prompts…" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.length === 0 && <p className="text-sm text-zinc-500">{db.prompts.length ? 'No prompts match your search.' : 'No saved prompts yet.'}</p>}
      <div className="space-y-3">
        {list.map((p) => (
          <Card key={p.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium text-white">{p.title}</div>
              <div className="flex gap-2">
                <Ghost onClick={() => copy(p.text)}>Copy</Ghost>
                <Ghost onClick={() => { update((d) => { d.drafts = d.drafts || {}; d.drafts.imagestudio = { ...(d.drafts.imagestudio || {}), prompt: p.text.slice(0, 2000) }; }); nav('/image-generator'); }}>Use in Image Generator</Ghost>
                <Ghost onClick={() => update((d) => { d.prompts = d.prompts.filter((x) => x.id !== p.id); })}>Delete</Ghost>
              </div>
            </div>
            <div className="mt-2 whitespace-pre-wrap text-sm text-zinc-300">{p.text}</div>
            {p.tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{p.tags.map((t) => <span key={t} className="rounded bg-white/5 px-2 py-0.5 text-xs text-zinc-400">{t}</span>)}</div>}
          </Card>
        ))}
      </div>
    </>
  );
}
