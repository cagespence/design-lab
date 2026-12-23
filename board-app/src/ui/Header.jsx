import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { countLabel, stageOf, stageWords, when } from '../data/words.js';
import { Icon } from './icons.jsx';

// Where you are (B1, D38): the lab and its stage, and the round's ask on request. Moved in on a frame,
// the canvas says which one here instead, as an open design does.
export function Header({ g, view, set, list, readOnly, setPlace }) {
  return (
    <header className="where">
      <div className="isl" hidden={!!view.cf}>
        <h1 className="top-title">{g.lab} {g.words.noun}</h1>
        <GateInfo g={g} view={view} set={set} />
        {list && <GateMenu g={g} list={list} />}
      </div>
      <div className="place" ref={setPlace} />
      {readOnly && <span className="isl tag" data-kind="readonly"><Icon name="eye" />Read only</span>}
    </header>
  );
}

// The catch-up and this round's ask open on request, never as running text over the work (spec 1.2, 1.6).
function GateInfo({ g, view, set }) {
  const what = g.kind === 'pairs'
    ? countLabel(g.pairs.length, 'pair', 'pairs')
    : g.kind === 'sketches'
      ? countLabel(g.dirs.length, g.words.singular, g.words.plural)
      : `${countLabel(g.dirs.length, g.words.singular, g.words.plural)}, ${countLabel(g.scenarios.length, 'scenario', 'scenarios')}`;
  return (
    <Popover open={view.gateInfo} onOpenChange={(o) => set((v) => ({ ...v, gateInfo: o }))}>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger className="ib" aria-label="What changed, and what this round is for" data-testid="gate-info" />}>
          <Icon name="info" />
        </TooltipTrigger>
        <TooltipContent>What changed, and what this round is for</TooltipContent>
      </Tooltip>
      <PopoverContent className="pop gate-pop" align="start" sideOffset={6}>
        <PopoverTitle>This round</PopoverTitle>
        {g.ask && <p className="ask">{g.ask}</p>}
        {g.intro && g.intro.split(/\n\n+/).map((p, i) => <p key={i}>{p}</p>)}
        {g.openAxes?.length > 0 && (
          <div className="open-axes" data-testid="open-axes">
            <h3>Open axes</h3>
            <ul>
              {g.openAxes.map((ax, i) => {
                if (typeof ax === 'string') return <li key={i}>{ax}</li>;
                const label = ax.label ?? ax.name ?? ax.id ?? `Axis ${i + 1}`;
                return <li key={ax.id ?? i}><b>{label}:</b> {ax.question ?? ''}</li>;
              })}
            </ul>
          </div>
        )}
        <p className="muted">{what} at this gate.</p>
      </PopoverContent>
    </Popover>
  );
}

// Earlier gates open read-only, with the owner's notes as they were (A4).
function GateMenu({ g, list }) {
  if (list.gates.length < 2) return null;
  return (
    <Menu onAction={(id) => { location.href = id === list.live ? '/' : `/?gate=${id}`; }}>
      <Tooltip>
        <TooltipTrigger render={<MenuTrigger className="ib" aria-label="Every gate" data-testid="gates" />}><Icon name="gates" /></TooltipTrigger>
        <TooltipContent>Every gate</TooltipContent>
      </Tooltip>
      <MenuContent>
        {[...list.gates].reverse().map((x) => (
          <MenuItem key={x.id} value={x.id} disabled={x.id === g.id}>
            {x.title ?? stageWords(stageOf(x)).noun}{x.live ? ' · open now' : x.submitted_at ? ` · submitted ${when(x.submitted_at)}` : ''}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function SaveStatus({ state }) {
  if (state.loadError) return <span className="status" data-tone="error" role="status">Not loaded</span>;
  if (state.save === 'error' || (!state.live && state.loaded && state.everLive)) {
    return <span className="status" data-tone="error" role="status" data-testid="save-status">Not saved</span>;
  }
  const text = { idle: '', pending: 'Saving…', saving: 'Saving…', saved: 'Saved' }[state.save] ?? '';
  return <span className="status" role="status" data-testid="save-status">{text}</span>;
}

export function SubmitControl({ state, onSubmit }) {
  const waitingToSend = state.doc.submitted && !state.serverSubmitted;
  if (state.serverSubmitted) {
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="submitted" data-testid="submitted" tabIndex={0} />}>
          <Icon name="check" />Submitted
        </TooltipTrigger>
        <TooltipContent>Sent {when(state.doc.submitted_at)}. You can still add notes; they're read as added after you submitted.</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Button data-variant="solid" data-testid="submit" disabled={!!state.loadError || !state.loaded || waitingToSend} onClick={onSubmit}>
      {waitingToSend ? 'Sending…' : 'Submit'}
    </Button>
  );
}
