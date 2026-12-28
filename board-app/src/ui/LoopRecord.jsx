import { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { dirById } from '../model/gate.js';
import { canCompare, comesBack, isNow, waiting, waitingWords, entriesOf, labEntries, newest, pending, repeatWords, roundName, roundOf, roundsTold, roundTitle, setOf, sourceWords, statusOf } from '../model/live.js';
import { IconButton } from './IconButton.jsx';
import { Icon } from './icons.jsx';
import { Resume, useLoop } from './Loop.jsx';

// What became of each note, the rounds and the owner's rules: the three tabs of the notes panel on a
// live gate, and the same lines on an open note.

const Act = ({ children, ...rest }) => <button className="lp-b" {...rest}>{children}</button>;

// Under the owner's words: what the lab took them to mean, how far it is, and what it did.
export function NoteLoop({ n }) {
  const l = useLoop();
  if (!l?.loop) return null;
  const mine = entriesOf(l.loop, n.id);
  const wait = l.ro ? null : pending(l.loop, n);
  if (!mine.length) return wait ? <p className="lp-wait" data-testid="note-wait" data-tone={/^Reading/.test(wait) ? 'busy' : 'wait'}><i aria-hidden="true" />{wait}</p> : null;
  return (
    <div className="loop" data-testid="note-loop">
      {mine.map((e) => <Entry key={e.id} e={e} said={mine.length > 1} />)}
      {wait && <p className="lp-wait" data-testid="note-wait" data-tone="busy"><i aria-hidden="true" />{wait}</p>}
    </div>
  );
}

export function Entry({ e, said = false, label = null }) {
  const l = useLoop();
  const { loop, ro, sending } = l;
  const [wrong, setWrong] = useState(false);
  const r = roundOf(loop, e.round), s = setOf(loop, e.option);
  const st = r?.undone && e.status === 'done' ? statusOf({ ...e, status: 'undone' }) : statusOf(e);
  const done = e.status === 'done' && r && !r.undone;
  const again = repeatWords(e), out = done ? waiting(loop, r) : null;
  const lines = e.status === 'done' ? e.changed ?? [] : e.status === 'answered' && e.answer ? [e.answer] : /^(blocked|undone)$/.test(e.status) && e.why_blocked ? [e.why_blocked] : [];
  return (
    <div className="lp" data-entry={e.id} data-status={e.status} data-tone={st.tone} data-testid="entry">
      {label && <p className="lp-from">{label}</p>}
      {said && e.said && <p className="lp-said">“{e.said}”</p>}
      {e.heard && <p className="lp-heard">{label == null && <span>Heard: </span>}{e.heard}</p>}
      <p className="lp-st" data-testid="entry-status">{st.tone === 'done' ? <Icon name="check" /> : <i aria-hidden="true" />}<b>{st.words}</b>{done && !again && e.places > 1 && <span> in {e.places} places</span>}{r && e.status === 'done' && <span className="lp-r">{roundName(r)}</span>}</p>
      {out?.undoes && <p className="lp-wait" data-testid="entry-out" data-tone={out.status === 'building' ? 'busy' : 'wait'}><i aria-hidden="true" />{waitingWords(out)}</p>}
      {again && <p className="lp-again" data-testid="entry-repeat">{again}</p>}
      {lines.map((x) => <p key={x} className="lp-c">{x}</p>)}
      {e.assumed && <p className="lp-as" data-testid="entry-assumed"><span>Assumed:</span> {e.assumed}</p>}
      {!wrong && (done || (!ro && !/undone|answered/.test(e.status)) || (!ro && e.heard)) && (
        <div className="lp-acts">
          {!ro && e.status === 'choose' && s?.status === 'ready' && <Act data-testid="entry-choose" data-main="" onClick={() => l.compare(s)}>Compare them</Act>}
          {done && canCompare(loop, r) && <Act data-testid="entry-compare" onClick={() => l.see(r.id, e)}>Before / after</Act>}
          {!ro && done && !out && <Act data-testid="entry-undo" disabled={!!sending} onClick={() => l.undo(r.id)}>Undo</Act>}
          {!ro && e.heard && (e.notes ?? []).length > 0 && !e.misheard && e.status !== 'undone' && <Act data-testid="entry-wrong" onClick={() => setWrong(true)}>Not what I meant</Act>}
        </div>
      )}
      {wrong && <Wrong onSend={(words) => { setWrong(false); l.notThat(e, words); }} onLeave={() => setWrong(false)} />}
    </div>
  );
}

function Wrong({ onSend, onLeave }) {
  const [v, setV] = useState('');
  return (
    <div className="nf lp-wrong">
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="What you meant, if you like" aria-label="What you meant (optional)" data-testid="wrong-words"
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); onSend(v.trim()); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onLeave(); } }} />
      <IconButton icon="send" className="ib nf-save" label="Send it back" data-testid="wrong-send" onClick={() => onSend(v.trim())} />
    </div>
  );
}

// What has no note here: what the owner said at the step before, and what the lab raised by itself.
export function LabRaised({ target = null }) {
  const l = useLoop();
  const all = labEntries(l?.loop, target).slice().reverse();
  const said = all.filter((e) => e.source === 'owner'), raised = all.filter((e) => e.source !== 'owner');
  return (
    <>
      {said.length > 0 && <section className="grp" data-testid="said-before"><div className="gh"><span className="gname">You said earlier</span></div>{said.map((e) => <Entry key={e.id} e={e} said />)}</section>}
      {raised.length > 0 && <section className="grp" data-testid="lab-raised"><div className="gh"><span className="gname">From the lab</span></div>{raised.map((e) => <Entry key={e.id} e={e} label={sourceWords(e) === 'From the lab' ? '' : sourceWords(e)} />)}</section>}
    </>
  );
}

// The head of the panel on a live gate: its three lists, one at a time.
export function LoopTabs({ n }) {
  const { view, set, loop } = useLoop();
  const tabs = [['notes', 'Notes', n], ['rounds', 'Rounds', roundsTold(loop).filter((r) => r.n > 0).length], ['rules', 'Rules', (loop.rules ?? []).filter((r) => r.on).length]];
  return (
    <div className="ltabs" role="tablist" aria-label="What is listed">
      {tabs.map(([k, name, count]) => (
        <button key={k} role="tab" aria-selected={view.ltab === k} data-testid={`tab-${k}`} onClick={() => set((v) => ({ ...v, ltab: k, flash: null }))}>{name}<span data-count={k}>{count}</span></button>
      ))}
    </div>
  );
}

export function NotRead() {
  const l = useLoop();
  if (!l?.loop || l.ro || l.loop.listening || (l.loop.status?.doing ?? 'idle') !== 'idle' || (l.doc.submitted && l.mode !== 'rounds')) return null;
  return <div className="unread" data-testid="not-read"><b>Your notes are saved</b><Resume /></div>;
}

const clock = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleString(undefined, { ...(d.toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: '2-digit', minute: '2-digit' }); };

// Every round, newest first.
export function Rounds() {
  const l = useLoop();
  const { loop, ro, sending, view } = l;
  const list = roundsTold(loop), now = newest(loop);
  if (list.length < 2) return <p className="muted pad0" data-testid="no-rounds">Nothing has changed yet. Each change is listed here, and you can go back to any of them.</p>;
  return (
    <ol className="rounds" data-testid="rounds">
      {list.map((r) => {
        const names = l.g.dirs.length > 1 && r.n > 0 ? (r.targets ?? []).map((t) => dirById(l.g, t)?.name).filter(Boolean) : [];
        const wait = waiting(loop, r), back = comesBack(loop, r);
        return (
          <li key={r.id} className="rd" data-round={r.id} data-testid="round" data-undone={r.undone ? '' : undefined} data-on={view.flip?.round === r.id ? '' : undefined}>
            <p className="rd-h"><b>{roundTitle(r)}</b><span>{r.undone ? 'Undone' : r.id === now?.id ? 'Now' : ''}</span></p>
            <p className="rd-w">{[r.n > 0 && roundName(r), names.length === 1 && names[0], names.length > 1 && `${names.length} concepts`, r.by && r.by !== 'lab' && sourceWords({ source: `tool:${r.by}` }), clock(r.at)].filter(Boolean).join(' · ')}</p>
            {r.kind !== 'restore' && (r.changed ?? []).filter((x) => x !== roundTitle(r)).map((x) => <p key={x} className="lp-c">{x}</p>)}
            {(r.turned_down ?? []).length > 0 && <p className="lp-as"><span>Turned down:</span> {r.turned_down.join(', ')}</p>}
            {wait ? <p className="lp-wait" data-testid="round-wait" data-tone={wait.status === 'building' ? 'busy' : 'wait'}><i aria-hidden="true" />{waitingWords(wait)}</p> : (
              <div className="lp-acts">
                {canCompare(loop, r) && <Act data-testid="round-compare" onClick={() => l.see(r.id)}>Before / after</Act>}
                {!ro && r.id === now?.id && r.n > 0 && <Act data-testid="round-undo" disabled={!!sending} onClick={() => l.undo(r.id)}>Undo</Act>}
                {!ro && r.id !== now?.id && !isNow(loop, r) && <Act data-testid="round-restore" disabled={!!sending} onClick={() => l.restore(r.id, back)}>{back ? 'Bring it back' : 'Go back to this'}</Act>}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// What the owner said once and holds everywhere from then on.
export function Rules() {
  const l = useLoop();
  const { loop, ro, off, ruleOff } = l;
  const all = (loop.rules ?? []).map((r) => ({ ...r, on: r.on && !off.includes(r.id) })).sort((a, b) => b.on - a.on);
  if (!all.length) return <p className="muted pad0" data-testid="no-rules">No rules yet. Say something holds everywhere and it is listed here.</p>;
  return (
    <ul className="rounds rules" data-testid="rules">
      {all.map((r) => (
        <li key={r.id} className="rd" data-rule={r.id} data-testid="rule" data-undone={r.on ? undefined : ''}>
          <p className="rd-h"><b>{r.text}</b><span>{r.on ? '' : 'Off'}</span></p>
          {r.said && r.said !== r.text && <p className="lp-said">“{r.said}”</p>}
          <p className="rd-w" data-testid="rule-applied">{applied(l, r)}</p>
          {!ro && r.on && <div className="lp-acts"><Act data-testid="rule-off" onClick={() => ruleOff(r)}>Turn off</Act></div>}
        </li>
      ))}
    </ul>
  );
}
function applied({ g, loop }, r) {
  if (!r.on) { // turning it off puts back what it changed, which takes a round
    const e = loop.entries.find((x) => x.id === (loop.actions ?? []).filter((a) => a.type === 'rule_off' && a.rule === r.id).at(-1)?.queued);
    if (e && /^(queued|building|done)$/.test(e.status)) return { queued: 'What it changed is put back next', building: 'Putting back what it changed', done: 'What it changed is put back' }[e.status];
  }
  const since = loop.rounds.some((x) => !x.undone && /^(change|look|options)$/.test(x.kind) && x.at > r.at);
  const at = (r.applied ?? []).filter((a) => a.gate !== g.id || !roundOf(loop, a.round)?.undone).map((a) => {
    const rd = a.gate === g.id ? roundOf(loop, a.round) : null;
    const where = rd ? `${roundName(rd)}, ${roundTitle(rd)}` : a.gate === g.id ? null : 'an earlier step';
    return [a.places ? `${a.places} ${a.places === 1 ? 'place' : 'places'}` : null, where].filter(Boolean).join(' in ');
  }).filter(Boolean);
  return at.length ? `Applied: ${[...new Set(at)].join('; ')}` : r.on ? (since ? 'Holds everywhere' : 'Holds from the next round on') : '';
}
