import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@ui-sdk/react/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { counts } from '../data/feedback.js';
import { dirById } from '../model/gate.js';
import { targetOf } from '../model/marks.js';
import { answered, answerOf } from '../model/notes.js';
import { homeOf } from '../model/view.js';
import { AgentButton, agentsOpen } from './AgentNotes.jsx';
import { Display } from './Display.jsx';
import { SaveStatus, SubmitControl } from './Header.jsx';
import { Icon } from './icons.jsx';
import { VariationsAction } from './Slots.jsx';
import { TalkButton, VoiceSlot } from './VoiceBar.jsx';

// The tools float in three places that never move: the ones you hold in the middle (use the design,
// comment, talk), what this view offers to its left, what's running to its right. Reading the notes
// and Submit are in the top corner. A view puts its own controls there with <InDock>.
export const DockContext = createContext({ left: null, right: null, place: null });
export function InDock({ to = 'left', when = true, children }) {
  const el = useContext(DockContext)[to];
  return el && when ? createPortal(children, el) : null;
}

export function DockButton({ icon, label, tip, keys, children, className = '', ...rest }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button className={`dk ${className}`} aria-label={rest['aria-label'] ?? label} {...rest} />}>
        <Icon name={icon} on={!!rest['aria-pressed']} /><span className="dk-w">{label}</span>{children}
      </TooltipTrigger>
      <TooltipContent>{tip ?? label}{keys && <kbd>{keys}</kbd>}</TooltipContent>
    </Tooltip>
  );
}

export function Dock({ g, view, set, state, act, setLeft, setRight }) {
  const c = view.card;
  const ro = state.readOnly;
  const home = g.kind !== 'pairs' && !c;
  const canComment = c ? !!targetOf(g, view) : home && homeOf(g, view) === 'canvas';
  return (
    <footer className="dock" data-testid="dock">
      <div className="dock-l">
        {home && !view.cf && <Display g={g} view={view} set={set} />}
        <div className="dock-s" ref={setLeft} />
      </div>
      {!ro && (
        <div className="isl tools" role="toolbar" aria-label="Tools">
          {g.kind !== 'pairs' && (
            <>
              <DockButton icon="use" label={c?.t === 'item' ? 'Use the design' : 'Look around'} keys="V" data-testid="use" aria-pressed={!view.marking} onClick={() => { if (view.marking) act.toggle(); }} />
              <DockButton icon="addcomment" label="Comment" keys="C" className="cmb" data-testid={c ? 'comment' : 'cv-comment'} aria-pressed={view.marking && canComment} disabled={!canComment}
                tip={canComment ? 'Comment: click anything, or drag a box. Or hold ⌥ and click any time' : 'Open a screen to comment on it'} onClick={() => act.toggle()} />
            </>
          )}
          <TalkButton prefix={c ? 'card' : ''} />
        </div>
      )}
      <div className="dock-r">
        {!ro && <VoiceSlot />}
        <span className="spacer" />
        <div className="dock-s" ref={setRight} />
      </div>
    </footer>
  );
}

// The top corner, the same on every view: the agents' notes, yours, and Submit.
export function Corner({ g, view, set, state, store, act, varCtrl }) {
  const c = view.card;
  const ro = state.readOnly;
  const on = !c && !!view.cf ? targetOf(g, view) : null; // the frame moved in on, on the canvas
  const d = c?.dir ? dirById(g, c.dir) : on?.dir ?? null;
  return (
    <div className="corner">
      {!ro && <SaveStatus state={state} />}
      {!ro && <VariationsAction g={g} doc={state.doc} varStatus={varCtrl?.status} onRequest={varCtrl?.request} readOnly={ro} requesting={varCtrl?.requesting} prefix={c ? 'card' : ''} />}
      <div className="isl">
        {d && c?.t !== 'pair' && <AgentButton g={g} d={d} view={view} set={set} frame={on?.frame} />}
        <NotesButton g={g} view={view} set={set} doc={state.doc} />
        {!ro && <SubmitControl state={state} onSubmit={() => { act.settle(); store.submit(); }} />}
      </div>
    </div>
  );
}

// Your notes: how many, and what still waits for an answer.
function NotesButton({ g, view, set, doc }) {
  const c = view.card;
  const n = counts(doc);
  const qs = c?.dir ? g.questions.filter((q) => (q.directions ?? []).includes(c.dir)) : [];
  const open = qs.filter((q) => !answered(answerOf(doc, q.id))).length;
  const on = c ? view.panelCard && !agentsOpen(view) : view.panelHome;
  const more = c ? (qs.length ? `, ${open} questions to answer` : '') : n.answers ? `, ${n.answers} answered` : '';
  return (
    <DockButton icon="notes" label="Notes" keys="N" tip={`${on ? 'Hide' : 'Show'} your notes`} className="count-b" aria-pressed={on} data-testid={c ? 'card-count' : 'count'}
      aria-label={`${on ? 'Hide' : 'Show'} your notes: ${n.notes} ${n.notes === 1 ? 'note' : 'notes'}${more}`}
      onClick={() => set((v) => (c ? { ...v, panelCard: !on, ptab: 'mine' } : { ...v, panelHome: !on }))}>
      <span className="dk-n" data-count="notes">{n.notes}</span>
      {c && open > 0 && <span className="count-q" data-count="questions">{open} to answer</span>}
      {!c && n.answers > 0 && <span className="count-q" data-count="answers">{n.answers} answered</span>}
      {!c && n.picks > 0 && <span className="count-q" data-count="picks">{n.picks} picked</span>}
    </DockButton>
  );
}
