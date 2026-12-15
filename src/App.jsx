import { Suspense, lazy, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { useStore } from './lib/store.jsx';
import { Spinner } from './components/ui.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Projects = lazy(() => import('./pages/Projects.jsx'));
const Chat = lazy(() => import('./pages/Chat.jsx'));
const Tool = lazy(() => import('./pages/Tool.jsx'));
const ImageGen = lazy(() => import('./pages/ImageGen.jsx'));
const ImageEdit = lazy(() => import('./pages/ImageEdit.jsx'));
const Prompts = lazy(() => import('./pages/Prompts.jsx'));
const ImageStudio = lazy(() => import('./pages/ImageStudio.jsx'));
const DesignAnalysis = lazy(() => import('./pages/DesignAnalysis.jsx'));
const BgRemover = lazy(() => import('./pages/BgRemover.jsx'));
const Upscaler = lazy(() => import('./pages/Upscaler.jsx'));
const Pinterest = lazy(() => import('./pages/Pinterest.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));

const NAV = [
  ['Workspace', [['/', 'Dashboard'], ['/projects', 'Projects']]],
  ['Create with AI', [['/chat', 'AI Creative Chat'], ['/concept-lab', 'Concept Lab'], ['/prompt-studio', 'Prompt Studio'], ['/art-direction', 'Art Direction'], ['/design-critique', 'Design Critique']]],
  ['Studio', [['/image-generator', 'Image Generator'], ['/design-analysis', 'Design Analysis'], ['/background-remover', 'Background Remover'], ['/image-upscaler', 'Image Upscaler'], ['/pinterest', 'Pinterest Hub']]],
  ['Edit and advanced', [['/image-editing', 'Image Editing'], ['/image-generation', 'Local Stable Diffusion (optional)']]],
  ['Library', [['/saved-prompts', 'Saved Prompts'], ['/settings', 'Settings']]],
];

export default function App() {
  const { db, error } = useStore();
  const [open, setOpen] = useState(false);

  if (error && !db) return <div className="grid h-full place-items-center p-6 text-center text-red-300">{error}</div>;
  if (!db) return <div className="grid h-full place-items-center"><Spinner /></div>;

  return (
    <div className="flex h-full">
      <aside className={`fixed inset-y-0 left-0 z-30 w-64 shrink-0 overflow-y-auto border-r border-line bg-panel p-4 transition-transform md:static md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-6 px-2 text-lg font-bold tracking-wide text-white">SOUFIAN<span className="text-accent"> AI</span></div>
        {NAV.map(([group, items]) => (
          <div key={group} className="mb-5">
            <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">{group}</div>
            {items.map(([to, label]) => (
              <NavLink key={to} to={to} end onClick={() => setOpen(false)}
                className={({ isActive }) => `block rounded-md border-l-2 px-3 py-2 text-sm ${isActive ? 'border-accent bg-white/5 text-white' : 'border-transparent text-zinc-400 hover:bg-white/5 hover:text-zinc-100'}`}>
                {label}
              </NavLink>
            ))}
          </div>
        ))}
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/60 md:hidden" onClick={() => setOpen(false)} />}
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center border-b border-line bg-ink/90 px-4 py-3 backdrop-blur md:hidden">
          <button onClick={() => setOpen(true)} className="rounded-md border border-line px-3 py-1 text-sm">Menu</button>
          <span className="ml-3 font-semibold">SOUFIAN AI</span>
        </div>
        <div className="mx-auto max-w-5xl p-5 md:p-8">
          <Suspense fallback={<div className="grid h-64 place-items-center"><Spinner /></div>}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/chat" element={<Chat />} />
              {['concept-lab', 'prompt-studio', 'art-direction', 'design-critique'].map((id) => (
                <Route key={id} path={`/${id}`} element={<Tool key={id} id={id} />} />
              ))}
              <Route path="/image-generator" element={<ImageStudio />} />
              <Route path="/design-analysis" element={<DesignAnalysis />} />
              <Route path="/background-remover" element={<BgRemover />} />
              <Route path="/image-upscaler" element={<Upscaler />} />
              <Route path="/pinterest" element={<Pinterest />} />
              <Route path="/image-generation" element={<ImageGen />} />
              <Route path="/image-editing" element={<ImageEdit />} />
              <Route path="/saved-prompts" element={<Prompts />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Dashboard />} />
            </Routes>
          </Suspense>
        </div>
      </main>
    </div>
  );
}
