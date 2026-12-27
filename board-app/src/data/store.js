// The gate's feedback, kept in step with the file on disk (server.md, "Saving and other windows").
//
// - Saves the whole document about 500 ms after each change, and on page hide.
// - A failed save keeps the change in memory and in localStorage, says so, and retries until it lands.
// - Another window's changes arrive over Server-Sent Events and merge in; a note this window hasn't
//   saved yet, or is typing in, is never overwritten.
import * as api from './api.js';
import { emptyFeedback, merge, normalize, putNote, putPick, putVariant, removeNote, removePick, submit } from './feedback.js';

const DEBOUNCE = 500;
const RETRY = [1000, 2000, 4000, 8000, 15000];
const stashKey = (gate) => `gate-board:${gate}:unsaved`;

function stashRead(gate) {
  try { const s = localStorage.getItem(stashKey(gate)); return s ? JSON.parse(s) : null; } catch { return null; }
}
function stashWrite(gate, value) {
  try { if (value) localStorage.setItem(stashKey(gate), JSON.stringify(value)); else localStorage.removeItem(stashKey(gate)); } catch { /* private mode: memory still holds it */ }
}

// `io` swaps the server for something else: memoryIO() for the named fixture states, which never
// touch the disk.
export function createStore(gate, { readOnly = false, io = api, onGate, onVariations } = {}) {
  const keepLocal = io === api;
  let state = {
    gate,
    readOnly,
    doc: emptyFeedback(gate),
    loaded: false,
    loadError: null,     // the saved feedback couldn't be read; Submit waits until it can
    save: 'idle',        // idle | pending | saving | saved | error
    saveError: null,
    serverSubmitted: false, // what the file on disk says: the header only claims Submitted once it's there
    live: false,         // the event stream from the server is connected
    unsaved: [],
    loop: undefined,     // the live loop's record; null when this gate has none, undefined until asked
  };
  const subs = new Set();
  // `unsaved` lists the notes not on disk yet, so a failed save can say which (edge-savefail).
  const set = (patch) => { state = { ...state, ...patch, unsaved: [...dirty] }; subs.forEach((f) => f(state)); };

  // Ids changed here and not yet on disk, and ids removed here and not yet on disk.
  let dirty = new Set();
  let removed = new Set();
  let focused = null; // the note whose field has focus
  let timer = null, retryTimer = null, attempt = 0, inFlight = null, events = null, closed = false;

  function stash() { if (keepLocal) stashWrite(gate, dirty.size || removed.size ? { doc: state.doc, dirty: [...dirty], removed: [...removed] } : null); }

  function change(fn, ids) {
    if (state.readOnly) return;
    const doc = fn(state.doc);
    for (const id of ids) { dirty.add(id); removed.delete(id); }
    set({ doc, save: 'pending' });
    stash();
    schedule(DEBOUNCE);
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  }

  async function flush() {
    clearTimeout(timer); clearTimeout(retryTimer);
    if (state.readOnly || closed) return;
    if (!dirty.size && !removed.size) return;
    if (!state.loaded) return; // never write over a file we couldn't read
    if (inFlight) { await inFlight; return flush(); }
    const sentDirty = new Set(dirty), sentRemoved = new Set(removed);
    const doc = { ...state.doc, saved_at: new Date().toISOString() };
    set({ save: 'saving' });
    inFlight = io.putFeedback(gate, doc).then(
      () => {
        attempt = 0;
        // Only clear what this save carried; anything changed while it was in flight stays dirty.
        for (const id of sentDirty) if (!changedSince(id, doc)) dirty.delete(id);
        for (const id of sentRemoved) removed.delete(id);
        stash();
        set({ doc: { ...state.doc, saved_at: doc.saved_at }, save: dirty.size || removed.size ? 'pending' : 'saved', saveError: null, serverSubmitted: doc.submitted });
        if (dirty.size || removed.size) schedule(DEBOUNCE);
      },
      (e) => {
        set({ save: 'error', saveError: e.message });
        const wait = RETRY[Math.min(attempt++, RETRY.length - 1)];
        retryTimer = setTimeout(flush, wait);
      },
    ).finally(() => { inFlight = null; });
    return inFlight;
  }

  function changedSince(id, sent) {
    if (id.startsWith('var:')) {
      const [, d, s] = id.split(':');
      return state.doc.variants?.[d]?.[s] !== sent.variants?.[d]?.[s];
    }
    if (id.startsWith('pick:')) {
      const pair = id.slice(5);
      return state.doc.picks.find((p) => p.pair === pair)?.updated_at !== sent.picks.find((p) => p.pair === pair)?.updated_at;
    }
    return state.doc.notes.find((n) => n.id === id)?.updated_at !== sent.notes.find((n) => n.id === id)?.updated_at;
  }

  function receive(remoteRaw) {
    const remote = normalize(remoteRaw, gate);
    const keep = new Set(dirty);
    if (focused) keep.add(focused);
    const doc = merge(state.doc, remote, { keep, removed });
    set({ doc, serverSubmitted: remote.submitted });
  }

  // The live loop's record comes whole each time; one that was overtaken on its way is dropped.
  function receiveLoop(next) {
    if (closed || (next && state.loop && (next.revision ?? 0) < (state.loop.revision ?? 0))) return;
    set({ loop: next ?? null });
  }
  const askLoop = () => (io.getLive ? io.getLive(gate).then(receiveLoop, () => {}) : Promise.resolve(receiveLoop(null)));

  async function load() {
    try {
      const remote = normalize(await io.getFeedback(gate), gate);
      const stashed = readOnly || !keepLocal ? null : stashRead(gate);
      let doc = remote;
      if (stashed?.doc) {
        // Changes that never reached the disk (a failed save, a closed tab): keep them and send them.
        dirty = new Set(stashed.dirty ?? []);
        removed = new Set(stashed.removed ?? []);
        doc = merge(normalize(stashed.doc, gate), remote, { keep: dirty, removed });
      }
      set({ doc, loaded: true, loadError: null, serverSubmitted: remote.submitted, save: dirty.size || removed.size ? 'pending' : 'idle' });
      if (dirty.size || removed.size) schedule(0);
    } catch (e) {
      set({ loadError: e.message });
      retryTimer = setTimeout(load, RETRY[Math.min(attempt++, RETRY.length - 1)]);
      return;
    }
    attempt = 0;
    askLoop();
    listen();
  }

  function listen() {
    if (events || closed) return;
    events = io.feedbackEvents(gate, {
      onFeedback: receive,
      onGate: (gDoc) => onGate?.(gDoc),
      onVariations: (vDoc) => onVariations?.(vDoc),
      onLive: receiveLoop,
      onOpen: () => {
        set({ live: true, everLive: true });
        // Back after the server was away: pick up anything that changed, and send what's waiting.
        io.getFeedback(gate).then(receive, () => {});
        askLoop();
        if (dirty.size || removed.size) schedule(0);
      },
      onError: () => set({ live: false }),
    });
  }

  const onHide = () => {
    if (!dirty.size && !removed.size) return;
    stash();
    if (state.loaded && !state.readOnly) io.putFeedbackOnUnload(gate, { ...state.doc, saved_at: new Date().toISOString() });
  };
  const onOnline = () => { if (dirty.size || removed.size) schedule(0); };
  addEventListener('pagehide', onHide);
  addEventListener('online', onOnline);
  const onVisibility = () => { if (document.visibilityState === 'hidden') onHide(); };
  document.addEventListener('visibilitychange', onVisibility);

  load();

  return {
    get: () => state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    putNote(id, patch) { change((d) => putNote(d, id, patch), [id]); },
    removeNote(id) {
      if (state.readOnly) return;
      dirty.delete(id); removed.add(id);
      set({ doc: removeNote(state.doc, id), save: 'pending' }); stash(); schedule(DEBOUNCE);
    },
    // Batch multiple note updates and removals into one state update and save (used by voice cleanup & Undo).
    batchNotes({ puts = [], deletes = [] }) {
      if (state.readOnly) return;
      const now = new Date().toISOString();
      let doc = state.doc;
      for (const id of deletes) {
        doc = removeNote(doc, id);
        dirty.delete(id);
        removed.add(id);
      }
      for (const { id, patch } of puts) {
        doc = putNote(doc, id, patch, now);
        dirty.add(id);
        removed.delete(id);
      }
      set({ doc, save: 'pending' });
      stash();
      schedule(DEBOUNCE);
    },
    // A mark's crop: saved as a PNG next to the feedback, then named on the note (data-contract.md).
    async putCrop(id, blob) {
      if (state.readOnly || !blob) return;
      try {
        const { crop } = await io.putCrop(gate, id, blob);
        if (crop && state.doc.notes.some((n) => n.id === id)) change((d) => putNote(d, id, { crop }), [id]);
      } catch { /* the note stands without its picture; the lab can cut one from the frame */ }
    },
    putPick(pair, pick) { change((d) => putPick(d, pair, pick), [`pick:${pair}`]); },
    removePick(pair) {
      if (state.readOnly) return;
      dirty.delete(`pick:${pair}`); removed.add(`pick:${pair}`);
      set({ doc: removePick(state.doc, pair), save: 'pending' }); stash(); schedule(DEBOUNCE);
    },
    putVariant(dirId, slotId, optionId) {
      if (state.readOnly || !dirId || !slotId) return;
      if (state.doc.variants?.[dirId]?.[slotId] === optionId) return;
      change((d) => putVariant(d, dirId, slotId, optionId), [`var:${dirId}:${slotId}`]);
    },
    submit() {
      if (state.readOnly || !state.loaded) return;
      change((d) => submit(d), ['submitted']);
      return flush();
    },
    focus(id) { focused = id; },
    blur(id) { if (focused === id) focused = null; },
    flush,
    askLoop,
    retry() { attempt = 0; return state.loaded ? flush() : load(); },
    close() {
      closed = true; clearTimeout(timer); clearTimeout(retryTimer); events?.close();
      removeEventListener('pagehide', onHide); removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

// For the named fixture states: feedback starts from `seed` ('empty', or the gate's file, read once)
// and every save stays in memory. `fail` acts out the error states: 'load', 'save' or 'send'.
export function memoryIO({ seed = 'empty', fail = null } = {}) {
  return {
    getFeedback: async (gate) => {
      if (fail === 'load') throw new Error('the saved notes could not be read');
      if (seed === 'file') {
        // The fixture's saved feedback for this gate, else the gate's own file.
        try { const r = await fetch(`/files/board/fixture/${gate}.feedback.json`, { cache: 'no-store' }); if (r.ok) return await r.json(); } catch { /* none */ }
        return api.getFeedback(gate);
      }
      return { format: 1, gate, submitted: false, submitted_at: null, saved_at: null, notes: [], picks: [] };
    },
    putFeedback: async () => { if (fail === 'save' || fail === 'send') throw new Error('no connection'); return { ok: true }; },
    putFeedbackOnUnload: () => {},
    putCrop: async (gate, id, blob) => ({ crop: URL.createObjectURL(blob) }),
    feedbackEvents: () => ({ close() {} }),
  };
}
