// The notes panel's reading of the feedback (spec 4.5–4.8, 5.1): what counts as having words,
// what's left, what a note says it's on, and where a note opens on the board.
import { isBox, KINDS } from './marks.js';
import { dirById, frameById, gridItems, groupOf, keyOf } from './gate.js';
import { frameKey, screenKey } from './agentNotes.js';

export const hasWords = (n) => !!(n?.text ?? '').trim();
export const isAnswer = (n) => !!n.about?.question;
export const isReason = (n) => !!n.about?.reason;
// A note says something when it has words, or is a box whose kind says it (D26).
export const says = (n) => hasWords(n) || !!n.about?.agent_note?.response || (isBox(n.about?.region) && !!n.kind && n.kind !== 'note');
export const answerOf = (doc, qid) => doc.notes.find((n) => n.about?.question === qid) ?? null;
export const answered = (a) => !!a && (!!a.choice || hasWords(a));
export function answerId(qid) {
  const slug = String(qid ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'q';
  return `a-${slug}`;
}

// The notes listed: everything but answers, reasons and the whole-gate note (which has its own field).
export const listed = (doc) => doc.notes.filter((n) => !isAnswer(n) && !isReason(n) && n.id !== 'gate');

// What has no words yet (E4, D19): directions nothing says anything about, and open questions.
export function openDirs(g, doc) {
  return g.dirs.filter((d) => !doc.notes.some((n) => !isAnswer(n) && n.about?.direction === d.id && says(n)));
}
export const openQs = (g, doc) => g.questions.filter((q) => !answered(answerOf(doc, q.id)));
export const openPairs = (g, doc) => g.pairs.filter((p) => !doc.picks.some((x) => x.pair === p.id));
export const leftCount = (g, doc) => (g.kind === 'pairs' ? openPairs(g, doc).length : openDirs(g, doc).length + openQs(g, doc).length);

// Notes in the grid's order: direction-wide first, then by item, then by number (m21).
export function sortNotes(g, notes) {
  const items = gridItems(g, { dirs: null, scns: null }).map(keyOf);
  const rank = (n) => {
    const a = n.about ?? {};
    if (!a.scenario && !a.frame && !a.state && !a.part) return -1e4;
    const i = items.indexOf(`${a.direction}|${a.scenario}`);
    return i < 0 ? 1e4 : i;
  };
  return notes.slice().sort((a, b) => rank(a) - rank(b) || (a.number ?? 1e6) - (b.number ?? 1e6) || String(a.written_at).localeCompare(String(b.written_at)));
}

// Where a note on the prototype was made. The lab names a screen by its picture, the board by its address.
const startOf = (d, state) => d.starts.find((x) => x.hash === state) ?? d.starts.find((x) => screenKey(x.hash) === frameKey(d, { id: state })) ?? null;

// What a note is on, said only when it's narrower than the group it's listed under (D7, D27).
// `across`: listed under one scenario in every direction, so a direction is narrower and is named.
export function onLabel(g, n, { across = false } = {}) {
  const a = n.about ?? {};
  const d = a.direction ? dirById(g, a.direction) : null;
  let l = '';
  if (a.agent_note) {
    const r = a.agent_note.response;
    return `${r === 'agree' ? 'Agree with' : r === 'disagree' ? 'Disagree with' : 'To'} ${a.agent_note.by}: “${a.agent_note.issue}”`;
  }
  const slotTag = a.slot
    ? `${a.slot_label ?? a.slot}${a.variant_label || a.variant ? ` · ${a.variant_index && a.variant_total ? `${a.variant_index}/${a.variant_total} ` : ''}${a.variant_label ?? a.variant}` : ''}`
    : '';
  if (a.part && d) { const p = d.parts.find((x) => x.id === a.part); l = p ? `Part: ${p.name}` : ''; }
  if (!l && slotTag) {
    const elPart = a.element?.label ? ` · ${a.element.label}` : '';
    l = `${slotTag}${elPart}`;
  }
  if (!l && a.frame) {
    const f = frameById(g, a.frame)?.f;
    l = f ? (g.kind === 'sketches' ? (d && d.frames.length > 1 ? (f.label ?? f.caption ?? '') : '') : `${f.caption} · ${g.scenarioName(f.scenario ?? a.scenario)}`) : '';
  }
  if (!l && a.state && d) {
    const s = startOf(d, a.state);
    l = [a.element?.label, s && `Live from ${s.caption}`].filter(Boolean).join(' · ');
  }
  if (!l && a.scenario) l = `${g.scenarioName(a.scenario)}${a.direction ? '' : ' · every direction'}`;
  if (across && d) return l ? `${d.name} · ${l}` : d.name;
  return l;
}

// Notes marked "Variations" that aren't yet fulfilled by a live slot in the current gate (F1–F3).
export function pendingVariationNotes(g, doc) {
  if (!g || g.kind === 'pairs' || g.kind === 'sketches') return [];
  const done = new Set(g.fulfilledNotes ?? []);
  return (doc?.notes ?? []).filter((n) => n.kind === 'variations' && !done.has(n.id) && n.about?.direction);
}

export const kindLabel = (n) => (isBox(n.about?.region) && n.kind && n.kind !== 'note' ? KINDS[n.kind]?.label : null);

// Was it written after Submit, or changed since (spec 5.3)?
export function late(doc, n) {
  const at = doc.submitted_at;
  if (!at) return null;
  if ((n.written_at ?? '') > at) return 'added';
  if ((n.updated_at ?? '') > at || n.text_at_submit != null) return 'changed';
  return null;
}

// Open a note where it was made: its frame, or its live prototype from its start, replaying the
// exact screen when the prototype can (data-contract.md, "Show it on its screen").
export function noteCard(g, n) {
  const a = n.about ?? {};
  if (a.pair) return { card: { t: 'pair', pair: a.pair } };
  if (!a.direction) return a.scenario ? { card: { t: 'across', scn: a.scenario } } : null;
  const d = dirById(g, a.direction);
  if (!d) return null;
  if (g.kind === 'sketches') {
    let frame = a.frame;
    if (!frame && a.part) frame = d.parts.find((p) => p.id === a.part)?.frame;
    const f = frame ? frameById(g, frame)?.f : null;
    return { card: { t: 'sketch', dir: d.id }, ...(f ? { frame: f.id } : {}) };
  }
  let frame = a.frame;
  if (!frame && a.part) frame = d.parts.find((p) => p.id === a.part)?.frame;
  const slotReplay = {
    ...(a.slot ? { slot: a.slot, variant: a.variant ?? null } : {}),
    ...(a.variants ? { variants: a.variants } : {}),
  };
  if (frame) {
    const f = frameById(g, frame)?.f;
    const scn = f?.scenario ?? a.scenario;
    if (f && groupOf(g, d.id, scn)) return { card: { t: 'item', dir: d.id, scn }, mode: 'frames', frame: f.id, ...slotReplay };
  }
  if (a.option) slotReplay.flip = { kind: 'option', ...a.option }; // cleared by the board once that comparison is over
  if (a.state) {
    const s = startOf(d, a.state);
    const scn = a.scenario ?? s?.scenario;
    if (scn && groupOf(g, d.id, scn)) return { card: { t: 'item', dir: d.id, scn }, mode: 'proto', start: s?.hash ?? a.state, screen: a.screen ?? null, ...slotReplay };
  }
  const scn = a.scenario && groupOf(g, d.id, a.scenario) ? a.scenario : (g.hero.find((h) => groupOf(g, d.id, h)) ?? d.groups[0]?.scn);
  return scn ? { card: { t: 'item', dir: d.id, scn }, ...slotReplay } : null;
}

// A direction opens on the scenario in view, else its first hero scenario (D30).
export function dirCard(g, dirId, scnNow = null) {
  const d = dirById(g, dirId);
  if (!d) return null;
  if (g.kind === 'sketches') return { t: 'sketch', dir: d.id };
  const scn = scnNow && groupOf(g, d.id, scnNow) ? scnNow : (g.hero.find((h) => groupOf(g, d.id, h)) ?? d.groups[0]?.scn);
  return scn ? { t: 'item', dir: d.id, scn } : null;
}
