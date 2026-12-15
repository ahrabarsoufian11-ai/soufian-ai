import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const Ctx = createContext(null);
export const uid = () => Math.random().toString(36).slice(2, 10);
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }) {
  const [db, setDb] = useState(null);
  const [error, setError] = useState('');
  const skip = useRef(true);
  const latestDb = useRef(null);
  const pendingTimer = useRef(null);

  useEffect(() => {
    fetch('/api/db').then((r) => r.json()).then((d) => {
      latestDb.current = d;
      setDb(d);
    }).catch(() => setError('The backend server is not running. Close this window and start the app with start.bat.'));
  }, []);

  const persist = useCallback(async (data) => {
    const t0 = performance.now();
    try {
      const r = await fetch('/api/db', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw new Error('Save failed');
      return Math.round(performance.now() - t0);
    } catch {
      setError('Could not save data.');
      return -1;
    }
  }, []);

  useEffect(() => {
    if (!db) return;
    latestDb.current = db;
    if (skip.current) { skip.current = false; return; }
    clearTimeout(pendingTimer.current);
    pendingTimer.current = setTimeout(() => {
      pendingTimer.current = null;
      persist(db);
    }, 400);
    return () => clearTimeout(pendingTimer.current);
  }, [db, persist]);

  // Flush pending writes when the user closes or reloads the tab so no data is lost.
  useEffect(() => {
    const flush = () => {
      if (pendingTimer.current && latestDb.current) {
        clearTimeout(pendingTimer.current);
        pendingTimer.current = null;
        fetch('/api/db', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(latestDb.current),
          keepalive: true,
        }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, []);

  // Fast slice update: only clones the specified top-level slice (avoids cloning base64 images in references/drafts).
  const updateSlice = useCallback((slice, fn) => {
    setDb((d) => {
      if (!d) return d;
      const c = { ...d, [slice]: structuredClone(d[slice]) };
      fn(c);
      latestDb.current = c;
      return c;
    });
  }, []);

  const update = useCallback((fn) => {
    setDb((d) => {
      if (!d) return d;
      const c = structuredClone(d);
      fn(c);
      latestDb.current = c;
      return c;
    });
  }, []);

  const saveNow = useCallback(async (fn) => {
    let next = latestDb.current;
    if (fn && next) {
      next = structuredClone(next);
      fn(next);
      latestDb.current = next;
      skip.current = true;
      setDb(next);
    }
    if (pendingTimer.current) {
      clearTimeout(pendingTimer.current);
      pendingTimer.current = null;
    }
    if (next) return persist(next);
    return 0;
  }, [persist]);

  const value = useMemo(() => ({ db, update, updateSlice, saveNow, error }), [db, update, updateSlice, saveNow, error]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Persistent draft: instant local updates (no full-DB clone per keystroke), debounced sync to db.drafts.
export function useDraft(key, init) {
  const { db, updateSlice } = useStore();
  const dbVal = db.drafts?.[key];
  const [val, setLocal] = useState(() => dbVal ?? init);
  const dirty = useRef(false);
  const latest = useRef(val);
  const timer = useRef(null);

  // Sync from external updates (e.g. "Send to Image Generator") when not actively editing.
  useEffect(() => {
    if (!dirty.current && dbVal !== undefined && dbVal !== latest.current) {
      latest.current = dbVal;
      setLocal(dbVal);
    }
  }, [dbVal]);

  const flush = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const v = latest.current;
    updateSlice('drafts', (d) => {
      d.drafts = d.drafts || {};
      d.drafts[key] = v;
    });
  }, [key, updateSlice]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    flush();
  }, [flush]);

  const set = useCallback((next) => {
    setLocal((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      latest.current = resolved;
      dirty.current = true;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 900);
      return resolved;
    });
  }, [flush]);

  return [val, set];
}
