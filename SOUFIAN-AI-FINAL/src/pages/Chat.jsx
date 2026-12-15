import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useStore, useDraft } from '../lib/store.jsx';
import { aiStream, cloudflareChatStream, health } from '../lib/api.js';
import { downloadFile, extractJsonContent, parseMessageBlocks } from '../lib/chatFiles.js';
import { Err, Ghost, Head, Note, Primary, Spinner, copy, inp } from '../components/ui.jsx';

const TASK = 'TASK: open creative conversation. Answer any question about graphic design, advertising, branding, typography, composition, color, campaigns, storytelling or art direction, and follow-ups using the conversation so far. Give a concrete, opinionated answer; if the premise is weak, say so and why. If the user asks to generate or export a file (TXT, Markdown, JSON, HTML, CSS, JS, Python, or code), output the complete file content inside a properly tagged fenced code block (for example ```json or ```python) with a filename comment on the first line when helpful.';

const MessageBubble = memo(function MessageBubble({ m }) {
  const isUser = m.role === 'user';
  const blocks = useMemo(() => (isUser ? null : parseMessageBlocks(m.content)), [isUser, m.content]);
  const [copied, setCopied] = useState(false);

  const doCopy = (val) => {
    copy(val);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%]">
          <div dir="auto" className="whitespace-pre-wrap rounded-lg bg-accent px-3 py-2 text-sm text-white">{m.content}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex">
      <div className="max-w-[88%] space-y-2">
        <div dir="auto" className="space-y-2 rounded-lg border border-line bg-ink px-3 py-2 text-sm">
          {blocks.map((b, idx) =>
            b.type === 'code' ? (
              <div key={idx} className="overflow-hidden rounded-md border border-line bg-panel">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-xs text-zinc-400">
                  <span className="font-mono">{b.filename} ({b.lang})</span>
                  <div className="flex gap-2">
                    <button type="button" className="hover:text-white" onClick={() => copy(b.content)}>Copy</button>
                    <button type="button" className="text-accent hover:underline" onClick={() => downloadFile(b.content, b.filename, b.mime)}>Download .{b.ext}</button>
                  </div>
                </div>
                <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-zinc-100">{b.content}</pre>
              </div>
            ) : (
              <div key={idx} className="whitespace-pre-wrap leading-relaxed">{b.content}</div>
            )
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
          <button type="button" className="hover:text-white" onClick={() => doCopy(m.content)}>{copied ? 'Copied' : 'Copy'}</button>
          <button type="button" className="hover:text-white" onClick={() => downloadFile(m.content, `soufian-ai-reply-${Date.now()}.md`, 'text/markdown;charset=utf-8')}>Download .md</button>
          <button type="button" className="hover:text-white" onClick={() => downloadFile(m.content, `soufian-ai-reply-${Date.now()}.txt`, 'text/plain;charset=utf-8')}>Download .txt</button>
          <button type="button" className="hover:text-white" onClick={() => downloadFile(extractJsonContent(m.content), `soufian-ai-reply-${Date.now()}.json`, 'application/json')}>Download .json</button>
        </div>
      </div>
    </div>
  );
});

export default function Chat() {
  const { db, updateSlice, saveNow } = useStore();
  const [text, setText] = useDraft('chatInput', '');
  const [provider, setProvider] = useDraft('chatProvider', 'cloudflare');
  const [live, setLive] = useState(null);
  const [err, setErr] = useState('');
  const [timing, setTiming] = useState(null);
  const [cfReady, setCfReady] = useState(null);
  const [olUp, setOlUp] = useState(false);
  const ac = useRef(null);
  const end = useRef(null);
  const lastScroll = useRef(0);
  const liveBuf = useRef('');
  const rafId = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;
  const busy = live !== null;

  useEffect(() => {
    health().then((h) => { setCfReady(!!h.cloudflare); setOlUp(!!h.ok); });
    return () => {
      ac.current?.abort();
      if (rafId.current) cancelAnimationFrame(rafId.current);
    };
  }, []);

  useEffect(() => {
    const now = Date.now();
    if (now - lastScroll.current > 120 || live === null) {
      lastScroll.current = now;
      end.current?.scrollIntoView({ block: 'end' });
    }
  }, [db.chat.length, live]);

  const send = async () => {
    const q = text.trim();
    if (!q || busy) return;
    const t0 = performance.now();
    const next = [...db.chat, { role: 'user', content: q }];
    updateSlice('chat', (d) => { d.chat = next; });
    setText(''); setErr(''); setLive(''); setTiming(null);
    liveBuf.current = '';

    ac.current = new AbortController();
    const signal = ac.current.signal;
    const msgs = next.slice(-12).map(({ role, content }) => ({ role, content }));
    const prepMs = Math.round(performance.now() - t0);

    const onToken = (fullText) => {
      liveBuf.current = fullText;
      if (!rafId.current) {
        rafId.current = requestAnimationFrame(() => {
          rafId.current = 0;
          setLive(liveBuf.current);
        });
      }
    };

    let got = '';
    let streamMetrics = null;
    try {
      const fn = provider === 'cloudflare' ? cloudflareChatStream : aiStream;
      const res = await fn(msgs, TASK, onToken, { signal });
      got = res.text || liveBuf.current;
      streamMetrics = res.metrics;
    } catch (e) {
      got = liveBuf.current;
      if (e.name !== 'AbortError') setErr(e.message);
    } finally {
      if (rafId.current) { cancelAnimationFrame(rafId.current); rafId.current = 0; }
      const clean = got.replace(/(?:^|\n\n)\[Error: [\s\S]*\]$/, '');
      if (clean.trim()) {
        const rStart = performance.now();
        const updatedChat = [...next, { role: 'assistant', content: clean }];
        const saveMs = await saveNow((d) => { d.chat = updatedChat; });
        const renderSaveMs = Math.round(performance.now() - rStart);
        if (streamMetrics) {
          setTiming({ prepMs, ...streamMetrics, saveMs: Math.max(0, saveMs), renderSaveMs });
        }
      } else {
        updateSlice('chat', (d) => {
          const l = d.chat[d.chat.length - 1];
          if (l?.role === 'user' && l.content === q) d.chat.pop();
        });
        if (!textRef.current.trim()) setText(q);
      }
      setLive(null);
    }
  };

  const exportChat = (fmt) => {
    if (!db.chat.length) return;
    if (fmt === 'json') {
      downloadFile(JSON.stringify(db.chat, null, 2), `soufian-ai-chat-${Date.now()}.json`, 'application/json');
    } else {
      const md = db.chat.map((m) => `## ${m.role === 'user' ? 'User' : 'SOUFIAN AI'}\n\n${m.content}`).join('\n\n---\n\n');
      downloadFile(md, `soufian-ai-chat-${Date.now()}.md`, 'text/markdown;charset=utf-8');
    }
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col md:h-[calc(100vh-4rem)]">
      <Head title="AI Creative Chat" desc="Ask anything about design, branding and campaigns, or generate downloadable files.">
        <select aria-label="AI provider" className={inp + ' !w-44'} value={provider} onChange={(e) => setProvider(e.target.value)} disabled={busy}>
          <option value="cloudflare">Cloudflare Gemma 4</option>
          {(olUp || provider === 'ollama') && <option value="ollama">Ollama (local)</option>}
        </select>
        {db.chat.length > 0 && (
          <>
            <Ghost onClick={() => exportChat('md')} disabled={busy}>Export .md</Ghost>
            <Ghost onClick={() => exportChat('json')} disabled={busy}>Export .json</Ghost>
          </>
        )}
        <Ghost onClick={() => { setTiming(null); updateSlice('chat', (d) => { d.chat = []; }); }} disabled={!db.chat.length || busy}>Clear chat</Ghost>
      </Head>
      {provider === 'cloudflare' && cfReady === false && <div className="mb-3"><Note>Cloudflare is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the .env file and restart the app.</Note></div>}
      <div className="flex-1 space-y-3 overflow-y-auto rounded-lg border border-line bg-panel p-4">
        {!db.chat.length && live === null && <p className="text-sm text-zinc-500">Try: "Is Helvetica too boring for a bakery logo?", "wach had l'affiche fiha hierarchy mzyana?", or "Create a JSON brand color palette file for a coffee roaster"</p>}
        {db.chat.map((m, i) => <MessageBubble key={i} m={m} />)}
        {busy && (
          <div className="flex">
            <div dir="auto" className="max-w-[85%] whitespace-pre-wrap rounded-lg border border-line bg-ink px-3 py-2 text-sm">
              {live || <span className="flex items-center gap-2 text-zinc-400"><Spinner /> Thinking…</span>}
            </div>
          </div>
        )}
        {!busy && timing && (
          <div className="text-[11px] text-zinc-500">
            Prep: {timing.prepMs}ms · First token: {(timing.ttftMs / 1000).toFixed(2)}s · Stream: {(timing.streamMs / 1000).toFixed(2)}s (avg gap {timing.avgGapMs}ms) · Save: {timing.saveMs}ms
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="mt-3 space-y-2">
        <Err>{err}</Err>
        <div className="flex gap-2">
          <textarea rows={2} dir="auto" className={inp} placeholder="Type your message (Enter to send, Shift+Enter for a new line)" value={text}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          {busy ? <Ghost onClick={() => ac.current?.abort()}>Stop</Ghost> : <Primary onClick={send} disabled={!text.trim()}>Send</Primary>}
        </div>
      </div>
    </div>
  );
}
