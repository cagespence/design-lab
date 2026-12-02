import { Button } from '@ui-sdk/react/button';
import { level } from '../data/feedback.js';
import { when } from '../data/words.js';
import { NoteText } from './NoteText.jsx';
import { PickCheck } from './PickCheck.jsx';

// Step 1 of the build: the gate's feedback as the file holds it, editable, so saving, other windows
// and Submit can be tried before the grid and the notes panel exist (steps 2 and 4 replace this).
export function DataView({ gate, state, store }) {
  const { doc } = state;
  const ro = state.readOnly;
  const gateNote = doc.notes.find((n) => n.id === 'gate');
  const others = doc.notes.filter((n) => n.id !== 'gate');
  const items = new Map((gate.items ?? []).map((i) => [i.id, i]));
  return (
    <main className="scaffold">
      <section className="block">
        <h2>Whole gate</h2>
        <NoteText id="gate" text={gateNote?.text} store={store} readOnly={ro || !state.loaded} label="Note on the whole gate"
          placeholder={ro ? '' : 'Anything about this round as a whole'} />
        {gateNote && <Late note={gateNote} />}
      </section>

      <section className="block">
        <h2>Notes <span className="muted">({others.length})</span></h2>
        {others.length === 0 && <p className="muted">No notes yet.</p>}
        <ol className="notes" data-testid="notes">
          {others.map((n) => (
            <li key={n.id} data-note={n.id} data-level={level(n)}>
              <div className="note-head">
                {n.number != null && <span className="num">{n.number}</span>}
                <span className="on">{describe(n, items)}</span>
                {n.kind && <span className="tag">{n.kind}</span>}
                {n.choice && <span className="tag">{n.choice === 'decide' ? 'You decide' : 'Explore both'}</span>}
                {!ro && <Button className="quiet" aria-label={`Remove note ${n.number ?? n.id}`} onClick={() => store.removeNote(n.id)}>Remove</Button>}
              </div>
              {n.crop && <img className="crop" src={`/files/${n.crop}`} alt="" loading="lazy" onError={(e) => { e.currentTarget.hidden = true; }} />}
              <NoteText id={n.id} text={n.text} store={store} readOnly={ro} label={`Note ${n.number ?? n.id}`} />
              <Late note={n} />
            </li>
          ))}
        </ol>
      </section>

      {doc.picks.length > 0 && (
        <section className="block">
          <h2>Picks</h2>
          <ul className="picks">
            {doc.picks.map((p) => <li key={p.pair}>{p.pair}: {p.pick.toUpperCase()}{p.after_submit ? ' · after submit' : ''}</li>)}
          </ul>
        </section>
      )}

      <PickCheck gate={gate} state={state} store={store} />
    </main>
  );
}

function Late({ note }) {
  if (!note.after_submit) return null;
  return (
    <p className="late" data-testid="late">
      Added after you submitted{note.text_at_submit != null ? <> · sent as “{note.text_at_submit}”</> : null}
    </p>
  );
}

function describe(n, items) {
  const a = n.about ?? {};
  const dir = items.get(a.direction)?.name ?? a.direction;
  const bits = [];
  if (a.question) bits.push(`Answer: ${n.question ?? a.question}`);
  if (a.pair) bits.push(`Pair ${a.pair}${a.side ? `, ${a.side.toUpperCase()}` : ''}${a.reason ? ' (reason)' : ''}`);
  if (dir) bits.push(dir);
  if (a.scenario) bits.push(a.scenario);
  if (a.step) bits.push(`step ${a.step}`);
  if (a.part) bits.push(`part ${a.part}`);
  if (a.element) bits.push(a.element.label);
  else if (a.state) bits.push(`live from ${a.state}`);
  return bits.join(' · ') || 'Whole gate';
}
export { when };
