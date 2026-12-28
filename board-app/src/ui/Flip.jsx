import { useEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { frameKey } from '../model/agentNotes.js';
import { canCompare, flipVersion, isNow, waiting, newest, readySets, roundOf, roundTitle, setOf } from '../model/live.js';
import { fileUrl } from '../data/api.js';
import { IconButton } from './IconButton.jsx';
import { useLoop } from './Loop.jsx';
import { StandIn } from './Thumb.jsx';

// Two or three versions of a design in the same place, one press apart: what is being asked, or which
// round it was, and which one shows now. It has its own row under the design and never lies over it.
function Bar({ title, nth, sub, choices, now, onPick, children, onClose, close, kind }) {
  return (
    <div className="fb-w"><div className="flipbar" data-kind={kind} data-now={now} data-testid="flipbar">
      <div className="fb-q"><b>{title}</b>{nth && <small data-testid="flip-nth">{nth}</small>}{sub && <span data-testid="flip-sub">{sub}</span>}</div>
      <div className="seg" role="radiogroup" aria-label={title} title="[ and ] flip">
        {choices.map(([k, name]) => <button key={k} role="radio" aria-checked={k === now} data-key={k} data-testid="flip-to" title={name} onClick={() => onPick(k)}><span>{name}</span></button>)}
      </div>
      {children}
      <IconButton icon="close" label={close} onClick={onClose} data-testid="flip-close" />
    </div></div>
  );
}

export function FlipBar() {
  const { view, loop } = useLoop() ?? {};
  if (!view?.flip) return null;
  return view.flip.kind === 'option' ? <Options key={view.flip.set} /> : <Rounds />;
}

function Options() {
  const { loop, view, flipTo, unflip, choose, sending } = useLoop();
  const [but, setBut] = useState('');
  const s = setOf(loop, view.flip.set), key = view.flip.key;
  if (!s) return null;
  const o = s.options.find((x) => x.key === key);
  const all = readySets(loop), nth = all.length > 1 ? `${all.indexOf(s) + 1} of ${all.length}` : null;
  const use = () => choose(s, key, but.trim());
  return (
    <Bar kind="option" title={s.question} nth={nth} sub={o?.gives_up ? `Gives up: ${o.gives_up.charAt(0).toLowerCase()}${o.gives_up.slice(1)}` : o ? '' : 'As it is now'} now={key}
      choices={[['now', 'Now'], ...s.options.map((x) => [x.key, x.name])]} onPick={(k) => flipTo({ key: k })} onClose={unflip} close="Later">
      <input className="fb-but" value={but} onChange={(e) => setBut(e.target.value)} placeholder="This, but…" aria-label="This, but… (optional)" data-testid="flip-words"
        onKeyDown={(e) => { if (e.key === 'Enter' && but.trim() && !e.nativeEvent.isComposing) { e.preventDefault(); use(); } }} />
      <Button data-variant="solid" disabled={!!sending} onClick={use} data-testid="flip-use">{key === 'now' ? 'Keep this' : 'Use this'}</Button>
    </Bar>
  );
}

function Rounds() {
  const { loop, view, flipTo, unflip, undo, restore, sending, ro } = useLoop();
  const r = roundOf(loop, view.flip.round);
  if (!r) return null;
  const last = newest(loop)?.id === r.id;
  return (
    <Bar kind="round" title={roundTitle(r)} sub={(r.changed ?? []).find((x) => x !== roundTitle(r))} now={view.flip.side} choices={[['before', 'Before'], ['after', 'After']]} onPick={(side) => flipTo({ side })} onClose={unflip} close="Done">
      {!ro && !r.undone && !waiting(loop, r) && (last ? <Button className="quiet" disabled={!!sending} onClick={() => undo(r.id)} data-testid="flip-undo">Undo</Button>
        : !isNow(loop, r) && <Button className="quiet" disabled={!!sending} onClick={() => restore(r.id)} data-testid="flip-restore">Go back to this</Button>)}
    </Bar>
  );
}

// Where there is no prototype to run, the pictures of the same screen, all ready before the first flip.
export function PictureFlip({ d, frame }) {
  const { loop, view } = useLoop();
  const keys = [frameKey(d, frame), frame.rawId, frame.id];
  const by = view.flip.kind === 'round' ? 'side' : 'key', now = view.flip[by];
  const pic = (x) => { const im = flipVersion(loop, { ...view.flip, [by]: x }, d.id)?.images ?? {}; const k = keys.find((y) => im[y]) ?? (d.frames.length === 1 ? Object.keys(im)[0] : null); return k ? im[k] : null; };
  const all = by === 'side' ? ['before', 'after'] : setOf(loop, view.flip.set)?.options.map((o) => o.key) ?? [];
  return (
    <div className="stage flip-stage" data-testid="flip-stage" data-side={now}>
      {all.map((side) => {
        const src = pic(side);
        return <div key={side} className="flip-p" data-side={side} hidden={now !== side}>{src ? <img src={fileUrl(src)} alt={`${frame.caption ?? d.name}${by === 'side' ? `, ${side}` : ''}`} draggable={false} data-testid="flip-pic" /> : <StandIn title="No picture of this one" />}</div>;
      })}
    </div>
  );
}
export { canCompare };

// True once nothing has been said for a moment: the design never changes in the middle of a sentence.
export function useQuiet(voice) {
  const [quiet, setQuiet] = useState(true);
  const t = useRef(0);
  useEffect(() => {
    const m = voice?.meter;
    if (!m) return undefined;
    const look = () => {
      const { speaking, busy } = m.get();
      clearTimeout(t.current);
      if (speaking || busy) setQuiet(false); else t.current = setTimeout(() => setQuiet(true), 1500);
    };
    const un = m.subscribe(look);
    return () => { un(); clearTimeout(t.current); };
  }, [voice?.meter]);
  return quiet;
}
