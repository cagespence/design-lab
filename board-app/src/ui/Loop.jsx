import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import * as api from '../data/api.js';
import { flipHolds, flipStep, modeOf, newest, pickOf, presence, putAway, readySets, roundName, roundOf, roundsNow, roundTitle, canCompare, pressFlip, showRound, showSet } from '../model/live.js';
import { effMode } from '../model/view.js';
import { dirById } from '../model/gate.js';
import { when } from '../data/words.js';
import { useWriting } from './NoteText.jsx';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from './Pop.jsx';
import { Icon } from './icons.jsx';

// The live loop (docs/LIVE.md): what the lab is doing, what the owner can press, and saying so when a
// round lands. The record itself is in LoopRecord.jsx, comparing versions in Flip.jsx.
export const LoopContext = createContext(null);
export const useLoop = () => useContext(LoopContext);

const seenKey = (g) => `gate-board:seen:${g.id}`;
const seenGet = (g) => { try { const s = localStorage.getItem(seenKey(g)); return s == null ? null : Number(s); } catch { return null; } };
const seenSet = (g, n) => { try { localStorage.setItem(seenKey(g), String(n)); } catch { /* private mode */ } };
const TOLD = ['change', 'look', 'ideas', 'outside', 'options']; // what the owner did themselves needs no news
const builtBack = (r) => !!r.brought_back && !Object.keys(r.same ?? {}).length; // asked for a while ago, and only now there
const holdsPress = (t) => !!(t?.undo || t?.unpick || t?.restoreNotes || t?.action || t?.actions);

export function useLiveLoop({ g, view, set, state, store, act, readOnly }) {
  const loop = state.loop ?? null;
  const [sending, setSending] = useState(null); // the button pressed, until the lab has it
  const [off, setOff] = useState([]);           // rules turned off here, not sent yet: Undo is still a click away
  const say = (toast) => set((v) => ({ ...v, toast }));
  const writing = useWriting() || !!view.comp;
  const mine = useRef(0); // when the owner last changed the design by a button: that round is no news

  const send = async (action, after) => {
    if (readOnly || sending) return null;
    setSending(`${action.type}:${action.entry ?? action.round ?? action.option ?? ''}`);
    try {
      if (view.comp) act.settle();
      await store.flush();
      if (/^(undo|restore|choose)$/.test(action.type)) mine.current = Date.now();
      const done = await api.liveAction(g.id, action);
      await store.askLoop();
      if (done?.status === 'failed') throw new Error(done.error || "That didn't work. Nothing changed.");
      after?.(done);
      return done;
    } catch (e) { say({ text: e.message }); return null; } finally { setSending(null); }
  };
  const now = () => store.get().loop;
  const undo = (id) => {
    const r = roundOf(loop, id);
    return send({ type: 'undo', round: id }, (a) => say(a.queued ? { text: `${roundName(r)} comes out next.` }
      : { text: `${roundName(r)} undone.`, action: { label: 'Bring it back', run: () => latest.current.restore(id, true) } }));
  };
  const restore = (id, back = false) => {
    const r = roundOf(loop, id);
    return send({ type: 'restore', round: id }, (a) => say(a.queued ? { text: back ? `${roundName(r)} comes back next.` : `Going back to ${lower(roundName(r))} next.` }
      : { text: back ? `${roundName(r)} is back.` : `Back to ${lower(roundName(r))}.`, ...(back ? {} : { action: { label: 'Undo', run: () => latest.current.undo(a.made) } }) }));
  };
  const choose = (s, key, words) => {
    const name = s.options.find((o) => o.key === key)?.name;
    return send({ type: 'choose', option: s.id, choice: key, ...(words ? { words } : {}) }, (a) => {
      set((v) => ({ ...v, flip: null }));
      if (a.queued) say({ text: key === 'now' ? 'Kept, with your change next.' : `“${name}” is next${words ? ', with your change' : ''}.` });
      else if (key === 'now') say({ text: 'Kept as it is.' });
      else say({ text: `Using “${name}”.`, action: { label: 'Undo', run: () => latest.current.undo(a.made) } });
    });
  };
  const notThat = (e, words) => send({ type: 'not_that', entry: e.id, ...(words ? { words } : {}) }, (a) => say({ text: `${a.made && e.round ? `${roundName(roundOf(loop, e.round))} undone. ` : ''}Your note will be read again.` }));

  // A rule goes off here at once and in the lab once its Undo has gone (Toast.jsx, 9 s): its changes are only put back then.
  const waits = useRef(new Map());
  const ruleOff = (r) => {
    const go = (leaving) => { clearTimeout(waits.current.get(r.id)?.t); waits.current.delete(r.id); return api.liveAction(g.id, { type: 'rule_off', rule: r.id }, { leaving }).then(() => store.askLoop(), (e) => say({ text: e.message })).finally(() => setOff((o) => o.filter((x) => x !== r.id))); };
    waits.current.set(r.id, { go, t: setTimeout(go, 9500) });
    setOff((o) => [...o, r.id]);
    say({ text: 'Rule turned off.', action: { label: 'Undo', run: () => { clearTimeout(waits.current.get(r.id)?.t); waits.current.delete(r.id); setOff((o) => o.filter((x) => x !== r.id)); } } });
  };
  useEffect(() => {
    const leave = () => { for (const w of [...waits.current.values()]) w.go(true); };
    addEventListener('pagehide', leave);
    return () => { removeEventListener('pagehide', leave); leave(); };
  }, []);

  const see = (id, entry) => set((v) => ({ ...showRound(g, v, now(), roundOf(now(), id), entry), toast: null }));
  const compare = (s) => { if (view.comp) act.settle(); set((v) => showSet(g, v, now(), s)); };
  const rounds = () => set((v) => ({ ...v, toast: null, ltab: 'rounds', ...(v.card ? { panelCard: true, ptab: 'mine' } : { panelHome: true }) }));
  const flip = (d) => { if (view.comp) act.settle(); set((v) => (v.flip ? pressFlip(g, v, now(), flipStep(now(), v.flip, d)) : v)); };
  const flipTo = (to) => { if (view.comp) act.settle(); set((v) => pressFlip(g, v, now(), { ...v.flip, ...to })); };
  const unflip = () => set((v) => putAway(v, now()));

  // An option set shows itself once its design is in view and the owner isn't in the middle of a note.
  useEffect(() => {
    const f = view.flip, c = view.card;
    if (f && !(loop && flipHolds(loop, f, c))) { set((v) => (v.flip === f ? { ...v, flip: null } : v)); return; }
    if (f || !loop || readOnly || writing || c?.t !== 'item' || effMode(g, view) !== 'proto') return;
    const s = readySets(loop).find((x) => x.target === c.dir && !view.later[x.id]);
    if (s) set((v) => ({ ...v, flip: { kind: 'option', set: s.id, key: 'now' } }));
  }, [loop, view.flip, view.card, writing, view.later, view.mode]);

  // A round landed: said once, when the owner is there to see it and isn't writing.
  const [there, setThere] = useState(!document.hidden);
  useEffect(() => { const f = () => setThere(!document.hidden); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);
  const last = loop ? newest(loop)?.n ?? 0 : 0;
  const unseen = !!loop && seenGet(g) != null && last > seenGet(g);
  useEffect(() => {
    if (!loop || readOnly || !there) return;
    const was = seenGet(g);
    if (was == null || last < was) { seenSet(g, last); return; }
    if (last === was || writing || holdsPress(view.toast)) return;
    seenSet(g, last);
    const fresh = roundsNow(loop).filter((r) => r.n > was && !r.undone && (TOLD.includes(r.kind) || builtBack(r)) && !(r.kind === 'options' && Date.now() - mine.current < 8000));
    if (!fresh.length) return;
    const r = fresh.at(-1);
    if (r.kind === 'ideas') say({ news: true, text: 'Four more ideas are here.', action: { label: 'See them', run: () => set((v) => ({ ...v, card: null, cf: null, panelHome: false, scrollTo: 'set-2' })) } });
    else if (fresh.length > 1) say({ news: true, text: `${fresh.length} new rounds.`, action: { label: 'See them', run: rounds } });
    else say({ news: true, text: `${roundName(r)}: ${roundTitle(r)}`, actions: [{ label: 'See what changed', run: () => (canCompare(now(), r) ? see(r.id) : rounds()) }, { label: 'Undo', run: () => latest.current.undo(r.id) }] });
  }, [loop, last, there, writing, view.toast]);

  const latest = useRef(null);
  latest.current = { undo, restore };
  const mode = modeOf(g, loop);
  return { g, loop, mode, writing, ro: readOnly, store, sending, off, unseen: unseen || !!view.toast?.news, send, undo, restore, choose, notThat, ruleOff, see, compare, rounds, flip, flipTo, unflip, set, view, doc: state.doc };
}
const lower = (s) => s.replace(/^The /, 'the ').replace(/^Round/, 'round');

// Beside where you are: a dot and a few words. With nothing listening, what to do about it.
export function Presence() {
  const l = useLoop();
  const [, tick] = useState(0);
  const p = l?.loop && !l.ro && !(l.doc.submitted && l.mode !== 'rounds') ? presence(l.loop, l.doc, l.unseen) : null;
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);
  if (!p) return null;
  const off = p.tone === 'off';
  return (
    <Popover>
      <PopoverTrigger className="pres" data-tone={p.tone} data-testid="presence" aria-label={off ? 'Your notes are saved, but not being read yet' : p.words} title={p.words}>
        <span className="pres-d" aria-hidden="true" /><span className="pres-w" role="status">{p.words}{off && <span className="pres-more">. Run <code>/design-lab:run</code> to go on</span>}</span>
      </PopoverTrigger>
      <PopoverContent className="pop pres-pop" align="start" sideOffset={12}>
        <PopoverTitle>{off ? 'Your notes are saved' : p.words}</PopoverTitle>
        {off ? <Resume /> : <p className="muted">{TELL[p.tone]}</p>}
      </PopoverContent>
    </Popover>
  );
}
const TELL = { on: 'Write or say what you think. It is read as you go.', busy: 'You can carry on.', ready: 'Something new is waiting for you.' };
export const Resume = () => <p className="resume">Run <code>/design-lab:run</code> in Claude Code, or say “continue”, and they will be read.</p>;

// Waiting for a choice, wherever the owner is.
export function ToCompare() {
  const l = useLoop();
  if (!l?.loop || l.ro) return null;
  const all = readySets(l.loop).filter((s) => dirById(l.g, s.target));
  const wait = all.filter((s) => s.id !== l.view.flip?.set);
  if (!wait.length) return null;
  return (
    <span className="isl"><Button className="cmpb" data-testid="to-compare" title={wait[0].question} aria-label={`${wait.length} to compare: ${wait[0].question}`} onClick={() => l.compare(wait[0])}>
      <Icon name="across16" /><span><b>{wait.length}</b> to compare</span>
    </Button></span>
  );
}

// What the owner presses when they're done with this step, saying first what happens next.
function Ask({ label, short = label, title, next, yes = label, onYes, testid, busy, extra }) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState(false);
  const did = (f) => () => { setOpen(false); setOther(false); f(); };
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setOther(false); }}>
      <PopoverTrigger render={<Button data-variant="solid" data-testid={testid} aria-label={label} disabled={busy} />}><span className="ask-l">{label}</span><span className="ask-s" aria-hidden="true">{short}</span></PopoverTrigger>
      <PopoverContent className="pop ask-pop" align="end" sideOffset={12} data-testid={`${testid}-ask`}>
        <PopoverTitle>{other ? extra.title : title}</PopoverTitle>
        <p className="muted">{other ? extra.next : next}</p>
        <div className="ask-row">
          {extra && !other && <button className="lnk" data-testid={`${testid}-other`} onClick={() => setOther(true)}>{extra.label}</button>}
          <span className="spacer" />
          <Button data-variant="solid" data-testid={`${testid}-yes`} onClick={did(other ? extra.onYes : onYes)}>{other ? extra.yes : yes}</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
const Said = ({ children, testid = 'said-done' }) => <span className="submitted" data-testid={testid}><Icon name="check" /><span>{children}</span></span>;

export function StepButton({ state, store, act }) {
  const { g, loop, mode, send, sending, doc } = useLoop();
  const submit = () => { act.settle(); store.submit(); };
  const waits = !!state.loadError || !state.loaded || (doc.submitted && !state.serverSubmitted);
  if (mode === 'ideas') {
    const d = dirById(g, pickOf(doc));
    if (state.serverSubmitted) return <Said testid="submitted">{d ? `Going with ${d.name}` : `Sent ${when(doc.submitted_at)}`}</Said>;
    if (!d) return <Button data-variant="solid" data-testid="submit" disabled>Pick one to go on</Button>;
    return <Ask testid="submit" label={`Go with ${d.name}`} short="Go on" title={`Go with ${d.name}?`} next="It becomes a working prototype next. What you marked to keep on the others comes along." onYes={submit} busy={waits} yes="Go" />;
  }
  if (mode === 'final') {
    if (state.serverSubmitted) return <Said testid="submitted">Signed off</Said>;
    return <Ask testid="submit" label="Sign off" title="Sign off the design?" next="It is written up for building next. Your notes and every round are kept." onYes={submit} busy={waits} />;
  }
  if (loop.finish_asked_at) return <Said>Finishing</Said>;
  const finish = { title: 'Finish?', next: 'Every screen is built out in full next. Then you look it over once more and sign off; you can still change things there.', yes: 'Finish', onYes: () => send({ type: 'finish' }) };
  if (loop.phase === 'look') return <Ask testid="finish" label="Finish" {...finish} busy={!!sending} />;
  if (loop.flow_approved_at) return <Said>Flow approved</Said>;
  return <Ask testid="approve" label="Approve the flow" short="Approve" title="Approve the flow?" next="The design system goes on next. You can keep giving notes, on the flow too." onYes={() => send({ type: 'approve_flow' })} busy={!!sending}
    extra={{ ...finish, label: 'Skip the look', title: 'Finish without the look?' }} />;
}

// More ideas: four at first, four more when asked for.
export function moreState(l) {
  if (l?.mode !== 'ideas' || !l.loop) return null;
  if (l.g.dirs.some((d) => d.set === 2) || l.loop.more_ideas?.done_at) return 'here';
  return l.loop.more_ideas ? 'coming' : 'ask';
}
export function MoreButton() {
  const l = useLoop();
  if (moreState(l) !== 'ask' || l.ro) return null;
  return <Button className="moreb" data-testid="more-ideas" disabled={!!l.sending} onClick={() => l.send({ type: 'more_ideas' })}>Show me four more</Button>;
}
