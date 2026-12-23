// What comment mode does (spec 4.3, D1–D4, D25–D26, D36–D37), as one set of actions the card's
// stages call. Board makes it each render from the current view and store.
import { cropFrame } from './pick/crop.js';
import { commitPlan, editComp, isBox, movedAbout, newComp } from './model/marks.js';

let serial = 0;
const withId = (c) => ({ ...c, cid: ++serial });

// pins: cid → { noteId } or { discarded }, what became of each note card (words can arrive after it closed)
export function makeActions({ view, set, state, store, draft, pins }) {
  const ro = state.readOnly || !state.loaded;
  const text = (c) => (draft.current != null && draft.current.cid === c.cid ? draft.current.text : c.text);

  // Save the note card into the document. Returns the note's id when one was written.
  function commit(c = view.comp) {
    if (!c || ro) return null;
    const typed = draft.current?.cid === c.cid && draft.current?.typed;
    const plan = commitPlan(store.get().doc, { ...c, text: text(c), typed });
    pins.current.set(c.cid, { noteId: plan ? (plan.remove ? null : plan.id) : c.noteId ?? null });
    if (!plan) return null;
    if (plan.remove) { store.removeNote(plan.id); return null; }
    store.putNote(plan.id, plan.patch);
    if (plan.moved) crop(plan.id, c, plan.patch.about.region, plan.created);
    return plan.id;
  }

  function crop(id, c, region, created) {
    if (created && c.crop) {
      c.crop.then((b) => {
        if (b) store.putCrop(id, b);
        else if (c.src) cropFrame(c.src, region).then((fb) => store.putCrop(id, fb), () => {});
      }, () => {
        if (c.src) cropFrame(c.src, region).then((fb) => store.putCrop(id, fb), () => {});
      });
      return;
    }
    if (c.src) cropFrame(c.src, region).then((b) => store.putCrop(id, b), () => {});
  }

  // Close the card: save what it holds, flash the note it became.
  function settle(patch = {}) {
    const id = commit();
    draft.current = null;
    set((v) => ({ ...v, comp: null, peek: null, flash: id ?? v.flash, ...patch }));
  }

  return {
    readOnly: ro,
    commit: () => settle(),
    // Save a note straight away, without the card (the named fixture states).
    saveNow(c) { const id = commit(withId(c)); if (id) set((v) => ({ ...v, flash: id })); return id; },
    settle,
    open(c) {
      if (ro) return;
      const id = commit();
      draft.current = null;
      set((v) => ({ ...v, comp: withId(c), sel: null, peek: null, flash: id ?? v.flash }));
    },
    // The ✕ on a new note throws it away, with Undo when it had words; on a saved note it closes, keeping what's typed.
    cancel() {
      const c = view.comp;
      if (c && !c.noteId) { 
        const words = text(c) ?? '';
        pins.current.set(c.cid, { discarded: true }); draft.current = null;
        const back = () => { const id = commit({ ...c, text: words }); set((v) => ({ ...v, flash: id ?? v.flash })); };
        set((v) => ({ ...v, comp: null, ...(words.trim() ? { toast: { text: 'Note thrown away.', action: { label: 'Undo', run: back } } } : {}) }));
        return;
      }
      settle();
    },
    removeComp() {
      const c = view.comp;
      if (c) pins.current.set(c.cid, { discarded: true });
      const n = c?.noteId ? state.doc.notes.find((x) => x.id === c.noteId) : null;
      if (n) store.removeNote(n.id);
      draft.current = null;
      set((v) => ({ ...v, comp: null, sel: null, ...(n ? { toast: { text: `Note ${n.number ?? ''} deleted.`.replace('  ', ' '), undo: n } } : {}) }));
    },
    patchComp(p) { set((v) => (v.comp ? { ...v, comp: { ...v.comp, ...p } } : v)); },
    // One option, or all of them: only what this note is about changes, its words stay.
    scope(s) { this.patchComp({ about: { ...view.comp.about, variant: undefined, variant_label: undefined, variant_index: undefined, slot_scope: undefined, ...s.about }, rescoped: true }); },
    edit(t, n, extra = {}) {
      if (ro) { set((v) => ({ ...v, peek: n.id })); return; }
      if (view.comp?.noteId === n.id) return;
      this.open({ ...editComp(t, n), ...extra });
    },
    select(nid) { const id = commit(); draft.current = null; set((v) => ({ ...v, comp: null, sel: nid, flash: id ?? v.flash })); },
    // A saved box moved or resized; or the box on the open card.
    moveTo(t, nid, region) {
      const c = view.comp;
      if (c && (nid === 'new' ? !c.noteId : c.noteId === nid)) { this.patchComp({ region }); return; }
      const n = state.doc.notes.find((x) => x.id === nid);
      if (!n || ro) return;
      store.putNote(nid, { about: movedAbout(n.about, region) });
      if (t.frame?.src) crop(nid, { src: t.frame.src }, region, false);
      set((v) => ({ ...v, sel: nid, flash: nid }));
    },
    // A box's kind is one click on the box (D4). A wordless box made a plain note asks for words.
    setKind(t, nid, k) {
      const n = state.doc.notes.find((x) => x.id === nid);
      if (!n || ro) return;
      if (k === 'note' && !(n.text ?? '').trim()) { this.open({ ...editComp(t, n), kind: 'note' }); return; }
      store.putNote(nid, { kind: k });
      set((v) => ({ ...v, flash: nid }));
    },
    // A part's tag starts a note on that part (D5, D36): the card opens on its region.
    part(t, p) {
      if (ro) return;
      const id = commit();
      draft.current = null;
      set((v) => ({ ...v, sel: null, peek: null, flash: id ?? v.flash, comp: withId(newComp(t, p.region, { part: p.id })) }));
    },
    toggle() {
      if (view.marking) settle({ marking: false, sel: null });
      else set((v) => ({ ...v, marking: true, sel: null, peek: null }));
    },
    isBox,
  };
}
