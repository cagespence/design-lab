// What comment mode does (spec 4.3, D1–D4, D25–D26, D36–D37), as one set of actions the card's
// stages call. Board makes it each render from the current view and store.
import { cropFrame } from './pick/crop.js';
import { commitPlan, editComp, isBox, newComp } from './model/marks.js';

let serial = 0;
const withId = (c) => ({ ...c, cid: ++serial });

export function makeActions({ view, set, state, store, draft }) {
  const ro = state.readOnly || !state.loaded;
  const text = (c) => (draft.current != null && draft.current.cid === c.cid ? draft.current.text : c.text);

  // Save the note card into the document. Returns the note's id when one was written.
  function commit(c = view.comp) {
    if (!c || ro) return null;
    const plan = commitPlan(store.get().doc, { ...c, text: text(c) });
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
    // The ✕ on a new note throws it away; on a saved note it closes, keeping what's typed.
    cancel() {
      const c = view.comp;
      if (c && !c.noteId) { draft.current = null; set((v) => ({ ...v, comp: null })); return; }
      settle();
    },
    removeComp() {
      const c = view.comp;
      if (c?.noteId) store.removeNote(c.noteId);
      draft.current = null;
      set((v) => ({ ...v, comp: null, sel: null }));
    },
    patchComp(p) { set((v) => (v.comp ? { ...v, comp: { ...v.comp, ...p } } : v)); },
    edit(t, n) {
      if (ro) { set((v) => ({ ...v, peek: n.id })); return; }
      if (view.comp?.noteId === n.id) return;
      this.open(editComp(t, n));
    },
    select(nid) { const id = commit(); draft.current = null; set((v) => ({ ...v, comp: null, sel: nid, flash: id ?? v.flash })); },
    // A saved box moved or resized; or the box on the open card.
    moveTo(t, nid, region) {
      const c = view.comp;
      if (c && (nid === 'new' ? !c.noteId : c.noteId === nid)) { this.patchComp({ region }); return; }
      const n = state.doc.notes.find((x) => x.id === nid);
      if (!n || ro) return;
      store.putNote(nid, { about: { ...n.about, region } });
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
    // A part's tag starts a note on that part (D5, D36): comment mode on, the card on its region.
    part(t, p) {
      if (ro) return;
      const id = commit();
      draft.current = null;
      set((v) => ({ ...v, marking: true, sel: null, peek: null, flash: id ?? v.flash, comp: withId(newComp(t, p.region, { part: p.id })) }));
    },
    toggle() {
      if (view.marking) settle({ marking: false, sel: null });
      else set((v) => ({ ...v, marking: true, sel: null, peek: null }));
    },
    isBox,
  };
}
