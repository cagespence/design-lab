import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import * as api from './data/api.js';
import { memoryIO } from './data/store.js';
import { useFeedbackStore } from './data/useStore.js';
import { stageOf, stageWords, tabTitle, when } from './data/words.js';
import { makeActions } from './marking.js';
import { buildGate } from './model/gate.js';
import { newComp, targetOf } from './model/marks.js';
import { dirCard } from './model/notes.js';
import { close, homeOf, initialView, step } from './model/view.js';
import { stateFromHash } from './states/fixture.js';
import { Banners } from './ui/Banners.jsx';
import { Canvas } from './ui/Canvas.jsx';
import { Card, CardBar } from './ui/Card.jsx';
import { Corner, Dock, DockContext, InDock } from './ui/Dock.jsx';
import { Grid } from './ui/Grid.jsx';
import { Header } from './ui/Header.jsx';
import { SizeControl } from './ui/SizeControl.jsx';
import { CardPanel, HomePanel } from './ui/NotesPanel.jsx';
import { Toast } from './ui/Toast.jsx';
import { VoiceStatus } from './ui/VoiceBar.jsx';
import { LoopContext, useLiveLoop } from './ui/Loop.jsx';
import { putAway } from './model/live.js';
import { onBridge } from './pick/bridge.js';
import { nextNoteId } from './data/feedback.js';

import { VoiceContext } from './voice/context.js';
import { SidePanel } from './ui/Pop.jsx';
import { useVoice } from './voice/useVoice.js';

const PickCheck = lazy(() => import('./ui/PickCheck.jsx').then((m) => ({ default: m.PickCheck })));
const params = new URLSearchParams(location.search);
// A named state (#s02-monday…) opens the board as the reference did, on a fixture lab only.
const named = stateFromHash();
addEventListener('hashchange', () => { if (stateFromHash() || named) location.reload(); });

export function App() {
  const [list, setList] = useState(null);
  const [listError, setListError] = useState(null);
  const [data, setData] = useState(null);
  const [gateError, setGateError] = useState(null);
  const [varStatus, setVarStatus] = useState({ status: 'idle', requests: [] });
  const [liveRefresh, setLiveRefresh] = useState(null); // { rev, message }

  useEffect(() => {
    let stop = false, t;
    const load = () => api.listGates().then((l) => { if (!stop) { setList(l); setListError(null); } }, (e) => { if (!stop) { setListError(e.message); t = setTimeout(load, 2000); } });
    load();
    return () => { stop = true; clearTimeout(t); };
  }, []);

  // A named state applies only when its gate is a fixture; on a real lab the hash is ignored.
  const [notFixture, setNotFixture] = useState(false);
  const useNamed = named && !notFixture;
  const gateId = list ? (useNamed ? named.gate : params.get('gate') ?? list.live) : null;
  useEffect(() => {
    if (!gateId) return;
    setData(null); setGateError(null); setVarStatus({ status: 'idle', requests: [] }); setLiveRefresh(null);
    api.getGate(gateId).then((d) => { if (useNamed && !d.fixture) setNotFixture(true); else setData(d); }, (e) => (useNamed ? setNotFixture(true) : setGateError(e.message)));
    if (!useNamed) api.getVariations(gateId).then((v) => setVarStatus(v), () => {});
  }, [gateId]);

  const demo = useNamed && data?.fixture ? named : null;
  const readOnly = demo
    ? !!demo.readOnly
    : (!!list && gateId !== list.live) || (data?.status != null && data.status !== 'live');
  const io = useMemo(() => (demo ? memoryIO({ seed: demo.seed, fail: demo.fail }) : null), [demo?.id]);
  const g = useMemo(() => (data ? buildGate(data) : null), [data]);
  const dataRef = useRef(null);
  dataRef.current = data;
  const [store, state] = useFeedbackStore(g ? gateId : null, readOnly, io, {
    onGate: (nextGate) => {
      if (!nextGate || nextGate.gate_id !== gateId) return;
      const prev = dataRef.current;
      const prevRev = prev?.revision ?? 1;
      const nextRev = nextGate.revision ?? prevRev;
      const refreshed = nextRev > prevRev || (nextGate.fulfilled_notes?.length ?? 0) > (prev?.fulfilled_notes?.length ?? 0);
      dataRef.current = nextGate;
      setData(nextGate);
      if (refreshed) {
        const allSlots = (nextGate.items ?? []).flatMap((it) => it.slots ?? []);
        const labels = [...new Set(allSlots.map((s) => s.label || s.id))].slice(0, 3);
        const msg = labels.length
          ? `Variations ready (${labels.join(', ')}) — flip them under the design.`
          : 'Gate updated with new variations.';
        setLiveRefresh({ rev: nextRev, message: msg });
      }
    },
    onVariations: (v) => { if (v) setVarStatus(v); },
  });

  if (listError && !list) return <Empty title="Can't reach the board's server" body={`${listError}. Start it again with node tools/board.mjs; this page reconnects by itself.`} error />;
  if (!list) return <Empty title="Loading…" />;
  if (demo?.nogate || !gateId) return <NoGate list={list} />;
  if (gateError) return <Empty title={`Gate ${gateId} can't be opened`} body={gateError} error />;
  if (!g || !state || (g.live && state.loop === undefined && !state.loadError)) return <Empty title="Loading…" />;
  return <Board g={g} state={state} store={store} list={list} readOnly={readOnly} demo={demo} varStatus={varStatus} setVarStatus={setVarStatus} liveRefresh={liveRefresh} />;
}

function Board({ g, state, store, list, readOnly, demo, varStatus, setVarStatus, liveRefresh }) {
  const [view, set] = useState(() => initialView({ home: demo ? 'grid' : savedHome(), ...(demo?.view ?? { ...theDesign(g, readOnly), ...placeBefore(g) }) }));
  useEffect(() => { if (!demo) keepPlace(g, view); }, [view.card, view.back, view.cf, view.mode, view.fpos, view.starts, view.panelCard, view.ptab, view.group]);
  const home = g.kind === 'pairs' ? 'grid' : homeOf(g, view);
  useEffect(() => { if (!demo && view.home) try { localStorage.setItem('gate-board:home', view.home); } catch { /* private mode */ } }, [view.home]);
  const [requestingVars, setRequestingVars] = useState(false);
  const [justReady, setJustReady] = useState(false);
  const fitTw = useFitWidth(g, view.panelHome);
  // Where each view puts its own controls: either side of the tools, and beside where you are.
  const [left, setLeft] = useState(null);
  const [right, setRight] = useState(null);
  const [place, setPlace] = useState(null);
  const rooms = useMemo(() => ({ left, right, place }), [left, right, place]);
  const draft = useRef(null);
  const slotNavRef = useRef(null);
  const syncedVariants = useRef(false);
  const pins = useRef(new Map());
  const act = makeActions({ view, set, state, store, draft, pins });
  const voice = useVoice({ g, view, set, state, store, readOnly, demo, act, draft, pins });

  const loop = useLiveLoop({ g, view, set, state, store, act, readOnly });

  // Hydrate saved active variants from feedback.json once loaded so reloads keep your flipped slots.
  useEffect(() => {
    if (!state.loaded || syncedVariants.current) return;
    syncedVariants.current = true;
    const saved = state.doc.variants;
    if (saved && Object.keys(saved).length) {
      set((v) => ({ ...v, slots: { ...saved, ...v.slots } }));
    }
  }, [state.loaded]);

  // Announce in-gate live gate refreshes pushed over SSE and pulse the newly ready slots.
  const seenRefresh = useRef(null);
  useEffect(() => {
    if (!liveRefresh || seenRefresh.current === liveRefresh.rev) return;
    seenRefresh.current = liveRefresh.rev;
    setJustReady(true);
    if (!g.live) set((v) => ({ ...v, toast: { text: liveRefresh.message } })); // a live gate says what each round did
    const id = setTimeout(() => setJustReady(false), 1800);
    return () => clearTimeout(id);
  }, [liveRefresh]);

  const onSetSlot = (dirId, slotId, optionId) => {
    if (!dirId || !slotId) return;
    set((v) => ({ ...v, slots: { ...(v.slots ?? {}), [dirId]: { ...(v.slots?.[dirId] ?? {}), [slotId]: optionId } } }));
    store.putVariant(dirId, slotId, optionId);
  };

  const requestVariations = async () => {
    if (readOnly || requestingVars || demo) return;
    setRequestingVars(true);
    try {
      act.settle();
      await store.flush();
      const res = await api.requestVariations(g.id);
      setVarStatus(res);
      const n = res.requests?.length ?? 0;
      set((v) => ({ ...v, toast: { text: `Requested variations (${n}). Keep reviewing — they'll appear here when ready.` } }));
    } catch (e) {
      set((v) => ({ ...v, toast: { text: e.message || 'Could not request variations.' } }));
    } finally {
      setRequestingVars(false);
    }
  };

  const varCtrl = { status: varStatus, request: requestVariations, requesting: requestingVars, onSetSlot, slotNavRef, justReady };
  // The note card belongs to what's in view: moving on (next, previous, the switch, Back, close)
  // saves what it holds and closes it, and drops a box's selection.
  const tkey = targetOf(g, view)?.key ?? null;
  useEffect(() => {
    if (view.comp && view.comp.tkey !== tkey) act.settle({ sel: null });
    else if (view.sel || view.peek) set((v) => ({ ...v, sel: null, peek: null }));
  }, [tkey]);
  useEffect(() => { document.title = tabTitle({ lab_name: g.lab, stage: g.stage }); }, [g]);

  // Acting out the error states of a named state, once its feedback has loaded.
  useEffect(() => {
    if (!demo || !state.loaded) return;
    for (const { id, ...n } of demo.seedNotes ?? []) store.putNote(id ?? nextNoteId(store.get().doc), { text: '', ...n });
    for (const [pair, pick] of demo.seedPicks ?? []) store.putPick(pair, pick);
    if (demo.submit || demo.fail === 'send') store.submit();
    const find = (frame) => store.get().doc.notes.find((n) => n.about?.frame === frame)?.id ?? null;
    if (demo.flashOn) set((v) => ({ ...v, flash: find(demo.flashOn) }));
    if (demo.peekOn) set((v) => ({ ...v, peek: find(demo.peekOn) }));
    if (demo.longNote) { const id = store.get().doc.notes.at(-1)?.id; set((v) => ({ ...v, flash: id, expanded: demo.longNote === 'open' ? id : null })); }
    if (demo.focusGate) setTimeout(() => { const t = document.querySelector('textarea[data-nid=gate]'); t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); }, 50);
    if (demo.fail === 'save') { const n = state.doc.notes.at(-1); if (n) store.putNote(n.id, { text: n.text }); }
    const t = targetOf(g, view);
    if (t && demo.marks) {
      const ids = demo.marks.map((m) => act.saveNow(newComp(t, m.region, { text: m.text ?? '', kind: m.kind ?? 'note', part: m.part ?? null })));
      set((v) => ({ ...v, sel: demo.selMark != null ? ids[demo.selMark] : null, flash: demo.flashMark != null ? ids[demo.flashMark] : null }));
    }
    if (t && demo.comp) {
      const p = demo.comp.part ? t.dir.parts.find((x) => x.id === demo.comp.part) : null;
      act.open(newComp(t, demo.comp.region ?? p.region, { text: demo.comp.text ?? '', kind: demo.comp.kind ?? 'note', part: p?.id ?? null }));
    }
    if (demo.scrollTo) document.querySelector(`.tile[data-scn="${demo.scrollTo}"]`)?.scrollIntoView({ block: 'start' });
  }, [state.loaded]);

  // Escape steps back one layer at a time: a popover, the card's info… (C3, D1).
  // ← and → step through the card when no field has focus.
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (document.querySelector('[data-slot="popover-content"][data-open], [data-slot="menu-content"][data-open]')) return;
        if (typing) { t.blur(); return; }
        escape();
      } else if (!typing && view.flip && !e.metaKey && !e.altKey && !e.ctrlKey && (/^[[\]]$/.test(e.key) || (view.flip.kind === 'round' && /^Arrow(Left|Right)$/.test(e.key)))) {
        if (t instanceof HTMLElement && t.closest('[data-slot="slider"], [role="menu"], [data-slot="popover-content"]')) return;
        e.preventDefault();
        loop.flip(e.key === ']' || e.key === 'ArrowRight' ? 1 : -1);
      } else if (!typing && view.card && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.metaKey && !e.altKey && !e.ctrlKey) {
        if (t instanceof HTMLElement && t.closest('[data-slot="slider"], [data-slot="segmented-control"], [role="menu"]')) return;
        e.preventDefault();
        set((v) => step(g, v, e.key === 'ArrowRight' ? 1 : -1));
      } else if (!typing && (!readOnly || /^n$/i.test(e.key)) && !e.metaKey && !e.altKey && !e.ctrlKey && !e.repeat && /^[ctnv]$/i.test(e.key) && !(t instanceof HTMLElement && t.closest('[role="menu"], [data-slot="popover-content"]'))) {
        quick(e.key.toLowerCase());
        e.preventDefault();
      } else if (!typing && view.card && (e.key === '[' || e.key === ']') && !e.metaKey && !e.altKey && !e.ctrlKey) {
        if (slotNavRef.current?.(e.key === ']' ? 1 : -1)) e.preventDefault();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  // …then the peek, the note card (keeping its words), a selected box, comment mode, the card.
  // `own`: pressed inside a prototype that needs it too, so it doesn't also leave the prototype.
  function escape(own = false) {
    if (!view.gateInfo && !view.info && !view.peek && view.comp) { act.commit(); return; }
    set((v) => (v.gateInfo ? { ...v, gateInfo: false } : v.info ? { ...v, info: false } : v.peek ? { ...v, peek: null }
      : v.sel ? { ...v, sel: null } : v.flip && !v.marking ? putAway(v, state.loop) : v.marking ? { ...v, marking: false } : own ? v : v.card ? close(v) : v.cf ? { ...v, cf: null } : v));
  }

  // ⌥ held: a click places a note, in the board or inside the prototype. Pointer moves carry the
  // key's state too, so it can't stick when the key is let go in another window.
  useEffect(() => {
    if (readOnly) return undefined;
    const alt = (on) => set((v) => (v.alt === on || (on && !v.card && !v.cf) ? v : { ...v, alt: on }));
    const key = (e) => { if (e.key === 'Alt') alt(e.type === 'keydown'); };
    const move = (e) => alt(e.altKey);
    const off = () => alt(false);
    addEventListener('keydown', key); addEventListener('keyup', key); addEventListener('blur', off);
    addEventListener('pointermove', move, { passive: true });
    return () => {
      removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('blur', off);
      removeEventListener('pointermove', move);
    };
  }, [readOnly]);

  // Using the design again puts an open note away (saved), so what's said next isn't stuck on it.
  const flips = useRef(null);
  flips.current = (d) => (view.flip ? (loop.flip(d), true) : false);
  const away = useRef(null);
  away.current = () => { if (view.comp && !view.marking && !view.alt) act.commit(); };
  useEffect(() => {
    const down = (e) => { if (e.target.closest?.('.stage, .canvas') && !e.target.closest('.notecard, .pin, .ptag, .hnd, .kinds')) away.current(); };
    addEventListener('pointerdown', down);
    const un = onBridge((e) => {
      if (e.type === 'click') away.current();
      else if (e.type === 'key') { const d = e.key === ']' ? 1 : e.key === '[' ? -1 : 0; if (d) { if (!flips.current(d)) slotNavRef.current?.(d); } else keys.current(e.key, e.own); }
      else if (e.type === 'alt' && !readOnly) set((v) => (v.alt === e.on ? v : { ...v, alt: e.on }));
    });
    return () => { removeEventListener('pointerdown', down); un(); };
  }, [readOnly]);

  // V uses the design, C comments, T talks, N shows the notes; the same from inside the prototype as outside it.
  function quick(k, own) {
    if (k === 'Escape') { escape(own); return; }
    if (readOnly && k !== 'n') return;
    if (k === 'c') { if (targetOf(g, view) || (!view.card && home === 'canvas')) act.toggle(); }
    else if (k === 'v') { if (view.marking) act.toggle(); }
    else if (k === 't') { if (voice.available) voice.toggle(); }
    else set((v) => (v.card ? { ...v, panelCard: !(v.panelCard && v.ptab !== 'agents'), ptab: 'mine' } : { ...v, panelHome: !v.panelHome }));
  }
  const keys = useRef(null);
  keys.current = quick;

  const proto = new URLSearchParams(location.search).get('proto');
  const homePanel = <HomePanel g={g} view={view} set={set} state={state} store={store} />;
  const panel = view.card ? <CardPanel g={g} view={view} set={set} state={state} store={store} /> : null;
  return (
    <VoiceContext.Provider value={readOnly ? null : voice}>
    <DockContext.Provider value={rooms}>
    <LoopContext.Provider value={loop}>
    <div className="board" data-card={view.card ? '' : undefined}>
      <div className="views">
      <div className="page" inert={view.card ? true : undefined}>
        <Banners state={state} store={store} />
        <div className="body" data-panel={view.panelHome ? '' : undefined}>
          {proto ? <Suspense><PickCheck gate={{ items: [] }} state={state} store={store} /></Suspense> : home === 'canvas' ? <Canvas g={g} view={view} set={set} doc={state.doc} act={act} draft={draft} readOnly={readOnly} />
            : <Grid g={g} view={view} set={set} doc={state.doc} tw={view.tw ?? fitTw} />}
          {home === 'grid' && g.kind !== 'pairs' && (
            <InDock when={!view.card}><SizeControl label="Tile size" target="#ov" value={view.tw ?? fitTw} min={110} max={480} onChange={(tw) => set((v) => ({ ...v, tw }))} /></InDock>
          )}
          <SidePanel open={view.panelHome && !view.card} onClose={() => set((v) => ({ ...v, panelHome: false, left: false }))} aria-label="Your notes" data-testid="home-panel">{homePanel}</SidePanel>
        </div>
      </div>
      {view.card && <Card g={g} view={view} set={set} state={state} store={store} panel={panel} act={act} draft={draft} voice={voice} varCtrl={varCtrl} />}
      </div>
      <div className="top">
        {view.card ? <CardBar g={g} view={view} set={set} readOnly={readOnly} /> : <Header g={g} view={view} set={set} list={demo ? null : list} readOnly={readOnly} setPlace={setPlace} />}
        <Corner g={g} view={view} set={set} state={state} store={store} act={act} varCtrl={varCtrl} />
      </div>
      <Dock g={g} view={view} set={set} state={state} act={act} setLeft={setLeft} setRight={setRight} />
      <VoiceStatus />
      {view.toast && <Toast toast={view.toast} store={store} set={set} />}
    </div>
    </LoopContext.Provider>
    </DockContext.Provider>
    </VoiceContext.Provider>
  );
}

// Reloading the page keeps the owner where they were; opening the board afresh starts at the top.
const PLACE = ['card', 'back', 'cf', 'mode', 'fpos', 'starts', 'panelCard', 'ptab', 'group'];
const placeKey = (g) => `gate-board:place:${g.id}`;
function keepPlace(g, v) {
  try { sessionStorage.setItem(placeKey(g), JSON.stringify(Object.fromEntries(PLACE.map((k) => [k, v[k]])))); } catch { /* private mode */ }
}
// On the live prototype's own gate there is one thing to look at: it opens on that. Esc shows its flows.
function theDesign(g, readOnly) {
  const d = !readOnly && /^(rounds|final)$/.test(g.live?.mode ?? '') && g.dirs.length === 1 ? g.dirs[0] : null;
  const card = d?.prototype ? dirCard(g, d.id) : null;
  return card ? { card } : {};
}
function placeBefore(g) {
  try {
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return {};
    const p = JSON.parse(sessionStorage.getItem(placeKey(g))) ?? {};
    const there = (c) => !c || (c.t === 'pair' ? g.pairs.some((x) => x.id === c.pair) : c.t === 'across' ? g.scenarios?.some?.((s) => s.id === c.scn) ?? true : g.dirs.some((d) => d.id === c.dir && (c.t !== 'item' || d.groups.some((x) => x.scn === c.scn))));
    return there(p.card) && there(p.back) ? p : {};
  } catch { return {}; }
}

const savedHome = () => { try { return localStorage.getItem('gate-board:home'); } catch { return null; } };

// The default tile size fits four across the room there is (graft: four columns).
function useFitWidth(g, panel) {
  const calc = () => {
    const W = innerWidth - (panel ? 380 : 0) - 48;
    const gap = g.kind === 'scenarios' ? 16 : 20;
    return Math.max(130, Math.min(330, Math.floor((W - gap * 3) / 4)));
  };
  const [w, setW] = useState(calc);
  useEffect(() => { const f = () => setW(calc()); f(); addEventListener('resize', f); return () => removeEventListener('resize', f); }, [panel, g]);
  return w;
}

function Empty({ title, body, error }) {
  return (
    <main className="empty" data-error={error ? '' : undefined}>
      <h1>{title}</h1>
      {body && <p>{body}</p>}
    </main>
  );
}

// No gate live (spec 1.4, B3): nothing waits on the owner; link to the last gate.
function NoGate({ list }) {
  const last = useMemo(() => [...list.gates].filter((x) => x.id !== 'extreme').sort((a, b) => String(b.published_at ?? '').localeCompare(String(a.published_at ?? '')))[0], [list]);
  useEffect(() => { document.title = `${last?.lab_name ?? 'Lab'} · Nothing waiting`; }, [last]);
  return (
    <main className="empty" data-state="nogate">
      <h1>Nothing is waiting on you</h1>
      <p>No gate is open. The lab is building the next one; reload this page when it says so.</p>
      {last && <p><a href={`/?gate=${last.id}`}>Last gate: {last.title ?? stageWords(stageOf(last)).noun}{last.submitted_at ? `, submitted ${when(last.submitted_at)}` : ''}</a></p>}
    </main>
  );
}
