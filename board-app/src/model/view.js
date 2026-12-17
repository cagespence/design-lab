// Where the owner is on the board: the grid (home), or a fullscreen card over it (D34). Pure
// functions over a plain object, so the named fixture states can set any of it.
import { acrossItems, dirById, gridItems, groupOf, keyOf } from './gate.js';

export function initialView(over = {}) {
  return {
    card: null,        // { t: 'item', dir, scn } | { t: 'sketch', dir } | { t: 'pair', pair } | { t: 'across', scn }
    back: null,        // the card Back returns to (the across view, or another item); null → the grid
    mode: 'proto',     // the Prototype | Frames switch, the owner's choice (D35)
    fpos: {},          // 'dir|scn' → the frame id shown
    starts: {},        // 'dir|scn' → the start hash chosen, when not the scenario's own
    runs: {},          // 'dir|scn' → restart counter
    slots: {},         // dirId → { [slotId]: optionId }, persisted globally across screens/scenarios
    last: null,        // the item just viewed, marked on the grid
    tw: null,          // grid tile width (px); null → fit four across
    atw: null,         // across view tile width (px); null → fit
    filter: { dirs: null, scns: null }, // null → everything
    zoom: 0,           // 0 Fit, 1 Full size, 2 200%
    panelHome: false,  // home opens with the notes panel closed (D43)
    panelCard: false,
    info: false,       // the direction's info popover
    gateInfo: false,   // this round's ask and the catch-up
    marking: false,    // comment mode (D1)
    comp: null,        // the note card open at a mark (model/marks.js)
    sel: null,         // a saved box selected in comment mode: its handles and kinds show
    peek: null,        // read only: the note a number opened
    flash: null,       // the note just saved, flashed once
    left: false,       // the notes panel shows only what has no words yet (E4)
    toast: null,       // { text, undo: the deleted note } (reference m1)
    scrollTo: null,    // an element id the panel brings into view once
    ...over,
  };
}

export const ZOOMS = ['Fit', 'Full size', '200%'];

export function open(v, card, back = null) {
  return { ...v, card, back, info: false, gateInfo: false };
}

// Back returns to where the owner came from; close (or Back with nowhere to go) lands on the grid
// where it was, with the item just viewed marked (spec 2.7, m17).
export function close(v, all = false) {
  if (v.back && !all) return { ...v, card: v.back, back: null, info: false };
  return { ...v, last: keyOf(v.card), card: null, back: null, info: false, marking: false, sel: null, peek: null };
}

// What the card shows: the switch's choice, unless this scenario has only one of the two. The view
// says so when it shows the other (D35: never swap silently).
export function effMode(g, v) {
  const c = v.card;
  if (!c || c.t !== 'item') return 'frames';
  const gr = groupOf(g, c.dir, c.scn);
  if (!gr) return 'frames';
  if (gr.start && gr.frames.length) return v.mode;
  return gr.start ? 'proto' : 'frames';
}

export function currentFrame(g, v) {
  const c = v.card;
  if (!c) return null;
  if (c.t === 'sketch') return dirById(g, c.dir)?.frames[0] ?? null;
  if (c.t !== 'item' || effMode(g, v) !== 'frames') return null;
  const gr = groupOf(g, c.dir, c.scn);
  if (!gr?.frames.length) return null;
  return gr.frames.find((f) => f.id === v.fpos[`${c.dir}|${c.scn}`]) ?? gr.frames[0];
}

export function currentStart(g, v) {
  const c = v.card;
  if (!c || c.t !== 'item') return null;
  const d = dirById(g, c.dir);
  const gr = groupOf(g, c.dir, c.scn);
  const chosen = v.starts[`${c.dir}|${c.scn}`];
  return d?.starts.find((s) => s.hash === chosen) ?? gr?.start ?? null;
}

export const navList = (g, v) => (v.card?.t === 'across' ? acrossItems(g, v.filter) : gridItems(g, v.filter));
export function navPos(g, v) { const k = keyOf(v.card); return navList(g, v).findIndex((x) => keyOf(x) === k); }

// One stepper (chair top problem 5, graft 3): on frames, next steps through this scenario's frames,
// then rolls into the next item; previous does the same backwards and lands on that item's last frame.
export function step(g, v, dd) {
  const c = v.card;
  if (c?.t === 'item' && effMode(g, v) === 'frames') {
    const gr = groupOf(g, c.dir, c.scn);
    const cur = currentFrame(g, v);
    const i = gr.frames.indexOf(cur) + dd;
    if (i >= 0 && i < gr.frames.length) return { ...v, fpos: { ...v.fpos, [`${c.dir}|${c.scn}`]: gr.frames[i].id } };
  }
  const L = navList(g, v);
  const q = navPos(g, v) + dd;
  if (q < 0 || q >= L.length) return v;
  const next = L[q];
  let fpos = v.fpos;
  if (next.t === 'item' && v.mode === 'frames') {
    const gr = groupOf(g, next.dir, next.scn);
    if (gr?.frames.length) fpos = { ...fpos, [`${next.dir}|${next.scn}`]: (dd > 0 ? gr.frames[0] : gr.frames.at(-1)).id };
  }
  return { ...v, card: next, back: null, fpos, info: false };
}

export function canStep(g, v, dd) {
  const c = v.card;
  if (c?.t === 'item' && effMode(g, v) === 'frames') {
    const gr = groupOf(g, c.dir, c.scn);
    const i = gr.frames.indexOf(currentFrame(g, v)) + dd;
    if (i >= 0 && i < gr.frames.length) return true;
  }
  const q = navPos(g, v) + dd;
  return q >= 0 && q < navList(g, v).length;
}

export const showFrame = (v, dir, scn, frameId) => ({ ...v, mode: 'frames', fpos: { ...v.fpos, [`${dir}|${scn}`]: frameId } });

export const filtered = (v) => !!(v.filter.dirs || v.filter.scns);

// Open a note where it was made (model/notes.js noteCard), with the notes beside it.
export function goNote(v, target, id = null) {
  if (!target) return v;
  const { card, mode, frame, start, screen, slot, variant, variants } = target;
  const nv = { ...open(v, card, null), panelCard: true, marking: false, comp: null, sel: null, flash: id ?? v.flash };
  if (card.dir && (slot && variant || variants)) {
    const nextDirSlots = { ...(v.slots?.[card.dir] ?? {}), ...(variants ?? {}), ...(slot && variant ? { [slot]: variant } : {}) };
    nv.slots = { ...(v.slots ?? {}), [card.dir]: nextDirSlots };
  }
  if (card.t !== 'item') return nv;
  const k = `${card.dir}|${card.scn}`;
  if (mode) nv.mode = mode;
  if (frame) nv.fpos = { ...v.fpos, [k]: frame };
  if (start) {
    nv.starts = { ...v.starts, [k]: start };
    nv.screens = { ...v.screens, [k]: screen ?? null };
    nv.runs = { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 };
  }
  return nv;
}
