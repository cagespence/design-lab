import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { fileUrl, protoUrl } from '../data/api.js';
import { counts } from '../data/feedback.js';
import { dirById, groupOf, keyOf } from '../model/gate.js';
import { canStep, close, currentFrame, currentStart, effMode, navList, navPos, open, showFrame, step, ZOOMS } from '../model/view.js';
import { marksOn, newComp, targetOf } from '../model/marks.js';
import { answered, answerOf } from '../model/notes.js';
import { cropLive } from '../pick/crop.js';
import { describe, elementAt, regionOf, screenOf, scrollAt } from '../pick/picker.js';
import { slotContextForElement, slotContextForRegion } from '../pick/slots.js';
import { Across } from './Across.jsx';
import { MarkLayer } from './Marks.jsx';
import { Pick } from './Grid.jsx';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { InfoPopover } from './InfoPopover.jsx';
import { NoteText } from './NoteText.jsx';
import { SlotLayer, useIframeSlots, VariationsAction } from './Slots.jsx';
import { FrameImage, StandIn } from './Thumb.jsx';
import { VoiceControls } from './VoiceBar.jsx';

// The fullscreen view over the dimmed grid, like Mobbin's flow view (C2, D34). It covers the header
// too (chair defect 4). One slim bar: Back, what this is, the switch, one stepper, the notes.
export function Card({ g, view, set, state, store, panel, act, draft, voice, varCtrl }) {
  const c = view.card;
  const d = c.dir ? dirById(g, c.dir) : null;
  const L = navList(g, view);
  const p = navPos(g, view);
  const label = (x) => itemLabel(g, x);
  const backTo = view.back ? (view.back.t === 'across' ? 'every direction' : view.back.t === 'item' ? dirById(g, view.back.dir)?.name : g.words.items) : g.words.items;
  const n = counts(state.doc);
  // The judges' questions about this direction, beside the count (E1).
  const qs = d ? g.questions.filter((q) => (q.directions ?? []).includes(d.id)) : [];
  const qOpen = qs.filter((q) => !answered(answerOf(state.doc, q.id))).length;
  const t = targetOf(g, view);
  const canComment = !act.readOnly && (c.t === 'item' || c.t === 'sketch');
  const mk = { t, act, draft, doc: state.doc };

  let title;
  if (c.t === 'pair') { const i = g.pairs.findIndex((x) => x.id === c.pair); title = <b className="t-main">{i + 1}. {g.pairs[i].question}</b>; }
  else if (c.t === 'across') title = <><b className="t-main">{g.hero.includes(c.scn) && <Icon name="star" className="hero" />}{g.scenarioName(c.scn)}</b><span className="t-sub">in every direction</span></>;
  else title = <><b className="t-main" data-testid="card-dir">{d.name}</b>{c.t === 'sketch' && d.pitch && <span className="t-sub">{d.pitch}</span>}{c.t === 'item' && d.stance && <span className="t-sub">{d.stance}</span>}{d.pick && <Pick />}</>;

  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-label={label(c)} data-testid="card">
      <section className="card" data-kind={c.t} data-commenting={view.marking ? '' : undefined}>
        <div className="cbar">
          <Button className="backb" onClick={() => set((v) => close(v))} title="Back (Esc)" aria-label={`Back to ${backTo}`} data-testid="back">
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
          {c.t === 'item' && g.dirs.length >= 2 && (
            <IconButton icon="across" label="This scenario in every direction" data-testid="to-across"
              onClick={() => set((v) => open(v, { t: 'across', scn: c.scn }, v.card))} />
          )}
          {canComment && (
            <Button className="cmb" aria-pressed={view.marking} aria-label="Comment" data-testid="comment" onClick={() => act.toggle()}
              title={view.marking ? 'Stop commenting (Esc)' : 'Comment: click or drag on the design'}>
              <Icon name="addcomment" /><span>Comment</span>
            </Button>
          )}
          {!act.readOnly && <VariationsAction g={g} doc={state.doc} varStatus={varCtrl?.status} onRequest={varCtrl?.request} readOnly={act.readOnly} requesting={varCtrl?.requesting} prefix="card" />}
          {!act.readOnly && <VoiceControls voice={voice} prefix="card" />}
          <Button className="count-b" aria-pressed={view.panelCard} data-testid="card-count"
            aria-label={`${view.panelCard ? 'Hide' : 'Show'} your notes (${n.notes})${qs.length ? `, ${qOpen} questions to answer` : ''}`} title={`${view.panelCard ? 'Hide' : 'Show'} your notes`}
            onClick={() => set((v) => ({ ...v, panelCard: !v.panelCard }))}>
            <Icon name="notes" /><span data-count="notes">{n.notes}</span>
            {qs.length > 0 && <span className="count-q" data-count="questions" title={`${qOpen} of ${qs.length} questions about this direction still open`}>· {qOpen ? `${qOpen} to answer` : 'answered'}</span>}
          </Button>
          <IconButton icon="close" label="Close (Esc)" onClick={() => set((v) => close(v, true))} data-testid="close" />
        </div>
        <div className="cbody">
          {c.t === 'across' ? <Across g={g} view={view} set={set} doc={state.doc} />
            : c.t === 'pair' ? <PairBody g={g} view={view} set={set} state={state} store={store} voice={voice} />
            : <ItemBody g={g} view={view} set={set} doc={state.doc} mk={mk} varCtrl={varCtrl} />}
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

function ItemBody({ g, view, set, doc, mk, varCtrl }) {
  const c = view.card;
  const d = dirById(g, c.dir);
  if (c.t === 'sketch') {
    const f = currentFrame(g, view) ?? d.frames[0];
    const multi = d.frames.length > 1;
    const i = multi ? d.frames.indexOf(f) : 0;
    const cap = multi
      ? <><span>{i + 1} of {d.frames.length}</span><span className="dot">·</span><span className="ct">{f.label ?? f.caption}</span>{f.shows ? <><span className="dot">·</span><span className="muted">{f.shows}</span></> : null}</>
      : f.shows;
    return (
      <>
        <FrameStage g={g} d={d} frame={f} view={view} set={set} caption={cap} mk={mk} varCtrl={varCtrl} />
        {multi && <Strip d={d} frames={d.frames} scn={null} cur={f} set={set} doc={doc} />}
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
  const i = gr.frames.indexOf(f);
  return (
    <>
      {said}
      <FrameStage g={g} d={d} frame={f} view={view} set={set} mk={mk} varCtrl={varCtrl}
        caption={<><span className="scn-name">{g.scenarioName(c.scn)}</span><span className="dot">·</span><span>{i + 1} of {gr.frames.length}</span><span className="dot">·</span>{f.key && <span className="key" title="A key frame: the builder says it carries the idea">key</span>}<span className="ct">{f.caption}</span></>} />
      <Strip d={d} frames={gr.frames} scn={gr.scn} cur={f} set={set} doc={doc} />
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
  const rev = g?.revision ?? 1;
  const htmlSrc = isHtml ? `${protoUrl(frame.html)}${rev > 1 ? `?rev=${rev}` : ''}` : null;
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
  const slotState = useIframeSlots({
    iframeRef: htmlRef,
    dirId,
    viewSlots: isHtml ? view.slots?.[dirId] : null,
    onSetSlot: varCtrl?.onSetSlot,
    slotNavRef: isHtml ? varCtrl?.slotNavRef : null,
    rev,
  });
  const fulfilled = new Set(g?.fulfilledNotes ?? []);
  const loaded = isHtml ? htmlReady : (!frame?.src || nat);

  const onHtmlLoad = () => {
    setHtmlReady(true);
    slotState.syncLoad(htmlRef.current);
  };
  const pickHtml = (r, ev) => {
    const f = htmlRef.current;
    if (!f) { mk.act.open(newComp(t, r)); return; }
    const b = f.getBoundingClientRect();
    const el = elementAt(f, ev ? ev.clientX : b.left + b.width / 2, ev ? ev.clientY : b.top + b.height / 2);
    if (!el) {
      const slotCtx = slotContextForRegion(f, r);
      mk.act.open(newComp(t, r, { about: { ...t.about, ...slotCtx }, crop: cropLive(f, null, r).catch(() => null) }));
      return;
    }
    const info = describe(f, el);
    const slotCtx = slotContextForElement(f, el);
    mk.act.open(newComp(t, info.about.region, {
      element: info.about.element,
      about: { ...t.about, ...slotCtx },
      crop: cropLive(f, el, info.about.region).catch(() => null),
    }));
  };
  const drawHtml = (r) => {
    const f = htmlRef.current;
    const slotCtx = f ? slotContextForRegion(f, r) : {};
    mk.act.open(newComp(t, r, {
      about: { ...t.about, ...slotCtx },
      ...(f ? { crop: cropLive(f, null, r).catch(() => null) } : {}),
    }));
  };
  const hoverHtml = (e) => {
    const f = htmlRef.current;
    if (!f) return null;
    const el = elementAt(f, e.clientX, e.clientY);
    return el ? regionOf(el) : null;
  };
  const wheelHtml = (e) => { if (htmlRef.current) scrollAt(htmlRef.current, e.clientX, e.clientY, e.deltaX, e.deltaY); };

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
                  notes={marksOn(mk.doc, t, null, isHtml ? slotState.activeMap : null, isHtml ? fulfilled : null)}
                  parts={parts}
                  onPoint={isHtml ? pickHtml : (r) => mk.act.open(newComp(t, r))}
                  onBox={isHtml ? drawHtml : (r) => mk.act.open(newComp(t, r))}
                  onHover={isHtml ? hoverHtml : undefined}
                  onWheel={isHtml ? wheelHtml : undefined}
                />
              )}
              {isHtml && loaded && slotState.mounted.length > 0 && (
                <SlotLayer
                  slots={slotState.slots}
                  box={{ x: 0, y: 0, w: bw, h: bh }}
                  hoveredSlot={slotState.hoveredSlot}
                  focusedSlot={slotState.focusedSlot}
                  onHoverPill={slotState.setPillHover}
                  onFocusSlot={slotState.setFocusedSlot}
                  onStep={slotState.stepSlot}
                  justReady={varCtrl?.justReady}
                />
              )}
            </div>
          </div>
        )}
      </div>
      <div className="cap">
        <span className="cap-t">{caption}</span>
        {isHtml && slotState.mounted.length > 0 && (
          <span className="var-hint" data-testid="var-hint" title="Hover a highlighted component or press [ / ] to flip variations">
            <Icon name="k-variations" />
            {slotState.mounted.length} {slotState.mounted.length === 1 ? 'variation' : 'variations'} · [ / ]
          </span>
        )}
        <span className="zm" role="group" aria-label="Frame size">
          <IconButton icon="zoomout" label={z ? `Zoom out: ${ZOOMS[z - 1].toLowerCase()}` : 'Zoom out'} disabled={z <= 0} onClick={() => set((v) => ({ ...v, zoom: Math.max(0, z - 1) }))} />
          <span className="zl" data-testid="zoom">{ZOOMS[z]}</span>
          <IconButton icon="zoomin" label={z < 2 ? `Zoom in: ${ZOOMS[z + 1].toLowerCase()}` : 'Zoom in'} disabled={z >= 2} onClick={() => set((v) => ({ ...v, zoom: Math.min(2, z + 1) }))} />
        </span>
      </div>
    </>
  );
}

// Captured frames for a scenario or multi-frame sketch; labels wrap to two lines (chair top problem 5).
function Strip({ d, frames, scn, cur, set, doc }) {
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
            <span className="st-th"><FrameImage frame={f} fit="cover" />{n > 0 && <span className="cnt">{n}</span>}</span>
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
function LiveStage({ g, d, gr, view, set, mk, varCtrl }) {
  const start = currentStart(g, view);
  const k = `${view.card.dir}|${view.card.scn}`;
  const run = view.runs[k] ?? 0;
  const rev = g?.revision ?? 1;
  const src = `${protoUrl(d.prototype)}${rev > 1 ? `?rev=${rev}` : ''}${start?.hash ?? ''}`;
  const frame = useRef(null);
  const [missing, setMissing] = useState(false);
  const screen = view.screens?.[k];
  const stage = useRef(null);
  const { w: W, h: H } = useSize(stage);
  // The screen the prototype says it's on, so its marks show only there (data-contract.md).
  const [now, setNow] = useState(null);
  // Live switchable data profiles (typical / empty / stress) exposed by hardened & F3 prototypes.
  const [profiles, setProfiles] = useState([]);
  const savedProfileRef = useRef(view.profiles?.[d.id] ?? null);
  savedProfileRef.current = view.profiles?.[d.id] ?? null;
  const activeProfile = (view.profiles?.[d.id] && profiles.some((p) => p.id === view.profiles[d.id]))
    ? view.profiles[d.id]
    : (profiles.find((p) => p.active)?.id ?? profiles[0]?.id ?? null);
  const slotState = useIframeSlots({
    iframeRef: frame,
    dirId: d.id,
    viewSlots: view.slots?.[d.id],
    onSetSlot: varCtrl?.onSetSlot,
    slotNavRef: varCtrl?.slotNavRef,
    rev,
  });
  const fulfilled = new Set(g?.fulfilledNotes ?? []);

  useEffect(() => { setMissing(false); setNow(null); setProfiles([]); }, [src, run, rev]);
  const onLoad = () => {
    const f = frame.current;
    try {
      const doc = f.contentDocument;
      if (doc?.title?.startsWith('404') || doc?.body?.textContent?.startsWith('{"error"')) setMissing(true);
      const appliedScreen = !!(screen && typeof f.contentWindow.gateApplyScreen === 'function');
      if (appliedScreen) f.contentWindow.gateApplyScreen(screen);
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
          if (screen) {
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
      slotState.syncLoad(f);
      const look = () => setTimeout(() => { setNow(screenOf(f)); slotState.refresh(); }, 30);
      playDemo(f);
      for (const ev of ['click', 'keyup', 'change', 'hashchange']) (ev === 'hashchange' ? f.contentWindow : doc).addEventListener(ev, look, true);
      setNow(screenOf(f));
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
  // Comment mode: a click picks the element under the pointer (D2, D37); a drag draws a box.
  const pick = (r, ev) => {
    const b = f().getBoundingClientRect();
    const el = elementAt(f(), ev ? ev.clientX : b.left + b.width / 2, ev ? ev.clientY : b.top + b.height / 2);
    if (!el) return;
    const info = describe(f(), el);
    const slotCtx = slotContextForElement(f(), el);
    mk.act.open(newComp(t, info.about.region, { element: info.about.element, about: withPlace(info.about, slotCtx), crop: cropLive(f(), el, info.about.region).catch(() => null) }));
  };
  const drawn = (r) => {
    const about = { url: f().contentWindow.location.href, screen: screenOf(f()) };
    const slotCtx = slotContextForRegion(f(), r);
    mk.act.open(newComp(t, r, { about: withPlace(about, slotCtx), crop: cropLive(f(), null, r).catch(() => null) }));
  };
  const hover = (e) => { const el = elementAt(f(), e.clientX, e.clientY); return el ? regionOf(el) : null; };
  const wheel = (e) => scrollAt(f(), e.clientX, e.clientY, e.deltaX, e.deltaY);
  const picture = (s) => {
    const sg = d.groups.find((x) => x.scn === s.scenario);
    const fr = sg?.frames.find((x) => x.key) ?? sg?.frames[0];
    return fr ? <span className="start-pic"><FrameImage frame={fr} fit="cover" /></span> : <span className="start-pic"><Icon name="play" /></span>;
  };
  return (
    <>
      <div className="stage live-stage" data-testid="live-stage" ref={stage} data-comment={view.marking && t && !mk.act.readOnly ? '' : undefined}>
        {missing
          ? <p className="said">This prototype isn't where the gate says ({d.prototype}).</p>
          : (
            <div className="fbox live-box">
              <iframe ref={frame} key={`${src}#${run}#${rev}`} src={src} title={`${d.name}, live from ${start?.caption ?? 'its start'}`} onLoad={onLoad} data-testid="proto" />
              {t && W > 0 && (
                <MarkLayer t={t} box={{ x: 0, y: 0, w: W, h: H }} canvas={{ w: W, h: H }} view={view} act={mk.act} draft={mk.draft}
                  notes={marksOn(mk.doc, t, now, slotState.activeMap, fulfilled)} onPoint={pick} onBox={drawn} onHover={hover} onWheel={wheel} forceHover={forced} />
              )}
              {W > 0 && slotState.mounted.length > 0 && (
                <SlotLayer
                  slots={slotState.slots}
                  box={{ x: 0, y: 0, w: W, h: H }}
                  hoveredSlot={slotState.hoveredSlot}
                  focusedSlot={slotState.focusedSlot}
                  onHoverPill={slotState.setPillHover}
                  onFocusSlot={slotState.setFocusedSlot}
                  onStep={slotState.stepSlot}
                  justReady={varCtrl?.justReady}
                />
              )}
            </div>
          )}
      </div>
      <div className="live-bar">
        <span className="live-tag"><Icon name="play" />Live</span>
        <span className="from">from</span>
        <Menu onAction={(hash) => set((v) => ({ ...v, starts: { ...v.starts, [k]: hash }, screens: { ...(v.screens ?? {}), [k]: null }, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 } }))}>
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
          onClick={() => set((v) => ({ ...v, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 }, screens: { ...(v.screens ?? {}), [k]: null } }))} />
        {profiles.length > 1 && (
          <div className="profile-switch" role="group" aria-label="Sample data profile" data-testid="profile-switch">
            <span className="from">data</span>
            {profiles.map((pr) => (
              <button key={pr.id} type="button" className="prof-b" aria-pressed={activeProfile === pr.id} data-profile={pr.id}
                onClick={() => switchProfile(pr.id)}>
                {pr.label}
              </button>
            ))}
          </div>
        )}
        {slotState.mounted.length > 0 && (
          <span className="var-hint" data-testid="var-hint" title="Hover a highlighted component or press [ / ] to flip variations">
            <Icon name="k-variations" />
            {slotState.mounted.length} {slotState.mounted.length === 1 ? 'variation' : 'variations'} · [ / ]
          </span>
        )}
        <span className="spacer" />
        <IconButton icon="external" label="Open the prototype on its own page" render={<a href={src} target="_blank" rel="noreferrer" />}/>
      </div>
    </>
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
                  title={pick === s ? 'Picked. Click again to take it back' : undefined} onClick={() => choose(s)}>
                  {pick === s ? <><Icon name="check" />Picked</> : 'This one'}
                </Button>
              )}
            </div>
            <div className="stage pstage"><div className="stage-in"><FrameImage frame={{ src: p[s].src, caption: p[s].caption, shows: p[s].shows }} eager /></div></div>
          </div>
        ))}
      </div>
      <div className="preason" data-testid="reason">
        {ro ? (reason?.text?.trim() ? <p className="ro-text"><span className="muted">Why:</span> {reason.text}</p> : null) : (
          <NoteText key={p.id} id={reason?.id ?? `r-${p.id}`} text={reason?.text} store={store} label="Why, if you like" placeholder="Why, if you like"
            patch={{ about: { pair: p.id, side: pick ?? null, reason: true } }} onEmpty={() => reason && store.removeNote(reason.id)} />
        )}
      </div>
    </div>
  );
}

export { keyOf };
