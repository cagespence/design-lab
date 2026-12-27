// The live loop's record (docs/LIVE.md, "The board"), read for the owner: what the lab is doing, what
// became of each note, and which version of a design to show. Pure; no DOM. `loop` is what the server
// sends for a live gate (live.json without the lab's own bookkeeping, plus the rules), or null.
import { dirById, startScenario } from './gate.js';
import { frameKey, screenKey } from './agentNotes.js';
import { dirCard, hasWords } from './notes.js';
import { effMode, momentOf, open } from './view.js';
import { isPhone } from './phone.js';

export const modeOf = (g, loop) => loop?.mode ?? g.live?.mode ?? null;

/* ---- rounds and versions ---- */

const byN = (a, b) => a.n - b.n;
export const roundOf = (loop, id) => loop?.rounds?.find((r) => r.id === id) ?? null;
export const roundsNow = (loop) => [...(loop?.rounds ?? [])].sort(byN);
// The rounds the owner reads about. Undoing one is said on the round it undid, not as a round of its own.
export const roundsTold = (loop) => roundsNow(loop).filter((r) => r.kind !== 'undo' && !(r.kind === 'restore' && r.undone)).reverse();
export const newest = (loop) => roundsNow(loop).filter((r) => !r.undone && r.kind !== 'undo').at(-1) ?? null;
export const roundName = (r) => (r.n ? `Round ${r.n}` : 'The start');
export const roundTitle = (r) => r.title || (r.kind === 'start' ? 'Where it started' : roundName(r));

// Changes whenever the design the owner has open does. It goes in the page's address.
export function versionOf(loop, target) {
  const mine = roundsNow(loop).filter((r) => (r.targets ?? []).includes(target));
  return `${mine.at(-1)?.n ?? 0}${mine.map((r) => (r.undone ? `u${r.n}` : '')).join('')}`;
}

// A target's version at a round: the newest copy at or before it (only what a round changed is copied).
export function versionAt(loop, id, target) {
  const n = roundOf(loop, id)?.n ?? -1;
  return roundsNow(loop).filter((r) => r.n <= n && r.snapshots?.[target]).at(-1)?.snapshots[target] ?? null;
}
// Taking a round out, or going back to it, waits for the round being built.
export const waiting = (loop, r) => (loop?.entries ?? []).some((e) => (e.undoes === r.id || e.goes_to === r.id) && /^(queued|building)$/.test(e.status));
export const canCompare = (loop, r) => !!r && r.n > 0 && !!r.before && (r.targets ?? []).some((t) => versionAt(loop, r.id, t) && versionAt(loop, r.before, t));

/* ---- what is shown in place of the design as it is ----
   view.flip: { kind: 'round', round, side: 'before' | 'after' } | { kind: 'option', set, key: 'now' | 'a' … } */

export const setOf = (loop, id) => loop?.options?.find((o) => o.id === id) ?? null;
export const readySets = (loop) => (loop?.options ?? []).filter((o) => o.status === 'ready');

// The version a flip shows: { prototype, images } | null for the design as it is.
export function flipVersion(loop, flip, target) {
  if (flip?.kind === 'round') { const r = roundOf(loop, flip.round); return r && versionAt(loop, flip.side === 'before' ? r.before : r.id, target); }
  if (flip?.kind === 'option' && flip.key !== 'now') return setOf(loop, flip.set)?.options.find((o) => o.key === flip.key) ?? null;
  return null;
}
// Does a flip still make sense for what's open?
export function flipHolds(loop, flip, card) {
  if (!flip || !card?.dir) return false;
  if (flip.kind === 'option') { const s = setOf(loop, flip.set); return s?.status === 'ready' && s.target === card.dir; }
  return !!roundOf(loop, flip.round)?.targets?.includes(card.dir);
}
export const flipKey = (flip) => (!flip ? '' : flip.kind === 'option' ? `|${flip.set}:${flip.key}` : `|${flip.round}:${flip.side}`);
// What a note written now has to say about what was showing.
export function flipAbout(flip) {
  if (flip?.kind === 'option' && flip.key !== 'now') return { option: { set: flip.set, key: flip.key } };
  if (flip?.kind === 'round' && flip.side === 'before') return { showing: { round: flip.round, side: 'before' } };
  return {};
}
// A mark made on an option belongs to that option: shown with it, and afterwards if it was the one chosen.
export function onThis(n, flip, loop) {
  const o = n.about?.option;
  if (!o) return !(n.about?.showing && !(flip?.kind === 'round' && flip.side === 'before'));
  if (flip?.kind === 'option' && flip.set === o.set) return flip.key === o.key;
  return setOf(loop, o.set)?.choice === o.key;
}
// Done comparing. A set to choose from waits behind its button.
export const putAway = (v) => ({ ...v, flip: null, ...(v.flip?.kind === 'option' ? { later: { ...v.later, [v.flip.set]: true } } : {}) });
export const flipStep = (loop, flip, d) => {
  if (flip.kind === 'round') return { ...flip, side: flip.side === 'before' ? 'after' : 'before' };
  const keys = ['now', ...setOf(loop, flip.set).options.map((o) => o.key)];
  return { ...flip, key: keys[(keys.indexOf(flip.key) + d + keys.length) % keys.length] };
};

// Go to a design at one of these screens (the one in view when it's among them), showing a flip.
function goScreen(g, v, target, screens, flip) {
  const d = dirById(g, target) ?? (g.dirs.length === 1 ? g.dirs[0] : null);
  if (!d) return v;
  const base = { ...v, flip, cf: null, marking: false, sel: null, info: false, gateInfo: false, ...(isPhone() ? { panelHome: false, panelCard: false } : { panelCard: v.card ? v.panelCard : v.panelHome }) };
  if (g.kind === 'sketches') {
    const here = v.card?.dir === d.id ? v.fpos[d.id] : null;
    const at = d.frames.filter((f) => screens.includes(frameKey(d, f)) || screens.includes(f.id));
    const f = at.find((x) => x.id === here) ?? at[0];
    return { ...base, card: { t: 'sketch', dir: d.id }, back: null, ...(f ? { fpos: { ...v.fpos, [d.id]: f.id } } : {}) };
  }
  if (v.card?.t === 'item' && v.card.dir === d.id && effMode(g, v) === 'proto' && (!screens.length || screens.includes(momentOf(g, v)))) return base;
  const s = d.starts.find((x) => screens.includes(screenKey(x.hash)));
  const scn = s?.scenario ?? (screens[0] ? startScenario({ hash: `#${screens[0]}` }) : null);
  const card = s && d.groups.some((x) => x.scn === scn) ? { t: 'item', dir: d.id, scn } : dirCard(g, d.id, scn ?? v.card?.scn);
  if (!card) return v;
  const k = `${card.dir}|${card.scn}`;
  return { ...open(base, card, null), mode: 'proto', flip, ...(s ? { starts: { ...v.starts, [k]: s.hash }, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 } } : {}) };
}
export function showRound(g, v, loop, r, entry = null) {
  const target = r.targets.includes(v.card?.dir) ? v.card.dir : r.targets.includes(entry?.target) ? entry.target : r.targets[0];
  const changed = r.screens?.[target] ?? [];
  const asked = (entry?.screens ?? []).filter((s) => !changed.length || changed.includes(s));
  return goScreen(g, v, target, asked.length ? asked : changed, { kind: 'round', round: r.id, side: 'after' });
}
export const showSet = (g, v, s) => goScreen(g, { ...v, later: { ...v.later, [s.id]: false } }, s.target, s.state ? [s.state] : [], { kind: 'option', set: s.id, key: 'now' });

/* ---- what the lab is doing ---- */

const GONE = 10 * 60e3; // busy, with nothing listening for this long, is a session that ended
export function presence(loop, doc, ready = false) {
  if (!loop) return null;
  const s = loop.status ?? {}, text = (s.text ?? '').trim();
  const since = Date.now() - (Date.parse(s.since ?? '') || 0);
  const busy = s.doing && s.doing !== 'idle' && (loop.listening || since < GONE);
  if (busy && s.doing === 'reading') return { tone: 'busy', words: 'Reading your note' };
  if (busy && s.doing === 'building') return { tone: 'busy', words: text ? `Building: ${text}` : 'Building' };
  if (busy && s.doing === 'options') return { tone: 'busy', words: 'Making versions to compare' };
  if (busy && s.doing === 'drawing') return { tone: 'busy', words: 'Drawing four more' };
  if (busy) return { tone: 'busy', words: !s.round && text ? text : 'Nearly ready' };
  if (!loop.listening) return { tone: 'off', words: 'Notes are saved' };
  if (loop.finish_asked_at && loop.mode === 'rounds') return { tone: 'busy', words: 'Finishing' };
  if (loop.flow_approved_at && loop.phase === 'flow') return { tone: 'busy', words: 'Design system on its way' };
  if (ready || readySets(loop).length) return { tone: 'ready', words: 'Ready' };
  return { tone: 'on', words: 'Listening' };
}

/* ---- what became of a note ---- */

export const entriesOf = (loop, noteId) => (loop?.entries ?? []).filter((e) => (e.notes ?? []).includes(noteId));
// What the lab raised by itself, about this design or about all of them.
export const labEntries = (loop, target = null) => (loop?.entries ?? []).filter((e) => !(e.notes ?? []).length && e.source !== 'undo' && (!target || !e.target || e.target === target));

export function sourceWords(e) {
  if (e.source === 'fresh_eyes') return 'A fresh look at it';
  if (e.source === 'check') return 'Found in the last look over';
  const tool = /^tool:(.+)$/.exec(e.source ?? '')?.[1];
  if (tool) return `From ${tool.charAt(0).toUpperCase()}${tool.slice(1).replace(/[-_]+/g, ' ')}`;
  return 'From the lab';
}

const STATUS = { queued: ['Up next', 'wait'], building: ['Building', 'busy'], choose: ['Your turn', 'turn'], answered: ['Answered', 'done'], undone: ['Undone', 'off'], blocked: ["Couldn't do this", 'bad'] };
export function statusOf(e) {
  if (e.misheard) return { words: 'Not what you meant', tone: 'off' };
  if (e.status === 'done') return { words: 'Changed', tone: 'done' };
  if (e.status === 'answered' && !e.answer) return { words: 'Noted', tone: 'done' };
  const [words, tone] = STATUS[e.status] ?? ['Heard', 'wait'];
  return { words, tone };
}
export function repeatWords(e) {
  if (!e.repeat_of) return null;
  const n = e.places ?? 0;
  return `You'd said this before.${e.status === 'done' && n ? ` Fixed in ${n} ${n === 1 ? 'place' : 'places'}.` : ''}`;
}
// A note nothing has come back on yet, or whose words changed since.
export function pending(loop, n) {
  if (!loop || !(hasWords(n) || n.kind)) return null;
  const mine = entriesOf(loop, n.id), last = mine.map((e) => e.at ?? '').sort().at(-1) ?? '';
  const read = loop.status?.doing === 'reading';
  const wrong = mine.length && mine.every((e) => e.misheard);
  if (mine.length && !wrong) return read && (n.updated_at ?? '') > last ? 'Reading' : null;
  return read ? (wrong ? 'Reading it again' : 'Reading') : loop.listening ? 'Up next' : 'Not read yet';
}

/* ---- the first ideas ---- */

export const PICK = 'direction';
export const pickOf = (doc) => doc?.picks.find((p) => p.pair === PICK)?.pick ?? null;
export function roleWords(g, d) {
  if (d.role === 'builds_on') return `Builds on ${(dirById(g, d.base?.id) ?? dirById(g, d.base?.name) ?? (d.base?.id === d.base?.name ? null : d.base))?.name ?? 'your favourite'}`;
  if (d.role === 'combines') return 'Combines your favourite parts';
  if (d.role === 'ignores') return 'Ignores your reactions';
  return null;
}
