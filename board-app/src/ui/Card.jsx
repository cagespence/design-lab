import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger, SidePanel, usePhone } from './Pop.jsx';
import { fileUrl, isMissing, preload, protoUrl } from '../data/api.js';
import { dirById, groupOf, keyOf } from '../model/gate.js';
import { canStep, close, currentFrame, currentStart, effMode, navList, navPos, open, momentOf, sameMoment, showFrame, step, ZOOMS } from '../model/view.js';
import { marksOn, newComp, targetOf } from '../model/marks.js';
import { says } from '../model/notes.js';
import { cropLive } from '../pick/crop.js';
import { attachBridge, onBridge } from '../pick/bridge.js';
import { describe, elementAt, labelFor, regionOf, screenOf, scrollAt } from '../pick/picker.js';
import { holdOn, placeNow } from '../pick/place.js';
import { slotAboutFields, slotContextForElement, slotContextForRegion } from '../pick/slots.js';
import { AgentLayer, useAgentSpots } from './AgentNotes.jsx';
import { agentNotes, frameKey, onScreen, screenKey } from '../model/agentNotes.js';
import { Counts } from './Counts.jsx';
import { Across } from './Across.jsx';
import { InDock } from './Dock.jsx';
import { MarkLayer } from './Marks.jsx';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { InfoPopover } from './InfoPopover.jsx';
import { NoteText } from './NoteText.jsx';
import { FlipBar, PictureFlip, useQuiet } from './Flip.jsx';
import { Presence, useLoop } from './Loop.jsx';
import { changedAreas, placeIn, putPlace } from '../pick/changed.js';
import { flipKey, flipVersion, onThis, PICK, pickOf, setOf, versionOf } from '../model/live.js';
import { useVoiceControl } from '../voice/context.js';
import { SlotDock, SlotOutline, useIframeSlots } from './Slots.jsx';
import { Scenario } from './Scenario.jsx';
import { FrameImage, StandIn } from './Thumb.jsx';

// One direction and scenario: the design, lying on the board's surface. Where it is and the tools
// float around it (CardBar, Dock.jsx).
export function Card({ g, view, set, state, store, panel: notes, act, draft, voice, varCtrl }) {
  const c = view.card;
  const mk = { t: targetOf(g, view), act, draft, doc: state.doc };
  const panel = view.panelCard;
  return (
    <div className="scrim" role="region" aria-label={itemLabel(g, c)} data-testid="card" data-panel={panel ? '' : undefined}>
      <section className="card" data-kind={c.t} data-commenting={view.marking ? '' : undefined}>
        <div className="cbody">
          {c.t === 'across' ? <Across g={g} view={view} set={set} doc={state.doc} />
            : c.t === 'pair' ? <PairBody g={g} view={view} set={set} state={state} store={store} voice={voice} />
            : <ItemBody g={g} view={view} set={set} doc={state.doc} mk={mk} varCtrl={varCtrl} />}
        </div>
      </section>
      <SidePanel open={panel} onClose={() => set((v) => ({ ...v, panelCard: false }))} className="card-panel" aria-label="Your notes" data-testid="card-panel">{notes}</SidePanel>
    </div>
  );
}

// Where you are: back, the direction, what of it, and the one before and after.
export function CardBar({ g, view, set, readOnly }) {
  const c = view.card;
  const d = c.dir ? dirById(g, c.dir) : null;
  const { at, unit } = stepAt(g, view);
  const backTo = view.back ? (view.back.t === 'across' ? 'every direction' : view.back.t === 'item' ? dirById(g, view.back.dir)?.name : g.words.items) : g.words.items;
  let title;
  if (c.t === 'pair') { const i = g.pairs.findIndex((x) => x.id === c.pair); title = <b className="t-main">{i + 1}. {g.pairs[i].question}</b>; }
  else if (c.t === 'across') title = <b className="t-main">Every direction</b>;
  else title = <Where g={g} d={d} c={c} set={set} view={view} />;
  const go = (card) => set((v) => goTo(g, v, card));
  return (
    <div className="where cbar">
      <div className="isl isl-t">
        <IconButton icon="back" className="ib backb" label={`Back to ${backTo}`} tip="Back" keys="Esc" onClick={() => set((v) => close(v))} data-testid="back" />
        <div className="ctitle" title={itemLabel(g, c)}>
          {title}
        </div>
      </div>
      <div className="isl stepper" role="group" aria-label="Previous and next">
        <IconButton icon="left" label={canStep(g, view, -1) ? `Previous: ${stepLabel(g, view, -1)}` : 'Previous'} tip="Previous" disabled={!canStep(g, view, -1)}
          onClick={() => set((v) => step(g, v, -1))} data-testid="prev" />
        {c.scn ? <Scenario g={g} scn={c.scn} at={at} unit={unit} others={c.t === 'item' ? d.groups.map((x) => x.scn) : g.scenarios} tell={c.t === 'item'} go={(scn) => go({ ...c, scn })} />
          : at && <span className="pos" data-testid="pos">{at}</span>}
        <IconButton icon="right" label={canStep(g, view, 1) ? `Next: ${stepLabel(g, view, 1)}` : 'Next'} tip="Next" disabled={!canStep(g, view, 1)}
          onClick={() => set((v) => step(g, v, 1))} data-testid="next" />
      </div>
      <Presence />
      {readOnly && <span className="isl tag" data-kind="readonly"><Icon name="eye" />Read only</span>}
    </div>
  );
}

// Another direction or scenario, at the same moment where there is one.
function goTo(g, v, card) {
  if (card.t === 'across') return open(v, { ...card, moment: null }, v.back);
  const next = sameMoment(g, v, open(v, card, v.back));
  return next.lost ? { ...next.view, toast: { text: `${dirById(g, card.dir).name} has no such screen, so it starts at the beginning.` } } : next.view;
}

function Where({ g, d, c, view, set }) {
  const others = c.t === 'sketch' ? g.dirs : g.dirs.filter((x) => groupOf(g, x.id, c.scn));
  const to = (card) => set((v) => goTo(g, v, card));
  return (
    <>
      <Menu onAction={(id) => (id === '*' ? set((v) => open(v, { t: 'across', scn: c.scn, moment: momentOf(g, v) }, v.card)) : id === '?' ? set((v) => ({ ...v, info: true })) : to({ ...c, dir: id }))}>
        <MenuTrigger className="wh" data-testid="where-dir" aria-label={`Design: ${d.name}`}>
          <b className="t-main" data-testid="card-dir">{d.name}</b>{c.t === 'item' && others.length > 1 && <span className="wh-n">{others.indexOf(d) + 1} of {others.length} designs</span>}<Icon name="down" />
        </MenuTrigger>
        <MenuContent className="dirs">
          {others.length > 1 && others.map((x) => <MenuItem key={x.id} value={x.id} aria-current={x.id === d.id ? 'true' : undefined}><span className="way-c">{x.id === d.id && <Icon name="check" />}</span><span>{x.name}</span></MenuItem>)}
          {c.t === 'item' && others.length > 1 && <MenuItem value="*" className="after" data-testid="to-across"><span className="way-c"><Icon name="across16" /></span>See them side by side</MenuItem>}
          <MenuItem value="?" data-testid="info"><span className="way-c"><Icon name="info16" /></span>About this design</MenuItem>
        </MenuContent>
      </Menu>
      <InfoPopover g={g} d={d} view={view} set={set} />
      {c.t === 'sketch' && d.pitch && <span className="t-sub">{d.pitch}</span>}
    </>
  );
}

export function itemLabel(g, c) {
  if (!c) return '';
  if (c.t === 'pair') { const i = g.pairs.findIndex((x) => x.id === c.pair); return `${i + 1}. ${g.pairs[i]?.question}`; }
  if (c.t === 'sketch') return dirById(g, c.dir)?.name;
  if (c.t === 'across') return `${g.scenarioName(c.scn)}, in every direction`;
  return `${dirById(g, c.dir)?.name} · ${g.scenarioName(c.scn)}`;
}

// What the arrows count, and what it is they count: this scenario's screens, this design's scenarios
// (past its last one they go on to the next design), or the sketches or pairs.
function stepAt(g, v) {
  const c = v.card;
  const of = (i, n, one) => ({ at: `${i + 1} of ${n}`, unit: one && (n === 1 ? one : `${one}s`) });
  if (c.t === 'item') {
    if (effMode(g, v) === 'proto') { const { groups } = dirById(g, c.dir); return of(groups.findIndex((x) => x.scn === c.scn), groups.length, 'scenario'); }
    const { frames } = groupOf(g, c.dir, c.scn);
    return of(frames.indexOf(currentFrame(g, v)), frames.length, 'screen');
  }
  return of(navPos(g, v), navList(g, v).length, c.t === 'across' ? 'scenario' : null);
}

function stepLabel(g, v, dd) {
  const c = v.card;
  if (c?.t === 'sketch') {
    const d = dirById(g, c.dir);
    if (d?.frames.length > 1) {
      const i = d.frames.indexOf(currentFrame(g, v)) + dd;
      if (i >= 0 && i < d.frames.length) return d.frames[i].label ?? d.frames[i].caption ?? `Frame ${i + 1}`;
    }
  }
  if (c?.t === 'item' && effMode(g, v) === 'frames') {
    const gr = groupOf(g, c.dir, c.scn);
    const i = gr.frames.indexOf(currentFrame(g, v)) + dd;
    if (i >= 0 && i < gr.frames.length) return gr.frames[i].caption;
  }
  return itemLabel(g, navList(g, v)[navPos(g, v) + dd]);
}

// A scenario runs, or is looked at as its captured frames (C6, D35). One button goes to the other,
// at the same moment; there's nothing to press where the scenario has only one of them.
function OtherWay({ g, view, set }) {
  if (view.card.t !== 'item' || !g.proto) return null;
  const gr = groupOf(g, view.card.dir, view.card.scn);
  if (!gr?.start || !gr.frames.length) return null;
  const to = (mode) => set((v) => sameMoment(g, v, { ...v, mode }).view);
  if (effMode(g, view) === 'proto') return <button data-testid="to-frames" onClick={() => to('frames')}><span className="way-c"><Icon name="frames16" /></span>See the screens as pictures</button>;
  return <Button data-variant="solid" data-testid="to-proto" title="Run from here" onClick={() => to('proto')}><Icon name="play" /><span>Run</span></Button>;
}

function ItemBody({ g, view, set, doc, mk, varCtrl }) {
  const c = view.card;
  const d = dirById(g, c.dir);
  if (c.t === 'sketch') {
    const f = currentFrame(g, view) ?? d.frames[0];
    const multi = d.frames.length > 1;
    const i = multi ? d.frames.indexOf(f) : 0;
    const cap = multi
      ? <><span>{i + 1} of {d.frames.length}</span><span className="dot">·</span><span className="ct">{f.label ?? f.caption}</span>{f.shows ? <><span className="dot">·</span><span className="muted">{f.shows}</span></> : null}</>
      : f.shows ? <span className="ct" title={f.shows}>{f.shows}</span> : null;
    return (
      <>
        {view.flip && view.flip.key !== 'now' ? <PictureFlip d={d} frame={f} /> : <FrameStage g={g} d={d} frame={f} view={view} set={set} caption={cap} mk={mk} varCtrl={varCtrl} />}
        <FlipBar />
        <PickThis d={d} />
        {multi && <Strip g={g} d={d} frames={d.frames} scn={null} cur={f} set={set} doc={doc} />}
      </>
    );
  }
  const gr = groupOf(g, c.dir, c.scn);
  const m = effMode(g, view);
  // When the scenario lacks what the switch is on, say what shows instead (D35: never swap silently).
  const said = g.proto && m !== view.mode
    ? <div className="said" data-testid="said">{view.mode === 'proto' ? 'This scenario has no prototype start, so its captured frames show.' : 'This scenario has no captured frames, so its prototype runs.'}</div>
    : null;
  if (m === 'proto') return <>{said}<LiveStage g={g} d={d} gr={gr} view={view} set={set} mk={mk} varCtrl={varCtrl} /></>;
  const f = currentFrame(g, view);
  return (
    <>
      {said}
      <FrameStage g={g} d={d} frame={f} view={view} set={set} mk={mk} varCtrl={varCtrl}
        />
      <Strip g={g} d={d} frames={gr.frames} scn={gr.scn} cur={f} set={set} doc={doc} />
    </>
  );
}

function useSize(ref) {
  const [s, setS] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const f = () => setS((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }));
    const ro = new ResizeObserver(f);
    ro.observe(el); f();
    return () => ro.disconnect();
  }, []);
  return s;
}

// A frame fits the card by default; Full size shows it at its own resolution, and 200% zooms in (A5).
// Standalone F0/F1 frames render as real same-origin HTML/CSS (crisp zoom, real DOM element picking,
// and in-place variation slots at F1); PNG-only frames and F2/F3 snapshot frames render as images.
function FrameStage({ g, d, frame, view, set, caption, mk, varCtrl }) {
  const z = view.zoom ?? 0;
  const ref = useRef(null);
  const htmlRef = useRef(null);
  const { w: W, h: H } = useSize(ref);
  const isHtml = !!frame?.html;
  const { loop, writing } = useLoop() ?? {};
  // On a live gate only a round on this concept reloads it, not every refresh of the gate.
  // It waits for a note being written, or a sentence being said.
  const calm = useQuiet(useVoiceControl()) && !writing;
  const kept = useRef(null), at = `${d?.id}:${frame?.id}`;
  if (loop && (calm || kept.current?.at !== at)) kept.current = { at, rev: `v${versionOf(loop, d?.id)}` };
  const rev = loop ? kept.current.rev : g?.revision ?? 1;
  const htmlSrc = isHtml ? `${protoUrl(frame.html)}${loop ? (rev === 'v0' ? '' : `?rev=${rev}`) : rev > 1 ? `?rev=${rev}` : ''}` : null;
  const [nat, setNat] = useState(null);
  const [htmlReady, setHtmlReady] = useState(false);
  useEffect(() => { setNat(null); setHtmlReady(false); }, [frame?.src, htmlSrc]);
  const defaultDims = frame?.viewport === 'phone' ? [390, 844] : [1440, 900];
  const aw = isHtml ? (frame.width ?? defaultDims[0]) : (nat?.[0] ?? 1280);
  const ah = isHtml ? (frame.height ?? defaultDims[1]) : (nat?.[1] ?? 800);
  const pad = 8;
  const k = z === 0 ? Math.max(0.01, Math.min((W - pad) / aw, (H - pad) / ah)) : z === 1 ? 1 : 2;
  const bw = aw * k, bh = ah * k;
  const cw = Math.max(W, bw + pad), ch = Math.max(H, bh + pad);
  const box = { x: (cw - bw) / 2, y: (ch - bh) / 2, w: bw, h: bh };
  const t = mk?.t?.kind === 'frame' && mk.t.frame.id === frame?.id ? mk.t : null;
  const parts = t ? t.dir.parts.filter((p) => p.frame === frame.id) : [];
  const dirId = t?.dir?.id ?? d?.id;
  const flip = useRef(null);
  const slotState = useIframeSlots({
    iframeRef: htmlRef,
    dirId,
    viewSlots: isHtml ? view.slots?.[dirId] : null,
    onSetSlot: varCtrl?.onSetSlot,
    onFlip: (next) => flip.current?.(next),
    slotNavRef: isHtml ? varCtrl?.slotNavRef : null,
    rev,
  });
  const fulfilled = new Set(g?.fulfilledNotes ?? []);
  const loaded = isHtml ? htmlReady : (!frame?.src || nat);

  const spots = useAgentSpots({ g, d: isHtml ? d : null, iframeRef: htmlRef, view, set, live: false, frameKeyNow: isHtml && d ? frameKey(d, frame) : null });
  const placing = usePlacing({ iframeRef: htmlRef, t, act: mk?.act, view, doc: mk?.doc });
  flip.current = placing.flipped;
  const onHtmlLoad = () => {
    setHtmlReady(true);
    attachBridge(htmlRef.current);
    slotState.syncLoad(htmlRef.current);
  };

  return (
    <>
      <div className="stage" data-zoom={z} data-testid="frame-stage" data-html={isHtml ? '' : undefined} data-comment={view.marking && t && !mk.act.readOnly ? '' : undefined} ref={ref} tabIndex={-1}>
        {W > 0 && (
          <div className="canvas" style={{ width: cw, height: ch }}>
            <div className="fbox" style={{ left: box.x, top: box.y, width: bw, height: bh, fontSize: Math.max(9, 18 * k), visibility: loaded || isHtml ? undefined : 'hidden' }}>
              {isHtml ? (
                <div className="fhtml-wrap">
                  <iframe
                    ref={htmlRef}
                    key={`${htmlSrc}#${rev}`}
                    className="fhtml"
                    src={htmlSrc}
                    title={frame.caption ?? d?.name ?? 'Frame'}
                    style={{ width: aw, height: ah, transform: `scale(${k})`, transformOrigin: '0 0' }}
                    onLoad={onHtmlLoad}
                    data-testid="frame-html"
                  />
                </div>
              ) : frame?.src
                ? <img className="fimg" src={fileUrl(frame.src)} alt={frame.caption ?? ''} draggable={false} decoding="async"
                    onLoad={(e) => setNat([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} onError={() => setNat([1280, 800])} />
                : <StandIn title={frame?.caption} body={frame?.shows} />}
              {t && loaded && (
                <MarkLayer
                  t={t} box={box} canvas={{ w: cw, h: ch }} view={view} act={mk.act} draft={mk.draft}
                  notes={marksOn(mk.doc, t, null, isHtml ? slotState.activeMap : null, isHtml ? fulfilled : null, isHtml ? (ab, strict) => placeNow(htmlRef.current, ab, strict) : null)}
                  parts={parts}
                  onPoint={isHtml ? placing.pick : (r) => mk.act.open(newComp(t, r))}
                  onBox={isHtml ? placing.draw : (r) => mk.act.open(newComp(t, r))}
                  onHover={isHtml ? placing.hover : undefined}
                  onWheel={isHtml ? placing.wheel : undefined}
                />
              )}
              {isHtml && loaded && d && <AgentLayer g={g} d={d} spots={spots} view={view} set={set} />}
              {isHtml && loaded && <SlotOutline state={slotState} justReady={varCtrl?.justReady} />}
            </div>
          </div>
        )}
      </div>
      <InDock>
        {isHtml && (slotState.slots.length > 0 || d?.slots?.length > 0) && (
          <SlotDock state={slotState} notes={dirNotes(mk?.doc, dirId)} onNote={placing.slotNote} readOnly={mk?.act.readOnly || !t} justReady={varCtrl?.justReady} />
        )}
        {caption && <span className="cap-t">{caption}</span>}
      </InDock>
      <InDock to="right">
        <span className="isl" role="group" aria-label="Frame size">
          <IconButton icon="zoomout" label={z ? `Zoom out: ${ZOOMS[z - 1].toLowerCase()}` : 'Zoom out'} disabled={z <= 0} onClick={() => set((v) => ({ ...v, zoom: Math.max(0, z - 1) }))} />
          <span className="zl" data-testid="zoom">{ZOOMS[z]}</span>
          <IconButton icon="zoomin" label={z < 2 ? `Zoom in: ${ZOOMS[z + 1].toLowerCase()}` : 'Zoom in'} disabled={z >= 2} onClick={() => set((v) => ({ ...v, zoom: Math.min(2, z + 1) }))} />
        </span>
        {view.card.t === 'item' && g.proto && <span className="isl"><OtherWay g={g} view={view} set={set} /></span>}
      </InDock>
    </>
  );
}

const dirNotes = (doc, dirId) => (doc?.notes ?? []).filter((n) => n.about?.direction === dirId && says(n));

// Placing a note on a real document (a live prototype or an HTML frame): a click takes the element
// under the pointer, a drag draws a box, and a variation's control takes the area it changes.
function usePlacing({ iframeRef, t, act, view, doc, live = false }) {
  const f = () => iframeRef.current;
  const place = (extra = {}) => ({ ...t.about, ...(live ? placeOf(f()) : {}), ...extra });
  const crop = (el, r) => cropLive(f(), el, r).catch(() => null);
  const compFor = (el) => {
    const { about } = describe(f(), el);
    const up = around(el);
    return {
      region: about.region, element: about.element, about: place(slotContextForElement(f(), el)), crop: crop(el, about.region),
      wider: up ? () => compFor(up) : null,
    };
  };
  const pick = (r, ev) => {
    if (!f()) return;
    const b = f().getBoundingClientRect();
    const el = elementAt(f(), ev ? ev.clientX : b.left + b.width / 2, ev ? ev.clientY : b.top + b.height / 2);
    if (el) { const { region, ...rest } = compFor(el); act.open(newComp(t, region, rest)); }
    else act.open(newComp(t, r, { about: place(slotContextForRegion(f(), r)), crop: crop(null, r) }));
  };
  const draw = (r) => {
    const hold = holdOn(f(), r);
    act.open(newComp(t, r, { about: place({ ...slotContextForRegion(f(), r), ...(hold ? { hold } : {}) }), crop: crop(null, r) }));
  };
  // A note on what varies: on the option showing, or on all of them.
  const scopesOf = (s) => {
    const about = (all) => place({ ...slotAboutFields(s, all), slot_area: true });
    return [{ id: 'one', label: s.options[s.index].label, about: about(false) }, { id: 'all', label: `All ${s.options.length}`, about: about(true) }];
  };
  const slotNote = (s) => {
    const scopes = scopesOf(s);
    act.open(newComp(t, s.region, { about: scopes[0].about, crop: crop(null, s.region), scopes }));
  };
  // Flipping with a note open: a note on that area follows to the option now showing, a note on
  // something inside it is saved, a note on all of them stays.
  const flipped = (s) => {
    const a = view.comp?.about;
    if (!a || a.slot !== s.id || a.slot_scope === 'all' || a.variant === s.active) return;
    if (a.slot_area && s.region && !view.comp.noteId) act.patchComp({ about: place({ ...slotAboutFields(s, false), slot_area: true }), region: s.region, scopes: scopesOf(s) }); else act.commit();
  };
  const hover = (e) => { const el = f() && elementAt(f(), e.clientX, e.clientY); return el ? { ...regionOf(el), label: labelFor(el) } : null; };
  const wheel = (e) => { if (f()) scrollAt(f(), e.clientX, e.clientY, e.deltaX, e.deltaY); };
  return { pick, draw, hover, wheel, slotNote, flipped };
}

// Only the list itself scrolls: scrollIntoView would move a drawer along with it.
const bringIn = (el) => { if (el) requestAnimationFrame(() => {
  let box = el.parentElement; while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY + getComputedStyle(box).overflowX)) box = box.parentElement;
  if (!box) return;
  const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (r.top < b.top) box.scrollTop += r.top - b.top - 8; else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  if (r.left < b.left) box.scrollLeft += r.left - b.left - 8; else if (r.right > b.right) box.scrollLeft += r.right - b.right + 8;
}); };

function placeOf(iframe) {
  const screen = screenOf(iframe);
  return { url: iframe.contentWindow.location.href, ...(screen != null ? { screen } : {}) };
}

// The nearest box around an element that is visibly bigger than it.
function around(el) {
  const r = el.getBoundingClientRect();
  for (let p = el.parentElement; p && !/^(HTML|BODY)$/.test(p.tagName); p = p.parentElement) {
    const q = p.getBoundingClientRect();
    if (q.width > r.width + 4 || q.height > r.height + 4) return p;
  }
  return null;
}

// Captured frames for a scenario or multi-frame sketch; labels wrap to two lines (chair top problem 5).
function Strip({ g, d, frames, scn, cur, set, doc }) {
  const said = agentNotes(g, d);
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current?.querySelector('[aria-current="true"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [cur?.id]);
  return (
    <div className="strip" ref={ref} data-testid="strip">
      {frames.map((f) => {
        const n = doc.notes.filter((x) => x.about?.frame === f.id && ((x.text ?? '').trim() || x.kind)).length;
        const lbl = (f.scenario == null ? (f.label ?? f.caption) : (f.caption ?? f.label)) ?? '';
        return (
          <button key={f.id} className="st" aria-current={f.id === cur.id} title={lbl}
            onClick={() => set((v) => showFrame(v, d.id, scn, f.id))}>
            <span className="st-th"><FrameImage frame={f} fit="cover" width={320} eager /><Counts mine={n} agents={said.filter((a) => onScreen(a, { key: frameKey(d, f) })).length} /></span>
            <span className="lb">{f.key && scn != null && <span className="key">key</span>}{lbl}</span>
          </button>
        );
      })}
    </div>
  );
}

// Normalize entries returned by window.gateDataProfiles() into { id, label, active }, dropping invalid objects.
function normalizeProfiles(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const p of raw) {
    let item = null;
    if (typeof p === 'string' && p.trim()) {
      item = { id: p, label: p, active: false };
    } else if (p && typeof p === 'object' && typeof p.id === 'string' && p.id.trim()) {
      const lbl = p.label != null && String(p.label).trim() ? String(p.label) : p.id;
      item = { id: p.id, label: lbl, active: !!p.active };
    }
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

// A live prototype, running on the board's own origin. It always looks unlike a captured frame (C6):
// a "Live" bar under it names the start it ran from, picks another, and restarts (C7).
// Two screen names made the same way, so that a difference means a different screen.
const family = (x) => x.replace(/\d+/g, '0').split('-')[0];

function LiveStage({ g, d, gr, view, set, mk, varCtrl }) {
  const start = currentStart(g, view);
  const k = `${view.card.dir}|${view.card.scn}`;
  const run = view.runs[k] ?? 0;
  const rev = g?.revision ?? 1;
  // Which copy of the prototype to show: as it is now, or the one a flip asks for. Every copy at the same
  // place shares it, so one takes over from another with the screen, the scroll and the data kept.
  const { loop = null, writing } = useLoop() ?? {};
  const base = loop ? '' : rev;
  const place = `${k}|${start?.hash ?? ''}|${run}|${base}`;
  const copy = (flip) => {
    const file = flipVersion(loop, flip, d.id)?.prototype;
    const ver = file ? '' : loop ? versionOf(loop, d.id) : rev > 1 ? String(rev) : '';
    const url = `${protoUrl(file ?? d.prototype)}${ver && ver !== '0' ? `?rev=${ver}` : ''}${start?.hash ?? ''}`;
    return { page: `${url}#${run}#${base}`, src: url, place, flip: flipKey(flip) };
  };
  const want = copy(view.flip);
  const on = useRef(want); // the copy on show
  const [, redraw] = useState(0);
  if (on.current.place !== place || on.current.page === want.page) on.current = want;
  const calm = useQuiet(useVoiceControl()) && !writing;
  // A round that lands waits for a note being written, a sentence being said or a choice being made; a flip doesn't.
  const held = on.current.page !== want.page && on.current.flip === want.flip && (!calm || view.flip?.kind === 'option');
  const { page, src } = on.current;
  const sides = !view.flip ? [] : view.flip.kind === 'round' ? ['before', 'after'].map((side) => ({ ...view.flip, side })) : ['now', ...(setOf(loop, view.flip.set)?.options.map((o) => o.key) ?? [])].map((key) => ({ ...view.flip, key }));
  const need = [on.current, ...(held ? [] : [want]), ...sides.map(copy)];
  const pages = useRef([]); // kept in one order: moving a frame in the page would load it again
  pages.current = [...pages.current.filter((p) => need.some((n) => n.page === p.page)), ...need.filter((n, i) => need.findIndex((x) => x.page === n.page) === i && !pages.current.some((p) => p.page === n.page))];
  const frames = useRef(new Map()), loaded = useRef(new Set());
  const [areas, setAreas] = useState(null); // what the last round changed, outlined for a moment
  const pointed = useRef(null);
  const frame = useRef(null);
  const [missing, setMissing] = useState(false);
  const asked = view.screens?.[k];
  const stage = useRef(null);
  const { w: W, h: H } = useSize(stage);
  // Notes open beside it: the design is shown smaller, not squeezed into another layout. (20: its margins, --gb-in twice)
  // On a phone a design made for a bigger window is shown whole, at that size: pinch to look closer.
  const big = usePhone() && !d.frames.some((f) => /phone|mobile/i.test(f.viewport ?? ''));
  const k0 = big && W > 0 ? Math.min(1, W / 1024) : view.panelCard && W > 0 ? Math.min(1, W / (innerWidth - 20)) : 1;
  // The screen the prototype says it's on, so its marks show only there (data-contract.md).
  const [now, setNow] = useState(null);
  // Live switchable data profiles (typical / empty / stress) exposed by hardened & F3 prototypes.
  const [profiles, setProfiles] = useState([]);
  const savedProfileRef = useRef(view.profiles?.[d.id] ?? null);
  savedProfileRef.current = view.profiles?.[d.id] ?? null;
  const activeProfile = (view.profiles?.[d.id] && profiles.some((p) => p.id === view.profiles[d.id]))
    ? view.profiles[d.id]
    : (profiles.find((p) => p.active)?.id ?? profiles[0]?.id ?? null);
  const [astray, setAstray] = useState(null); // the screen it opened on, when that isn't the one asked for
  const flip = useRef(null);
  const slotState = useIframeSlots({
    iframeRef: frame,
    dirId: d.id,
    viewSlots: view.slots?.[d.id],
    onSetSlot: varCtrl?.onSetSlot,
    onFlip: (next) => flip.current?.(next),
    slotNavRef: varCtrl?.slotNavRef,
    rev,
  });
  const fulfilled = new Set(g?.fulfilledNotes ?? []);

  useEffect(() => { setMissing(false); setNow(null); setProfiles([]); setAstray(null); setAreas(null); }, [place]);
  const latest = useRef(null);
  latest.current = { want, held, flip: view.flip };
  // The wanted copy is ready: put it where the owner is, then show it in the other's place.
  const takeOver = (p) => {
    const f = frames.current.get(p.page), old = frame.current;
    if (!f || f === old) return;
    putPlace(f, placeIn(old));
    const then = () => {
      const l = latest.current;
      if (l.want.page !== p.page || l.held || frames.current.get(p.page) !== f) return;
      const a = placeIn(old), b = placeIn(f);
      if (a && b && (Math.abs(a.y - b.y) > 1 || a.screen !== b.screen)) putPlace(f, a); // moved on meanwhile
      const round = l.flip?.kind === 'round' ? l.flip.round : null;
      let marks = null;
      if (round ? pointed.current !== round : !p.flip && !on.current.flip) { try { marks = changedAreas(old, f); } catch { /* not worth a stop */ } if (round) pointed.current = round; }
      frame.current = f; on.current = p;
      setAreas(marks?.length ? { at: p.page, list: marks } : null);
      connect(f, true);
      redraw((n) => n + 1);
    };
    requestAnimationFrame(() => requestAnimationFrame(then));
  };
  useEffect(() => { if (!held && want.page !== on.current.page && loaded.current.has(want.page)) takeOver(want); }, [want.page, held]);
  useEffect(() => { if (!areas) return undefined; const id = setTimeout(() => setAreas(null), 2600); return () => clearTimeout(id); }, [areas]);
  // Where the owner is now, known at once: a press in the bar goes by it (model/live.js pressFlip).
  const heard = (f) => {
    const s = screenOf(f);
    setNow(s);
    let key; try { key = screenKey(s || f.contentWindow.location.hash); } catch { return; }
    set((v) => (!key || (v.at?.dir === d.id && v.at.key === key) ? v : { ...v, at: { ...(v.at?.dir === d.id ? v.at : {}), dir: d.id, key } }));
  };
  const connect = (f, kept = false) => {
    try {
      const doc = f.contentDocument;
      if (doc?.title?.startsWith('404') || doc?.body?.textContent?.startsWith('{"error"')) setMissing(true);
      const screen = kept ? screenOf(f) : asked;
      const appliedScreen = kept || !!(screen && typeof f.contentWindow.gateApplyScreen === 'function');
      if (appliedScreen && !kept) f.contentWindow.gateApplyScreen(screen);
      if (typeof f.contentWindow.gateDataProfiles === 'function' && typeof f.contentWindow.gateSetDataProfile === 'function') {
        const list = normalizeProfiles(f.contentWindow.gateDataProfiles());
        if (list.length > 1) {
          setProfiles(list);
          const valid = new Set(list.map((p) => p.id));
          const fromGetter = typeof f.contentWindow.gateDataProfile === 'function' ? f.contentWindow.gateDataProfile() : null;
          const getterMatch = typeof fromGetter === 'string' && valid.has(fromGetter) ? fromGetter : null;
          const screenText = screenOf(f) ?? screen ?? '';
          const screenMatchRaw = /(?:^|[;?&])profile=([^;&]+)/.exec(screenText)?.[1] ?? null;
          const screenMatch = screenMatchRaw && valid.has(screenMatchRaw) ? screenMatchRaw : null;
          const defaultProfile = list.find((p) => p.active)?.id ?? list[0].id;
          const saved = savedProfileRef.current && valid.has(savedProfileRef.current) ? savedProfileRef.current : null;
          const currentInFrame = getterMatch ?? screenMatch ?? defaultProfile;
          let resolved;
          if (screen || kept) {
            if (appliedScreen) {
              // gateApplyScreen(screen) already restored the note's exact screen and profile (including
              // the default profile when screen omits profile=), so never clobber it with saved.
              resolved = currentInFrame;
            } else {
              const targetRaw = /(?:^|[;?&])profile=([^;&]+)/.exec(screen)?.[1] ?? null;
              const targetMatch = targetRaw && valid.has(targetRaw) ? targetRaw : null;
              resolved = targetMatch ?? defaultProfile;
              if (resolved !== currentInFrame) f.contentWindow.gateSetDataProfile(resolved);
            }
          } else if (saved) {
            resolved = saved;
            if (saved !== currentInFrame) f.contentWindow.gateSetDataProfile(saved);
          } else {
            resolved = currentInFrame;
          }
          set((v) => (v.profiles?.[d.id] === resolved ? v : { ...v, profiles: { ...(v.profiles ?? {}), [d.id]: resolved } }));
        }
      }
      attachBridge(f);
      slotState.syncLoad(f);
      const look = () => setTimeout(() => { if (frame.current === f) { heard(f); slotState.refresh(); } }, 30);
      playDemo(f);
      if (!doc.__gateLook) for (const ev of ['click', 'keyup', 'change', 'hashchange']) (ev === 'hashchange' ? f.contentWindow : doc).addEventListener(ev, look, true);
      doc.__gateLook = true;
      heard(f);
      if (kept) return;
      const want = !screen && start ? screenKey(start.hash) : null;
      setTimeout(() => {
        try { const got = screenKey(screenOf(f) || f.contentWindow.location.hash); setAstray(want && got && got !== want && family(got) === family(want) ? got : null); } catch { /* gone */ }
      }, 300);
    } catch { /* not ours to read */ }
  };
  const switchProfile = (id) => {
    const fr = frame.current;
    if (!fr || typeof fr.contentWindow?.gateSetDataProfile !== 'function') return;
    try {
      fr.contentWindow.gateSetDataProfile(id);
      set((v) => ({
        ...v,
        profiles: { ...(v.profiles ?? {}), [d.id]: id },
        ...(v.screens?.[k] ? { screens: { ...v.screens, [k]: null } } : {}),
      }));
      setTimeout(() => { setNow(screenOf(fr)); slotState.refresh(); }, 40);
    } catch { /* ignore */ }
  };
  const t = mk?.t?.kind === 'proto' ? mk.t : null;
  const f = () => frame.current;
  // The named fixture states act on the live prototype once it has loaded (s02-hover, s02-pick, s02-note).
  const [forced, setForced] = useState(null);
  const played = useRef(false);
  const playDemo = (fr) => {
    const dm = view.demo;
    if (!dm || played.current || !t) return;
    const el = fr.contentDocument.querySelector(dm.hover ?? dm.pick);
    if (!el) return;
    played.current = true;
    if (dm.hover) { setForced(regionOf(el)); return; }
    const info = describe(fr, el);
    const c = newComp(t, info.about.region, { text: dm.text ?? '', element: info.about.element, about: withPlace(info.about), crop: cropLive(fr, el, info.about.region).catch(() => null) });
    if (dm.save) mk.act.saveNow(c); else mk.act.open(c);
  };
  const withPlace = (about, extra = {}) => ({ ...t.about, url: about.url, ...(about.screen != null ? { screen: about.screen } : {}), ...extra });
  const spots = useAgentSpots({ g, d, iframeRef: frame, view, set, live: true });
  // The bar names the screen it's on now, not where it was started, once the two differ.
  const at = view.at?.dir === d.id ? view.at.key : null;
  const onNow = at && at !== screenKey(start?.hash)
    ? d.starts.find((s) => screenKey(s.hash) === at)?.caption ?? d.frames.find((f) => frameKey(d, f) === at)?.caption : null;
  const cur = d.starts.find((s) => screenKey(s.hash) === at && !/;/.test(s.hash)) ?? start;
  // Asked for one screen and got another: say so, rather than let the name in the bar be wrong.
  const wanted = !asked && start ? screenKey(start.hash) : null;
  const elsewhere = at && wanted && at !== wanted && family(at) === family(wanted);
  const startGroups = [...d.starts.reduce((m, s) => m.set(s.scenario, [...(m.get(s.scenario) ?? []), s]), new Map())];
  const placing = usePlacing({ iframeRef: frame, t, act: mk.act, view, doc: mk.doc, live: true });
  flip.current = placing.flipped;
  const picture = (s) => {
    const sg = d.groups.find((x) => x.scn === s.scenario);
    const key = screenKey(s.hash);
    const fr = sg?.frames.find((x) => frameKey(d, x) === key);
    return fr ? <span className="start-pic"><FrameImage frame={fr} fit="cover" width={320} eager /></span> : <span className="start-pic"><Icon name="play" /></span>;
  };
  // The Screens menu opens with its pictures already here.
  useEffect(() => preload(d.groups.flatMap((x) => x.frames).filter((f) => f.src && !isMissing(f.src)).map((f) => fileUrl(f.src, 320))), [d.id, rev]);
  // What it's about to show, until it does: a page is blank while it loads.
  const [ready, setReadyAt] = useReady(place);
  const setReady = () => setReadyAt(place);
  const first = screenKey(asked ?? start?.hash ?? '');
  const waiting = d.frames.find((x) => x.src && !isMissing(x.src) && frameKey(d, x) === first);
  return (
    <>
      {astray && astray === at && <div className="said" data-testid="astray">The prototype can't open at “{start.caption}”, so it started somewhere else.</div>}
      <div className="stage live-stage" data-testid="live-stage" ref={stage} data-comment={view.marking && t && !mk.act.readOnly ? '' : undefined}>
        {missing
          ? <p className="said">This prototype isn't where the gate says ({d.prototype}).</p>
          : (
            <div className="fbox live-box">
              {pages.current.map((p) => {
                const shown = p.page === page;
                return (
                  <iframe key={p.page} src={p.src} title={shown ? `${d.name}, live from ${start?.caption ?? 'its start'}` : ''} data-testid={shown ? 'proto' : 'proto-next'} data-shown={shown ? '' : undefined} aria-hidden={shown ? undefined : true} tabIndex={shown ? undefined : -1}
                    ref={(el) => { if (el) { frames.current.set(p.page, el); if (shown) frame.current = el; } else { frames.current.delete(p.page); if (!pages.current.some((x) => x.page === p.page)) loaded.current.delete(p.page); } }}
                    onLoad={(e) => {
                      loaded.current.add(p.page);
                      if (p.page !== on.current.page) { if (p.page === latest.current.want.page && !latest.current.held) takeOver(p); return; }
                      connect(e.currentTarget); requestAnimationFrame(() => requestAnimationFrame(() => setReady(p.page)));
                    }}
                    style={k0 < 1 ? { width: W / k0, height: H / k0, transform: `scale(${k0})`, transformOrigin: '0 0' } : undefined} />
                );
              })}
              {waiting && !on.current.flip && <div key={`until ${place}`} className="until" data-gone={ready ? '' : undefined} aria-hidden="true"><FrameImage frame={waiting} still under eager /></div>}
              {t && W > 0 && (
                <MarkLayer t={t} box={{ x: 0, y: 0, w: W, h: H }} canvas={{ w: W, h: H }} view={view} act={mk.act} draft={mk.draft}
                  notes={marksOn(loop ? { notes: mk.doc.notes.filter((n) => onThis(n, view.flip, loop)) } : mk.doc, t, now, slotState.activeMap, fulfilled, (ab, strict) => placeNow(frame.current, ab, strict))}
                  onPoint={placing.pick} onBox={placing.draw} onHover={placing.hover} onWheel={placing.wheel} forceHover={forced} />
              )}
              {W > 0 && <AgentLayer g={g} d={d} spots={spots} view={view} set={set} />}
              {W > 0 && <SlotOutline state={slotState} justReady={varCtrl?.justReady} />}
              {areas?.at === page && areas.list.map((r, i) => <div key={`${areas.at}${i}`} className="changed-at" data-testid="changed-at" aria-hidden="true" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />)}
            </div>
          )}
      </div>
      <FlipBar />
      <InDock to="right">
        <Running {...{ g, view, set, src, startGroups, cur, picture, profiles, activeProfile, switchProfile }} from={start?.caption ?? 'its start'} now={onNow ?? (elsewhere ? 'Another screen' : start?.caption ?? 'its start')}
          onStart={(hash) => set((v) => ({ ...v, starts: { ...v.starts, [k]: hash }, screens: { ...(v.screens ?? {}), [k]: null }, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 } }))}
          onRestart={() => set((v) => ({ ...v, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 }, screens: { ...(v.screens ?? {}), [k]: null } }))} />
      </InDock>
      <InDock>
        {(slotState.slots.length > 0 || d.slots.length > 0) && (
          <SlotDock state={slotState} notes={dirNotes(mk.doc, d.id)} onNote={placing.slotNote} readOnly={mk.act.readOnly} justReady={varCtrl?.justReady} />
        )}
      </InDock>
    </>
  );
}

// Whether the page at a place has been drawn. After three seconds it is taken as drawn.
function useReady(place) {
  const [at, set] = useState(null);
  useEffect(() => { const id = setTimeout(() => set(place), 3000); return () => clearTimeout(id); }, [place]);
  return [at === place, set];
}

// The idea to go on with: one press, and another to change one's mind.
function PickThis({ d }) {
  const l = useLoop();
  if (l?.mode !== 'ideas' || l.ro) return null;
  return <InDock to="right"><span className="isl"><PickButton d={d} quiet /></span></InDock>;
}
export function PickButton({ d, quiet, ...rest }) {
  const { store, doc, mode, ro } = useLoop();
  const on = pickOf(doc) === d.id;
  if (mode !== 'ideas' || (ro && !on)) return null;
  if (ro) return <span className="picked-b"><Icon name="check" />Picked</span>;
  return (
    <Button className="pickb" data-variant={on && !quiet ? 'solid' : undefined} aria-pressed={on} data-testid="pick-this" aria-label={on ? `Picked: ${d.name}` : `Pick ${d.name}`} disabled={doc.submitted}
      onClick={() => (on ? store.removePick(PICK) : store.putPick(PICK, d.id))} {...rest}>{on ? <><Icon name="check" />Picked</> : 'Pick this one'}</Button>
  );
}

// The running prototype: start it over, or open its screens. The menu also holds what data it runs on
// and the other ways to look at it. `now` is the screen it's on.
function Running({ g, view, set, src, from, now, startGroups, cur, picture, profiles, activeProfile, switchProfile, onStart, onRestart }) {
  const [open, setOpen] = useState(false);
  useEffect(() => onBridge((e) => { if (e.type === 'click') setOpen(false); }), []);
  const did = (fn) => () => { setOpen(false); fn(); };
  const here = startGroups.find(([scn]) => scn === view.card.scn), rest = startGroups.filter((x) => x !== here);
  const screens = (list) => list.map((s) => (
    <button key={s.hash} className="start-item" aria-current={s === cur ? 'true' : undefined} ref={s === cur ? bringIn : undefined} onClick={did(() => onStart(s.hash))}>
      {picture(s)}<span>{s.caption}</span>
    </button>
  ));
  return (
    <div className="isl">
      <IconButton icon="restart" label={`Start over, from “${from}”`} tip="Start over" onClick={onRestart} data-testid="restart" />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className="dk start-b" data-testid="start" data-now={now} data-profile={profiles.length > 1 ? activeProfile : undefined} aria-label={`Screens of the prototype, now “${now}”`}><Icon name="frames" /><span>Screens</span><Icon name="down" /></PopoverTrigger>
        <PopoverContent className="pop run-pop" align="center" sideOffset={10} data-testid="running">
          <PopoverTitle className="sr">Screens</PopoverTitle>
          {profiles.length > 1 && (
            <section data-testid="profile-switch" data-profile={activeProfile}>
              <h3>Sample data</h3>
              <div className="ways" role="radiogroup" aria-label="Sample data">
                {profiles.map((pr) => <button key={pr.id} role="radio" className="prof-b" data-profile={pr.id} aria-checked={activeProfile === pr.id} onClick={did(() => switchProfile(pr.id))}><span className="way-c">{activeProfile === pr.id && <Icon name="check" />}</span>{pr.label}</button>)}
              </div>
            </section>
          )}
          {here && <section><h3>Go to a screen</h3>{screens(here[1])}</section>}
          {rest.length > 0 && (
            <details open={!here || undefined}>
              <summary>Screens in other scenarios</summary>
              {rest.map(([scn, list]) => <section key={scn}><h3>{g.scenarioShort(scn)}</h3>{screens(list)}</section>)}
            </details>
          )}
          <section className="ways">
            <OtherWay g={g} view={view} set={set} />
            <a href={src} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}><span className="way-c"><Icon name="external16" /></span>Open the prototype in a new tab</a>
          </section>
        </PopoverContent>
      </Popover>
    </div>
  );
}

// Calibration: both screens of a pair at a size the owner can judge, "This one" above each (F1).
// A pick moves straight on to the next pair, with an Undo toast that takes it back and returns to
// that pair (m13); the same pick clicked again also takes it back. The reason field sits under the pair, so it's always in reach.
function PairBody({ g, view, set, state, store, voice }) {
  const i = g.pairs.findIndex((x) => x.id === view.card.pair);
  const p = g.pairs[i];
  const pick = state.doc.picks.find((x) => x.pair === p.id)?.pick;
  const reason = state.doc.notes.find((n) => n.about?.pair === p.id && n.about?.reason);
  const ro = state.readOnly;
  const choose = (s) => {
    if (pick === s) { store.removePick(p.id); return; }
    voice?.recordPick(p.id, s);
    store.putPick(p.id, s);
    if (reason) store.putNote(reason.id, { about: { ...reason.about, side: s } });
    if (i < g.pairs.length - 1) {
      const toast = { text: `Pair ${i + 1}: picked ${s.toUpperCase()}, ${p[s].caption}.`, unpick: { pair: p.id, was: pick ?? null } };
      set((v) => ({ ...step(g, v, 1), toast }));
    }
  };
  return (
    <div className="pairw">
      <div className="pair2">
        {['a', 'b'].map((s) => (
          <div key={s} className="pside" data-side={s} data-picked={pick === s || undefined}>
            <div className="phd">
              <b>{s.toUpperCase()}</b><span className="lbl" title={p[s].caption}>{p[s].caption}</span><span className="spacer" />
              {ro ? (pick === s ? <b>Picked</b> : null) : (
                <Button data-variant={pick === s ? 'solid' : undefined} aria-pressed={pick === s} data-testid={`pick-${s}`}
                  title={pick === s ? 'Click to unpick' : undefined} onClick={() => choose(s)}>
                  {pick === s ? <><Icon name="check" />Picked</> : 'This one'}
                </Button>
              )}
            </div>
            <div className="stage pstage"><div className="stage-in"><FrameImage frame={{ src: p[s].src, caption: p[s].caption, shows: p[s].shows }} width={0} eager /></div></div>
          </div>
        ))}
      </div>
      <div className="preason" data-testid="reason">
        {ro ? (reason?.text?.trim() ? <p className="ro-text"><span className="muted">Why:</span> {reason.text}</p> : null) : (
          <NoteText key={p.id} id={reason?.id ?? `r-${p.id}`} text={reason?.text} store={store} label="Why, if you like" placeholder="Why, if you like" mic
            patch={{ about: { pair: p.id, side: pick ?? null, reason: true } }} onEmpty={() => reason && store.removeNote(reason.id)} />
        )}
      </div>
    </div>
  );
}

export { keyOf };
