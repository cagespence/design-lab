// The feedback document (data-contract.md, section 2): pure functions, no I/O.
// Every change returns a new document. The store (store.js) saves it and merges other windows' copies.

export const FORMAT = 1;

export function emptyFeedback(gate) {
  return { format: FORMAT, gate, submitted: false, submitted_at: null, saved_at: null, notes: [], picks: [] };
}

// Accept what the server sends, filling anything a hand-edited or older file left out.
export function normalize(doc, gate) {
  const d = { ...emptyFeedback(gate), ...(doc ?? {}) };
  d.notes = Array.isArray(d.notes) ? d.notes.filter((n) => n && typeof n.id === 'string') : [];
  d.picks = Array.isArray(d.picks) ? d.picks.filter((p) => p && typeof p.pair === 'string') : [];
  d.submitted = !!d.submitted;
  return d;
}

const later = (a, b) => (a ?? '') > (b ?? '');

// What a note is on, most specific first (data-contract.md, "the level a note sits at").
export function level(note) {
  const a = note.about ?? {};
  if (a.question) return 'question';
  if (a.pair) return 'pair';
  if (a.part) return 'part';
  if (a.frame) return 'frame';
  if (a.state || a.url || a.element) return 'prototype';
  if (a.scenario) return 'scenario';
  if (a.direction) return 'direction';
  return 'gate';
}

// A mark is a note placed on the design (point, box, picked element, part region). Marks get numbers.
export const isMark = (note) => !!note.about?.region;

export function nextNoteId(doc) {
  let max = 0;
  for (const n of doc.notes) { const m = /^n(\d+)$/.exec(n.id); if (m) max = Math.max(max, Number(m[1])); }
  return `n${max + 1}`;
}

export function nextNumber(doc) {
  return doc.notes.reduce((max, n) => Math.max(max, n.number ?? 0), 0) + 1;
}

const isAfterSubmit = (doc, at) => !!(doc.submitted_at && at > doc.submitted_at);

// Add or change one note. `patch` holds the fields to set. Edits after Submit never overwrite what
// was sent: the first change keeps the submitted words in text_at_submit (spec 5.3).
export function putNote(doc, id, patch, now = new Date().toISOString()) {
  const i = doc.notes.findIndex((n) => n.id === id);
  const old = i >= 0 ? doc.notes[i] : null;
  let note;
  if (!old) {
    note = { id, about: {}, text: '', written_at: now, ...patch, updated_at: now };
    if (note.about?.region && note.number == null) note.number = nextNumber(doc);
  } else {
    note = { ...old, ...patch, updated_at: now };
    // A manual edit on a voice note protects it from later voice cleanup.
    if (old.voice && patch.voice === undefined && patch.text != null && patch.text !== old.text) {
      note.voice = { ...old.voice, edited: true };
    }
    const wasSent = doc.submitted_at && !later(old.written_at, doc.submitted_at);
    if (wasSent && old.text_at_submit == null && patch.text != null && patch.text !== old.text) note.text_at_submit = old.text;
  }
  note.after_submit = isAfterSubmit(doc, note.written_at) || isAfterSubmit(doc, note.updated_at) || note.text_at_submit != null;
  const notes = doc.notes.slice();
  if (i >= 0) notes[i] = note; else notes.push(note);
  return { ...doc, notes };
}

export function removeNote(doc, id) {
  return { ...doc, notes: doc.notes.filter((n) => n.id !== id) };
}

export function putPick(doc, pair, pick, now = new Date().toISOString()) {
  const i = doc.picks.findIndex((p) => p.pair === pair);
  const old = i >= 0 ? doc.picks[i] : null;
  const p = { pair, pick, written_at: old?.written_at ?? now, updated_at: now };
  p.after_submit = isAfterSubmit(doc, p.written_at) || isAfterSubmit(doc, p.updated_at);
  const picks = doc.picks.slice();
  if (i >= 0) picks[i] = p; else picks.push(p);
  return { ...doc, picks };
}

export function removePick(doc, pair) {
  return { ...doc, picks: doc.picks.filter((p) => p.pair !== pair) };
}

// Passively remember the active variant per direction/slot as context (never overrides notes).
export function putVariant(doc, dirId, slotId, optionId) {
  if (!dirId || !slotId) return doc;
  const prev = doc.variants ?? {};
  const dirPrev = prev[dirId] ?? {};
  if (dirPrev[slotId] === optionId) return doc;
  return { ...doc, variants: { ...prev, [dirId]: { ...dirPrev, [slotId]: optionId } } };
}

// Submit works at any point and can be pressed again; the first submit time is kept.
export function submit(doc, now = new Date().toISOString()) {
  return { ...doc, submitted: true, submitted_at: doc.submitted_at ?? now };
}

// Merge another window's copy into ours (spec 4.9). Per note and per pick, the later updated_at wins.
// `keep` lists ids this window must not lose: changes not saved yet, and the note being typed.
// `removed` lists ids this window deleted and hasn't saved yet, so they don't come back.
export function merge(local, remote, { keep = new Set(), removed = new Set() } = {}) {
  const byId = new Map(remote.notes.map((n) => [n.id, n]));
  const notes = [];
  for (const r of remote.notes) {
    if (removed.has(r.id)) continue;
    const l = local.notes.find((n) => n.id === r.id);
    if (l && (keep.has(l.id) || !later(r.updated_at, l.updated_at))) notes.push(l);
    else notes.push(r);
  }
  for (const l of local.notes) if (!byId.has(l.id) && keep.has(l.id)) notes.push(l);

  const pickBy = new Map(remote.picks.map((p) => [p.pair, p]));
  const picks = [];
  for (const r of remote.picks) {
    if (removed.has(`pick:${r.pair}`)) continue;
    const l = local.picks.find((p) => p.pair === r.pair);
    picks.push(l && (keep.has(`pick:${l.pair}`) || !later(r.updated_at, l.updated_at)) ? l : r);
  }
  for (const l of local.picks) if (!pickBy.has(l.pair) && keep.has(`pick:${l.pair}`)) picks.push(l);

  const submitted_at = [local.submitted_at, remote.submitted_at].filter(Boolean).sort()[0] ?? null;
  let variants = remote.variants ? { ...remote.variants } : undefined;
  if (local.variants) {
    variants = variants ?? {};
    for (const [d, slots] of Object.entries(local.variants)) {
      const merged = { ...(variants[d] ?? {}) };
      for (const [s, v] of Object.entries(slots ?? {})) {
        if (keep.has(`var:${d}:${s}`) || merged[s] === undefined) merged[s] = v;
      }
      variants[d] = merged;
    }
  }
  return {
    ...local,
    submitted: local.submitted || remote.submitted,
    submitted_at,
    saved_at: later(remote.saved_at, local.saved_at) ? remote.saved_at : local.saved_at,
    notes,
    picks,
    ...(variants ? { variants } : {}),
  };
}

// The header count: every note the owner wrote, answers and the whole-gate note included (E2, m14, walk 6).
export function counts(doc) {
  const withWords = (n) => (n.text ?? '').trim() || n.kind || n.choice || n.about?.agent_note?.response;
  let notes = 0, answers = 0;
  for (const n of doc.notes) {
    if (!withWords(n)) continue;
    if (n.about?.question) answers++; else if (!n.about?.reason) notes++;
  }
  return { notes, answers, picks: doc.picks.length };
}
