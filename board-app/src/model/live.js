// The live loop's record (docs/LIVE.md, "The board"), read for the owner: what the lab is doing, what
// became of each note, and which version of a design to show. Pure; no DOM. `loop` is what the server
// sends for a live gate (live.json without the lab's own bookkeeping, plus the rules), or null.
import { dirById, startScenario } from './gate.js';
import { screenKey } from './agentNotes.js';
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
// Taking a round out, bringing it back or going back to it can wait for the builder: the entry that waits, or null.
export const waiting = (loop, r) => (loop?.entries ?? []).find((e) => [e.undoes, e.brings_back, e.goes_to].includes(r.id) && /^(queued|building)$/.test(e.status)) ?? null;
export const waitingWords = (e) => (e.undoes ? ['Comes out next', 'Being taken out'] : e.brings_back ? ['Coming back next', 'Being brought back'] : ['Goes back to this next', 'Going back to this'])[e.status === 'building' ? 1 : 0];
// The version the owner has already: nothing to go back to. Undoing and going back only show an older round's again (`same`).
const madeIn = (loop, target, n) => { const r = roundsNow(loop).filter((x) => x.n <= n && (x.targets ?? []).includes(target)).at(-1); return r?.same?.[target] ?? r?.id ?? null; };
export const isNow = (loop, r) => (r.targets ?? []).every((t) => madeIn(loop, t, r.n) === (loop.targets?.find((x) => x.id === t)?.round ?? madeIn(loop, t, Infinity)));
// What going back or bringing back did, beyond its own title: what came back along with it, or what was built to do it.
export const linesOf = (loop, r) => (r.kind === 'restore' && !r.brought_back ? [] : r.changed ?? []).filter((x) => x !== roundTitle(r) && !(r.brought_back && x === `“${roundOf(loop, r.brought_back)?.title}” is back`));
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
// Done comparing. "Later" is for every set waiting on this design: they stay behind their button until asked for.
export const putAway = (v, loop) => {
  const s = v.flip?.kind === 'option' ? setOf(loop, v.flip.set) : null;
  return { ...v, flip: null, ...(s ? { later: { ...v.later, ...Object.fromEntries(readySets(loop).filter((x) => x.target === s.target).map((x) => [x.id, true])) } } : {}) };
};
export const flipStep = (loop, flip, d) => {
  if (flip.kind === 'round') return { ...flip, side: flip.side === 'before' ? 'after' : 'before' };
  const keys = ['now', ...setOf(loop, flip.set).options.map((o) => o.key)];
  return { ...flip, key: keys[(keys.indexOf(flip.key) + d + keys.length) % keys.length] };
};

/* ---- the screens where a version differs ----
   The lab names a screen by its picture ("main-s03-start-desktop"), a prototype by its address ("s03-start"). */

function screenId(d, id) {
  let k = String(id);
  if (k.startsWith(`${d.id}-`)) k = k.slice(d.id.length + 1);
  k = k.replace(/-dark$/, '');
  const size = /-(desktop|tablet|mobile|phone)$/.exec(k)?.[1] ?? null;
  return { key: size ? k.slice(0, -size.length - 1) : k, size: size === 'mobile' ? 'phone' : size };
}
// Their keys, only those that differ at this window's size when there are any.
function keysHere(d, ids) {
  const all = (ids ?? []).map((id) => screenId(d, id)), mine = isPhone() ? 'phone' : 'desktop';
  const fit = all.filter((x) => !x.size || x.size === mine);
  return [...new Set((fit.length ? fit : all).map((x) => x.key))];
}
// Where a round differs from the one before. Going back undoes every round since, so it differs where they did.
function roundScreens(loop, r, target) {
  const mine = r.screens?.[target] ?? [];
  if (mine.length || r.kind !== 'restore') return mine;
  const to = roundOf(loop, r.restored)?.n ?? r.n;
  return roundsNow(loop).filter((x) => x.n > to && x.n < r.n).flatMap((x) => x.screens?.[target] ?? []);
}
// Where what a flip shows can be seen: an option's own screens, for "Now" those of any option. Screens every
// option changes come first, so the other choices can be compared without moving again.
function flipScreens(loop, flip, d) {
  if (flip.kind === 'round') { const r = roundOf(loop, flip.round); return r ? keysHere(d, roundScreens(loop, r, d.id)) : []; }
  const s = setOf(loop, flip.set), lists = (s?.options ?? []).map((o) => keysHere(d, o.changed_screens));
  const own = lists[s?.options.findIndex((o) => o.key === flip.key)] ?? [];
  const keys = own.length ? own : [...new Set(lists.flat())];
  const by = (k) => lists.filter((l) => l.includes(k)).length;
  return keys.length ? keys.slice().sort((a, b) => by(b) - by(a)) : s?.state ? keysHere(d, [s.state]) : [];
}

// Go to a design at one of these screens (the one in view when it's among them), showing a flip.
function goScreen(g, v, target, keys, flip) {
  const d = dirById(g, target) ?? (g.dirs.length === 1 ? g.dirs[0] : null);
  if (!d) return v;
  const base = { ...v, flip, cf: null, marking: false, sel: null, info: false, gateInfo: false, ...(isPhone() ? { panelHome: false, panelCard: false } : { panelCard: v.card ? v.panelCard : v.panelHome }) };
  if (g.kind === 'sketches') {
    const here = v.card?.dir === d.id ? v.fpos[d.id] : null;
    const at = d.frames.filter((f) => keys.includes(screenId(d, f.rawId ?? f.id).key));
    const f = at.find((x) => x.id === here) ?? at[0];
    return { ...base, card: { t: 'sketch', dir: d.id }, back: null, ...(f ? { fpos: { ...v.fpos, [d.id]: f.id } } : {}) };
  }
  const mine = v.card?.t === 'item' && v.card.dir === d.id;
  if (mine && effMode(g, v) === 'proto' && (!keys.length || keys.includes(momentOf(g, v)))) return base;
  const starts = keys.map((k) => d.starts.find((x) => screenKey(x.hash) === k)).filter((s) => s && d.groups.some((x) => x.scn === s.scenario));
  const s = (mine && starts.find((x) => x.scenario === v.card.scn)) || starts[0];
  const card = s ? { t: 'item', dir: d.id, scn: s.scenario } : dirCard(g, d.id, (keys[0] && startScenario({ hash: `#${keys[0]}` })) || v.card?.scn);
  if (!card) return v;
  const k = `${card.dir}|${card.scn}`;
  return { ...open(base, card, null), mode: 'proto', flip, ...(s ? { at: { dir: d.id, key: screenKey(s.hash) }, starts: { ...v.starts, [k]: s.hash }, runs: { ...v.runs, [k]: (v.runs[k] ?? 0) + 1 } } : {}) };
}
export function showRound(g, v, loop, r, entry = null) {
  const target = r.targets.includes(v.card?.dir) ? v.card.dir : r.targets.includes(entry?.target) ? entry.target : r.targets[0];
  const flip = { kind: 'round', round: r.id, side: 'after' }, d = dirById(g, target);
  if (!d) return goScreen(g, v, target, [], flip);
  const changed = flipScreens(loop, flip, d), asked = keysHere(d, entry?.screens).filter((k) => !changed.length || changed.includes(k));
  return goScreen(g, v, target, asked.length ? asked : changed, flip);
}
export function showSet(g, v, loop, s) {
  const flip = { kind: 'option', set: s.id, key: 'now' }, d = dirById(g, s.target);
  return goScreen(g, { ...v, later: { ...v.later, [s.id]: false } }, s.target, d ? flipScreens(loop, flip, d) : [], flip);
}
// A choice pressed in the bar. It has to show something: from a screen where that version is no different, it goes
// to one where it is. Only a press moves the owner; walking on by themselves leaves them where they are.
export function pressFlip(g, v, loop, flip) {
  const d = dirById(g, v.card?.dir), keys = d ? flipScreens(loop, flip, d) : [];
  const f = g.kind === 'sketches' ? d?.frames.find((x) => x.id === v.fpos[d.id]) ?? d?.frames[0] : null;
  const here = f ? f.rawId ?? f.id : momentOf(g, v);
  if (!keys.length || (here && keys.includes(screenId(d, here).key))) return { ...v, flip };
  return { ...goScreen(g, v, d.id, keys, flip), marking: v.marking, panelCard: v.panelCard };
}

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
  if (readySets(loop).length) return { tone: 'ready', words: 'Your turn' };
  if (loop.finish_asked_at && loop.mode === 'rounds') return { tone: 'busy', words: 'Finishing' };
  if (loop.flow_approved_at && loop.phase === 'flow') return { tone: 'busy', words: 'Design system on its way' };
  if (ready) return { tone: 'ready', words: 'Ready' };
  return { tone: 'on', words: 'Listening' };
}

/* ---- what became of a note ---- */

export const entriesOf = (loop, noteId) => (loop?.entries ?? []).filter((e) => (e.notes ?? []).includes(noteId));
// What the lab raised by itself, about this design or about all of them. Something the owner had taken out is
// told on its round, unless it couldn't be done.
export const labEntries = (loop, target = null) => (loop?.entries ?? []).filter((e) => !(e.notes ?? []).length && (e.source !== 'undo' || e.status === 'blocked') && (!target || !e.target || e.target === target));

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
  if (e.status === 'answered' && (!e.answer || e.route === 'record')) return { words: 'Noted', tone: 'done' };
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
  const ids = mine.map((e) => e.id), wrong = mine.length && (mine.every((e) => e.misheard) || (loop.actions ?? []).some((a) => a.type === 'not_that' && ids.includes(a.entry) && a.at >= last));
  if (mine.length && !wrong && !((n.updated_at ?? '') > last)) return null;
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
