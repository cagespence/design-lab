import { useEffect, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Textarea } from '@ui-sdk/react/textarea';
import { compTitle, dragRegion, isBox, KIND_ORDER, KINDS, placeBeside, says } from '../model/marks.js';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';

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
  useEffect(() => { if (forceHover) setHover(forceHover); }, [forceHover]);
  const marking = view.marking && !act.readOnly;
  const comp = view.comp?.tkey === t.key ? view.comp : null;
  useEffect(() => { if (!marking) setHover(null); }, [marking]);

  const frac = (e) => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const regionOf = (id) => (id === 'new' || comp?.noteId === id ? comp.region : notes.find((n) => n.id === id)?.about.region);

  function down(e) {
    if (e.button !== 0 || !marking) return;
    if (e.target.closest('.kinds, .pin, .ptag, .notecard, .slot-pill')) return;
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
      {shown.map(({ n, region, kind, editing }) => {
        const label = `Note ${n.number}${isBox(region) && kind !== 'note' ? `, ${KINDS[kind].label.toLowerCase()}` : ''}: ${n.text ? n.text.slice(0, 80) : 'no words'}`;
        const flash = view.flash === n.id ? ' flash' : '';
        const pin = <button className={`pin${isBox(region) ? '' : ' pt'}${flash}`} data-nid={n.id} data-testid="pin" aria-label={label} title={label}
          style={isBox(region) ? undefined : { left: `${region.x * 100}%`, top: `${region.y * 100}%` }}
          onClick={() => act.edit(t, n)}>{n.number}</button>;
        if (!isBox(region)) return <span key={n.id}>{pin}</span>;
        const sel = view.sel === n.id && marking && !editing;
        return (
          <div key={n.id} className={`boxm${sel || editing ? ' sel' : ''}${flash}`} data-kind={kind} data-nid={n.id} data-testid="box" style={pct(region)}>
            <span className="tag">{pin}{kind !== 'note' && <span className="kic" title={KINDS[kind].label}><Icon name={`k-${kind}`} /></span>}</span>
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
      {hover && <div className="hov" style={pct(hover)} data-testid="hover" />}
      {comp && <NoteCard comp={comp} note={comp.noteId ? notes.find((n) => n.id === comp.noteId) : null} box={box} canvas={canvas} act={act}
        partName={t.dir?.parts?.find((p) => p.id === comp.part)?.name} draft={draft} />}
      {view.peek && <Peek n={notes.find((n) => n.id === view.peek)} box={box} canvas={canvas} act={act} />}
    </div>
  );
}

// The four kinds, one click each (D4, D26).
export function Kinds({ value, onPick, inCard }) {
  return (
    <span className={`kinds${inCard ? ' in-card' : ''}`} role="group" aria-label="What should happen here" data-testid="kinds">
      {KIND_ORDER.map((k) => (
        <Button key={k} className="kb" data-k={k} aria-pressed={value === k} title={KINDS[k].label}
          onPointerDown={(e) => e.stopPropagation()} onClick={() => onPick(k)}>
          <Icon name={`k-${k}`} /><span>{KINDS[k].word}</span>
        </Button>
      ))}
    </span>
  );
}

// The note opens as a small card at the mark: a title, the box's kind, a compact field with its
// save beside it (D6, D37). Enter saves; Escape keeps the words and closes.
function NoteCard({ comp, note, box, canvas, act, partName, draft }) {
  const [text, setText] = useState(comp.text ?? '');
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
      draft.current = { cid: comp.cid, text: comp.text };
    }
  }, [comp.text]);
  const isbox = isBox(comp.region);
  const can = says({ ...comp, text });
  const title = compTitle(comp, note, partName);
  const W = 352, H = isbox ? 150 : 112;
  const at = placeBeside(box, comp.region, canvas.w, canvas.h, W, H);
  const change = (v) => { setText(v); draft.current = { cid: comp.cid, text: v }; };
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
    <div className="notecard" ref={card} role="dialog" aria-label={title} data-testid="notecard"
      style={{ left: at.x - box.x, top: at.y - box.y, width: W }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="nc-hd">
        <span className="nc-t" title={title}>{title}</span>
        <span className="spacer" />
        {note && <IconButton icon="trash" label="Delete this note" onClick={() => act.removeComp()} data-testid="note-delete" />}
        <IconButton icon="close" label={note ? 'Close' : 'Discard this note'} onClick={() => act.cancel()} data-testid="note-close" />
      </div>
      {comp.element && <div className="nc-sub" title={comp.element.label} data-testid="note-element">{comp.element.label}</div>}
      {isbox && <Kinds value={comp.kind} inCard onPick={(k) => { act.patchComp({ kind: k }); field()?.focus({ preventScroll: true }); }} />}
      <div className="nc-row">
        <Textarea autoResize rows={1} value={text} aria-label="Your note" data-testid="note-text"
          placeholder={isbox && comp.kind !== 'note' ? 'Words, if you like' : 'Your note'}
          onChange={(e) => change(e.target.value)} onKeyDown={onKey} />
        <Button data-variant="solid" disabled={!can} onClick={() => act.commit()} title="Save (Enter)" data-testid="note-save">Save</Button>
      </div>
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
    </div>
  );
}
