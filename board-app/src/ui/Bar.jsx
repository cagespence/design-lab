import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { counts } from '../data/feedback.js';
import { stageWords, when } from '../data/words.js';

// One slim bar: what's being designed and the stage in plain words, the save status, the count and
// Submit (B1). Earlier gates open from it, read-only (A4).
export function Bar({ gate, meta, state, store, list, readOnly }) {
  const words = stageWords(gate.stage);
  const c = counts(state.doc);
  const others = list.gates.filter((g) => g.id !== gate.gate_id);
  return (
    <header className="bar">
      <div className="bar-title">
        <strong>{gate.lab_name}</strong>
        <span className="muted">{words.noun}</span>
        {readOnly && <span className="tag" data-kind="readonly">Read only</span>}
      </div>
      <div className="bar-tools">
        <SaveStatus state={state} readOnly={readOnly} />
        <span className="count" data-testid="count">
          {c.notes} {c.notes === 1 ? 'note' : 'notes'}
          {c.answers ? ` · ${c.answers} ${c.answers === 1 ? 'answer' : 'answers'}` : ''}
          {c.picks ? ` · ${c.picks} ${c.picks === 1 ? 'pick' : 'picks'}` : ''}
        </span>
        {others.length > 0 && (
          <Menu onAction={(id) => { location.search = id === list.live ? '' : `?gate=${id}`; }}>
            <MenuTrigger data-testid="gates">Gates</MenuTrigger>
            <MenuContent>
              {list.gates.map((g) => (
                <MenuItem key={g.id} value={g.id} disabled={g.id === gate.gate_id}>
                  {stageWords(g.stage).noun}{g.live ? ' · open now' : g.submitted_at ? ` · submitted ${when(g.submitted_at)}` : ''}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        )}
        {!readOnly && <SubmitControl state={state} store={store} />}
      </div>
    </header>
  );
}

function SaveStatus({ state, readOnly }) {
  if (readOnly) return null;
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
          Submitted {when(state.doc.submitted_at)}
        </TooltipTrigger>
        <TooltipContent>Sent. You can still add notes; the lab reads them as added after you submitted.</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Button
      data-variant="solid"
      data-testid="submit"
      disabled={!!state.loadError || !state.loaded || waitingToSend}
      onClick={() => store.submit()}
    >
      {waitingToSend ? 'Sending…' : 'Submit'}
    </Button>
  );
}
