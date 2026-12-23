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
import { SaveStatus } from './Header.jsx';
import { Icon } from './icons.jsx';
import { VariationsAction } from './Slots.jsx';
import { TalkButton, VoiceSlot } from './VoiceBar.jsx';

// The one bar of tools, in the same place on every view, so Talk, Comment and Notes never move. On
// its left is what the view itself offers (zoom, the variations on this screen), which each view
// puts there with <InDock>. The bar above says where you are; this one is what you do.
export const DockContext = createContext({ mid: null, top: null });
export function InDock({ to = 'mid', when = true, children }) {
  const el = useContext(DockContext)[to];
  return el && when ? createPortal(children, el) : null;
}

export function DockButton({ icon, label, tip, keys, children, className = '', ...rest }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button className={`dk ${className}`} aria-label={rest['aria-label'] ?? label} {...rest} />}>
        <Icon name={icon} /><span className="dk-w">{label}</span>{children}
      </TooltipTrigger>
      <TooltipContent>{tip ?? label}{keys && <kbd>{keys}</kbd>}</TooltipContent>
    </Tooltip>
  );
}

export function Dock({ g, view, set, state, act, varCtrl, setMid }) {
  const c = view.card;
  const ro = state.readOnly;
  const on = !c && !!view.cf ? targetOf(g, view) : null; // the frame moved in on, on the canvas
  const d = c?.dir ? dirById(g, c.dir) : on?.dir ?? null;
  const canvas = !c && homeOf(g, view) === 'canvas' && g.kind !== 'pairs';
  const canComment = !ro && (c ? !!targetOf(g, view) : canvas);
  const pre = c ? 'card' : '';
  return (
    <footer className="dock" data-testid="dock">
      <div className="dock-m" ref={setMid} />
      {!ro && <SaveStatus state={state} />}
      {!ro && <VoiceSlot />}
      {!ro && <VariationsAction g={g} doc={state.doc} varStatus={varCtrl?.status} onRequest={varCtrl?.request} readOnly={ro} requesting={varCtrl?.requesting} prefix={pre} />}
      {/* From the corner in, so what one view adds never moves what every view has. */}
      <div className="ctl dock-t" role="group" aria-label="Read the notes">
        {d && c?.t !== 'pair' && <AgentButton g={g} d={d} view={view} set={set} frame={on?.frame} />}
        <NotesButton g={g} view={view} set={set} doc={state.doc} />
      </div>
      {(canComment || !ro) && (
        <div className="ctl dock-t" role="group" aria-label="Leave a note">
          {canComment && (
            <DockButton icon="addcomment" label="Comment" keys="C" className="cmb" data-testid={c ? 'comment' : 'cv-comment'} aria-pressed={view.marking}
              tip={view.marking ? 'Stop commenting' : 'Click anything to note it, or hold ⌥ and click any time'} onClick={() => act.toggle()} />
          )}
          {!ro && <TalkButton prefix={pre} />}
        </div>
      )}
    </footer>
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
