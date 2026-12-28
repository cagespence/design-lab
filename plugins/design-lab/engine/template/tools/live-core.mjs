// The state of the live loop (docs/LIVE.md): live.json, rules.json, versions and the owner's buttons.
// The board's server and tools/live.mjs both write it, so every write goes through update(): one lock, one
// atomic rename, and a journal, so a crash in the middle of changing a design is finished by the next write.
//
// Everything takes the lab's folder first: the server can serve a lab it doesn't live in. For the same reason
// this file imports nothing from lib.mjs, which knows only its own lab.
//
// How versions work. Every round that changes a target has a full copy in rounds/<id>/<target>/. A target's
// version now is its newest copy. A round also remembers which rounds' changes its version `holds`; undo and
// restore make a new round whose `holds` is that of the version they went back to, and settle() reads from it
// what is undone, what is done and what must not be undone. So going back and forth never loses a copy.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { constants, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export const NAME = /^[a-z0-9][a-z0-9-]*$/;
export const LISTENING_FOR = 60e3;     // a heartbeat older than this: nobody is listening. Longer than the gap between two waits
export const READING_FOR = 12 * 60e3;  // a listener that hasn't answered by now isn't going to
const MODES = ['ideas', 'rounds', 'final'];

// Something the caller can put right. `status` is for the server; code 3 means "the round is stale".
export class LiveError extends Error {
  constructor(message, { status = 400, code = 1, ...more } = {}) { super(message); this.status = status; this.code = code; Object.assign(this, more); }
}
const no = (message, more) => { throw new LiveError(message, more); };

export const nowIso = () => new Date().toISOString();
const ms = (iso) => Date.parse(iso ?? '') || 0;
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const tryJson = (p, dflt = null) => { try { return readJson(p); } catch { return dflt; } };
export const statOf = (p) => { try { return statSync(p); } catch { return null; } };
const inLab = (lab, p) => relative(resolve(lab), resolve(lab, p)).split('\\').join('/');
const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
export const uniq = (a) => [...new Set(a)];
export function writeText(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}
export const writeJson = (path, value) => writeText(path, `${JSON.stringify(value, null, 2)}\n`);

/* ---- where things are ---- */

export function liveDir(lab, gate) {
  if (!NAME.test(gate ?? '')) no(`"${gate}" isn't a gate name`);
  return join(lab, 'stages/live', gate);
}
const livePath = (lab, gate) => join(liveDir(lab, gate), 'live.json');
export const rulesPath = (lab) => join(lab, 'stages/rules.json');
export const feedbackPath = (lab, gate) => join(lab, 'stages/gates', `${gate}.feedback.json`);
export const listeningPath = (lab, gate) => join(liveDir(lab, gate), 'listening.json');
const partDir = (gate, ...rest) => ['stages/live', gate, ...rest].join('/');
export const roundDir = (gate, round, target) => partDir(gate, 'rounds', round, target);
export const workDir = (gate, target) => partDir(gate, 'work', target);

/* ---- the lock ---- */

const nap = (t) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, t);
export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const LOCK_OLD = 60e3;
const tokenIn = (path) => tryJson(path)?.token ?? null;

function tryLock(path) {
  const token = randomBytes(8).toString('hex');
  try { writeFileSync(path, JSON.stringify({ pid: process.pid, token, at: nowIso() }), { flag: 'wx' }); return token; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const st = statOf(path); if (!st) return null;
  const held = tryJson(path), age = Date.now() - st.mtimeMs;
  if (!(held ? !alive(held.pid) || age > LOCK_OLD : age > 5e3)) return null;
  // Its owner is gone. Only one of those waiting may clear it, and only if it is still that same lock.
  const clearing = `${path}.clear`;
  try { writeFileSync(clearing, '', { flag: 'wx' }); } catch { const c = statOf(clearing); if (c && Date.now() - c.mtimeMs > 5e3) rmSync(clearing, { force: true }); return null; }
  try { if (tokenIn(path) === (held?.token ?? null)) rmSync(path, { force: true }); } finally { rmSync(clearing, { force: true }); }
  return null;
}
const unlock = (path, token) => { if (tokenIn(path) === token) rmSync(path, { force: true }); };

const mine = new Set();
export function withLock(path, fn, patience = 30e3) {
  if (mine.has(path)) throw new Error(`already holding ${path}`);
  mkdirSync(dirname(path), { recursive: true });
  const end = Date.now() + patience;
  let token;
  while (!(token = tryLock(path))) { if (Date.now() > end) no('The lab is busy writing. Try again.', { status: 503 }); nap(4 + Math.random() * 12); }
  mine.add(path);
  try { return fn(() => { if (tokenIn(path) !== token) no('Lost the lock while writing. Nothing was changed; try again.', { status: 503 }); }); } finally { mine.delete(path); unlock(path, token); }
}

/* ---- copying a design ---- */

// What makes up a design's folder. Anything else in there (craft results, scratch files) is never copied or replaced.
const DESIGN = /^(app|frames|captures|assets|fonts|images|data|thesis\.md|states\.json|meta\.json|[^.].*\.(html|css|js|mjs|svg|png|jpe?g|webp|woff2?))$/;
export const designParts = (dir) => (existsSync(dir) ? readdirSync(dir).filter((n) => DESIGN.test(n)) : []);
export function hasDesign(dir) { return existsSync(join(dir, 'app/index.html')) || designParts(dir).some((n) => n === 'frames' || n.endsWith('.html')); }

export function copyDesign(from, to) {
  mkdirSync(to, { recursive: true });
  for (const n of designParts(from)) cpSync(join(from, n), join(to, n), { recursive: true, force: true, mode: constants.COPYFILE_FICLONE, filter: (p) => !/(^|\/)(node_modules|\.git)$/.test(p) });
}
// captures/*.json name pictures by their path in the lab, so a copy has to name its own.
function rebase(lab, dir, from, to) {
  const caps = join(dir, 'captures');
  if (!existsSync(caps)) return;
  const first = tryJson(join(caps, 'manifest.json'), [])?.[0]?.file;
  const bases = uniq([from, /^(.+)\/captures\/[^/]+$/.exec(first ?? '')?.[1]].filter((b) => b && b !== to));
  for (const n of readdirSync(caps).filter((f) => f.endsWith('.json'))) {
    const p = join(caps, n), old = readFileSync(p, 'utf8');
    const text = bases.reduce((t, b) => t.split(`"${b}/`).join(`"${to}/`), old);
    if (text !== old) writeFileSync(p, text);
  }
}

// Every copy is made in full beside the real thing first; then each is put in place by renaming.
// `cut`: the last time was cut short, so some of it may be done already.
function carryOut(lab, dir, all, cut = false) {
  const swap = join(dir, '.swap');
  // A builder's copy is the one thing that is nowhere else: put it back first, or leave it where it got to.
  if (cut) all.forEach((p, i) => { const old = join(swap, `${i}-old`), to = join(lab, p.to); if (p.keep_old && existsSync(old)) { rmSync(to, { recursive: true, force: true }); renameSync(old, to); } });
  const puts = all.filter((p) => !(cut && p.keep_old && existsSync(join(lab, p.to, 'scratch/before')) && sameDesign(join(lab, p.from), join(lab, p.to))));
  rmSync(swap, { recursive: true, force: true });
  puts.forEach((p, i) => {
    const from = join(lab, p.from), fresh = join(swap, `${i}-new`);
    if (!designParts(from).length) throw Object.assign(new Error(`nothing to copy in ${p.from}`), { nothing: true });
    copyDesign(from, fresh);
    rebase(lab, fresh, p.from, p.to);
  });
  puts.forEach((p, i) => {
    const to = join(lab, p.to), fresh = join(swap, `${i}-new`), old = join(swap, `${i}-old`);
    mkdirSync(dirname(to), { recursive: true });
    if (p.whole) { // a working copy: nothing of the last one stays, except on request
      if (existsSync(to)) renameSync(to, old);
      renameSync(fresh, to);
      if (p.keep_old && existsSync(old)) { rmSync(join(old, 'scratch'), { recursive: true, force: true }); mkdirSync(join(to, 'scratch'), { recursive: true }); renameSync(old, join(to, 'scratch/before')); }
      return;
    }
    mkdirSync(to, { recursive: true }); mkdirSync(old, { recursive: true });
    const next = designParts(fresh);
    for (const n of uniq([...next, ...designParts(to)])) {
      if (existsSync(join(to, n))) renameSync(join(to, n), join(old, n));
      if (next.includes(n)) renameSync(join(fresh, n), join(to, n));
    }
  });
  rmSync(swap, { recursive: true, force: true });
}

// Is it the same design? Pictures of it don't count.
export function sameDesign(a, b) {
  const files = (dir, base = '') => (existsSync(join(dir, base)) ? readdirSync(join(dir, base), { withFileTypes: true }) : []).filter((d) => (base ? d.name !== 'node_modules' : DESIGN.test(d.name) && d.name !== 'captures')).flatMap((d) => (d.isDirectory() ? files(dir, join(base, d.name)) : [join(base, d.name)])).sort();
  const one = files(a), two = files(b);
  return one.length === two.length && one.every((f, i) => f === two[i] && readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
}

/* ---- live.json ---- */

export function readLive(lab, gate) { const p = livePath(lab, gate); return existsSync(p) ? readJson(p) : null; }

export function newLive(gate, mode) {
  if (!MODES.includes(mode)) no(`mode is one of ${MODES.join(', ')}`);
  return {
    format: 1, gate, mode, phase: mode === 'final' ? 'look' : 'flow', flow_approved_at: null, finish_asked_at: null, more_ideas: null,
    revision: 0, status: { doing: 'idle', text: '', round: null, since: nowIso() }, targets: [], entries: [], rounds: [], options: [], open_round: null,
    dont_undo: [], stop_asking: [], heard: {}, reading: {}, actions: [], fresh: { last_round: 0, runs: [] },
    counters: { entry: 0, round: 0, option: 0, batch: 0, action: 0, dont: 0, fresh: 0 },
    again: {}, chat: {}, started: {}, leftovers: [], earlier: null, // the lab's own; the board never gets these
  };
}

// Change live.json. fn gets the document to change, and `put(from, to)` to replace a design's files with
// another copy's; both happen, or neither. Whatever fn throws changes nothing.
export function update(lab, gate, fn, { create = null } = {}) {
  const dir = liveDir(lab, gate), path = livePath(lab, gate), journal = join(dir, '.journal.json');
  if (!create && !existsSync(path)) no(`${gate} has no live rounds yet. Start them with: node tools/live.mjs start ${gate} --mode … --dir …`, { status: 404 });
  return withLock(join(dir, '.lock'), (stillMine) => {
    const left = existsSync(journal) ? tryJson(journal) : null; // a write that was cut short: finish it
    if (left) {
      try { carryOut(lab, dir, left.puts, true); writeJson(path, left.live); } catch (e) { if (!e.nothing) throw e; } // its copy is gone: go on from live.json
    }
    rmSync(journal, { force: true });
    const live = existsSync(path) ? readJson(path) : create();
    const before = JSON.stringify(live), isNew = !existsSync(path), puts = [];
    const out = fn(live, (from, to, more = {}) => puts.push({ from: inLab(lab, from), to: inLab(lab, to), ...more }));
    settle(live);
    rulesFollow(lab, live);
    if (!isNew && !puts.length && JSON.stringify(live) === before) return out;
    live.revision = (live.revision ?? 0) + 1;
    stillMine();
    if (puts.length) {
      writeJson(journal, { live, puts });
      try { carryOut(lab, dir, puts); } catch (e) {
        // Copies are made before anything is replaced, so a full disk gets here with the designs untouched.
        if (!existsSync(join(dir, '.swap')) || readdirSync(join(dir, '.swap')).every((n) => n.endsWith('-new'))) { rmSync(journal, { force: true }); rmSync(join(dir, '.swap'), { recursive: true, force: true }); }
        throw e;
      }
    }
    writeJson(path, live);
    rmSync(journal, { force: true });
    try { writeRecord(lab, gate, live); } catch { /* words about the state, never worth failing for */ }
    return out;
  });
}

// A write that was cut short leaves the owner's version half replaced until the next one. Don't wait for that.
export function recover(lab, gate) { if (existsSync(join(liveDir(lab, gate), '.journal.json')) && existsSync(livePath(lab, gate))) update(lab, gate, () => {}); }

export const nextId = (live, kind, letter) => `${letter}${(live.counters[kind] = (live.counters[kind] ?? 0) + 1)}`;
const roundId = (n) => `r${String(n).padStart(2, '0')}`;
export const roundOf = (live, id) => live.rounds.find((r) => r.id === id) ?? null;
export const entryOf = (live, id) => live.entries.find((e) => e.id === id) ?? null;
export const setOf = (live, id) => live.options.find((o) => o.id === id) ?? null;
export const targetOf = (live, id) => live.targets.find((t) => t.id === id) ?? null;

export function addEntry(live, fields) {
  const e = {
    id: nextId(live, 'entry', 'e'), notes: [], source: 'owner', said: '', heard: '', intent: 'change', reach: 'here', sure: true, route: 'build', task: '',
    target: null, screens: [], answer: null, assumed: null, rule: null, repeat_of: null, status: 'queued', round: null, option: null, changed: [], places: null,
    why_blocked: null, at: nowIso(), done_at: null, ...fields,
  };
  live.entries.push(e);
  return e;
}

/* ---- versions ---- */

// The round a target's version came from: the newest one that changed it, at or before `until`.
export function versionRound(live, target, until = null) {
  const end = until ? live.rounds.findIndex((r) => r.id === until) : live.rounds.length - 1;
  return live.rounds.slice(0, end + 1).findLast((r) => r.targets.includes(target)) ?? null;
}
// Rounds that went back to an older version are that version again.
export const contentOf = (r, target) => r?.same?.[target] ?? r?.id ?? null;
export const lastBefore = (live, r, target) => live.rounds.slice(0, live.rounds.indexOf(r)).findLast((x) => x.targets.includes(target)) ?? null;
export const snapshotOf = (live, r, target) => roundDir(live.gate, r.id, target);
export const holdsOf = (r, target) => r?.holds?.[target] ?? [];
const STILL = ['start', 'ideas', 'undo'];
// What a round brought into a design, and what it took out of it (going back takes out, bringing back brings in).
function delta(live, r, t) {
  if (!r?.targets.includes(t)) return { in_: [], out: [] };
  const now = holdsOf(r, t), was = holdsOf(lastBefore(live, r, t), t);
  return { in_: now.filter((id) => !was.includes(id)), out: was.filter((id) => !now.includes(id)) };
}
// What a design holds once round `r` is taken out of it, or put back on top of it, and the rest stays.
export function holdsWithout(live, holds, r, t) {
  const { in_, out } = delta(live, r, t), again = live.rounds.filter((x) => x.brought_back === r.id).map((x) => x.id);
  return uniq([...holds.filter((id) => !in_.includes(id) && !again.includes(id)), ...out]);
}
export function holdsWith(live, holds, r, t) { const { in_, out } = delta(live, r, t); return uniq([...holds.filter((id) => !out.includes(id)), ...in_]); }

// Add a round whose version of each target is copied from `from[target]`. An open round keeps working on what it
// started from, so it moves up one number, and is stale when one of its own targets has just changed.
export function addRound(live, put, { kind, title, from, holds, ...more }) {
  const targets = Object.keys(from), open = live.open_round;
  let id;
  if (open && !more.closes) {
    id = open.id;
    open.aliases = [...(open.aliases ?? []), id];
    open.id = roundId(++live.counters.round);
    for (const e of live.entries) if (e.round === id && e.status === 'building') e.round = open.id;
    if (open.targets.some((t) => targets.includes(t))) open.stale = true;
  } else id = more.closes ?? (kind === 'start' ? roundId(0) : roundId(++live.counters.round));
  const before = live.rounds.at(-1) ?? null;
  const round = {
    id, n: before ? before.n + 1 : 0, at: nowIso(), kind, title, entries: [], targets, changed: [], screens: {}, before: before?.id ?? null, turned_down: [],
    undone: false, by: 'lab', ...more,
    holds: Object.fromEntries(targets.map((t) => [t, uniq([...(holds?.[t] ?? holdsOf(versionRound(live, t), t)), ...(STILL.includes(kind) ? [] : [id])])])),
  };
  delete round.closes;
  for (const t of targets) {
    put(from[t], roundDir(live.gate, id, t));
    if (!['start', 'ideas'].includes(kind)) put(from[t], targetOf(live, t).dir);
  }
  live.rounds.push(round);
  return round;
}

// The newest word wins. An entry can say what it takes the place of: a don't-undo line, an older entry, or a rule.
// That holds for as long as the newer entry does, so settle() works it out each time from the marks left here.
export function replaceWith(lab, live, id, by) {
  const line = live.dont_undo.find((d) => d.id === id);
  if (line) return void (live.replaced ??= []).push({ ...line, by: by.id });
  const old = entryOf(live, id) ?? live.entries.find((e) => e.from === id); // `from`: carried over from the gate before
  if (old && old !== by) old.replaced_by = by.id;
  if (id.includes(':')) for (const d of live.dont_undo) if (d.entry === id) (live.replaced ??= []).push({ ...d, by: by.id, quiet: true });
  if (/^rule-/.test(id)) {
    updateRules(lab, (doc) => { const r = doc.rules.find((x) => x.id === id); if (r && r.on !== false) ruleGaveWay(r, live.gate, by.id); });
    for (const e of live.entries) if (e.rule === id && e !== by && !putsBack(e)) e.replaced_by = by.id; // the old rule isn't built any more either
  }
}
// The entry that puts back what a rule changed names the rule, but doesn't ask for it.
export const putsBack = (e) => e.source === 'undo';
const ruleGaveWay = (r, gate, entry) => Object.assign(r, { on: false, off_at: nowIso(), replaced_in: { gate, entry } });

const WAITS = ['queued', 'choose', 'building'];
function settleReplaced(live) {
  // Heard wrongly, or gone with its note: then it never replaced anything. Undone by the owner: what is in the
  // design counts again, but what was only waiting isn't started after all.
  const real = (id) => { const e = entryOf(live, id); return !!e && !e.misheard; }, stands = (id) => real(id) && (entryOf(live, id).status !== 'undone' || !!entryOf(live, id).superseded);
  for (const e of live.entries) {
    if (e.replaced_by && !real(e.replaced_by)) e.replaced_by = null;
    if (!e.replaced_by && e.superseded) {
      const { status, set } = e.superseded, s = set && setOf(live, set.id);
      if (s) Object.assign(s, { status: set.status, done_at: null });
      Object.assign(e, { status, superseded: null, why_blocked: null, done_at: null });
    } else if (e.replaced_by && !e.superseded && !e.dropped && WAITS.includes(e.status) && !live.open_round?.entries.includes(e.id)) { // one that is being built is finished first
      const s = live.options.find((o) => o.entry === e.id && ['building', 'ready', 'merging'].includes(o.status));
      e.superseded = { status: e.status, set: s ? { id: s.id, status: s.status } : null };
      if (s) Object.assign(s, { status: 'dropped', done_at: nowIso() });
      Object.assign(e, { status: 'undone', why_blocked: 'You changed your mind: what you said later takes its place.', done_at: nowIso() });
    }
  }
  live.replaced = (live.replaced ?? []).filter((d) => real(d.by));
  return stands;
}

// Everything that follows from which rounds the versions now hold, and from what is going on.
export function settle(live) {
  const held = new Set(live.targets.flatMap((t) => holdsOf(versionRound(live, t.id), t.id)));
  for (const r of live.rounds) if (!STILL.includes(r.kind)) r.undone = !held.has(r.id);
  const gone = new Set(live.rounds.filter((r) => r.undone).map((r) => r.id)), in_ = new Set(live.rounds.map((r) => r.id));
  for (const e of live.entries) {
    if (!e.round || !in_.has(e.round) || e.dropped) continue;
    if (e.status === 'done' && gone.has(e.round)) e.status = 'undone';
    else if (e.status === 'undone' && !gone.has(e.round)) e.status = 'done';
  }
  const looks = live.rounds.filter((r) => r.kind === 'look'), plainly = live.options.some((s) => s.look && s.status === 'chosen' && s.choice === 'now' && ms(s.done_at) >= ms(looks.at(-1)?.at)); // shown looks since, and kept it plain
  if (live.mode === 'rounds' && live.phase === 'look' && looks.length && looks.every((r) => r.undone) && !plainly) { // they took the look off: the flow is open again
    Object.assign(live, { phase: 'flow', flow_approved_at: null, finish_asked_at: null, skip_look: false });
    for (const k of ['design-system', 'one-check']) { delete live.started?.[k]; delete live.began?.[k]; }
    for (const a of live.actions) if (a.type === 'finish' && a.status === 'pending') a.status = 'done';
  } else if (live.mode === 'rounds' && live.phase === 'flow' && looks.some((r) => !r.undone)) lookIsOn(live);
  const was_ = live.replaced ?? [], stands = settleReplaced(live);
  const kept = (e) => e.status === 'done' && e.round && !(e.replaced_by && stands(e.replaced_by)) && !live.replaced.some((d) => d.round && d.entry === e.id && stands(d.by)) && e.changed.length && !e.rule_off && e.source !== 'undo' && e.intent !== 'undo';
  live.dont_undo = live.dont_undo.filter((d) => !d.round || live.entries.some((e) => e.id === d.entry && kept(e)));
  for (const e of live.entries) if (kept(e) && !live.dont_undo.some((d) => d.entry === e.id && d.round)) live.dont_undo.push({ id: nextId(live, 'dont', 'd'), text: e.changed.join('. '), entry: e.id, round: e.round });
  // Lines of the owner's own ("I like the undo") have no round to come back with.
  for (const { by, quiet, ...d } of was_) if (!d.round) {
    const at = live.dont_undo.findIndex((x) => x.id === d.id), off = stands(by);
    if (off && at >= 0) live.dont_undo.splice(at, 1); else if (!off && at < 0) live.dont_undo.push(d);
  }
  const s = statusNow(live), was = live.status ?? {};
  live.status = s.doing === was.doing && s.text === was.text && s.round === was.round ? was : { ...s, since: nowIso() };
}

const short = (s, n = 70) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`; };
function statusNow(live) {
  const o = live.open_round;
  if (o) {
    const mineNow = o.entries.map((id) => entryOf(live, id)).filter((e) => e && !e.dropped), one = mineNow.length === 1 ? mineNow[0] : null;
    const text = o.kind === 'look' ? 'the design system' : one ? (one.said && !/^\(marked/.test(one.said) ? `“${short(one.said)}”` : short(one.heard)) : mineNow.length ? `${mineNow.length} of your notes` : '';
    return { doing: o.checking ? 'checking' : 'building', text, round: o.id };
  }
  const making = live.options.find((x) => x.status === 'building');
  if (making) return { doing: 'options', text: making.question, round: null };
  if (live.more_ideas && !live.more_ideas.done_at) return { doing: 'drawing', text: 'Four more ideas', round: null };
  if (Object.keys(live.reading).length) return { doing: 'reading', text: 'Reading your note', round: null };
  if (live.started?.['one-check']) return { doing: 'checking', text: 'Trying every screen', round: null };
  return { doing: 'idle', text: '', round: null };
}

/* ---- words ---- */

const screensCache = new Map();
export function screensOf(lab, dir) {
  const p = [join(lab, dir, 'states.json'), join(lab, dir, 'captures/manifest.json')].find((x) => existsSync(x));
  if (!p) return [];
  const st = statSync(p), key = `${p}|${st.mtimeMs}|${st.size}`;
  if (!screensCache.has(key)) {
    const raw = tryJson(p, []);
    screensCache.set(key, list(raw).filter((s) => s?.id && !s.profile && s.theme !== 'dark').map((s) => ({ id: s.id, caption: s.caption ?? '', scenario: s.scenario ?? /(?:^|-)(s\d\d)(?:-|$)/.exec(s.id)?.[1] ?? (/(?:^|-)edge(?:-|$)/.test(s.id) ? 'edge' : null) })));
  }
  return screensCache.get(key);
}
// Agents are told to keep the lab's ids out of what the owner reads. When one slips through, say its name instead.
export function plain(lab, live, text) {
  if (typeof text !== 'string') return text;
  let t = text;
  const names = [...live.targets.map((x) => [x.id, x.name]), ...live.targets.flatMap((x) => screensOf(lab, x.dir).map((s) => [s.id, s.caption ? `“${s.caption}”` : 'that screen']))];
  for (const [id, name] of names.filter(([id]) => /\d/.test(id) && id.includes('-')).sort((a, b) => b[0].length - a[0].length)) t = t.replaceAll(id, name);
  return t.replace(/\br(\d\d)\b/g, (_, n) => (Number(n) ? `Round ${roundOf(live, `r${n}`)?.n ?? Number(n)}` : 'the start'))
    .replace(/\s*\((?:e\d+|rule-\d+|n\d+|o\d+)\)/g, '').replace(/\brule-\d+\b/g, 'your rule').replace(/\be\d+\b/g, 'an earlier note').trim();
}

/* ---- the owner's rules ---- */

export function readRules(lab) { const r = tryJson(rulesPath(lab)); return r && Array.isArray(r.rules) ? r : { format: 1, rules: [] }; }
export const activeRules = (lab) => readRules(lab).rules.filter((r) => r.on !== false);
export function updateRules(lab, fn) {
  return withLock(join(lab, 'stages', '.rules.lock'), (stillMine) => {
    const p = rulesPath(lab), doc = existsSync(p) ? readJson(p) : { format: 1, rules: [] };
    const before = JSON.stringify(doc), out = fn(doc);
    if (JSON.stringify(doc) !== before) { stillMine(); writeJson(p, doc); }
    return out;
  });
}
export function badCheck(c) {
  if (c == null) return null;
  const keys = Object.keys(c);
  if (typeof c !== 'object' || keys.length !== 1) return 'has to be null or one of never_selector, never_text, max_words_per_screen';
  const v = c[keys[0]];
  if (keys[0] === 'never_selector') return typeof v === 'string' && v.trim() ? null : 'never_selector is a CSS selector';
  if (keys[0] === 'max_words_per_screen') return Number.isInteger(v) && v > 0 ? null : 'max_words_per_screen is a whole number';
  if (keys[0] !== 'never_text') return `doesn't know "${keys[0]}"`;
  try { if (typeof v !== 'string' || !v.trim() || new RegExp(v, 'i').test('')) return 'never_text matches an empty text'; return null; } catch (e) { return `never_text isn't a regular expression: ${e.message}`; }
}
export function addRule(doc, { text, why = null, said = '', from = null, check = null, replaces = null }) {
  const same = doc.rules.find((r) => r.on !== false && r.text.trim().toLowerCase() === text.trim().toLowerCase());
  const old = replaces && doc.rules.find((r) => r.id === replaces && r !== same);
  if (old && old.on !== false) ruleGaveWay(old, from?.gate ?? null, from?.entry ?? null);
  if (same) { if (check && !same.check) same.check = check; return same; }
  const id = `rule-${Math.max(0, ...doc.rules.map((r) => Number(r.id.slice(5)) || 0)) + 1}`;
  const rule = { id, text: text.trim(), why, said, from, check, on: true, at: nowIso(), off_at: null, repeats: 0, applied: [] };
  if (old) old.replaced_by = id;
  doc.rules.push(rule);
  return rule;
}
export const checkedRule = (r) => ({ id: r.id, text: r.text, why: r.why ?? null, said: r.said, check: r.check ?? null, repeats: r.repeats ?? 0 });

/* ---- the notes ---- */

const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export const noteHash = (n) => createHash('sha1').update(JSON.stringify(sorted([(n.text ?? '').trim(), n.kind ?? null, n.choice ?? null, n.about ?? {}]))).digest('hex').slice(0, 16);
// A note says something with words, an answer, or a mark whose kind is the message ("remove", "rework").
export const says = (n) => !!((n.text ?? '').trim() || n.choice || n.about?.agent_note?.response || (n.kind && n.kind !== 'note' && n.about && Object.keys(n.about).length));

// { notes, at } | null when the file isn't there or can't be read (which never means "all notes were deleted").
function readNotes(lab, gate, live) {
  const p = feedbackPath(lab, gate), doc = tryJson(p);
  const notes = (Array.isArray(doc?.notes) ? doc.notes : []).filter((n) => n && typeof n.id === 'string');
  // Said in the chat and not read yet: kept here too, since an open board may save over it.
  for (const n of Object.values(live?.chat ?? {})) if (!notes.some((x) => x.id === n.id)) notes.push(n);
  return { notes, known: Array.isArray(doc?.notes), at: statOf(p)?.mtimeMs ?? 0, submitted: !!doc?.submitted, submitted_at: doc?.submitted_at ?? null };
}
export const feedbackNow = (lab, gate, live = readLive(lab, gate)) => readNotes(lab, gate, live);

// Notes nobody has read, or that say something else than when they were read, or that were heard wrongly.
// The file's own time caps a note's, so a phone whose clock is ahead can't keep its notes waiting.
export function unreadNotes(lab, gate, settleSeconds = 4, live = readLive(lab, gate)) {
  const fb = readNotes(lab, gate, live), out = [];
  for (const n of fb.notes) {
    if (!says(n)) continue;
    const hash = noteHash(n), again = live?.again?.[n.id] ?? null, was = live?.heard?.[n.id] ?? null, reading = live?.reading?.[n.id] ?? null;
    if (reading && Date.now() - ms(reading.at) < READING_FOR) continue; // read again afterwards if it has changed
    if (!reading && !again && was?.hash === hash) continue;
    if (Date.now() - Math.min(ms(n.updated_at) || Infinity, fb.at || Infinity) < settleSeconds * 1000) continue;
    out.push({ ...n, hash, edited: !!was && was.hash !== hash, ...(again ? { was_heard: again } : {}) });
  }
  for (const [id, a] of Object.entries(live?.again ?? {})) { // words about something the lab raised itself: no note to go back to
    if (a.text != null && !live.reading[id]) out.push({ id, text: a.text, kind: 'note', about: {}, hash: 'words', was_heard: a });
  }
  return out;
}
// Entries still to be built whose note is being read again: don't build the old words.
export function heldEntries(lab, gate, live) {
  const waiting = new Set([...unreadNotes(lab, gate, 0, live).map((n) => n.id), ...Object.keys(live.reading)]);
  return new Set(live.entries.filter((e) => e.status === 'queued' && e.notes.some((n) => waiting.has(n))).map((e) => e.id));
}
// Work asked for in a note the owner has deleted since, or emptied.
export function orphans(lab, gate, live) {
  const fb = readNotes(lab, gate, live);
  if (!fb.known) return [];
  const there = new Set(fb.notes.filter(says).map((n) => n.id));
  return live.entries.filter((e) => e.status === 'queued' && e.source === 'owner' && !e.undoes && !e.goes_to && !e.brings_back && !e.merge && e.notes.length && e.notes.every((n) => live.heard[n] && !there.has(n) && !/^chat-/.test(n)));
}
export function dropOrphans(lab, gate, live) {
  const gone = orphans(lab, gate, live);
  if (!gone.length) return;
  for (const e of gone) for (const n of e.notes) delete live.heard[n]; // read again if it comes back
  live.entries = live.entries.filter((e) => !gone.includes(e));
  rulesBack(lab, live, gone); rulesGone(lab, live, gone);
}
// Entries that no longer count: a rule they took the place of is on again, …
export function rulesBack(lab, live, gone) {
  updateRules(lab, (doc) => { for (const r of doc.rules) if (r.on === false && r.replaced_in?.gate === live.gate && gone.some((e) => e.id === r.replaced_in.entry)) { Object.assign(r, { on: true, off_at: null }); delete r.replaced_in; delete r.replaced_by; } });
}
// … and a rule nobody else asked for goes with them.
export function rulesGone(lab, live, gone) {
  updateRules(lab, (doc) => { for (const r of doc.rules) if (r.on !== false && gone.some((e) => e.id === r.from?.entry && r.from.gate === live.gate) && !live.entries.some((e) => e.rule === r.id && !e.misheard && !putsBack(e))) Object.assign(r, { on: false, off_at: nowIso() }); });
}

// Undo means all of a round: a rule that came with it goes too, or the next round would bring the change straight
// back, and a rule it took the place of holds again. Bringing the round back does the opposite. Worked out from the
// rounds each time, so a write that was cut short puts itself right.
function rulesFollow(lab, live) {
  const going = (x) => !x.dropped && (['queued', 'building'].includes(x.status) || (x.status === 'done' && !x.round));
  const out = (e) => { const r = e.round && roundOf(live, e.round); return !!r && (r.undone ? !live.entries.some((x) => x.brings_back === r.id && going(x)) : live.entries.some((x) => x.undoes === r.id && going(x))); };
  const asked = (r) => live.entries.filter((e) => e.rule === r.id && !putsBack(e) && (e.id === r.from?.entry || e.repeat_of) && !e.dropped && !e.misheard); // the note it came from, and every time they said it again
  const follow = (doc) => {
    let n = 0;
    const look = live.rounds.findLast((r) => r.kind === 'look' && !r.undone);
    for (const r of doc.rules) {
      // Said about the look before the design system was on: the round that put it on is where it was first applied.
      if (look && r.on !== false && live.entries.some((e) => e.rule === r.id && e.route === 'record' && !e.dropped && !e.misheard && ms(e.at) <= ms(look.at)) && !(r.applied ?? []).some((a) => a.gate === live.gate && a.round === look.id)) { n++; (r.applied ??= []).push({ gate: live.gate, round: look.id, places: null }); }
      const by = r.replaced_in?.gate === live.gate && r.on === false ? entryOf(live, r.replaced_in.entry) : null, again = r.back_from?.gate === live.gate && r.on !== false ? entryOf(live, r.back_from.entry) : null;
      if (by && out(by)) { n++; Object.assign(r, { on: true, off_at: null, back_from: { ...r.replaced_in, by: r.replaced_by ?? null } }); delete r.replaced_in; delete r.replaced_by; }
      else if (again && !out(again)) { n++; ruleGaveWay(r, live.gate, again.id); if (r.back_from.by) r.replaced_by = r.back_from.by; delete r.back_from; }
      if (r.from?.gate !== live.gate) continue;
      const mine = asked(r); if (!mine.length) continue;
      const gone = mine.every(out);
      if (gone && r.on !== false) { n++; r.off_at = nowIso(); Object.assign(r, { on: false, undone_at: r.off_at }); }
      else if (!gone && r.on === false && r.undone_at && r.undone_at === r.off_at && !doc.rules.some((x) => x !== r && x.on !== false && x.text.toLowerCase() === r.text.toLowerCase())) { n++; Object.assign(r, { on: true, off_at: null }); delete r.undone_at; }
      // The same rule still waiting to be built somewhere else waits with it.
      for (const e of live.entries) if (e.rule === r.id && !mine.includes(e) && !putsBack(e)) {
        if (gone && e.status === 'queued') Object.assign(e, { status: 'undone', rule_undone: true });
        else if (gone && e.status === 'building' && !e.dropped) Object.assign(e, { dropped: true, rule_off: true });
        else if (!gone && r.on !== false && e.rule_undone) { e.status = 'queued'; delete e.rule_undone; }
      }
    }
    return n;
  };
  if (follow(readRules(lab))) updateRules(lab, follow);
}

export function isListening(lab, gate) { const l = tryJson(listeningPath(lab, gate)); return !!l && Date.now() - ms(l.at) < LISTENING_FOR; }

/* ---- what the owner's buttons do ----
   Each works on the document inside update(), and returns what happened: { round } made at once, or { entry } for
   the builder. `from` says whose words it answers: { notes, said }. */

function undoIn(live, put, { round }, from = {}) {
  const r = roundOf(live, round);
  if (!r || STILL.includes(r.kind)) no("There's no such change to undo.");
  if (r.undone) no('That change is already taken out.');
  if (live.entries.some((e) => e.undoes === r.id && ['queued', 'building'].includes(e.status))) no('That is already being taken out.');
  const newest = r.targets.every((t) => { const v = versionRound(live, t); return v.id === r.id || contentOf(v, t) === r.id; });
  if (live.open_round || !newest) {
    const lines = r.changed.length ? r.changed : [r.title];
    return { entry: addEntry(live, {
      source: from.notes?.length ? 'owner' : 'undo', notes: from.notes ?? [], said: from.said ?? '', heard: `Take out ${roundWord(r)}: ${r.title}`, intent: 'undo', target: r.targets.length === 1 ? r.targets[0] : null,
      screens: uniq(Object.values(r.screens).flat()), undoes: r.id,
      task: `Take out what round ${r.id} changed, on every screen it changed: ${lines.join('; ')}. Keep everything built since that doesn't depend on it. How it was before: ${r.targets.map((t) => snapshotOf(live, lastBefore(live, r, t), t)).join(', ')}`,
    }) };
  }
  const back = Object.fromEntries(r.targets.map((t) => [t, lastBefore(live, r, t)]));
  return { round: addRound(live, put, {
    kind: 'undo', title: `Undid “${r.title}”`, undid: r.id, screens: r.screens, changed: [`“${r.title}” is taken out`], turned_down: r.kind === 'restore' ? [] : r.changed.length ? r.changed : [r.title],
    from: Object.fromEntries(r.targets.map((t) => [t, snapshotOf(live, back[t], t)])), holds: Object.fromEntries(r.targets.map((t) => [t, holdsOf(back[t], t)])),
    same: Object.fromEntries(r.targets.map((t) => [t, contentOf(back[t], t)])),
  }) };
}
const roundWord = (r) => (r.n ? `Round ${r.n}` : 'the start');

// A round that was taken out comes back, and only that round: everything made since stays. When nothing that stands
// was made without it, its own version is that already. Otherwise the builder puts it on top.
function bringBack(live, put, r, targets, from) {
  if (live.entries.some((e) => e.brings_back === r.id && ['queued', 'building'].includes(e.status))) no('That is already on its way back.');
  const holds = (t) => holdsOf(versionRound(live, t), t), real = (ids, t) => ids.filter((id) => !(roundOf(live, id)?.kind === 'restore' && roundOf(live, id).same?.[t])); // going back made nothing new
  const last = (t) => live.rounds.findLast((x) => x.targets.includes(t) && holdsOf(x, t).includes(r.id)); // what else its version holds has to have been there when it went
  const whole = targets.every((t) => real(holds(t), t).every((id) => holdsOf(r, t).includes(id)) && real(holdsOf(r, t), t).every((id) => holds(t).includes(id) || holdsOf(last(t), t).includes(id)));
  if (live.open_round || !whole) {
    const lines = r.changed.length ? r.changed : [r.title];
    return { entry: addEntry(live, {
      source: from.notes?.length ? 'owner' : 'undo', notes: from.notes ?? [], said: from.said ?? '', heard: `Bring back ${roundWord(r)}: ${r.title}`, intent: 'undo', target: targets.length === 1 ? targets[0] : null,
      screens: uniq(Object.values(r.screens).flat()), brings_back: r.id,
      task: `The owner took out round ${r.id} and wants it back. Put what it changed back, on top of the version as it is now, on every screen it changed: ${lines.join('; ')}. Keep everything built since, and bring back nothing else that was taken out. What it changed is the difference between ${targets.map((t) => `${snapshotOf(live, lastBefore(live, r, t), t)} (before it) and ${snapshotOf(live, r, t)} (after it)`).join(', ')}`,
    }) };
  }
  const back = uniq([...targets.flatMap((t) => real(holdsOf(r, t), t).filter((id) => !holds(t).includes(id))), r.id]).map((id) => roundOf(live, id)).sort((a, b) => a.n - b.n);
  return { round: addRound(live, put, {
    kind: 'restore', title: `Brought back “${r.title}”`, restored: r.id, brought_back: r.id, screens: r.screens, changed: back.map((x) => `“${x.title}” is back`),
    from: Object.fromEntries(targets.map((t) => [t, snapshotOf(live, r, t)])), holds: Object.fromEntries(targets.map((t) => [t, holdsOf(r, t)])), same: Object.fromEntries(targets.map((t) => [t, contentOf(r, t)])),
  }) };
}

function restoreIn(live, put, { round, target = null }, from = {}) {
  const r = roundOf(live, round);
  if (!r) no("There's no such version.");
  if (target && !targetOf(live, target)) no("There's no such design.");
  const lost = (target ? [target] : r.targets).filter((t) => r.targets.includes(t));
  if (!STILL.includes(r.kind) && lost.length && lost.every((t) => !holdsOf(versionRound(live, t), t).includes(r.id))) return bringBack(live, put, r, lost, from);
  const wanted = target ? [target] : r.targets, at = Object.fromEntries(wanted.map((t) => [t, versionRound(live, t, r.id)]));
  const targets = wanted.filter((t) => at[t] && contentOf(versionRound(live, t), t) !== contentOf(at[t], t));
  if (!targets.length) no("That's already the version you have.");
  if (live.open_round) return { entry: addEntry(live, {
    source: from.notes?.length ? 'owner' : 'undo', notes: from.notes ?? [], said: from.said ?? '', heard: `Go back to ${roundWord(r)}`, intent: 'undo', target: targets.length === 1 ? targets[0] : null, goes_to: r.id,
    task: `Go back to the version of round ${r.id}, exactly. It is in full at ${targets.map((t) => snapshotOf(live, at[t], t)).join(', ')}: replace what is in work_dir with it, and change nothing else.`,
  }) };
  return { round: addRound(live, put, {
    kind: 'restore', title: r.n ? `Back to Round ${r.n}` : 'Back to the start', restored: r.id, changed: [r.n ? `Back to Round ${r.n}, “${r.title}”` : 'Back to how it started'],
    from: Object.fromEntries(targets.map((t) => [t, snapshotOf(live, at[t], t)])), holds: Object.fromEntries(targets.map((t) => [t, holdsOf(at[t], t)])),
    same: Object.fromEntries(targets.map((t) => [t, contentOf(at[t], t)])),
  }) };
}

function chooseIn(live, put, { option, choice, words = null }) {
  const set = setOf(live, option), said = String(words ?? '').trim();
  if (!set) no("There's nothing to choose between there.");
  if (set.status !== 'ready') no({ building: "Those versions aren't ready yet.", merging: 'That choice is already being built.', dropped: 'Those versions are gone.' }[set.status] ?? 'You already chose there. Use the version history to go back.');
  const opt = set.options.find((o) => o.key === choice), e = entryOf(live, set.entry);
  if (choice !== 'now' && !opt) no(`Choose "now" or one of: ${set.options.map((o) => o.key).join(', ')}.`);
  Object.assign(set, { choice, words: said || null });
  const over = (status) => Object.assign(set, { status, done_at: nowIso() });
  const others = set.options.filter((o) => o.key !== choice).map((o) => o.name);
  if (choice === 'now') {
    over('chosen');
    if (set.look) lookIsOn(live); // they like it plain, so don't ask again
    if (!said) { if (e) Object.assign(e, { status: 'done', changed: ['Kept as it was'], done_at: nowIso() }); return {}; }
    if (e) Object.assign(e, { status: 'done', changed: ['Kept as it was, with your change on top'], done_at: nowIso() });
    return { entry: addEntry(live, { notes: e?.notes ?? [], said, heard: `Keep it as it is, but: ${short(said, 120)}`, target: set.target, screens: set.state ? [set.state] : [], task: `The owner compared other versions and kept the current one, with this change: “${said}”` }) };
  }
  if (!said && versionRound(live, set.target)?.id === set.base) {
    over('chosen');
    const round = addRound(live, put, {
      kind: set.look ? 'look' : set.outside ? 'outside' : 'options', title: opt.name, entries: e ? [e.id] : [], changed: opt.changed?.length ? opt.changed : [`${opt.name}, as you chose`],
      turned_down: uniq([...(set.turned_down ?? []), ...others]), screens: { [set.target]: opt.changed_screens ?? [] }, from: { [set.target]: opt.dir }, by: set.outside ? opt.by : 'lab',
    });
    if (e) Object.assign(e, { status: 'done', round: round.id, changed: round.changed, done_at: nowIso() });
    return { round };
  }
  // The version has moved on since, or there's a "but": the builder brings the two together.
  over('merging');
  const why = said ? `The owner chose “${opt.name}” with this condition, which wins over the option: “${said}”` : `The owner chose “${opt.name}”. The version it was made from has changed since, and those changes stay.`;
  const work = { status: 'queued', route: 'build', merge: set.id, task: `Bring in the version the owner chose, in ${opt.dir}. ${why}` };
  const entry = e ? Object.assign(e, work) : addEntry(live, { said, heard: `Go with “${opt.name}”`, target: set.target, option: set.id, ...work });
  return { entry };
}
export function lookIsOn(live) {
  live.phase = 'look';
  live.flow_approved_at ??= nowIso();
  delete live.started?.['design-system'];
  for (const a of live.actions) if (a.type === 'approve_flow' && a.status === 'pending') a.status = 'done';
}

function ruleOffIn(lab, live, { rule }) {
  const r = readRules(lab).rules.find((x) => x.id === rule);
  if (!r) no("There's no such rule.");
  if (r.on === false) no('That rule is already off.');
  const mineNow = live.entries.filter((e) => e.rule === rule && !putsBack(e));
  for (const e of mineNow) if (e.status === 'queued') Object.assign(e, { status: 'undone', dropped: true });
  const building = mineNow.filter((e) => e.status === 'building');
  for (const e of building) Object.assign(e, { dropped: true, rule_off: true });
  for (const e of mineNow) if (e.status === 'done') e.rule_off = true;
  const in_look = live.rounds.some((x) => x.kind === 'look' && !x.undone && (r.applied ?? []).some((a) => a.gate === live.gate && a.round === x.id && a.places == null)); // before that round there was no look at all
  const from_before = ms(r.at) < ms(live.rounds[0]?.at) || in_look; // the design was made with it, so no round shows what it did
  const rounds = uniq([...mineNow.filter((e) => e.status === 'done' && e.round).map((e) => e.round), ...(r.applied ?? []).filter((a) => a.gate === live.gate && !(in_look && a.places == null)).map((a) => a.round)]).filter((id) => roundOf(live, id) && !roundOf(live, id).undone);
  updateRules(lab, (doc) => Object.assign(doc.rules.find((x) => x.id === rule), { on: false, off_at: nowIso() }));
  if (!rounds.length && !from_before) return {};
  return { entry: addEntry(live, {
    source: 'undo', intent: 'undo', reach: 'everywhere', rule, heard: `Put back what “${r.text}” changed`,
    task: `The owner turned off the rule “${r.text}”. Put back what it changed, everywhere, and keep everything else built since.${from_before ? ' The design was first made with this rule on, so look for what it left out or did another way because of it. If there is nothing, that is done too: say so in "changed".' : ''}${rounds.length ? ' Its rounds, with how it was before each: ' : ''}${rounds.map((id) => { const x = roundOf(live, id); return `${id} (${x.changed.join('; ')}) before: ${x.targets.map((t) => snapshotOf(live, lastBefore(live, x, t), t)).join(', ')}`; }).join('. ')}`,
  }) };
}

function notThatIn(lab, live, put, { entry, words = null }) {
  const e = entryOf(live, entry), said = String(words ?? '').trim();
  if (!e) no("There's no such note.");
  if (e.dropped || (e.status === 'undone' && live.again && e.notes.some((n) => live.again[n]))) no('That is already being read again.');
  let out = {};
  if (e.status === 'done' && e.round && !roundOf(live, e.round)?.undone) {
    const r = roundOf(live, e.round), others = r.entries.filter((id) => id !== e.id && entryOf(live, id)?.status === 'done');
    // Only this one was wrong: taking the whole round out would take the others with it.
    if (!others.length) out = undoIn(live, put, { round: r.id });
    else out = { entry: addEntry(live, {
      source: 'undo', intent: 'undo', target: e.target, screens: e.screens, heard: `Take out: ${short(e.changed.join('; ') || e.heard, 120)}`,
      task: `The lab misread a note. Take out only this part of round ${r.id}: ${e.changed.join('; ')}. The rest of that round stays. How it was before: ${r.targets.map((t) => snapshotOf(live, lastBefore(live, r, t), t)).join(', ')}`,
    }) };
  }
  for (const o of live.options) if (o.entry === e.id && ['building', 'ready', 'merging'].includes(o.status)) Object.assign(o, { status: 'dropped', done_at: nowIso() });
  if (!live.open_round?.entries.includes(e.id)) e.status = 'undone';
  Object.assign(e, { dropped: true, misheard: true });
  rulesBack(lab, live, [e]);
  if (e.rule && !e.repeat_of && !putsBack(e)) updateRules(lab, (doc) => { const r = doc.rules.find((x) => x.id === e.rule); if (r) Object.assign(r, { on: false, off_at: nowIso() }); });
  live.dont_undo = live.dont_undo.filter((d) => d.entry !== e.id);
  // Another part of the same note called wrong before anyone read it again: both count.
  const first = Object.fromEntries(e.notes.filter((n) => live.again[n] && !live.reading[n]).map((n) => [n, live.again[n]])), both = (a, b) => [a, b].filter(Boolean).join(' / ') || null;
  const wrong = { entry: e.id, heard: e.heard, words: said || null, others: live.entries.filter((x) => x !== e && !x.dropped && x.notes.some((n) => e.notes.includes(n))).map((x) => ({ id: x.id, heard: x.heard, status: x.status })), at: nowIso() };
  if (e.notes.length) for (const n of e.notes) live.again[n] = first[n] ? { ...wrong, heard: both(first[n].heard, wrong.heard), words: both(first[n].words, wrong.words) } : wrong;
  else if (said) live.again[`words-${e.id}`] = { ...wrong, text: said };
  return out;
}

const askedAt = (live, key) => { live[key] ??= nowIso(); return {}; };
const LAB_DOES = ['more_ideas', 'approve_flow', 'finish'];
const DO = {
  undo: undoIn, restore: restoreIn, choose: chooseIn,
  more_ideas(live) { if (live.mode !== 'ideas') no('There are no more ideas to ask for here.'); if (live.more_ideas) no(live.more_ideas.done_at ? 'You have the next four already.' : 'The next four are on their way.'); live.more_ideas = { asked_at: nowIso(), done_at: null }; return {}; },
  approve_flow(live) { if (live.mode !== 'rounds') no("There's no flow to approve here."); if (live.flow_approved_at) no('You approved the flow already.'); return askedAt(live, 'flow_approved_at'); },
  // Nobody finishes a flow they don't approve of. Finishing before that is the board's "Skip the look".
  finish(live) { if (live.mode !== 'rounds') no("There's nothing to finish here."); if (live.finish_asked_at) no("It's on its way."); if (live.phase === 'flow' && !live.flow_approved_at) live.skip_look = true; live.flow_approved_at ??= nowIso(); return askedAt(live, 'finish_asked_at'); },
};
export const ACTIONS = [...Object.keys(DO), 'rule_off', 'not_that'];

// One action, inside update(). Used by the buttons, by `live.mjs undo` and the like, and by what a listener heard.
export function actIn(lab, live, put, { type, ...fields }, from = {}) {
  if (!ACTIONS.includes(type)) no(`"${type}" isn't something the board can do. It can: ${ACTIONS.join(', ')}.`);
  const only = Object.fromEntries(['round', 'option', 'choice', 'words', 'rule', 'entry', 'target'].filter((k) => fields[k] != null).map((k) => [k, fields[k]]));
  for (const [k, v] of Object.entries(only)) if (typeof v !== 'string') no(`${k} has to be text.`);
  const out = type === 'rule_off' ? ruleOffIn(lab, live, only) : type === 'not_that' ? notThatIn(lab, live, put, only) : DO[type](live, put, only, from);
  const lab_does = LAB_DOES.includes(type);
  const action = { id: nextId(live, 'action', 'a'), type, at: nowIso(), status: lab_does ? 'pending' : 'done', by_server: !lab_does, error: null, ...only, ...(out.round ? { made: out.round.id } : {}), ...(out.entry ? { queued: out.entry.id } : {}) };
  live.actions.push(action);
  return action;
}
// Validates, stores, and does what can be done at once. Throws a LiveError with the reason when it can't be done.
export function act(lab, gate, action, { wait = false } = {}) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) no('An action is an object with a type.');
  let done;
  try { done = update(lab, gate, (live, put) => structuredClone(actIn(lab, live, put, action))); } catch (e) {
    if (!(e instanceof LiveError)) { // the disk, not the owner: keep a trace of it
      try { update(lab, gate, (live) => { live.actions.push({ id: nextId(live, 'action', 'a'), at: nowIso(), by_server: true, ...action, status: 'failed', error: e.message }); }); } catch { /* the disk again */ }
    }
    throw e;
  }
  if (done.made) refreshGate(lab, gate, { wait });
  return done;
}
export const undoRound = (lab, gate, round, o) => act(lab, gate, { type: 'undo', round }, o);
export const restoreRound = (lab, gate, round, { target, ...o } = {}) => act(lab, gate, { type: 'restore', round, target }, o);
export const chooseOption = (lab, gate, option, choice, words = null, o = {}) => act(lab, gate, { type: 'choose', option, choice, words }, o);
export const ruleOff = (lab, gate, rule, o) => act(lab, gate, { type: 'rule_off', rule }, o);

/* ---- telling the board ---- */

// Have gate.mjs read the changed folders again (it lets one in at a time). It failing costs a refresh, never the
// change itself. The server doesn't wait for it, and asks once more when something changed meanwhile.
const refreshing = new Map();
export function refreshGate(lab, gate, { wait = false } = {}) {
  const page = join(lab, 'board/gates', gate, 'gate.json'), tool = join(lab, 'tools/gate.mjs'), args = [tool, 'refresh', gate], how = { cwd: lab, stdio: 'ignore', timeout: 40e3 };
  if (!existsSync(page)) return;
  const touch = () => { try { const g = readJson(page); writeJson(page, { ...g, revision: (g.revision ?? 1) + 1, updated_at: nowIso() }); } catch { /* the next refresh */ } };
  if (!existsSync(tool)) return touch(); // a folder with data and no engine
  if (wait) { if (spawnSync(process.execPath, args, how).status !== 0) touch(); return; }
  if (refreshing.has(page)) { refreshing.set(page, true); return; }
  refreshing.set(page, false);
  let over = false;
  const end = (code) => { if (over) return; over = true; if (code !== 0) touch(); const more = refreshing.get(page); refreshing.delete(page); if (more) refreshGate(lab, gate); };
  const p = spawn(process.execPath, args, how);
  p.on('error', () => end(1)); p.on('exit', end);
}

const seen = new Map(); // a round's copy never changes, so what is in it is read once
function versionFiles(lab, dir, keep) {
  const key = join(lab, dir), at = statOf(join(key, 'captures/manifest.json'))?.mtimeMs ?? 0;
  if (keep && seen.get(key)?.at === at) return seen.get(key).out;
  const images = {};
  for (const c of list(tryJson(join(key, 'captures/manifest.json'), []))) if (c?.id && c.file && !c.profile) images[c.id] = `${dir}/captures/${c.file.split('/captures/').pop()}`;
  if (!Object.keys(images).length && existsSync(join(key, 'captures'))) for (const f of readdirSync(join(key, 'captures'))) if (f.endsWith('.png')) images[f.slice(0, -4)] = `${dir}/captures/${f}`;
  const out = { prototype: existsSync(join(key, 'app/index.html')) ? `${dir}/app/index.html` : null, images };
  if (keep && existsSync(key)) seen.set(key, { at, out });
  return out;
}
const PRIVATE = ['heard', 'reading', 'counters', 'again', 'chat', 'started', 'began', 'leftovers', 'earlier', 'refused', 'abandoned', 'replaced'];

// live.json as the board gets it, with the rules and where every version's files are. null: no live state.
export function publicLive(lab, gate) {
  const live = readLive(lab, gate);
  if (!live) return null;
  for (const k of PRIVATE) delete live[k];
  live.fresh = { ...live.fresh, runs: (live.fresh?.runs ?? []).filter((r) => r.verdict) };
  live.rounds = live.rounds.map(({ holds, ...r }) => ({ ...r, snapshots: Object.fromEntries(r.targets.map((t) => [t, versionFiles(lab, roundDir(gate, r.id, t), true)])) }));
  live.targets = live.targets.map((t) => ({ ...t, round: contentOf(versionRound(live, t.id), t.id) })); // the round it was really made in: undoing and going back only show an older one again
  live.options = live.options.map((s) => ({ ...s, options: s.options.map((o) => ({ ...o, ...versionFiles(lab, o.dir, s.status !== 'building') })) }));
  return { ...live, rules: readRules(lab).rules, listening: isListening(lab, gate) };
}

/* ---- the record in words ---- */

// Everything the owner has said no to and not asked back since.
export function turnedDown(live) {
  return uniq([
    ...(live.earlier?.turned_down ?? []),
    ...(live.replaced ?? []).filter((d) => !d.quiet && !live.dont_undo.some((x) => x.id === d.id || (d.round && x.entry === d.entry))).map((d) => d.text),
    ...live.rounds.filter((r) => r.undone && !['restore', 'look'].includes(r.kind)).flatMap((r) => (r.changed.length ? r.changed : [r.title])),
    ...live.rounds.filter((r) => ['options', 'look', 'outside'].includes(r.kind) && !r.undone).flatMap((r) => r.turned_down),
    ...live.options.filter((s) => s.status === 'chosen' && s.choice === 'now').flatMap((s) => [...(s.turned_down ?? []), ...s.options.map((o) => o.name)]),
  ]);
}
const STATUS = { queued: 'waiting', building: 'being built', done: 'done', choose: "the owner's turn to choose", answered: 'answered', undone: 'taken out', blocked: "couldn't be done" };
export function recordText(lab, live) {
  const rules = activeRules(lab), out = [`# The record: ${live.gate}`, '', 'Written by tools/live.mjs from live.json. What the owner said, what the lab took from it, and what came of it.', ''];
  const part = (title, lines) => { if (lines.length) out.push(`## ${title}`, '', ...lines, ''); };
  part("The owner's rules", rules.map((r) => `- ${r.text}${r.why ? ` (${r.why})` : ''} [${r.id}]`));
  part("Don't undo", live.dont_undo.map((d) => `- ${d.text}`));
  part('Turned down', turnedDown(live).map((t) => `- ${t}`));
  part("Don't ask about", live.stop_asking.map((s) => `- ${s.kind}`));
  part('Rounds', live.rounds.map((r) => `- ${r.id}, ${r.title}${r.undone ? ' (taken out)' : ''}${r.changed.length ? `: ${r.changed.join('; ')}` : ''}`));
  part('What was said', live.entries.map((e) => [`- **${e.id}** ${e.said ? `“${e.said.replace(/\s+/g, ' ')}”` : `(${e.source})`}`, `  Heard: ${e.heard}`, `  ${STATUS[e.status] ?? e.status}${e.repeat_of ? `, a repeat of ${e.repeat_of}` : ''}${e.answer ? `. Answered: ${e.answer}` : ''}${e.changed.length ? `. Changed: ${e.changed.join('; ')}` : ''}${e.assumed ? `. Assumed: ${e.assumed}` : ''}${e.why_missed ? `. Why it was missed: ${e.why_missed}` : ''}${e.why_blocked ? `. Why not: ${e.why_blocked}` : ''}`].join('\n')));
  part('Before this gate', (live.earlier?.entries ?? []).map((e) => `- **${e.id}** ${e.said ? `“${e.said}”. ` : ''}Heard: ${e.heard} (${STATUS[e.status] ?? e.status})`));
  return `${out.join('\n').trim()}\n`;
}
export function writeRecord(lab, gate, live = readLive(lab, gate)) {
  const p = join(liveDir(lab, gate), 'record.md'), text = recordText(lab, live);
  if (!existsSync(p) || readFileSync(p, 'utf8') !== text) writeText(p, text);
  return p;
}
