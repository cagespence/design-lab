import { Button } from '@ui-sdk/react/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from './Pop.jsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { cap, countLabel, stageOf, stageWords, when } from '../data/words.js';
import { Icon } from './icons.jsx';
import { Presence } from './Loop.jsx';
import { Arrival } from './Scenario.jsx';

// Where you are (B1, D38): the lab and its stage, and the round's ask on request. Moved in on a frame,
// the canvas says which one here instead, as an open design does.
export function Header({ g, view, set, list, readOnly, setPlace }) {
  return (
    <header className="where">
      <div className="isl isl-t" hidden={!!view.cf}>
        <GateInfo g={g} view={view} set={set} list={list} />
        {g.ask && !readOnly && !view.gateInfo && !view.cf && <Arrival g={g} scn={null} s={{ lead: g.ask }} />}
      </div>
      <div className="place" ref={setPlace} />
      <Presence />
      {readOnly && <span className="isl tag" data-kind="readonly"><Icon name="eye" />Read only</span>}
    </header>
  );
}

// The catch-up and this round's ask open on request, never as running text over the work (spec 1.2, 1.6).
function GateInfo({ g, view, set, list }) {
  const what = g.kind === 'pairs'
    ? countLabel(g.pairs.length, 'pair', 'pairs')
    : g.kind === 'sketches'
      ? countLabel(g.dirs.length, g.words.singular, g.words.plural)
      : `${countLabel(g.dirs.length, g.words.singular, g.words.plural)}, ${countLabel(g.scenarios.length, 'scenario', 'scenarios')}`;
  return (
    <Popover open={view.gateInfo} onOpenChange={(o) => set((v) => ({ ...v, gateInfo: o }))}>
      <PopoverTrigger className="wh" aria-label={`${g.lab} ${g.words.noun}: what this round is for`} data-testid="gate-info"><h1 className="t-main top-title">{g.lab} {g.words.noun}</h1><Icon name="down" /></PopoverTrigger>
      <PopoverContent className="pop gate-pop" align="start" sideOffset={6}>
        <PopoverTitle>This round</PopoverTitle>
        {g.ask && <p className="ask">{g.ask}</p>}
        {g.intro && <Intro text={g.intro} />}
        {g.openAxes?.length > 0 && (
          <div className="open-axes" data-testid="open-axes">
            <h3>Still open</h3>
            <ul>
              {g.openAxes.map((ax, i) => {
                if (typeof ax === 'string') return <li key={i}>{ax}</li>;
                const label = ax.label ?? ax.name ?? ax.id ?? `Axis ${i + 1}`;
                return <li key={ax.id ?? i}><b>{label}:</b> {ax.question ?? ''}</li>;
              })}
            </ul>
          </div>
        )}
        <p className="muted">{g.live ? `${what}.` : `${what} at this gate.`}</p>
        {list?.gates.length > 1 && <Gates g={g} list={list} />}
      </PopoverContent>
    </Popover>
  );
}

// What changed since the last round: lines starting with "- " are a list. One that runs long waits
// behind a press, so what's asked and what's open stay in view.
function Intro({ text }) {
  const body = text.split(/\n\n+/).map((p, i) => {
    const lines = p.split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.every((l) => /^[-•*] /.test(l)) ? <ul key={i}>{lines.map((l) => <li key={l}>{l.slice(2)}</li>)}</ul> : <p key={i}>{p}</p>;
  });
  return text.split(/\s+/).length > 70 ? <details data-testid="intro"><summary>What changed</summary>{body}</details> : <div data-testid="intro">{body}</div>;
}

// Earlier gates open read-only, with the owner's notes as they were (A4).
function Gates({ g, list }) {
  return (
    <section data-testid="gates">
      <h3>{g.live ? 'Every step' : 'Every gate'}</h3>
      <div className="ways">
        {[...list.gates].reverse().map((x) => (
          <a key={x.id} href={x.id === list.live ? '/' : `/?gate=${x.id}`} aria-current={x.id === g.id ? 'page' : undefined}>
            <span className="way-c">{x.id === g.id && <Icon name="check" />}</span><span>{x.title && !/^Gate: review /.test(x.title) ? x.title : cap(stageWords(stageOf(x)).noun)}</span>
            <span className="muted">{x.live ? 'open now' : x.submitted_at ? when(x.submitted_at) : ''}</span>
          </a>
        ))}
      </div>
    </section>
  );
}

export function SaveStatus({ state }) {
  if (state.loadError) return <span className="status" data-tone="error" role="status">Not loaded</span>;
  if (state.save === 'error' || (!state.live && state.loaded && state.everLive)) {
    return <span className="status" data-tone="error" role="status" data-testid="save-status">Not saved</span>;
  }
  const text = { idle: '', pending: 'Saving…', saving: 'Saving…', saved: 'Saved' }[state.save] ?? '';
  return <span className="sr" role="status" data-testid="save-status">{text}</span>; // saving is expected; only a failure is worth a look
}

export function SubmitControl({ state, onSubmit }) {
  const waitingToSend = state.doc.submitted && !state.serverSubmitted;
  if (state.serverSubmitted) {
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="submitted" data-testid="submitted" tabIndex={0} />}>
          <Icon name="check" />Submitted
        </TooltipTrigger>
        <TooltipContent>Sent {when(state.doc.submitted_at)}. You can still add notes</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Button data-variant="solid" data-testid="submit" disabled={!!state.loadError || !state.loaded || waitingToSend} onClick={onSubmit}>
      {waitingToSend ? 'Sending…' : 'Submit'}
    </Button>
  );
}
