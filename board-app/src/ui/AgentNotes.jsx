import { useEffect, useState } from 'react';
import { nextNoteId } from '../data/feedback.js';
import { aboutAgent, agentNotes, frameKey, inScenario, onScreen, placeCard, responseTo, screenKey } from '../model/agentNotes.js';
import { dirById } from '../model/gate.js';
import { currentFrame, effMode, goNote } from '../model/view.js';
import { canReach, screenOf } from '../pick/picker.js';
import { findQuotes } from '../pick/quote.js';
import { DockButton } from './Dock.jsx';
import { IconButton } from './IconButton.jsx';
import { NewNoteField, NoteText } from './NoteText.jsx';

// The owner's marks are numbers, the agents' are letters: A to Z, then AA.
export const letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

export const agentsOpen = (v) => !!v.card && v.panelCard && v.ptab === 'agents';

// The screen in view, by the short name agents use for it.
export function atNow(g, view) {
  const c = view.card;
  const d = c?.dir ? dirById(g, c.dir) : null;
  if (!d) return null;
  const scn = c.t === 'item' ? c.scn : null;
  const seen = (view.at?.dir === d.id && view.at.seen) || []; // the ones with a number on the design now
  if (c.t === 'item' && effMode(g, view) === 'proto') return { scn, key: view.at?.dir === d.id ? view.at.key : null, seen };
  const f = currentFrame(g, view);
  return { scn, key: f ? frameKey(d, f) : null, seen };
}

// Keeps up with a running document: which screen it's on, and where on it the agents' quotes are.
export function useAgentSpots({ g, d, iframeRef, view, set, live, frameKeyNow }) {
  const on = agentsOpen(view);
  const [spots, setSpots] = useState({ key: null, by: {} });
  useEffect(() => {
    if (!d) return undefined;
    let last = '';
    const look = () => {
      const f = iframeRef.current;
      if (!f || !canReach(f)) return;
      let key = frameKeyNow ?? null;
      if (live) {
        try { key = screenKey(screenOf(f) || f.contentWindow.location.hash); } catch { return; }
        if (!on) set((v) => (v.at?.dir === d.id && v.at.key === key ? v : { ...v, at: { dir: d.id, key } }));
      }
      if (!on) return;
      const here = agentNotes(g, d).filter((a) => onScreen(a, { key }) || !a.places.length);
      const found = findQuotes(f, [...new Set(here.flatMap((a) => a.quotes))]);
      const by = {};
      for (const a of here) { const rs = a.quotes.map((q) => found.get(q)).filter(Boolean); if (rs.length) by[a.id] = rs; }
      const s = JSON.stringify([key, by]);
      if (s !== last) { last = s; setSpots({ key, by }); set((v) => ({ ...v, at: { dir: d.id, key, seen: Object.keys(by) } })); }
    };
    look();
    const t = setInterval(look, on ? 400 : 700);
    return () => clearInterval(t);
  }, [g, d, on, live, frameKeyNow]);
  return on ? spots : null;
}

const pct = (r) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

// Their numbers on the design while their notes are open, square where the owner's are round.
// Notes on the same thing share a spot; the one pointed at outlines everything it quotes.
export function AgentLayer({ g, d, spots, view, set }) {
  if (!spots) return null;
  const notes = agentNotes(g, d).filter((a) => spots.by[a.id]);
  const groups = new Map();
  for (const a of notes) {
    const r = spots.by[a.id][0], k = `${Math.round(r.x * 50)}|${Math.round(r.y * 50)}`;
    if (!groups.has(k)) groups.set(k, { r, items: [] });
    groups.get(k).items.push(a);
  }
  const hot = view.agentHot && spots.by[view.agentHot];
  const point = (id) => set((v) => (v.agentHot === id ? v : { ...v, agentHot: id }));
  return (
    <div className="agents-l" data-testid="agent-marks">
      {hot?.map((r, i) => <div key={i} className="ag-out" style={pct(r)} />)}
      {[...groups.values()].map(({ r, items }) => (
        <span key={items[0].id} className="ag-pins" style={{ left: `${Math.min(r.x + r.w, 0.998) * 100}%`, top: `${Math.max(r.y, 0.02) * 100}%`, translate: r.x + r.w > 0.94 ? '-100% -70%' : undefined }}>
          {items.map((a) => (
            <button key={a.id} className="ag-pin" data-testid="agent-pin" data-hot={view.agentHot === a.id ? '' : undefined} aria-label={`${a.by}: ${a.issue}`}
              onPointerEnter={() => point(a.id)} onPointerLeave={() => point(null)}
              onClick={() => set((v) => ({ ...v, agentOpen: a.id, scrollTo: `ag-${a.id}` }))}>{letter(a.n)}</button>
          ))}
        </span>
      ))}
    </div>
  );
}

export function AgentList({ g, d, view, set, store, doc, ro }) {
  const list = agentNotes(g, d);
  const at = atNow(g, view);
  const groups = [];
  const left = new Set(list);
  const take = (name, f, extra) => { const xs = [...left].filter(f); xs.forEach((x) => left.delete(x)); if (xs.length) groups.push({ name, xs, ...extra }); };
  take(g.kind === 'sketches' ? 'On this frame' : 'On this screen', (a) => onScreen(a, at));
  groups[0]?.xs.sort((a, b) => at.seen.includes(b.id) - at.seen.includes(a.id));
  take('Also seen here', (a) => at?.seen.includes(a.id));
  take('Main concerns', (a) => a.from === 'summary');
  take('Elsewhere in this scenario', (a) => inScenario(a, at));
  take('Other scenarios', (a) => a.places.length > 0);
  take(`The whole ${g.words.singular ?? 'direction'}`, () => true);
  const p = { g, d, view, set, store, doc, ro };
  return groups.map((x) => (
    <section key={x.name} className="grp ag-grp" data-testid="agent-group">
      <div className="gh"><span className="gname">{x.name}</span><span className="muted">{x.xs.length}</span></div>
      <ol className="ags">{x.xs.map((a) => <AgentNote key={a.id} a={a} {...p} />)}</ol>
    </section>
  ));
}

function AgentNote({ g, d, a, view, set, store, doc, ro }) {
  const note = responseTo(doc, a, d.id);
  const said = note?.about.agent_note.response ?? null;
  const [reply, setReply] = useState(false);
  const isOpen = view.agentOpen === a.id;
  const point = (id) => set((v) => (v.agentHot === id ? v : { ...v, agentHot: id }));
  const answer = (r) => {
    const next = said === r ? null : r;
    if (!next && !(note.text ?? '').trim()) { store.removeNote(note.id); return; }
    const id = note?.id ?? nextNoteId(store.get().doc);
    store.putNote(id, { about: aboutAgent(d, a, next), text: note?.text ?? '' });
    // The caret goes where the why does, so typing is words and not shortcuts.
    if (next) setTimeout(() => document.querySelector(`textarea[data-nid="${id}"]`)?.focus({ preventScroll: true }), 30);
  };
  const p = a.places[0];
  const more = a.places.length - 1;
  return (
    <li className="ag" id={`ag-${a.id}`} data-open={isOpen ? '' : undefined} data-hot={view.agentHot === a.id ? '' : undefined} data-said={said ?? undefined} data-spot={atNow(g, view)?.seen.includes(a.id) ? 1 : 0} data-testid="agent-note"
      onPointerEnter={() => point(a.id)} onPointerLeave={() => point(null)}>
      <div className="ag-hd">
        <span className="ag-n" aria-hidden="true">{letter(a.n)}</span>
        <span className="ag-by">{a.by}{a.severity === 'high' && <span className="ag-sev"> · serious</span>}</span>
        {!ro && (
          <span className="ag-act" role="group" aria-label="Your answer">
            <IconButton icon="agree" className="ib sm" label="Agree" aria-pressed={said === 'agree'} onClick={() => answer('agree')} data-testid="agent-agree" />
            <IconButton icon="close16" className="ib sm" label="Disagree" aria-pressed={said === 'disagree'} onClick={() => answer('disagree')} data-testid="agent-disagree" />
            <IconButton icon="reply" className="ib sm" label="Reply" onClick={() => (note ? document.querySelector(`textarea[data-nid="${note.id}"]`)?.focus() : setReply(true))} data-testid="agent-reply" />
          </span>
        )}
      </div>
      <button className="ag-t" aria-expanded={isOpen} onClick={() => set((v) => ({ ...v, agentOpen: isOpen ? null : a.id }))}>{a.issue}</button>
      {isOpen && a.fix && <p className="ag-fix"><b>Suggests</b> {a.fix}</p>}
      {isOpen && a.from === 'critic' && a.where && !onScreen(a, atNow(g, view)) && <p className="ag-where">{a.where}</p>}
      {isOpen && a.rule && <p className="ag-where">From the brief: {a.rule}</p>}
      {p && !onScreen(a, atNow(g, view)) && (
        <button className="lnk ag-go" title={a.places.map((x) => x.label).join('\n')} data-testid="agent-go"
          onClick={() => set((v) => ({ ...goNote(v, placeCard(g, d, p)), ptab: 'agents', agentOpen: a.id, scrollTo: `ag-${a.id}` }))}>
          <span>{p.label}</span>{more > 0 && <span className="muted"> +{more}</span>}
        </button>
      )}
      {!ro && (note || reply) && (
        note && !reply ? <NoteText key={note.id} id={note.id} text={note.text} store={store} label={`Your answer to ${a.by}`} placeholder={said === 'disagree' ? 'Why, if you like' : 'Add words, if you like'} mic
          onEmpty={said ? null : () => store.removeNote(note.id)} />
          : <NewNoteField about={aboutAgent(d, a, said)} store={store} label={`Your answer to ${a.by}`} placeholder="Your answer" autoFocus testid="agent-reply-field"
            newId={() => note?.id ?? nextNoteId(store.get().doc)} onLeave={() => setReply(false)} />
      )}
      {ro && note && <p className="ro-text"><b>{said === 'agree' ? 'You agreed' : said === 'disagree' ? 'You disagreed' : 'You'}</b>{note.text ? `: ${note.text}` : ''}</p>}
    </li>
  );
}

// A frame on the canvas, opened where the agents' notes can point at things: running, when it can start there.
const frameCard = (g, d, f) => placeCard(g, d, { scn: f.scenario, frame: f.id, start: d.starts.find((s) => screenKey(s.hash) === frameKey(d, f))?.hash });

// Opens the agents' notes beside the card, or puts them away.
export function AgentButton({ g, d, view, set, frame }) {
  const list = agentNotes(g, d);
  if (!list.length) return null;
  const here = list.filter((a) => onScreen(a, frame ? { key: frameKey(d, frame) } : atNow(g, view))).length;
  const on = agentsOpen(view);
  return (
    <DockButton icon="agent" label="Agents" className="agent-b" aria-pressed={on} data-testid="card-agents" aria-label={`${on ? 'Hide' : 'Show'} what the agents said (${list.length}, ${here} on this screen)`}
      tip={`What the agents said about ${d.name}${here ? `, ${here} on this screen` : ''}`}
      onClick={() => (frame ? set((v) => ({ ...goNote({ ...v, last: null }, frameCard(g, d, frame)), panelCard: true, ptab: 'agents' })) : set((v) => ({ ...v, panelCard: !on, ptab: 'agents' })))}>
      <span className="dk-n">{list.length}</span>
    </DockButton>
  );
}
