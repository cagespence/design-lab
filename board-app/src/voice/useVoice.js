// Talking through a gate (local mic → Whisper, over board.mjs).
//
// - Talk on: words go to one running note on the screen in view. Look, hover and click as you like;
//   the mouse never moves a note onto something.
// - A note opened on something (Comment, or ⌥-click), or a field with the caret in it, takes the words
//   while it is open. Closing it goes back to the running note, and it closes itself once the remark
//   is over: something was said, it's gone quiet, and the mouse has left it.
// - Words belong to what was open when they were said (timeline.js), however late they arrive.
// - A mic pressed inside a note or a field listens for that one only (`once`).
// - When Talk stops, what was said is tidied by itself (claude -p via board.mjs): misheard words, ums and split
//   thoughts, in voice notes nobody has edited. Undo brings the words back as they were said, for good. Whatever the
//   owner does meanwhile wins: if they touch one of those notes or submit, the tidied words are dropped.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../data/api.js';
import { nextNoteId } from '../data/feedback.js';
import { answerId } from '../model/notes.js';
import { onBridge } from '../pick/bridge.js';
import { contextNow, pairAnchor, pinAnchor, viewAnchor } from './anchors.js';
import { startMic } from './audio.js';
import { createMeter } from './context.js';
import { dictation } from './dictation.js';
import { deliberate, EARLY, join, Timeline } from './timeline.js';

const REST = 2; // seconds of quiet, with the mouse gone elsewhere, that end a remark on one thing
const PARAGRAPH_GAP = 4; // seconds of quiet that start a new paragraph in a running note
const AFFIRM = /^(yes|yep|yeah|ok|okay|right|alright)\W*$/i; // "filler" on its own, an answer in a field
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function anchorNow({ g, view }) {
  if (view.comp) return pinAnchor(g, view);
  const f = dictation.get();
  if (f) return { kind: 'field', key: f.key, label: f.label, title: f.label, field: f };
  return viewAnchor(g, view);
}

export function useVoice({ g, view, set, state, store, readOnly, demo, act, draft, pins }) {
  const disabled = readOnly || !!demo;
  const [status, setStatus] = useState(api.firstVoice ?? { available: false, ready: false, loading: false, claude: false, mock: false, error: null });
  const [recording, setRecording] = useState(false);
  const [once, setOnce] = useState(false);
  const [dest, setDest] = useState(null); // { kind, label, title }: where words go now
  const [cleaning, setCleaning] = useState(false);
  const [voiceError, setVoiceError] = useState(null);
  const [slot, setSlot] = useState(null); // where the card's bar has room for the status
  const meter = useMemo(createMeter, []);

  const line = useRef(new Timeline());
  const mic = useRef(null);
  const es = useRef(null);
  const t0 = useRef(0);
  const session = useRef(null);
  const on = useRef(false);           // recording, without waiting for a render
  const starting = useRef(false);
  const speakingSince = useRef(null);
  const waiting = useRef(new Map());  // utterance id → { anchor, ctx, session }
  const running = useRef(new Map());  // view key → { id, end, ctx }: this session's running notes
  const comps = useRef(new Map());    // cid → the note card as last seen
  const made = useRef(new Set());     // the notes this recording wrote
  const placed = useRef({});          // the note or field open now: { key, spoke, away, typed }
  const quiet = useRef(0);            // when the last words ended
  const clicked = useRef([]);         // what was clicked in the prototype since the last words

  const latest = useRef(null);
  latest.current = { g, view, state, store, act, draft };
  if (view.comp) comps.current.set(view.comp.cid, view.comp);

  useEffect(() => {
    if (disabled || !g) return undefined;
    let gone = false;
    api.getVoiceStatus().then((s) => { if (!gone) setStatus(s); }, () => {});
    return () => { gone = true; };
  }, [disabled, g?.id]);

  const now = () => Math.max(0, (performance.now() - t0.current) / 1000);
  const busy = () => meter.set({ busy: speakingSince.current != null || waiting.current.size > 0 });

  const stop = useCallback(async () => {
    if (!on.current) return;
    const wasOnce = onceRef.current;
    on.current = false;
    setRecording(false); setOnce(false); setDest(null);
    const gate = latest.current.g?.id;
    const m = mic.current; mic.current = null;
    const stream = es.current;
    if (m) { await sleep(250); m.stop(); } // the last word is still in the mic's buffer
    meter.set({ level: 0 });
    try { await api.stopVoice(gate); } catch { /* the words already heard still arrive */ }
    speakingSince.current = null; busy();
    // Keep listening for words still being transcribed (a cold model can take a minute).
    for (let i = 0; i < 180 && (i < 2 || waiting.current.size) && es.current === stream; i++) await sleep(500);
    if (es.current !== stream || on.current) return;
    stream?.close(); es.current = null; waiting.current.clear(); busy();
    tidy.current?.(wasOnce);
  }, []);

  // Follow what's open. Placing a note or putting it away mid-sentence cuts the sentence there, so
  // each half goes where it was meant to.
  const follow = useCallback(() => {
    if (!on.current) return;
    const a = anchorNow(latest.current);
    const prev = line.current.last()?.anchor;
    setDest((d) => (d && d.kind === a.kind && d.label === a.label ? d : { kind: a.kind, label: a.label, title: a.title }));
    if (prev?.key === a.key) return;
    placed.current = { key: a.key };
    const t = now();
    if (prev && (deliberate(prev) || deliberate(a))) {
      const early = deliberate(a) && !deliberate(prev) && speakingSince.current != null && t - speakingSince.current <= EARLY;
      if (!early) api.cutVoice(latest.current.g.id);
    }
    line.current.push(t, a);
    if (prev) meter.set({ line: '' });
    if (onceRef.current && !deliberate(a)) stop();
  }, [stop]);
  const onceRef = useRef(false);
  onceRef.current = once;

  useEffect(follow, [recording, once, g, view.card, view.cf, view.comp]);
  useEffect(() => dictation.subscribe(() => follow()), [follow]);
  useEffect(() => onBridge((e) => {
    if (on.current && e.type === 'click' && e.label) clicked.current = [...clicked.current, e.label].slice(-4);
  }), []);

  // Has the mouse left what's being talked about? Only ever a reason to let go, never to aim.
  useEffect(() => {
    if (!recording || once) return undefined;
    const at = (x, y, el) => {
      if (el?.closest?.('.notecard, .nf, .ag, .note-i')) { placed.current.away = false; return; }
      const r = document.querySelector('.boxm.sel, .boxm.drawing, .pin.drawing')?.getBoundingClientRect();
      placed.current.away = !(r && x > r.left - 24 && x < r.right + 24 && y > r.top - 24 && y < r.bottom + 24);
    };
    const move = (e) => at(e.clientX, e.clientY, e.target);
    const typed = (e) => { if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) placed.current.typed = true; };
    const un = onBridge((e) => { if (e.type === 'move') at(e.x, e.y, null); });
    const t = setInterval(() => {
      const p = placed.current;
      if (!deliberate(line.current.last()?.anchor) || !p.spoke || !p.away || p.typed || speakingSince.current != null || waiting.current.size || now() - quiet.current < REST) return;
      if (latest.current.view.comp) latest.current.act.commit(); else document.activeElement?.blur?.();
    }, 250);
    addEventListener('pointermove', move, { passive: true }); addEventListener('keydown', typed, true);
    return () => { clearInterval(t); un(); removeEventListener('pointermove', move); removeEventListener('keydown', typed, true); };
  }, [recording, once]);

  const recordPick = useCallback((pair, side) => {
    if (on.current) line.current.pick(now(), pairAnchor(latest.current.g, pair, side));
  }, []);

  // Words for a note card: into its field while it's open, onto its note once it's saved, and if it
  // was closed before any words had arrived, they make the note now.
  const sayToPin = (a, text, sid) => {
    const { view: v, store: st, act: ac, draft: dr } = latest.current;
    if (v.comp?.cid === a.cid) {
      const cur = dr.current?.cid === a.cid ? dr.current.text : (v.comp.text ?? '');
      const next = join(cur, text);
      const typed = dr.current?.typed || (!!cur.trim() && !v.comp.voiced);
      dr.current = { cid: a.cid, text: next, typed };
      ac.patchComp({ text: next, voiced: sid });
      return v.comp.noteId ?? null;
    }
    const end = pins.current.get(a.cid);
    if (end?.discarded) return null;
    const n = end?.noteId ? st.get().doc.notes.find((x) => x.id === end.noteId) : null;
    if (n) {
      st.putNote(n.id, { text: join(n.text, text), voice: n.voice ?? { session: sid, targetKey: 'pin', edited: !!n.text?.trim() } });
      return n.id;
    }
    const c = comps.current.get(a.cid);
    if (!c) return null;
    const id = ac.saveNow({ ...c, text, voiced: sid });
    pins.current.set(a.cid, { noteId: id });
    return id;
  };

  const sayToView = (a, text, sid, ev, ctx) => {
    const { g: gg, store: st } = latest.current;
    const doc = st.get().doc;
    const find = (id) => doc.notes.find((n) => n.id === id);
    if (a.pair) {
      const id = `r-${a.pair}`, old = find(id);
      const side = doc.picks.find((p) => p.pair === a.pair)?.pick ?? a.side ?? null;
      st.putNote(id, { about: { pair: a.pair, side, reason: true }, text: join(old?.text, text), voice: { ...old?.voice, session: sid, targetKey: a.key, edited: !!old?.text?.trim() && old.voice?.edited !== false } });
      return id;
    }
    const run = running.current.get(a.key);
    const id = a.key === 'gate' ? 'gate' : run && find(run.id) ? run.id : nextNoteId(doc);
    const old = find(id);
    const moved = JSON.stringify(ctx) !== JSON.stringify(run?.ctx ?? {});
    const para = !!old?.text?.trim() && (!run || moved || (ev.start ?? 0) - run.end >= PARAGRAPH_GAP);
    // The trail: which screen (and what was clicked) as the talk went on, told apart by first words.
    const click = clicked.current; clicked.current = [];
    const trail = old?.voice?.trail ?? [];
    const step = (!run || moved || click.length) && (Object.keys(ctx).length || click.length)
      ? [{ said: text.split(/\s+/).slice(0, 6).join(' '), ...ctx, ...(click.length ? { clicked: click } : {}) }] : [];
    st.putNote(id, {
      about: old?.about ?? a.about, text: join(old?.text, text, para),
      voice: { ...old?.voice, session: sid, targetKey: a.key, edited: !!old?.text?.trim() && old.voice?.edited !== false, ...(trail.length || step.length ? { trail: [...trail, ...step] } : {}) },
    });
    running.current.set(a.key, { id, end: ev.end ?? now(), ctx });
    return id;
  };

  const heard = (ev) => {
    const w = waiting.current.get(ev.id) ?? utterance(ev);
    waiting.current.delete(ev.id);
    busy();
    const text = String(ev.text ?? '').trim();
    const a = w.anchor;
    if (!text || !a || (ev.filler && !(deliberate(a) && AFFIRM.test(text)))) return;
    meter.set({ line: text });
    quiet.current = now();
    if (placed.current.key === a.key) placed.current.spoke = true;
    made.current.add(a.kind === 'pin' ? a.cid : null);
    const id = a.kind === 'pin' ? sayToPin(a, text, w.session)
      : a.kind === 'field' ? a.field.say(text, w.session)
      : sayToView(a, text, w.session, ev, w.ctx);
    if (id) { made.current.add(id); set((v) => ({ ...v, flash: id })); }
    api.logVoiceNote(latest.current.g.id, { noteId: id ?? null, targetKey: a.key, label: a.label, text });
  };
  const utterance = (ev) => {
    const end = ev.end ?? now(), start = ev.start ?? Math.max(0, end - 0.8);
    return { anchor: line.current.resolve(start, end), ctx: contextNow(latest.current.g, latest.current.view), session: session.current };
  };
  const hear = useRef(null);
  hear.current = (ev) => {
    if (ev.type === 'status') setStatus((s) => ({ ...s, ...ev }));
    else if (ev.type === 'ready') setStatus((s) => ({ ...s, ready: true, loading: false, error: null }));
    else if (ev.type === 'error') { setVoiceError(ev.message ?? 'Voice stopped working'); setStatus((s) => ({ ...s, loading: false, error: ev.message })); }
    else if (ev.type === 'speech_start') { speakingSince.current = ev.t ?? now(); meter.set({ speaking: true }); busy(); }
    else if (ev.type === 'speech_end') {
      speakingSince.current = null; quiet.current = now(); meter.set({ speaking: false });
      waiting.current.set(ev.id, utterance(ev)); busy();
    } else if (ev.type === 'drop') { waiting.current.delete(ev.id); busy(); }
    else if (ev.type === 'line') heard(ev);
  };

  const start = useCallback(async ({ once: one = false } = {}) => {
    const { g: gg } = latest.current;
    if (disabled || !gg || on.current || starting.current) return;
    starting.current = true;
    setVoiceError(null);
    try {
      const res = await api.startVoice(gg.id);
      t0.current = performance.now();
      line.current.clear(); running.current.clear(); clicked.current = []; made.current.clear();
      speakingSince.current = null;
      session.current = res.session ?? null;
      setStatus((s) => ({ ...s, ready: !!res.ready, loading: !!res.loading }));
      es.current?.close();
      es.current = api.voiceEvents(gg.id, { onEvent: (ev) => hear.current(ev) });
      if (!status.mock) {
        try {
          mic.current = await startMic({
            sessionStartMs: t0.current,
            onLevel: (level) => meter.set({ level: Math.round(level / 20) }),
            onChunk: (t, samples) => { api.sendVoiceAudio(gg.id, t, samples).catch(() => {}); },
          });
        } catch (e) {
          es.current?.close(); es.current = null;
          api.stopVoice(gg.id).catch(() => {});
          throw new Error(e.name === 'NotAllowedError' ? 'The browser is blocking the microphone' : e.message || 'No microphone');
        }
      }
      meter.set({ line: '', speaking: false });
      on.current = true;
      onceRef.current = one;
      setOnce(one); setRecording(true);
      set((v) => (v.toast ? { ...v, toast: null } : v));
      follow();
    } catch (e) { setVoiceError(e.message); } finally { starting.current = false; }
  }, [disabled, status.mock, follow, set]);

  const toggle = useCallback(() => (on.current ? stop() : start()), [start, stop]);

  useEffect(() => () => { mic.current?.stop(); es.current?.close(); }, []);

  // Voice notes nobody has edited, so theirs to tidy.
  const untouched = (doc) => (doc?.notes ?? []).filter((n) => n.voice && !n.voice.edited && (n.text ?? '').trim());
  const cleanable = useMemo(() => untouched(state?.doc), [state?.doc]);
  // A note that's open or has the caret in it is still being written.
  const writing = (id) => document.activeElement?.dataset?.nid === id || latest.current.view.comp?.noteId === id;
  // Never over a message with something to press in it.
  const say = (toast) => set((v) => (v.toast?.restoreNotes || v.toast?.undo || v.toast?.unpick || v.toast?.action ? v : { ...v, toast }));

  const tidying = useRef(false), again = useRef(false);
  const clean = useCallback(async (retry = 0) => {
    if (tidying.current) { again.current = true; return; }
    const { g: gg, store: st } = latest.current;
    const doc = st.get().doc, sent = doc.submitted;
    const snapshot = untouched(doc).filter((n) => !writing(n.id)).map((n) => structuredClone(n));
    if (disabled || !gg || !snapshot.length) return;
    tidying.current = true; again.current = false;
    setCleaning(true); setVoiceError(null);
    let stale = false;
    try {
      const res = await api.cleanVoice(gg.id, { notes: snapshot });
      if (latest.current.store !== st) return; // another gate by now
      const cur = st.get().doc, find = (id) => cur.notes.find((n) => n.id === id);
      if (cur.submitted !== sent) return;
      stale = snapshot.some((o) => { const n = find(o.id); return !n || n.text !== o.text || n.voice?.edited || writing(o.id); });
      if (stale) return;

      // An answer the owner already gave stands, and what they said about it stays a note.
      const given = (q) => { const a = find(answerId(q)); return !!(a?.text?.trim() || a?.choice); };
      const answers = (res.answers ?? []).filter((a) => !given(a.question));
      const kept = new Set((res.answers ?? []).filter((a) => given(a.question)).flatMap((a) => a.from_notes ?? []));
      const deletes = (res.removals ?? []).filter((id) => !kept.has(id));
      const updates = new Map((res.updates ?? []).map((u) => [u.id, u]));
      const puts = [];
      let changed = deletes.length + answers.length;
      for (const o of snapshot) {
        if (deletes.includes(o.id)) continue;
        const u = updates.get(o.id);
        if (u && (u.text !== o.text || (u.kind && u.kind !== o.kind))) changed++;
        puts.push({ id: o.id, patch: { text: u?.text ?? o.text, voice: { ...o.voice, cleaned: true, edited: true }, ...(u?.kind ? { kind: u.kind } : {}) } });
      }
      const blank = [], made = [];
      for (const a of answers) {
        const id = answerId(a.question), was = find(id);
        if (was) blank.push(structuredClone(was)); else made.push(id);
        puts.push({ id, patch: { about: { question: a.question }, question: gg.questions.find((q) => q.id === a.question)?.question ?? '', text: a.text || '', choice: a.choice ?? null } });
      }
      st.batchNotes({ puts, deletes });
      const n = snapshot.length;
      if (!changed) { say({ text: `${n} ${n === 1 ? 'note' : 'notes'} saved.` }); return; }
      say({
        text: answers.length ? 'Tidied up, and used as an answer.' : `Tidied up ${n === 1 ? 'your note' : `${n} notes`}.`,
        // As it was said, and from now on left that way.
        restoreNotes: { puts: [...snapshot, ...blank].map(({ id, ...rest }) => ({ id, patch: rest.voice ? { ...rest, voice: { ...rest.voice, edited: true } } : rest })), deletes: made },
      });
    } catch {
      say({ text: "Saved as you said it. It couldn't be tidied up." });
    } finally {
      tidying.current = false; setCleaning(false);
      set((v) => (v.toast?.wait ? { ...v, toast: null } : v)); // dropped: nothing more to say
      // Once more for what was said, or changed, while it was away. While they talk, the next stop does it.
      if ((again.current || (stale && !retry)) && !on.current) cleanRef.current(retry + 1);
    }
  }, [disabled, set]);

  // Once the last words are in: say what this recording came to, and tidy it.
  const tidy = useRef(null);
  tidy.current = (one) => {
    const can = status.claude && untouched(store.get().doc).length > 0;
    if (!one) {
      if (!made.current.size) { say({ text: 'Nothing heard.' }); return; }
      const ids = new Set([...made.current].map((x) => (typeof x === 'number' ? pins.current.get(x)?.noteId : x)));
      const n = store.get().doc.notes.filter((x) => ids.has(x.id)).length;
      if (n) say({ text: `${n} ${n === 1 ? 'note' : 'notes'} saved.${can ? ' Tidying up…' : ''}`, wait: can });
    }
    if (can) clean();
  };
  const cleanRef = useRef(clean);
  cleanRef.current = clean;

  return {
    available: !disabled && status.available && window.isSecureContext, // no microphone on a plain network address
    ready: status.ready, loading: status.loading, claude: status.claude, mock: status.mock,
    recording, once, dest, meter, slot, setSlot,
    cleaning, cleanableCount: cleanable.length,
    error: voiceError,
    start, stop, toggle, clean, recordPick,
    dismissError: () => setVoiceError(null),
  };
}
