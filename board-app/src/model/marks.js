// Comment mode (spec 4.3, D1–D4, D25–D27, D36–D37): the marks on what the card shows, and the note
// card that opens at one. Pure functions over the gate, the view and the feedback document.
//
// The note card being written is `view.comp`:
//   { tkey, region, noteId | null, part | null, element | null, about, kind, text, src?, crop? }
//   tkey    the target it belongs to (targetOf().key); moving to another target saves it
//   region  { x, y, w, h } as fractions of the frame or the prototype's box; a point has w = h = 0
//   about   what the target says the note is on (direction, scenario, frame or state, url, screen)
//   src     the frame image, for its crop; crop a Promise<Blob> captured when an element was picked
import { nextNoteId } from '../data/feedback.js';
import { dirById } from './gate.js';
import { currentFrame, currentStart, effMode } from './view.js';

export const KINDS = {
  remove: { word: 'Remove', label: 'Remove this' },
  rework: { word: 'Rework', label: 'Rework this' },
  variations: { word: 'Variations', label: 'Show more variations of this' },
  note: { word: 'Note', label: 'A note' },
};
export const KIND_ORDER = ['remove', 'rework', 'variations', 'note'];

export const isBox = (r) => !!r && (r.w > 0.005 || r.h > 0.005);
const words = (t) => !!(t ?? '').trim();

// A box whose kind says it all needs no words (D26); a point or a plain note does.
export const says = (c) => words(c.text) || (isBox(c.region) && c.kind && c.kind !== 'note');

// What the card's stage shows right now, and what a note placed on it is about. Null where comment
// mode isn't offered: the across view (D10) and, until step 5, calibration pairs.
export function targetOf(g, v) {
  const c = v.card;
  if (!c) return null;
  if (c.t === 'sketch') {
    const d = dirById(g, c.dir); const f = currentFrame(g, v);
    return f ? { key: `frame:${f.id}`, kind: 'frame', frame: f, dir: d, about: { direction: d.id, frame: f.id } } : null;
  }
  if (c.t !== 'item') return null;
  const d = dirById(g, c.dir);
  if (effMode(g, v) === 'proto') {
    const s = currentStart(g, v);
    if (!s) return null;
    return { key: `proto:${d.id}|${s.hash}`, kind: 'proto', dir: d, start: s, about: { direction: d.id, scenario: c.scn, state: s.hash } };
  }
  const f = currentFrame(g, v);
  if (!f) return null;
  return { key: `frame:${f.id}`, kind: 'frame', frame: f, dir: d, about: { direction: d.id, scenario: f.scenario ?? c.scn, frame: f.id, ...(f.step != null ? { step: f.step } : {}) } };
}

// The notes that sit on this target as marks. On a live prototype a note belongs to the start it ran
// from and, when the prototype names its screens, to the screen it was made on. When variation slots
// are active, notes anchored to a slot variant only appear while that variant is showing, and
// fulfilled "variations" request boxes step aside so the live slot stays unobstructed.
export function marksOn(doc, t, screen = null, activeSlots = null, fulfilledNotes = null) {
  if (!t) return [];
  return doc.notes.filter((n) => {
    const a = n.about ?? {};
    if (!a.region || a.question || a.pair) return false;
    if (n.kind === 'variations' && fulfilledNotes?.has(n.id)) return false;
    if (a.slot && a.variant && activeSlots && Object.prototype.hasOwnProperty.call(activeSlots, a.slot)) {
      if (activeSlots[a.slot] !== a.variant) return false;
    }
    if (t.kind === 'frame') return a.frame === t.frame.id;
    if (a.frame || a.direction !== t.dir.id || a.state !== t.start.hash) return false;
    return (a.screen ?? null) === (screen ?? null);
  });
}

// Open the note card on a new mark.
export function newComp(t, region, extra = {}) {
  return { tkey: t.key, region: clampRegion(region), noteId: null, part: null, element: null, about: { ...t.about }, kind: 'note', text: '', src: t.frame?.src ?? null, ...extra };
}

// Open the note card on a saved note.
export function editComp(t, n) {
  return { tkey: t.key, region: { ...n.about.region }, noteId: n.id, part: n.about.part ?? null, element: n.about.element ?? null, about: { ...n.about }, kind: n.kind ?? 'note', text: n.text ?? '', src: t.frame?.src ?? null };
}

// What saving the note card does to the document. Whatever is in the card is kept when the owner
// moves on, never dropped; a card left with nothing to say removes its note, except a box whose
// kind already says something (reference fix m1).
export function commitPlan(doc, comp) {
  const box = isBox(comp.region);
  const ok = says(comp);
  if (comp.noteId) {
    const n = doc.notes.find((x) => x.id === comp.noteId);
    if (!n) return null;
    const moved = !sameRegion(n.about.region, comp.region);
    if (!ok) {
      if (box && n.kind && n.kind !== 'note') return moved ? { id: n.id, patch: { about: { ...n.about, region: comp.region } }, moved } : null;
      return { id: n.id, remove: true };
    }
    const patch = { text: comp.text, about: { ...n.about, region: comp.region } };
    if (box) patch.kind = comp.kind; else if (n.kind) patch.kind = undefined;
    if (patch.text === n.text && patch.kind === n.kind && !moved) return null;
    return { id: n.id, patch, moved };
  }
  if (!ok) return null;
  const about = { ...comp.about, region: comp.region };
  if (comp.part) about.part = comp.part;
  if (comp.element) about.element = comp.element;
  const patch = { about, text: comp.text };
  if (box) patch.kind = comp.kind;
  return { id: nextNoteId(doc), patch, created: true, moved: true };
}

const sameRegion = (a, b) => !!a && !!b && ['x', 'y', 'w', 'h'].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 1e-4);
const cl = (v) => Math.max(0, Math.min(1, v));
const r4 = (v) => Math.round(v * 10000) / 10000;
export const clampRegion = (r) => {
  const x = cl(r.x), y = cl(r.y);
  return { x: r4(x), y: r4(y), w: r4(Math.min(1 - x, Math.max(0, r.w ?? 0))), h: r4(Math.min(1 - y, Math.max(0, r.h ?? 0))) };
};

// A box moved by its body or resized by one of its four equal corner handles (D25, chair m18).
export function dragRegion(r0, mode, handle, dx, dy) {
  const r = { ...r0 };
  if (mode === 'move') return clampRegion({ ...r, x: Math.max(0, Math.min(1 - r.w, r.x + dx)), y: Math.max(0, Math.min(1 - r.h, r.y + dy)) });
  let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h;
  if (handle.includes('w')) x1 = cl(x1 + dx);
  if (handle.includes('e')) x2 = cl(x2 + dx);
  if (handle.includes('n')) y1 = cl(y1 + dy);
  if (handle.includes('s')) y2 = cl(y2 + dy);
  const min = 0.015;
  return clampRegion({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(min, Math.abs(x2 - x1)), h: Math.max(min, Math.abs(y2 - y1)) });
}

// Where the note card sits: beside the mark, inside the canvas, never over the mark itself.
// b is the design's box in canvas pixels, r the mark's region, cw × ch the canvas, w × h the card.
export function placeBeside(b, r, cw, ch, w, h) {
  const gap = 14;
  let x = b.x + (r.x + r.w) * b.w + gap;
  let y = b.y + r.y * b.h - 6;
  if (x + w > cw - 4) x = b.x + r.x * b.w - w - gap;
  if (x < 4) { x = Math.min(cw - w - 4, b.x + r.x * b.w); y = b.y + (r.y + r.h) * b.h + gap + 6; }
  if (y + h > ch - 4) y = Math.max(4, b.y + r.y * b.h - h - gap);
  return { x: Math.max(4, Math.min(x, cw - w - 4)), y: Math.max(4, Math.min(y, ch - h - 4)) };
}

// The card's title says what the note is on, only when that's narrower than what's in view (D7).
export function compTitle(comp, n, partName) {
  if (n) return `Note ${n.number ?? ''}`.trim();
  if (comp.about?.slot) {
    const sn = comp.about.slot_label ?? comp.about.slot;
    const vl = comp.about.variant_label ?? comp.about.variant;
    const idx = comp.about.variant_index && comp.about.variant_total ? `${comp.about.variant_index}/${comp.about.variant_total} ` : '';
    return vl ? `${sn} · ${idx}${vl}` : sn;
  }
  if (comp.part) return partName ?? 'This part';
  if (comp.element) return 'Note on this element';
  return 'New note';
}
