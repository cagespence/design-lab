import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { counts } from '../data/feedback.js';
import { countLabel, stageOf, stageWords, when } from '../data/words.js';
import { Filter } from './Filter.jsx';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { SizeControl } from './SizeControl.jsx';
import { VariationsAction } from './Slots.jsx';
import { VoiceControls } from './VoiceBar.jsx';

// One slim bar (B1, D38): what's being designed and the stage in plain words, the round's ask and
// catch-up on request, the grid's size and filter, the notes, the save status and Submit.
export function Header({ g, view, set, state, store, list, readOnly, fitTw, voice, varCtrl }) {
  const c = counts(state.doc);
  return (
    <header className="top">
      <h1 className="top-title">{g.lab} {g.words.noun}</h1>
      {readOnly && <span className="tag" data-kind="readonly"><Icon name="eye" />Read only</span>}
      <GateInfo g={g} view={view} set={set} />
      <span className="spacer" />
      {g.kind !== 'pairs' && (
        <SizeControl label="Tile size" target="#ov" value={view.tw ?? fitTw} min={110} max={480}
          onChange={(tw) => set((v) => ({ ...v, tw }))} />
      )}
      {g.kind !== 'pairs' && <Filter g={g} view={view} set={set} />}
      {list && <GateMenu g={g} list={list} />}
      <Tooltip>
        <TooltipTrigger render={<Button className="count-b" aria-pressed={view.panelHome} data-testid="count"
          aria-label={`${view.panelHome ? 'Hide' : 'Show'} your notes: ${c.notes} ${c.notes === 1 ? 'note' : 'notes'}${c.answers ? `, ${c.answers} answered` : ''}`}
          onClick={() => set((v) => ({ ...v, panelHome: !v.panelHome }))} />}>
          <Icon name="notes" /><span data-count="notes">{c.notes}</span>
          {c.answers > 0 && <span className="count-q" data-count="answers">· {c.answers} answered</span>}
          {c.picks > 0 && <span className="count-q" data-count="picks">· {c.picks} picked</span>}
        </TooltipTrigger>
        <TooltipContent>{view.panelHome ? 'Hide' : 'Show'} your notes</TooltipContent>
      </Tooltip>
      {!readOnly && <VariationsAction g={g} doc={state.doc} varStatus={varCtrl?.status} onRequest={varCtrl?.request} readOnly={readOnly} requesting={varCtrl?.requesting} />}
      {!readOnly && <VoiceControls voice={voice} />}
      {!readOnly && <SaveStatus state={state} />}
      {!readOnly && <SubmitControl state={state} store={store} />}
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
        <TooltipTrigger render={<MenuTrigger className="ib" aria-label="Every gate" data-testid="gates" />}><Icon name="grid" /></TooltipTrigger>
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

function SubmitControl({ state, store }) {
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
    <Button data-variant="solid" data-testid="submit" disabled={!!state.loadError || !state.loaded || waitingToSend} onClick={() => store.submit()}>
      {waitingToSend ? 'Sending…' : 'Submit'}
    </Button>
  );
}
export { IconButton };
