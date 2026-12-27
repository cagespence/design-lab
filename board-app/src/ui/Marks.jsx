import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import { Textarea } from '@ui-sdk/react/textarea';
import { compSub, compTitle, dragRegion, IDEA_KINDS, isBox, KIND_ORDER, KINDS, placeBeside, says } from '../model/marks.js';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { useMeter, useVoiceControl } from '../voice/context.js';
import { useLoop } from './Loop.jsx';
import { NoteLoop } from './LoopRecord.jsx';
import { MicButton } from './VoiceBar.jsx';

const pct = (r) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
const HANDLES = ['nw', 'ne', 'sw', 'se'];

// The marks on the design, over the frame or the live prototype (spec 4.3). In comment mode a sheet
// covers the design: a click places a point (or, on a live prototype, picks the element under it),
// a drag draws a box. A saved box selects with a click, moves by its body and resizes by its four
// corners (D25). Outside comment mode the design works as normal and the numbers still open notes.
//
// t       the target (model/marks.js targetOf)
// box     the design's box in canvas pixels { x, y, w, h }; canvas { w, h }
// onPoint(region, event), onBox(region): what a click and a drag on the sheet do
// onHover(event) → a region to outline, or null (live prototypes)
export function MarkLayer({ t, box, canvas, view, act, notes, parts = [], onPoint, onBox, onHover, onWheel, draft, forceHover }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [drawing, setDrawing] = useState(null);
  const [moving, setMoving] = useState(null);
  const [hover, setHover] = useState(forceHover ?? null);
  const [fan, setFan] = useState(null); // the corner whose notes are all shown
  useEffect(() => { if (forceHover) setHover(forceHover); }, [forceHover]);
  // Comment mode, or ⌥ held: a click now places a note instead of using the design.
  const marking = (view.marking || view.alt) && !act.readOnly;
  const comp = view.comp?.tkey === t.key ? view.comp : null;
  useEffect(() => { if (!marking) setHover(null); }, [marking]);

  const frac = (e) => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const regionOf = (id) => (id === 'new' || comp?.noteId === id ? comp.region : notes.find((n) => n.id === id)?.about.region);

  function down(e) {
    if (e.button !== 0 || !marking) return;
    if (e.target.closest('.kinds, .pin, .ptag, .notecard')) return;
    const hnd = e.target.closest('[data-h]');
    const bm = e.target.closest('.boxm');
    const p0 = frac(e);
    if (hnd || bm) {
      const nid = (hnd ?? bm).dataset.nid;
      const r0 = regionOf(nid);
      if (!r0) return;
      drag.current = { mode: hnd ? 'resize' : 'move', h: hnd?.dataset.h, nid, p0, c0: [e.clientX, e.clientY], r0, moved: false };
    } else if (e.target.closest('.hit')) {
      drag.current = { mode: 'draw', p0, c0: [e.clientX, e.clientY], moved: false };
    } else return;
    e.preventDefault();
    const move = (ev) => {
      const d = drag.current; if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.c0[0], ev.clientY - d.c0[1]) < 5) return;
      d.moved = true;
      const p = frac(ev);
      if (d.mode === 'draw') {
        setHover(null);
        setDrawing({ x: Math.min(p[0], d.p0[0]), y: Math.min(p[1], d.p0[1]), w: Math.abs(p[0] - d.p0[0]), h: Math.abs(p[1] - d.p0[1]) });
      } else {
        d.r = dragRegion(d.r0, d.mode, d.h, p[0] - d.p0[0], p[1] - d.p0[1]);
        setMoving({ nid: d.nid, region: d.r });
      }
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      const d = drag.current; drag.current = null;
      setDrawing(null); setMoving(null);
      if (!d) return;
      const p = frac(ev);
      const cl = (v) => Math.max(0, Math.min(1, v));
      if (d.mode === 'draw') {
        const big = d.moved && Math.abs(ev.clientX - d.c0[0]) > 8 && Math.abs(ev.clientY - d.c0[1]) > 8;
        if (big) {
          const x1 = cl(Math.min(p[0], d.p0[0])), y1 = cl(Math.min(p[1], d.p0[1]));
          onBox({ x: x1, y: y1, w: cl(Math.max(p[0], d.p0[0])) - x1, h: cl(Math.max(p[1], d.p0[1])) - y1 });
        } else onPoint({ x: cl(p[0]), y: cl(p[1]), w: 0, h: 0 }, ev);
        return;
      }
      if (!d.moved) { if (d.nid !== 'new' && comp?.noteId !== d.nid) act.select(d.nid); return; }
      act.moveTo(t, d.nid, d.r ?? d.r0);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  const hovering = (e) => { if (marking && onHover && !drag.current) setHover(onHover(e)); };
  const key = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onPoint({ x: 0.5, y: 0.5, w: 0, h: 0 }, null);
  };

  const shown = notes.map((n) => {
    const editing = comp?.noteId === n.id;
    const region = moving?.nid === n.id ? moving.region : editing ? comp.region : n.about.region;
    const kind = editing ? comp.kind : n.kind ?? 'note';
    return { n, region, kind, editing };
  });
  const corners = new Map();
  for (const x of shown) { const k = `${Math.round(x.region.x * 120)}|${Math.round(x.region.y * 80)}`; x.k = k; x.nth = corners.get(k) ?? 0; corners.set(k, x.nth + 1); }
  // More than three on one thing fold into two and a count, which opens the rest.
  const folded = (x) => corners.get(x.k) > 3 && fan !== x.k && x.nth > 1 && !x.editing && view.flash !== x.n.id && view.sel !== x.n.id;

  return (
    <div className="marks" ref={ref} data-marking={marking ? '' : undefined} onPointerDown={down} onPointerMove={hovering}
      onPointerLeave={() => setHover(null)} onWheel={marking && onWheel ? (e) => { onWheel(e); setHover(onHover?.(e) ?? null); } : undefined}>
      {marking && <div className="hit" role="button" tabIndex={0} aria-label="Place a note: click a spot, or drag a box" data-testid="hit" onKeyDown={key} />}
      {parts.filter((p) => p.region).map((p) => (
        <div key={p.id} className="partr" style={pct(p.region)}>
          <button className="ptag" data-testid="part-tag" title={act.readOnly ? 'A named part' : 'Add a note on this part'} disabled={act.readOnly}
            onClick={() => act.part(t, p)}>{p.name}</button>
        </div>
      ))}
      {shown.map((x) => {
        const { n, region, kind, editing, nth } = x;
        const fold = folded(x);
        if (fold && nth > 2) return null;
        const over = nth ? { marginLeft: `${nth * 1.625}rem` } : undefined;
        const label = `Note ${n.number}${isBox(region) && kind !== 'note' ? `, ${KINDS[kind].label.toLowerCase()}` : ''}: ${n.text ? n.text.slice(0, 80) : 'no words'}`;
        const flash = view.flash === n.id ? ' flash' : '';
        const more = corners.get(x.k) - 2;
        const pin = fold ? <button className="pin more" data-testid="pin-more" aria-label={`${more} more notes here`} title={`${more} more notes here`} onClick={() => setFan(x.k)}
          style={isBox(region) ? undefined : { position: 'absolute', translate: '0 -100%', left: `${region.x * 100}%`, top: `${region.y * 100}%`, ...over }}>+{more}</button>
          : <button className={`pin${isBox(region) ? '' : ' pt'}${flash}`} data-nid={n.id} data-testid="pin" aria-label={label} title={label}
          style={isBox(region) ? undefined : { left: `${region.x * 100}%`, top: `${region.y * 100}%`, ...over }}
          onClick={() => act.edit(t, n)}>{n.number}</button>;
        if (!isBox(region)) return <span key={n.id}>{pin}</span>;
        const sel = view.sel === n.id && marking && !editing;
        return (
          <div key={n.id} className={`boxm${sel || editing ? ' sel' : ''}${flash}`} data-kind={kind} data-nid={n.id} data-testid="box" style={pct(region)}>
            <span className="tag" style={over}>{pin}{kind !== 'note' && <span className="kic" title={KINDS[kind].label}><Icon name={`k-${kind}`} /></span>}</span>
            {sel && <Kinds value={kind} onPick={(k) => act.setKind(t, n.id, k)} />}
            {(sel || (editing && marking)) && HANDLES.map((h) => <span key={h} className="hnd" data-h={h} data-nid={n.id} aria-hidden="true" />)}
          </div>
        );
      })}
      {comp && !comp.noteId && (isBox(comp.region)
        ? <div className="boxm sel drawing" data-kind={comp.kind} data-nid="new" style={pct(moving?.nid === 'new' ? moving.region : comp.region)}>
            {marking && HANDLES.map((h) => <span key={h} className="hnd" data-h={h} data-nid="new" aria-hidden="true" />)}
          </div>
        : <span className="pin pt drawing" style={{ left: `${comp.region.x * 100}%`, top: `${comp.region.y * 100}%` }} />)}
      {drawing && <div className="boxm drawing" style={pct(drawing)} />}
      {hover && <div className="hov" style={pct(hover)} data-testid="hover">{hover.label && <span className="hov-l" data-under={hover.y < 0.05 ? '' : undefined}>{hover.label}</span>}</div>}
      {comp && <NoteCard key={comp.cid} t={t} comp={comp} note={comp.noteId ? notes.find((n) => n.id === comp.noteId) : null} box={box} canvas={canvas} act={act}
        partName={t.dir?.parts?.find((p) => p.id === comp.part)?.name} draft={draft} />}
      {view.peek && <Peek n={notes.find((n) => n.id === view.peek)} box={box} canvas={canvas} act={act} />}
    </div>
  );
}

// What should happen here, one click each (D4, D26). None on is a plain note; clicking one again turns it off.
export function Kinds({ value, onPick, inCard }) {
  const order = useLoop()?.mode === 'ideas' ? IDEA_KINDS : KIND_ORDER;
  return (
    <span className={`kinds${inCard ? '' : ' isl'}`} role="group" aria-label="What should happen here" data-testid="kinds">
      {order.map((k) => (
        <Button key={k} className="kb" data-k={k} aria-pressed={value === k} title={KINDS[k].label}
          onPointerDown={(e) => e.stopPropagation()} onClick={() => onPick(value === k ? 'note' : k)}>
          <Icon name={`k-${k}`} on={value === k} /><span>{KINDS[k].word}</span>
        </Button>
      ))}
    </span>
  );
}

// The note opens as a small card at the mark: a title, the box's kind, a compact field with its
// save beside it (D6, D37). Enter saves; Escape keeps the words and closes.
function NoteCard({ t, comp, note, box, canvas, act, partName, draft }) {
  const [text, setText] = useState(comp.text ?? '');
  const voice = useVoiceControl();
  const m = useMeter(voice);
  const card = useRef(null);
  const field = () => card.current?.querySelector('textarea');
  useEffect(() => {
    draft.current = { cid: comp.cid, text: comp.text ?? '' };
    const el = field();
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [comp.cid]);
  // Sync externally dictated voice text into an open note card.
  useEffect(() => {
    if (comp.text != null) {
      setText(comp.text);
      draft.current = { ...draft.current, cid: comp.cid, text: comp.text };
    }
  }, [comp.text]);
  const isbox = isBox(comp.region);
  const listening = !!voice?.recording;
  // Words still being written down count: the note is saved now and they land on it.
  const can = says({ ...comp, text }) || (listening && !!m?.busy);
  const title = compTitle(comp, note, partName);
  const sub = compSub(comp, note, partName);
  const [size, setSize] = useState(null); // as drawn, padding and all
  useLayoutEffect(() => { const e = card.current; if (e && (e.offsetWidth !== size?.w || e.offsetHeight !== size?.h)) setSize({ w: e.offsetWidth, h: e.offsetHeight }); });
  const W = 352, H = size?.h ?? (isbox ? 164 : 120);
  const at = placeBeside(box, comp.region, canvas.w, canvas.h, size?.w ?? W, H);
  const change = (v) => { setText(v); draft.current = { cid: comp.cid, text: v, typed: true }; };
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (can) act.commit(); return; }
    if (e.key === 'Escape') { e.preventDefault(); act.commit(); return; }
    if (e.altKey && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const r = { ...comp.region }; const st = 0.02;
      const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0;
      const dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0;
      if (e.shiftKey && isbox) { r.w = Math.max(0.015, Math.min(1 - r.x, r.w + dx)); r.h = Math.max(0.015, Math.min(1 - r.y, r.h + dy)); }
      else { r.x = Math.max(0, Math.min(1 - r.w, r.x + dx)); r.y = Math.max(0, Math.min(1 - r.h, r.y + dy)); }
      act.patchComp({ region: r });
    }
  };
  return (
    <div className="notecard" ref={card} role="dialog" aria-label={title} data-testid="notecard" data-listening={listening ? '' : undefined}
      style={{ left: at.x - box.x, top: at.y - box.y, width: W }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="nc-hd">
        <span className="nc-t" title={title}>{title}</span>
        <span className="spacer" />
        {note && <IconButton icon="trash" label="Delete this note" onClick={() => act.removeComp()} data-testid="note-delete" />}
        <IconButton icon="close" label={note ? 'Close' : 'Discard this note'} onClick={() => act.cancel()} data-testid="note-close" />
      </div>
      {sub && (
        <div className="nc-sub" data-testid="note-element"><span title={sub}>{sub}</span>
          {!note && comp.wider && <IconButton icon="wider" className="ib sm" label="Choose what's around it" data-testid="note-wider" onClick={() => { const w = comp.wider(); if (w) act.patchComp(w); field()?.focus({ preventScroll: true }); }} />}
        </div>
      )}
      <Textarea autoResize rows={1} value={text} aria-label="Your note" data-testid="note-text"
        placeholder={listening ? 'Listening…' : isbox && comp.kind !== 'note' ? 'Words, if you like' : 'Your note'}
        onChange={(e) => change(e.target.value)} onKeyDown={onKey} />
      {comp.scopes && (
        <label className="check nc-all" data-testid="note-scope" data-scope="all">
          <Checkbox checked={comp.about.slot_scope === 'all'} onCheckedChange={(on) => { act.scope(comp.scopes.find((s) => s.id === (on ? 'all' : 'one'))); field()?.focus({ preventScroll: true }); }}><CheckboxIndicator /></Checkbox>
          <span>{comp.scopes[1].label} options, not just this one</span>
        </label>
      )}
      <div className="nc-row">
        {isbox && <Kinds value={comp.kind} inCard onPick={(k) => { act.patchComp({ kind: k }); field()?.focus({ preventScroll: true }); }} />}
        <span className="spacer" />
        <MicButton focus={() => field()?.focus({ preventScroll: true })} testid="note-mic" />
        <Button data-variant="solid" disabled={!can} onClick={() => act.commit()} title="Save (Enter)" data-testid="note-save">Save</Button>
      </div>
      {note && <NoteLoop n={note} />}
    </div>
  );
}

// Read only: a number opens a peek of its note (row 66).
function Peek({ n, box, canvas, act }) {
  if (!n) return null;
  const at = placeBeside(box, n.about.region, canvas.w, canvas.h, 280, 90);
  const kind = n.kind && n.kind !== 'note' && isBox(n.about.region) ? KINDS[n.kind] : null;
  return (
    <div className="notecard peek" role="dialog" aria-label={`Note ${n.number}`} data-testid="peek" style={{ left: at.x - box.x, top: at.y - box.y, width: 280 }}>
      <div className="nc-hd"><span className="num">{n.number}</span>{kind && <span className="muted">{kind.label}</span>}<span className="spacer" />
        <IconButton icon="close" label="Close" onClick={() => act.settle()} /></div>
      <p className="peek-t">{n.text || <span className="muted">No words.</span>}</p>
      <NoteLoop n={n} />
    </div>
  );
}
