export const inp = 'w-full rounded-md bg-ink border border-line px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-accent';
const b = 'rounded-md px-3.5 py-2 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2';
export const Primary = ({ className = '', ...p }) => <button {...p} className={`${b} bg-accent text-white hover:brightness-110 ${className}`} />;
export const Ghost = ({ className = '', ...p }) => <button {...p} className={`${b} border border-line text-zinc-200 hover:bg-white/5 ${className}`} />;
export const Spinner = () => <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />;
export const Err = ({ children }) => children ? <div className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">{children}</div> : null;
export const Note = ({ children }) => <div className="rounded-md border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">{children}</div>;
export const Card = ({ className = '', ...p }) => <div {...p} className={`rounded-lg border border-line bg-panel p-4 ${className}`} />;
export const Head = ({ title, desc, children }) => (
  <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
    <div><h1 className="text-xl font-semibold text-white">{title}</h1>{desc && <p className="mt-1 text-sm text-zinc-400">{desc}</p>}</div>
    <div className="flex gap-2">{children}</div>
  </div>
);
export const Field = ({ label, children }) => (
  <label className="block"><span className="mb-1 block text-xs font-medium uppercase tracking-wide text-zinc-400">{label}</span>{children}</label>
);
export const copy = (t) => navigator.clipboard.writeText(t);
