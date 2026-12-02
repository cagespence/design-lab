import { useEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { protoUrl } from '../data/api.js';
import { counts } from '../data/feedback.js';
import { dirById, groupOf, keyOf } from '../model/gate.js';
import { canStep, close, currentFrame, currentStart, effMode, navList, navPos, open, showFrame, step, ZOOMS } from '../model/view.js';
import { Across } from './Across.jsx';
import { Pick } from './Grid.jsx';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { InfoPopover } from './InfoPopover.jsx';
import { FrameImage, StandIn } from './Thumb.jsx';

// The fullscreen view over the dimmed grid, like Mobbin's flow view (C2, D34). It covers the header
// too (chair defect 4). One slim bar: Back, what this is, the switch, one stepper, the notes.
export function Card({ g, view, set, state, store, panel }) {
  const c = view.card;
  const d = c.dir ? dirById(g, c.dir) : null;
  const L = navList(g, view);
  const p = navPos(g, view);
  const label = (x) => itemLabel(g, x);
  const backTo = view.back ? (view.back.t === 'across' ? 'every direction' : view.back.t === 'item' ? dirById(g, view.back.dir)?.name : g.words.items) : g.words.items;
  const n = counts(state.doc);

  let title;
  if (c.t === 'pair') { const i = g.pairs.findIndex((x) => x.id === c.pair); title = <b className="t-main">{i + 1}. {g.pairs[i].question}</b>; }
  else if (c.t === 'across') title = <><b className="t-main">{g.hero.includes(c.scn) && <Icon name="star" className="hero" />}{g.scenarioName(c.scn)}</b><span className="t-sub">in every direction</span></>;
  else title = <><b className="t-main" data-testid="card-dir">{d.name}</b>{c.t === 'sketch' && d.pitch && <span className="t-sub">{d.pitch}</span>}{d.pick && <Pick />}</>;

  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-label={label(c)} data-testid="card">
      <section className="card" data-kind={c.t}>
        <div className="cbar">
          <Button className="backb" onClick={() => set((v) => close(v))} title="Back (Esc)" data-testid="back">
            <Icon name="back" /><span>Back to {backTo}</span>
          </Button>
          <div className="ctitle" title={label(c)}>
            {title}
            {d && <InfoPopover g={g} d={d} view={view} set={set} />}
          </div>
          {c.t === 'item' && g.proto && <Switch g={g} view={view} set={set} />}
          <span className="spacer" />
          <div className="stepper" role="group" aria-label="Previous and next">
            <IconButton icon="left" label={canStep(g, view, -1) ? `Previous: ${stepLabel(g, view, -1)}` : 'Previous'} disabled={!canStep(g, view, -1)}
              onClick={() => set((v) => step(g, v, -1))} data-testid="prev" />
            <span className="pos" data-testid="pos">{p + 1} of {L.length}</span>
            <IconButton icon="right" label={canStep(g, view, 1) ? `Next: ${stepLabel(g, view, 1)}` : 'Next'} disabled={!canStep(g, view, 1)}
              onClick={() => set((v) => step(g, v, 1))} data-testid="next" />
          </div>
          {c.t === 'item' && (
            <IconButton icon="across" label="This scenario in every direction" data-testid="to-across"
              onClick={() => set((v) => open(v, { t: 'across', scn: c.scn }, v.card))} />
          )}
          <Button className="count-b" aria-pressed={view.panelCard} data-testid="card-count"
            aria-label={`${view.panelCard ? 'Hide' : 'Show'} your notes (${n.notes})`} title={`${view.panelCard ? 'Hide' : 'Show'} your notes`}
            onClick={() => set((v) => ({ ...v, panelCard: !v.panelCard }))}>
            <Icon name="notes" /><span data-count="notes">{n.notes}</span>
          </Button>
          <IconButton icon="close" label="Close (Esc)" onClick={() => set((v) => close(v, true))} data-testid="close" />
        </div>
        <div className="cbody">
          {c.t === 'across' ? <Across g={g} view={view} set={set} doc={state.doc} />
            : c.t === 'pair' ? <PairBody g={g} view={view} set={set} state={state} store={store} />
            : <ItemBody g={g} view={view} set={set} doc={state.doc} />}
        </div>
      </section>
      {panel && <aside className="side card-panel" aria-label="Your notes" data-testid="card-panel">{panel}</aside>}
    </div>
  );
}

export function itemLabel(g, c) {
  if (!c) return '';
  if (c.t === 'pair') { const i = g.pairs.findIndex((x) => x.id === c.pair); return `${i + 1}. ${g.pairs[i]?.question}`; }
  if (c.t === 'sketch') return dirById(g, c.dir)?.name;
  if (c.t === 'across') return `${g.scenarioName(c.scn)}, in every direction`;
  return `${dirById(g, c.dir)?.name} · ${g.scenarioName(c.scn)}`;
}

function stepLabel(g, v, dd) {
  const c = v.card;
  if (c?.t === 'item' && effMode(g, v) === 'frames') {
    const gr = groupOf(g, c.dir, c.scn);
    const i = gr.frames.indexOf(currentFrame(g, v)) + dd;
    if (i >= 0 && i < gr.frames.length) return gr.frames[i].caption;
  }
  return itemLabel(g, navList(g, v)[navPos(g, v) + dd]);
}

// Two ways of seeing one scenario, never one mixed strip, and the switch is plain (C6, D35).
function Switch({ g, view, set }) {
  const gr = groupOf(g, view.card.dir, view.card.scn);
  const m = effMode(g, view);
  return (
    <SegmentedControl aria-label="What to show" value={m} className="switch" data-testid="switch"
      onValueChange={(x) => x && set((v) => ({ ...v, mode: x }))}>
      <SegmentedControlIndicator />
      <SegmentedControlItem value="proto" disabled={!gr.start} title={gr.start ? 'Run the prototype' : 'This scenario has no prototype start'}>
        <Icon name="play" />Prototype
      </SegmentedControlItem>
      <SegmentedControlItem value="frames" disabled={!gr.frames.length} title={gr.frames.length ? 'The captured frames' : 'This scenario has no captured frames'}>
        <Icon name="frames" />Frames{gr.frames.length ? ` ${gr.frames.length}` : ''}
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

function ItemBody({ g, view, set, doc }) {
  const c = view.card;
  const d = dirById(g, c.dir);
  if (c.t === 'sketch') return <FrameStage frame={d.frames[0]} view={view} set={set} caption={d.frames[0].shows} />;
  const gr = groupOf(g, c.dir, c.scn);
  const m = effMode(g, view);
  // When the scenario lacks what the switch is on, say what shows instead (D35: never swap silently).
  const said = g.proto && m !== view.mode
    ? <div className="said" data-testid="said">{view.mode === 'proto' ? 'This scenario has no prototype start, so its captured frames show.' : 'This scenario has no captured frames, so its prototype runs.'}</div>
    : null;
  if (m === 'proto') return <>{said}<LiveStage g={g} d={d} gr={gr} view={view} set={set} /></>;
  const f = currentFrame(g, view);
  const i = gr.frames.indexOf(f);
  return (
    <>
      {said}
      <FrameStage frame={f} view={view} set={set}
        caption={<><span className="scn-name">{g.scenarioName(c.scn)}</span><span className="dot">·</span><span>{i + 1} of {gr.frames.length}</span><span className="dot">·</span>{f.key && <span className="key" title="A key frame: the builder says it carries the idea">key</span>}<span className="ct">{f.caption}</span></>} />
      <Strip g={g} d={d} gr={gr} cur={f} set={set} doc={doc} />
    </>
  );
}

// A frame fits the card by default; Full size shows it at its own resolution, and 200% zooms in (A5).
function FrameStage({ frame, view, set, caption }) {
  const z = view.zoom ?? 0;
  return (
    <>
      <div className="stage" data-zoom={z} data-testid="frame-stage" tabIndex={-1}>
        <div className="stage-in">
          {frame?.src ? <FrameImage frame={frame} eager /> : <StandIn title={frame?.caption} body={frame?.shows} />}
        </div>
      </div>
      <div className="cap">
        <span className="cap-t">{caption}</span>
        <span className="zm" role="group" aria-label="Frame size">
          <IconButton icon="zoomout" label={z ? `Zoom out: ${ZOOMS[z - 1].toLowerCase()}` : 'Zoom out'} disabled={z <= 0} onClick={() => set((v) => ({ ...v, zoom: Math.max(0, z - 1) }))} />
          <span className="zl" data-testid="zoom">{ZOOMS[z]}</span>
          <IconButton icon="zoomin" label={z < 2 ? `Zoom in: ${ZOOMS[z + 1].toLowerCase()}` : 'Zoom in'} disabled={z >= 2} onClick={() => set((v) => ({ ...v, zoom: Math.min(2, z + 1) }))} />
        </span>
      </div>
    </>
  );
}

// The scenario's captured frames, and only those; labels wrap to two lines (chair top problem 5).
function Strip({ g, d, gr, cur, set, doc }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current?.querySelector('[aria-current="true"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [cur?.id]);
  return (
    <div className="strip" ref={ref} data-testid="strip">
      {gr.frames.map((f) => {
        const n = doc.notes.filter((x) => x.about?.frame === f.id && ((x.text ?? '').trim() || x.kind)).length;
        return (
          <button key={f.id} className="st" aria-current={f.id === cur.id} title={f.caption}
            onClick={() => set((v) => showFrame(v, d.id, gr.scn, f.id))}>
            <span className="st-th"><FrameImage frame={f} fit="cover" />{n > 0 && <span className="cnt">{n}</span>}</span>
            <span className="lb">{f.key && <span className="key">key</span>}{f.caption}</span>
          </button>
        );
      })}
    </div>
  );
}

// A live prototype, running on the board's own origin. It always looks unlike a captured frame (C6):
// a "Live" bar under it names the start it ran from, picks another, and restarts (C7).
function LiveStage({ g, d, gr, view, set }) {
  const start = currentStart(g, view);
  const k = `${view.card.dir}|${view.card.scn}`;
  const run = view.runs[k] ?? 0;
  const src = `${protoUrl(d.prototype)}${start?.hash ?? ''}`;
  const frame = useRef(null);
  const [missing, setMissing] = useState(false);
  const screen = view.screens?.[k];

  useEffect(() => { setMissing(false); }, [src, run]);
  const onLoad = () => {
    const f = frame.current;
    try {
      const doc = f.contentDocument;
      if (doc?.title?.startsWith('404') || doc?.body?.textContent?.startsWith('{"error"')) setMissing(true);
      if (screen && typeof f.contentWindow.gateApplyScreen === 'function') f.contentWindow.gateApplyScreen(screen);
    } catch { /* not ours to read */ }
  };
  const picture = (s) => {
    const sg = d.groups.find((x) => x.scn === s.scenario);
    const fr = sg?.frames.find((x) => x.key) ?? sg?.frames[0];
    return fr ? <span className="start-pic"><FrameImage frame={fr} fit="cover" /></span> : <span className="start-pic"><Icon name="play" /></span>;
  };
  return (
    <>
      <div className="stage live-stage" data-testid="live-stage">
        {missing
          ? <p className="said">This prototype isn't where the gate says ({d.prototype}).</p>
          : <iframe ref={frame} key={`${src}#${run}`} src={src} title={`${d.name}, live from ${start?.caption ?? 'its start'}`} onLoad={onLoad} data-testid="proto" />}
      </div>
      <div className="live-bar">
        <span className="live-tag"><Icon name="play" />Live</span>
        <span className="from">from</span>
        <Menu onAction={(hash) => set((v) => ({ ...v, starts: { ...v.starts, [k]: hash }, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 } }))}>
          <MenuTrigger className="start-b" data-testid="start">{start?.caption ?? 'its start'}</MenuTrigger>
          <MenuContent className="starts">
            {d.starts.map((s) => (
              <MenuItem key={s.hash} value={s.hash} className="start-item">
                {picture(s)}
                <span><b>{s.caption}</b><span className="muted">{g.scenarioName(s.scenario)}</span></span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        <IconButton icon="restart" label="Restart the prototype from here" data-testid="restart"
          onClick={() => set((v) => ({ ...v, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 }, screens: { ...v.screens, [k]: null } }))} />
        <span className="spacer" />
        <a className="muted small" href={src} target="_blank" rel="noreferrer">Open on its own</a>
      </div>
    </>
  );
}

// Calibration: both screens of a pair at a size the owner can judge, "This one" above each (F1, step 5).
function PairBody({ g, view, set, state, store }) {
  const p = g.pairs.find((x) => x.id === view.card.pair);
  const pick = state.doc.picks.find((x) => x.pair === p.id)?.pick;
  const ro = state.readOnly;
  return (
    <div className="pair2">
      {['a', 'b'].map((s) => (
        <div key={s} className="pside">
          <div className="phd">
            <b>{s.toUpperCase()}</b><span className="lbl" title={p[s].caption}>{p[s].caption}</span><span className="spacer" />
            {ro ? (pick === s ? <b>Picked</b> : null) : (
              <Button data-variant={pick === s ? 'solid' : undefined} aria-pressed={pick === s} data-testid={`pick-${s}`}
                onClick={() => { store.putPick(p.id, s); set((v) => step(g, v, 1)); }}>
                {pick === s ? <><Icon name="check" />Picked</> : 'This one'}
              </Button>
            )}
          </div>
          <div className="stage pstage"><div className="stage-in"><FrameImage frame={{ src: p[s].src, caption: p[s].caption, shows: p[s].shows }} eager /></div></div>
        </div>
      ))}
    </div>
  );
}

export { keyOf };
