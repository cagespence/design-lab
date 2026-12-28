import { isPhone } from '../model/phone.js';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { fileUrl } from '../data/api.js';
import { counts, level, nextNoteId } from '../data/feedback.js';
import { when } from '../data/words.js';
import { dirById, frameById, groupOf } from '../model/gate.js';
import { isBox } from '../model/marks.js';
import {
  answered, answerId, answerOf, dirCard, hasWords, isAnswer, kindLabel, late, listed, noteCard, onLabel, openDirs, openPairs, openQs, says, sortNotes,
} from '../model/notes.js';
import { close, goNote, open } from '../model/view.js';
import { agentNotes } from '../model/agentNotes.js';
import { AgentList } from './AgentNotes.jsx';
import { useLoop } from './Loop.jsx';
import { LabRaised, LoopTabs, NoteLoop, NotRead, Rounds, Rules } from './LoopRecord.jsx';
import { flipAbout } from '../model/live.js';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { NewNoteField, NoteText } from './NoteText.jsx';
import { FrameImage, GroupPicture, StandIn } from './Thumb.jsx';
import { CleanButton } from './VoiceBar.jsx';

const LONG = 600;

// The notes panel beside the grid (spec 4.8, E1–E5): the whole-gate note first (D9), the judges'
// questions together, then each direction's notes. Its filter shows only what has no words yet.
export function HomePanel({ g, view, set, state, store }) {
  const { doc } = state;
  const ro = state.readOnly;
  const p = props(g, view, set, state, store);
  const loop = useLoop()?.loop;
  const left = view.left && !ro && !loop;
  if (loop && view.ltab !== 'notes') return <LoopPanel g={g} view={view} n={counts(doc).notes} onClose={() => set((v) => ({ ...v, panelHome: false }))} />;
  return (
    <div className="panel" data-testid="notes-panel">
      <Head title={ro ? 'Notes' : 'Your notes'} n={counts(doc).notes} tabs={!!loop} onClose={() => set((v) => ({ ...v, panelHome: false, left: false }))} label="Hide the notes">
        {!ro && <CleanButton />}
        {!ro && !loop && <LeftButton g={g} doc={doc} on={view.left} set={set} />}
      </Head>
      <Sent doc={doc} state={state} />
      <NotRead />
      <div className="pscroll" data-scroll="home">
        {left ? <LeftList {...p} /> : g.kind === 'pairs' ? <PairGroups {...p} /> : <Groups {...p} />}
      </div>
    </div>
  );
}

// Beside the card: this direction's questions, then its notes, and a field for a note on what's in
// view (E3: questions sit beside the screen they're about). Notes elsewhere are one click away.
export function CardPanel({ g, view, set, state, store }) {
  const { doc } = state;
  const ro = state.readOnly;
  const p = props(g, view, set, state, store);
  const c = view.card;
  const loop = useLoop()?.loop;
  const agents = c.dir ? agentNotes(g, dirById(g, c.dir)) : [];
  const tab = view.ptab === 'agents' && agents.length ? 'agents' : 'mine';
  useScrollTo(view.scrollTo, set);
  if (loop && tab === 'mine' && view.ltab !== 'notes') return <LoopPanel g={g} view={view} n={counts(doc).notes} onClose={() => set((v) => ({ ...v, panelCard: false }))} />;
  let body, elsewhere, about, ph;
  if (c.t === 'pair') {
    const i = g.pairs.findIndex((x) => x.id === c.pair);
    const pick = doc.picks.find((x) => x.pair === c.pair)?.pick;
    const ns = listed(doc).filter((n) => n.about?.pair === c.pair);
    body = (
      <section className="grp cur">
        <div className="gh"><span className="gname">{i + 1}. {g.pairs[i]?.question}</span></div>
        {pick ? <p className="picked"><Icon name="check" />Picked {pick.toUpperCase()}: {g.pairs[i][pick].caption}</p> : <p className="muted small">No pick yet.</p>}
        <NoteList {...p} notes={ns} />
      </section>
    );
    elsewhere = listed(doc).filter((n) => n.about?.pair !== c.pair && says(n)).length + doc.picks.filter((x) => x.pair !== c.pair).length;
    about = { pair: c.pair }; ph = 'A note on this pair';
  } else if (c.t === 'across') {
    const ns = sortNotes(g, listed(doc).filter((n) => n.about?.scenario === c.scn));
    body = (
      <section className="grp cur">
        <div className="gh"><span className="gname">{g.scenarioName(c.scn)}, every direction</span></div>
        {ns.length ? <NoteList {...p} notes={ns} across /> : <p className="muted small">Nothing on this scenario yet.</p>}
      </section>
    );
    elsewhere = listed(doc).filter((n) => n.about?.scenario !== c.scn && says(n)).length;
    about = { scenario: c.scn }; ph = 'A note on this scenario, every direction';
  } else {
    const d = dirById(g, c.dir);
    const qs = g.questions.filter((q) => (q.directions ?? []).includes(d.id));
    const ns = sortNotes(g, listed(doc).filter((n) => n.about?.direction === d.id));
    // Said in the chat, or before there was a design to point at. With one design on the gate it is about this one.
    const loose = loop && g.dirs.length === 1 ? sortNotes(g, listed(doc).filter((n) => !n.about?.direction && !n.about?.pair)) : [];
    body = (
      <>
      <section className="grp cur" data-dir={d.id}>
        <div className="gh"><span className="gname">{d.name}</span></div>
        {qs.map((q) => <Question key={q.id} {...p} q={q} here={d.id} />)}
        {ns.length ? <NoteList {...p} notes={ns} /> : qs.length ? null : <p className="muted small">{loop ? 'Nothing yet. Say what you think, or press C and point at it.' : 'Nothing on this direction yet.'}</p>}
      </section>
      {loose.length > 0 && <section className="grp" data-testid="loose"><div className="gh"><span className="gname">All of it</span></div><NoteList {...p} notes={loose} /></section>}
      </>
    );
    elsewhere = listed(doc).filter((n) => n.about?.direction !== d.id && says(n)).length - loose.filter(says).length;
    about = { ...(c.t === 'sketch' ? { direction: d.id } : { direction: d.id, scenario: c.scn }), ...flipAbout(view.flip) };
    ph = c.t === 'sketch' ? `A note on this ${g.words.singular}` : 'A note on this scenario';
  }
  return (
    <div className="panel" data-testid="notes-panel">
      {tab === 'agents'
        ? <Head title="What the agents said" n={agents.length} onClose={() => set((v) => ({ ...v, panelCard: false }))} label="Hide what the agents said" />
        : <Head title={ro ? 'Notes' : 'Your notes'} n={counts(doc).notes} tabs={!!loop} onClose={() => set((v) => ({ ...v, panelCard: false }))} label="Hide the notes">{!ro && <CleanButton prefix="card" />}</Head>}
      {tab === 'mine' && <NotRead />}
      <div className="pscroll" data-scroll="card" key={tab}>
        {tab === 'agents' ? <AgentList g={g} d={dirById(g, c.dir)} view={view} set={set} store={store} doc={doc} ro={ro} /> : body}
        {tab === 'mine' && c.dir && <LabRaised target={c.dir} />}
        {tab === 'mine' && elsewhere > 0 && (
          <Button className="quiet allnotes" data-testid="all-notes" title="Every note"
            onClick={() => set((v) => ({ ...close(v, true), panelHome: true, left: false }))}>
            All notes <b>{counts(doc).notes}</b>
          </Button>
        )}
      </div>
      {!ro && tab === 'mine' && (
        <div className="pfoot">
          <NewNoteField key={JSON.stringify(about)} about={about} store={store} placeholder={ph} label={ph} testid="foot-note"
            newId={() => nextNoteId(store.get().doc)} onDone={(id) => set((v) => ({ ...v, flash: id }))} />
        </div>
      )}
    </div>
  );
}

function props(g, view, set, state, store) {
  const ro = state.readOnly;
  return {
    g, view, set, state, store, doc: state.doc, ro,
    // Deleting is undoable: a toast brings back exactly what went (reference m1).
    remove: (n) => {
      store.removeNote(n.id);
      if (hasWords(n) || n.about?.region) set((v) => ({ ...v, toast: { text: n.number ? `Note ${n.number} deleted.` : 'Note deleted.', undo: n }, sel: v.sel === n.id ? null : v.sel }));
    },
    go: (n) => set((v) => goNote(v, noteCard(g, n), n.id)),
    goDir: (dirId, q) => set((v) => {
      const card = dirCard(g, dirId, v.card?.scn);
      return card ? { ...open(v, card, null), panelCard: true, scrollTo: q ? `q-${q}` : null } : v;
    }),
  };
}

// The rounds or the rules, in the notes' place.
function LoopPanel({ g, view, n, onClose }) {
  return (
    <div className="panel" data-testid="notes-panel">
      <Head title="Your notes" n={n} tabs onClose={onClose} label="Hide the notes" />
      <NotRead />
      <div className="pscroll" data-scroll={view.ltab} key={view.ltab}>{view.ltab === 'rules' ? <Rules /> : <Rounds />}</div>
    </div>
  );
}

function Head({ title, n, tabs, onClose, label, children }) {
  return (
    <div className="phead" data-tabs={tabs ? '' : undefined}>
      {tabs ? <><h2 className="sr">{title}</h2><LoopTabs n={n} /></> : <><h2>{title}</h2><span className="muted" data-count="notes">{n}</span></>}
      <span className="spacer" />
      {children}
      <IconButton icon="close" label={label} onClick={onClose} />
    </div>
  );
}

// After Submit the board says it was sent, and that more can still be added (E5, spec 5.2).
function Sent({ doc, state }) {
  if (!state.serverSubmitted || !doc.submitted_at) return null;
  return (
    <p className="sent" data-testid="sent">
      <Icon name="check" />Sent {when(doc.submitted_at)}.{!state.readOnly && " You can still add notes; they're marked as added after you submitted, and what you sent is kept."}
    </p>
  );
}

// A short, plain filter (E4): only what has nothing from the owner yet, without fading the rest.
function LeftButton({ g, doc, on, set }) {
  const k = g.kind === 'pairs' ? openPairs(g, doc).length : openDirs(g, doc).length + openQs(g, doc).length;
  if (!k && !on) return null;
  return (
    <Button className="leftb" aria-pressed={on} data-testid="left" title="Hide what you've covered"
      onClick={() => set((v) => ({ ...v, left: !v.left }))}>
      <Icon name="filter" /><span>What's left</span><span className="n" data-testid="left-n">{k}</span>
    </Button>
  );
}

function Groups(p) {
  const { g, doc, ro, store, view } = p;
  const gateNote = doc.notes.find((n) => n.id === 'gate');
  const gateLevel = sortNotes(g, listed(doc).filter((n) => !n.about?.direction && !n.about?.pair));
  useScrollTo(view.scrollTo, p.set);
  return (
    <>
      {(!ro || hasWords(gateNote) || gateLevel.length > 0) && <section className="grp" data-testid="whole-gate">
        <div className="gh"><span className="gname">{g.live ? 'All of it' : 'The whole gate'}</span></div>
        {ro ? (hasWords(gateNote) ? <p className="ro-text">{gateNote.text}</p> : null) : (
          <NoteText id="gate" text={gateNote?.text} store={store} readOnly={!p.state.loaded} label={g.live ? 'Note on all of it' : 'Note on the whole gate'}
            placeholder={g.live ? 'Anything about all of it' : 'Anything about the whole gate'} patch={{ about: {} }} onEmpty={() => gateNote && store.removeNote('gate')} />
        )}
        {gateNote && <Late doc={doc} n={gateNote} />}
        {gateNote && <NoteLoop n={gateNote} />}
        <NoteList {...p} notes={gateLevel} />
      </section>}
      {g.questions.length > 0 && (
        <section className="grp" id="g-qs" data-testid="questions">
          <div className="gh"><span className="gname">Open questions</span><span className="muted">{g.questions.length}</span></div>
          {g.questions.map((q) => <Question key={q.id} {...p} q={q} here={null} />)}
        </section>
      )}
      <LabRaised />
      {g.dirs.map((d) => {
        const ns = sortNotes(g, listed(doc).filter((n) => n.about?.direction === d.id));
        if (!ns.length) return null;
        return (
          <section key={d.id} className="grp" id={`g-${d.id}`} data-dir={d.id}>
            <div className="gh"><button className="gname lnk" onClick={() => p.goDir(d.id)} title={`Open ${d.name}`}>{d.name}</button></div>
            <NoteList {...p} notes={ns} />
          </section>
        );
      })}
    </>
  );
}

function PairGroups(p) {
  const { g, doc, ro, store, set } = p;
  const gateNote = doc.notes.find((n) => n.id === 'gate');
  return (
    <>
      <section className="grp" data-testid="whole-gate">
        <div className="gh"><span className="gname">The whole gate</span></div>
        {ro ? (hasWords(gateNote) ? <p className="ro-text">{gateNote.text}</p> : null)
          : <NoteText id="gate" text={gateNote?.text} store={store} label="Note on the whole gate" placeholder="Anything about the whole gate" patch={{ about: {} }}
              onEmpty={() => gateNote && store.removeNote('gate')} />}
      </section>
      {g.pairs.map((pr, i) => {
        const pick = doc.picks.find((x) => x.pair === pr.id)?.pick;
        const ns = doc.notes.filter((n) => n.about?.pair === pr.id && hasWords(n));
        if (!pick && !ns.length) return null;
        return (
          <section key={pr.id} className="grp">
            <div className="gh"><button className="gname lnk" onClick={() => set((v) => open(v, { t: 'pair', pair: pr.id }))}>{i + 1}. {pr.question}</button></div>
            {pick && <p className="picked"><Icon name="check" />Picked {pick.toUpperCase()}: {pr[pick].caption}</p>}
            {ns.map((n) => (n.about.reason ? <p key={n.id} className="reason"><span className="muted">Why:</span> {n.text}</p> : <NoteItem key={n.id} {...p} n={n} />))}
          </section>
        );
      })}
    </>
  );
}

// What's left (E4). The list holds still while the filter is on, so a direction doesn't vanish
// under the owner's fingers as they type its first word; one that now has words shows a tick.
function LeftList(p) {
  const { g, doc, store, set } = p;
  // What the owner wrote into here stays listed (with a tick) until the filter goes off.
  const [kept, setKept] = useState(() => new Set());
  const keep = (id) => setKept((k) => (k.has(id) ? k : new Set([...k, id])));
  const openD = new Set(openDirs(g, doc).map((d) => d.id));
  const openQ = new Set(openQs(g, doc).map((q) => q.id));
  const dirs = g.dirs.filter((d) => openD.has(d.id) || kept.has(d.id)).map((d) => d.id);
  const qs = g.questions.filter((q) => openQ.has(q.id) || kept.has(`q:${q.id}`)).map((q) => q.id);
  if (g.kind === 'pairs') {
    const pairs = openPairs(g, doc).map((x) => x.id);
    if (!pairs.length) return <p className="muted pad" data-testid="nothing-left">Nothing left: every pair has a pick.</p>;
    return (
      <section className="grp">
        <div className="gh"><span className="gname">No pick yet</span><span className="muted">{pairs.length}</span></div>
        {pairs.map((id) => { const i = g.pairs.findIndex((x) => x.id === id); return <p key={id}><button className="lnk" onClick={() => set((v) => open(v, { t: 'pair', pair: id }))}>{i + 1}. {g.pairs[i].question}</button></p>; })}
      </section>
    );
  }
  if (!dirs.length && !qs.length) return <p className="muted pad" data-testid="nothing-left">Nothing left: every direction has your words and every question has an answer.</p>;
  return (
    <>
      {dirs.length > 0 && (
        <section className="grp" data-testid="left-dirs">
          <div className="gh"><span className="gname">Directions</span><span className="muted">{openD.size}</span></div>
          {dirs.map((id) => {
            const d = dirById(g, id);
            const gr = d.groups[0];
            return (
              <div key={id} className="wl" data-dir={id} data-done={openD.has(id) ? undefined : ''}>
                <button className="crop-b" onClick={() => p.goDir(id)} aria-label={`Open ${d.name}`}>
                  {g.kind === 'sketches' ? <FrameImage frame={d.frames[0]} fit="cover" /> : gr ? <GroupPicture group={gr} /> : <StandIn title={d.name} />}
                </button>
                <div className="nb">
                  <div className="wn"><button className="lnk" onClick={() => p.goDir(id)} title={d.name}>{d.name}</button>{!openD.has(id) && <Icon name="check" className="ok" />}</div>
                  <NewNoteField about={{ direction: id }} store={store} placeholder="Add a note" label={`Your words on ${d.name}`}
                    newId={() => { keep(id); return nextNoteId(store.get().doc); }} />
                </div>
              </div>
            );
          })}
        </section>
      )}
      {qs.length > 0 && (
        <section className="grp" data-testid="left-qs">
          <div className="gh"><span className="gname">Questions</span><span className="muted">{openQ.size}</span></div>
          {qs.map((id) => <Question key={id} {...p} q={g.questions.find((q) => q.id === id)} here={null} stayOpen onTouch={() => keep(`q:${id}`)} />)}
        </section>
      )}
    </>
  );
}

function NoteList(p) {
  return <ol className="notes" data-testid="notes">{p.notes.map((n) => <NoteItem key={n.id} {...p} n={n} />)}</ol>;
}

// One note (E2): its number matching its mark, what it's on, a crop of its region, the owner's own
// words, editable and removable; and whether it came after Submit or hasn't saved.
function NoteItem({ g, n, doc, ro, store, state, view, remove, go, across }) {
  const [all, setAll] = useState(view.expanded === n.id);
  useEffect(() => { if (view.expanded === n.id) setAll(true); }, [view.expanded]);
  const on = onLabel(g, n, { across });
  // The note just written comes into view, and stays there while the lab's answer grows under it.
  const li = useRef(null), here = view.flash === n.id;
  useEffect(() => {
    const el = li.current, box = el?.closest('.pscroll');
    if (!here || !box) return undefined;
    const show = () => { const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.top < b.top) box.scrollTop += r.top - b.top - 8; else if (r.bottom > b.bottom) box.scrollTop += Math.min(r.bottom - b.bottom, r.top - b.top) + 8; };
    show();
    const grows = new ResizeObserver(show), stop = () => grows.disconnect(); // until the owner scrolls or presses something
    grows.observe(el);
    box.addEventListener('wheel', stop, { passive: true }); box.addEventListener('pointerdown', stop);
    return () => { stop(); box.removeEventListener('wheel', stop); box.removeEventListener('pointerdown', stop); };
  }, [here]);
  const kind = kindLabel(n);
  const fulfilled = n.kind === 'variations' && (g.fulfilledNotes ?? []).includes(n.id);
  const long = (n.text ?? '').length > LONG;
  const failed = !!state.saveError && state.unsaved?.includes(n.id);
  const keepsWithout = !!n.about?.agent_note?.response || isBox(n.about?.region) && n.kind && n.kind !== 'note';
  return (
    <li ref={li} className="note" data-note={n.id} data-level={level(n)} data-flash={view.flash === n.id ? '' : undefined} data-testid="note">
      {n.number != null && <span className="num" aria-hidden="true">{n.number}</span>}
      <Crop g={g} n={n} onGo={() => go(n)} />
      <div className="nb">
        {(on || kind || fulfilled) && (
          <div className="on">
            {kind && <span className="nkind" data-kind={n.kind}><Icon name={`k-${n.kind}`} />{kind}</span>}
            {fulfilled && (
              <button type="button" className="var-ready-badge" data-testid="var-ready-badge" onClick={() => go(n)} title="See the variations">
                <Icon name="check" />Variations ready
              </button>
            )}
            {on && (noteCard(g, n) ? <button className="lnk" onClick={() => go(n)} title={on}>{on}</button> : <span title={on}>{on}</span>)}
          </div>
        )}
        {ro ? (hasWords(n) ? <p className="ro-text" data-clamp={long && !all ? '' : undefined}>{n.text}</p> : null) : (
          <NoteText id={n.id} text={n.text} store={store} label={`Note ${n.number ?? ''}`.trim()} className={long && !all ? 'clamp' : undefined}
            placeholder={keepsWithout ? 'Words, if you like' : 'Your words'} onEmpty={keepsWithout ? null : () => store.removeNote(n.id)} />
        )}
        {long && <button className="lnk more" data-testid="show-all" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${n.text.trim().split(/\s+/).length.toLocaleString('en-GB')} words`}</button>}
        <NoteLoop n={n} />
        <Late doc={doc} n={n} />
        {failed && <p className="fail" role="alert" data-testid="note-failed">Not saved yet. <button className="lnk" onClick={() => store.retry()}>Try again</button></p>}
      </div>
      {!ro && <IconButton icon="trash" className="ib rm" label={`Delete note${n.number ? ` ${n.number}` : ''}`} onClick={() => remove(n)} data-testid="note-remove" />}
    </li>
  );
}

// The crop: the saved picture of the mark's region; until it's saved, the frame with the mark on it.
// A click shows the note on its screen.
function Crop({ g, n, onGo }) {
  const a = n.about ?? {};
  let inner = null;
  if (n.crop) inner = <img className="crop" src={n.crop.startsWith('blob:') ? n.crop : `${fileUrl(n.crop)}?v=${encodeURIComponent(n.updated_at ?? '')}`} alt="" loading="lazy" data-testid="crop" />;
  else if (a.frame) {
    const f = frameById(g, a.frame)?.f;
    if (f) {
      const r = a.region;
      inner = (
        <span className="cropf">
          <FrameImage frame={f} fit="fill" width={320} />
          {r && (isBox(r) ? <span className="cm" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />
            : <span className="cdot" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%` }} />)}
        </span>
      );
    }
  } else if (a.direction && a.scenario) {
    const gr = groupOf(g, a.direction, a.scenario);
    if (gr) inner = <span className="cropf"><GroupPicture group={gr} width={320} /></span>;
  }
  if (!inner) return null;
  const card = noteCard(g, n);
  if (!card) return <span className="crop-b">{inner}</span>;
  return <button className="crop-b" onClick={onGo} aria-label={`Show note ${n.number ?? ''} on its screen`.replace('  ', ' ')} title="Show it on its screen" data-testid="crop-go">{inner}</button>;
}

function Late({ doc, n }) {
  const l = late(doc, n);
  if (!l || !n.after_submit) return null;
  return (
    <p className="late" data-testid="late">
      {l === 'added' ? 'Added' : 'Changed'} after you submitted{n.text_at_submit != null ? <> · sent as “{n.text_at_submit}”</> : null}
    </p>
  );
}

// A question from the judges (E3, spec 4.5), answered in words or left for the lab. Answered, it
// folds to one line; a click opens it again. Older gates also have one-click answers (`choice`),
// still shown; written words replace them (reference m8).
function Question({ g, q, doc, store, ro, here, goDir, stayOpen, onTouch }) {
  const a = answerOf(doc, q.id);
  const done = answered(a);
  const [open, setOpen] = useState(!done || stayOpen);
  const focused = useRef(false);
  // An answer that arrives while the owner isn't typing in it (another window, a saved file) folds.
  useEffect(() => { if (done && !focused.current && !stayOpen) setOpen(false); }, [done]);
  const id = answerId(q.id);
  const base = { about: { question: q.id }, question: q.question };
  const dirs = q.directions ?? [];
  const showAbout = here == null || dirs.length > 1;
  const about = showAbout && (dirs.length
    ? <div className="qa">About {dirs.map((dId, i) => (
        <span key={dId}>{i > 0 && ' and '}{dId === here ? dirById(g, dId)?.name : <button className="lnk" onClick={() => goDir(dId, q.id)}>{dirById(g, dId)?.name ?? dId}</button>}</span>
      ))}</div>
    : <div className="qa">About the whole product</div>);
  const word = a?.choice === 'decide' ? 'You decide' : a?.choice === 'both' ? 'Explore both' : (a?.text ?? '').replace(/\s+/g, ' ');
  if (done && !open) {
    return (
      <div className="q" id={`q-${q.id}`} data-q={q.id} data-folded="" data-testid="question">
        <button className="qline" aria-expanded="false" title={q.question} onClick={() => setOpen(true)}>
          <Icon name="check" className="ok" /><span className="qq">{q.question}</span><span className="qan">{word}</span>
        </button>
        {a && <Late doc={doc} n={a} />}
      </div>
    );
  }
  return (
    <div className="q" id={`q-${q.id}`} data-q={q.id} data-testid="question">
      <div className="qt"><span className="qm" aria-hidden="true">?</span><span>{q.question}</span></div>
      {about}
      {ro ? (hasWords(a) ? <p className="ro-text">{a.text}</p> : a?.choice ? <p><b>{word}</b></p> : <p className="muted">No answer</p>) : (
        <>
          <NoteText id={id} text={a?.text} store={store} label={`Your answer: ${q.question}`} placeholder="Your answer"
            patch={{ ...base, choice: null }} onFocus={() => { focused.current = true; onTouch?.(); }}
            onBlur={(v) => { focused.current = false; if ((v.trim() || a?.choice) && !stayOpen) setOpen(false); }}
            onEmpty={() => { if (a && !a.choice) store.removeNote(id); }} />
          {done && !stayOpen && <button className="lnk fold" onClick={() => setOpen(false)}>Fold</button>}
        </>
      )}
      {a && <Late doc={doc} n={a} />}
    </div>
  );
}

function useScrollTo(id, set) {
  const done = useRef(null);
  useEffect(() => {
    if (!id || done.current === id) return;
    done.current = id;
    const el = document.getElementById(id);
    const box = el?.closest('.pscroll');
    if (box) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top; // not scrollIntoView, which would move a drawer too
    if (el && !isPhone()) el.querySelector('textarea')?.focus({ preventScroll: true }); // on a phone the keyboard would cover it
    set((v) => ({ ...v, scrollTo: null }));
  }, [id]);
}

export { isAnswer };
