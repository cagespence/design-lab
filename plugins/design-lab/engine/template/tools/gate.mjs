// Build a gate's data for the board, refresh an open gate in place, and record feedback afterwards.
// Works directly from a stage folder (stages/F0, stages/sculpt, …) or a Gate Synthesizer folder (synthesis.json).
// The lab has no favourites: nothing here marks, orders or defaults to one.
//
//   node tools/gate.mjs build   <gateId> <reviewOrStageDir> [--stage <stage>] [--live ideas|rounds|final] [--keep N] [--title "…"] [--intro "…"] [--ask "…"] [--only id,id]
//   node tools/gate.mjs add     <gateId> --only id,id [--set 2]    new directions on the open gate, nothing lost
//   node tools/gate.mjs refresh <gateId>                           read everything about its directions again
//   node tools/gate.mjs record  <gateId> [<feedback.json>]
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { CONFIG, LAB, ensureDir, heroScenarios, parseLooseJson, readJson, scenarios, writeJson } from './lib.mjs';
import { NOT_DIRECTIONS, readManifest, readParts, readSlots } from './captures.mjs';
import { wordsReport } from './words.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const keep = Number(flag('--keep', '0')) || null;
const stageFlag = flag('--stage');
const title = flag('--title');
const intro = flag('--intro');
const askFlag = flag('--ask');
const onlyFlag = flag('--only');
const liveFlag = flag('--live');
const setFlag = Number(flag('--set', '0')) || null;
const [cmd, gateId, input] = args;
const GATES = join(LAB, 'board/gates');
const LAB_NAME = CONFIG.name ?? 'Design lab';
const CONFIG_LEVELS = CONFIG.feedback_levels ?? {};
const LIVE_MODES = ['ideas', 'rounds', 'final'];

const rel = (abs) => relative(LAB, abs).split('\\').join('/');

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, path);
}

// `add` and `refresh` read the gate, look at the folders and write it back. The board's server refreshes too, so
// one waits for the other, or what the first added would be written over. Let go when this process ends.
function holdGate(id) {
  const lock = join(ensureDir(join(LAB, 'stages/tmp')), `gate-${id}.lock`);
  for (let tries = 0; ; tries++) {
    try { mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age = 0; try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; }
      if (age > 30e3) { rmSync(lock, { recursive: true, force: true }); continue; } // left by one that was killed
      if (tries > 700) { console.error(`${id} is being written by something else. Try again.`); process.exit(1); }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  process.on('exit', () => rmSync(lock, { recursive: true, force: true }));
}

function validRegion(r) {
  if (!r || typeof r !== 'object') return null;
  const n = ['x', 'y', 'w', 'h'].map((k) => Number(r[k]));
  return n.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) && n[2] > 0 && n[3] > 0 ? { x: n[0], y: n[1], w: n[2], h: n[3] } : null;
}

const prototypePath = (dir) => (existsSync(join(dir, 'app/index.html')) ? rel(join(dir, 'app/index.html')) : null);

function prototypeStarts(dir) {
  if (!existsSync(join(dir, 'states.json'))) return [];
  const seen = new Set();
  return readJson(join(dir, 'states.json')).filter((s) => s.hash && !seen.has(s.hash) && seen.add(s.hash))
    .map((s) => ({
      hash: s.hash,
      caption: s.caption ?? '',
      ...(/^#?edge(?:-|$)/i.test(s.hash) ? { scenario: 'edge' } : {}),
    }));
}

function readProfiles(dir) {
  const p = join(dir, 'captures/profiles.json');
  if (!existsSync(p)) return [];
  try { const raw = readJson(p); return Array.isArray(raw) ? raw : []; } catch { return []; }
}

function itemDir(it) {
  if (it.dir && existsSync(join(LAB, it.dir))) return join(LAB, it.dir);
  if (it.prototype) { const p = dirname(dirname(join(LAB, it.prototype))); if (existsSync(p)) return p; }
  const src = it.frames?.[0]?.src ?? it.images?.[0]?.src ?? it.sketch?.src;
  if (src) { const p = dirname(dirname(join(LAB, src))); if (existsSync(p)) return p; }
  return null;
}

const isSketchStage = (st) => ['Probes', 'probes', 'F0', 'visual', 'Visual'].includes(st);

function sketchRank(c) {
  const isDark = c.theme === 'dark' ? 1 : 0;
  const idStr = String(c.id ?? '');
  const vpStr = String(c.viewport ?? '');
  const isPhone = /phone|mobile/i.test(vpStr) || /(?:^|[-_])(phone|mobile)(?:$|[-_])/i.test(idStr);
  const isHero2 = /(?:^|[-_])hero[2-9]\d*(?:$|[-_])/i.test(idStr);
  const vpRank = isPhone ? 2 : isHero2 ? 1 : 0;
  return [isDark, vpRank];
}

function buildCaptures({ stage, dir, meta, scenarioFilter = 'all', scenarioTitles, heroIds, heroLimited }) {
  const manifestPath = join(dir, 'captures/manifest.json');
  if (!existsSync(manifestPath)) return null;
  const manifest = readManifest(dir);
  const images = [];
  if (isSketchStage(stage)) {
    const sketchList = manifest
      .filter((x) => !x.profile)
      .sort((a, b) => {
        const [ad, av] = sketchRank(a);
        const [bd, bv] = sketchRank(b);
        return ad - bd || av - bv || String(a.id ?? '').localeCompare(String(b.id ?? ''));
      });
    for (const c of sketchList) {
      const theme = c.theme ?? 'light';
      const label = c.caption
        ? `${c.caption}${theme === 'dark' && !/\bdark\b/i.test(c.caption) ? ' (dark)' : ''}`
        : `${c.viewport ?? 'desktop'}${theme === 'dark' ? ' (dark)' : ''}`;
      const baseCaption = `${c.viewport}: ${c.caption ?? ''}`.replace(/:\s*$/, '');
      const caption = theme === 'dark' && !/\bdark\b/i.test(baseCaption) ? `${baseCaption} (dark)` : baseCaption;
      images.push({
        id: c.id,
        src: rel(join(LAB, c.file)),
        label,
        caption,
        viewport: c.viewport,
        theme,
        ...(c.shows ? { shows: c.shows } : {}),
        ...(c.width != null ? { width: c.width } : {}),
        ...(c.height != null ? { height: c.height } : {}),
        ...(c.standalone && c.source ? { html: rel(join(LAB, c.source)) } : {}),
      });
    }
    const sketch = images[0] ?? null;
    return { images, frames: null, sketch };
  }

  const allowed = new Set(String(scenarioFilter ?? 'all') === 'all'
    ? scenarios().map((s) => s.id)
    : String(scenarioFilter).split(',').filter(Boolean).map((n) => `s${n.trim().replace(/^s/i, '').padStart(2, '0')}`));
  const scenarioOf = (c) => (c.id ?? basename(c.file)).match(/(?:^|-)(s\d\d)(?:-|$)/)?.[1];
  const keys = meta.key_frames ?? meta.key_states ?? [];
  const isEdge = (c) => /(?:^|-)edge(?:-|$)/.test(c.id ?? '');
  const groupOf = (c) => {
    if (c.theme === 'dark') return 'Dark mode';
    const s = scenarioOf(c);
    return s ? `Scenario ${Number(s.slice(1))}: ${scenarioTitles[s] ?? ''}`.replace(/: $/, '') : isEdge(c) ? 'Edge cases' : 'Other screens';
  };
  const matchesFilter = (c) => {
    const sc = scenarioOf(c);
    const baseId = String(c.id ?? '').replace(/-dark$/, '');
    return allowed.has(sc) || keys.includes(c.id) || keys.includes(baseId) || isEdge(c) || !sc;
  };
  const shown = manifest.filter((c) => !c.profile && matchesFilter(c));
  const order = (c) => (c.theme === 'dark' ? 101 : scenarioOf(c) ? Number(scenarioOf(c).slice(1)) : isEdge(c) ? 99 : 100);
  const frames = [];
  const groupSteps = new Map();
  for (const c of shown.map((c, k) => [c, k]).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([c]) => c)) {
    const grp = groupOf(c);
    const sc = c.theme === 'dark' ? 'dark' : (scenarioOf(c) ?? (isEdge(c) ? 'edge' : null));
    const step = (groupSteps.get(grp) ?? 0) + 1;
    groupSteps.set(grp, step);
    frames.push({
      id: c.id,
      src: rel(join(LAB, c.file)),
      viewport: c.viewport,
      theme: c.theme ?? 'light',
      caption: c.caption ?? '',
      shows: c.shows ?? '',
      group: grp,
      scenario: sc,
      step,
      key: c.theme !== 'dark' && keys.includes(c.id),
      ...(c.standalone && c.source ? { html: rel(join(LAB, c.source)), width: c.width, height: c.height } : {}),
    });
  }
  for (const kf of keys) {
    const i = frames.findIndex((f) => f.id === kf);
    if (i >= 0) images.push({ src: frames[i].src, caption: `Key frame · ${frames[i].group}`, start: i });
  }
  for (const g of [...new Set(frames.map((f) => f.group))]) {
    const i = frames.findIndex((f) => f.group === g);
    const sc = frames[i].scenario;
    images.push({ src: frames[i].src, caption: `${g} · ${frames.filter((f) => f.group === g).length} frames`, start: i, hero: !heroLimited || !sc || !/^s\d\d$/.test(sc) || heroIds.has(sc) });
  }
  return { images, frames, sketch: null };
}

function collectFulfilledNotes(items) {
  return [...new Set((items ?? []).flatMap((it) => (it.slots ?? []).flatMap((s) => {
    if (!s?.from_note) return [];
    const list = Array.isArray(s.from_note) ? s.from_note : String(s.from_note).split(',');
    return list.map((x) => String(x ?? '').trim()).filter(Boolean);
  })))];
}

function sanitizeQuestions(rawQuestions) {
  const used = new Set();
  return (rawQuestions ?? []).map((q, i) => {
    const obj = typeof q === 'string' ? { question: q } : (q && typeof q === 'object' ? q : {});
    const rawId = obj.id ?? `q${i + 1}`;
    let slug = String(rawId).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!/^[a-z0-9]/.test(slug)) slug = `q-${slug || i + 1}`.replace(/-+$/, '');
    let finalId = slug;
    let n = 2;
    while (used.has(finalId)) finalId = `${slug}-${n++}`;
    used.add(finalId);
    return { ...obj, id: finalId };
  });
}

function withSyntheticScenarios(baseScenarios, items) {
  const list = [...(baseScenarios ?? [])];
  const ids = new Set(list.map((s) => s.id));
  const hasEdge = (items ?? []).some((it) =>
    (it.frames ?? []).some((f) => f.scenario === 'edge') ||
    (it.prototype_starts ?? []).some((s) => s.scenario === 'edge'));
  const hasDark = (items ?? []).some((it) => (it.frames ?? []).some((f) => f.scenario === 'dark'));
  if (hasEdge && !ids.has('edge')) list.push({ id: 'edge', name: 'Edge cases' });
  if (hasDark && !ids.has('dark')) list.push({ id: 'dark', name: 'Dark mode' });
  return list;
}

const artifactUrl = (dir) => (existsSync(join(dir, 'artifact.json')) ? readJson(join(dir, 'artifact.json')).url ?? null : null);

function publish(gate) {
  const now = new Date().toISOString();
  for (const id of existsSync(GATES) ? readdirSync(GATES) : []) {
    const p = join(GATES, id, 'gate.json');
    if (id === gate.gate_id || !existsSync(p)) continue;
    const g = readJson(p);
    if (g.status === 'live') writeJsonAtomic(p, { ...g, status: 'closed' });
  }
  writeJsonAtomic(join(ensureDir(join(GATES, gate.gate_id)), 'gate.json'), { ...gate, revision: gate.revision ?? 1, status: 'live', published_at: now });
  console.log(`\nboard/gates/${gate.gate_id}/gate.json is the live gate. Open the board: preview_start "board", or node tools/board.mjs`);
}

function loadCriticNotes(reviewDir) {
  const out = {};
  const cd = join(reviewDir, 'critics');
  if (!existsSync(cd)) return out;
  let mapping = {};
  const mapPath = join(reviewDir, 'mapping.json');
  if (existsSync(mapPath)) {
    try { mapping = readJson(mapPath); } catch { mapping = {}; }
  }
  for (const f of readdirSync(cd).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const c = parseLooseJson(readFileSync(join(cd, f), 'utf8'));
      const lens = c.critic ?? f.replace(/\.json$/, '');
      for (const [dirId, entry] of Object.entries(c.directions ?? {})) {
        if (!entry || typeof entry !== 'object') continue;
        const realId = mapping[dirId] ?? dirId;
        (out[realId] ??= []).push({ critic: lens, points: entry?.challenges ?? entry?.points ?? [] });
      }
    } catch { /* skip broken */ }
  }
  return out;
}

function loadAuditNotes(reviewDir) {
  const out = {};
  const ad = join(reviewDir, 'audits');
  if (!existsSync(ad)) return out;
  for (const f of readdirSync(ad).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const a = parseLooseJson(readFileSync(join(ad, f), 'utf8'));
      const id = a.direction ?? f.replace(/\.json$/, '');
      out[id] = { pass: a.pass ?? !(a.gaps ?? []).some((g) => g.severity === 'high'), gaps: a.gaps ?? [] };
    } catch { /* skip */ }
  }
  return out;
}

// The named parts a direction shows: from the last capture (data-part), else from meta.json, else as the
// synthesis listed them. One per id, where it shows first.
function buildParts({ stage, dir, meta, images, frames, id, given = null }) {
  const named = new Map((meta.parts ?? []).map((p) => [p.name, p]));
  const shown = [...images, ...(frames ?? [])].map((x) => x.id);
  const at = (where) => { const i = shown.indexOf(where); return i < 0 ? 999 : i; };
  const marked = readParts(dir).map((p, i) => [p, i]).sort(([p, i], [q, j]) => at(p.where) - at(q.where) || i - j).map(([p]) => p);
  const rows = given ?? (marked.length ? marked : meta.parts ?? []);
  const list = frames ?? [];
  const seen = new Set();
  return rows.map((pt, k) => ({ ...pt, id: pt.id ?? `p${k + 1}`, what: pt.what || named.get(pt.name)?.what || '' }))
    .filter((pt) => !seen.has(pt.id) && seen.add(pt.id))
    .map((pt) => {
      const base = { id: pt.id, name: pt.name ?? '', what: pt.what, where: pt.where ?? null };
      if (isSketchStage(stage) || !list.length) {
        const matched = (pt.where && images.find((img) => img.id === pt.where || img.id?.startsWith(pt.where))) || images[0] || null;
        const frame = isSketchStage(stage) ? (images.length > 1 && matched?.id ? `${id}@${matched.id}` : `${id}@sketch`) : null;
        return { ...base, frame, region: validRegion(pt.region), src: matched?.src ?? images[0]?.src ?? null };
      }
      const f = list.find((x) => x.id === pt.where) ?? list.find((x) => pt.where && x.id?.startsWith(pt.where));
      return { ...base, frame: f?.id ?? null, region: validRegion(pt.region), src: f?.src ?? images[0]?.src ?? null };
    });
}

const setOf = (meta) => (Number(meta.set) === 2 ? 2 : 1);
const ROLES = ['builds_on', 'combines', 'ignores'];
const readMeta = (dir) => (existsSync(join(dir, 'meta.json')) ? readJson(join(dir, 'meta.json')) : {});
const thesisOf = (stage, dir) => (isSketchStage(stage) && existsSync(join(dir, 'thesis.md')) ? readFileSync(join(dir, 'thesis.md'), 'utf8') : null);
// What a direction says about itself in meta.json. `syn`: what a synthesis said, when there is one.
function ownWords(meta, syn = {}) {
  const gives = syn.tradeoff ?? meta.gives_up ?? meta.tradeoff ?? null;
  return { one_liner: meta.one_liner ?? '', bet: syn.bet ?? meta.bet ?? null, tradeoff: gives, gives_up: gives, assumes: meta.assumes ?? [] };
}

// Which direction this one was made from: as its meta.json says, else as next-four handed it out.
function builtOn(dir, meta) {
  if (meta.base) return { base: meta.base, base_name: meta.base_name ?? meta.base, stance: meta.stance ?? '' };
  if (meta.role !== 'builds_on') return {};
  const id = [].concat(optional(rel(join(dir, 'idea.json')))?.from ?? [])[0] ?? optional(`stages/live/${gateId}/briefs/next-${basename(dir)}.json`)?.base?.id;
  return typeof id === 'string' ? { base: id, base_name: optional(rel(join(dirname(dir), id, 'meta.json')))?.name ?? id } : {};
}

// The gate's item for one direction folder. `ctx`: { stage, scenarioFilter, scenarioTitles, heroIds, heroLimited }.
function readItem(entry, ctx, { syn = {}, critics = [], audit = null } = {}) {
  const id = entry.id;
  const dir = join(LAB, entry.dir);
  const meta = existsSync(join(dir, 'meta.json')) ? readJson(join(dir, 'meta.json')) : { id, name: id };
  const cap = buildCaptures({ ...ctx, dir, meta });
  const images = cap?.images ?? [];
  const frames = cap?.frames ?? null;
  return {
    kind: 'direction',
    id,
    dir: rel(dir),
    name: meta.name ?? id,
    ...(ctx.stage === 'F0' || meta.set ? { set: setOf(meta), role: ROLES.includes(meta.role) ? meta.role : null } : {}),
    ...ownWords(meta, syn),
    family: entry.family ?? meta.family ?? null,
    cluster: syn.cluster ?? null,
    recommended: false,
    summary: syn.summary ?? '',
    strengths: syn.strengths ?? [],
    top_problems: syn.top_problems ?? [],
    defects: syn.defects ?? [],
    critics: syn.critics ?? critics,
    audit: syn.audit ?? audit,
    parts: buildParts({ stage: ctx.stage, dir, meta, images, frames, id, given: syn.parts?.length ? syn.parts : null }),
    slots: readSlots(dir),
    profiles: readProfiles(dir),
    ...(cap?.sketch ? { sketch: cap.sketch } : {}),
    images,
    frames,
    prototype: prototypePath(dir),
    prototype_starts: prototypeStarts(dir),
    artifact_url: artifactUrl(dir),
    thesis: thesisOf(ctx.stage, dir),
    ...builtOn(dir, meta),
  };
}

// Two directions with one name (r0 and its takes) can't be told apart: add the stance, or the id. `names`: what
// each is called in its own meta.json.
function tellApart(items, names) {
  const count = (list) => list.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map());
  const first = count(names);
  const next = items.map((it, i) => (first.get(names[i]) > 1 ? `${names[i]} · ${it.stance && it.stance !== 'none' ? it.stance : it.id}` : names[i]));
  const second = count(next);
  return items.map((it, i) => ({ ...it, name: second.get(next[i]) > 1 ? `${next[i]} (${it.id})` : next[i] }));
}

const bySet = (a, b) => (a.set ?? 1) - (b.set ?? 1) || String(a.id).localeCompare(String(b.id));
const holdsDirection = (dir) => statSync(dir).isDirectory() && (existsSync(join(dir, 'meta.json')) || existsSync(join(dir, 'captures/manifest.json')));
const ids = (text) => String(text ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const gateContext = (stage, scenarioFilter, hero = null) => {
  const heroIds = new Set(hero ?? heroScenarios().map((x) => x.id));
  return { stage, scenarioFilter, scenarioTitles: Object.fromEntries(scenarios().map((x) => [x.id, x.goal])), heroIds, heroLimited: heroIds.size < scenarios().length };
};
// An open gate stays limited to the scenarios it was built with, or to none.
const contextOf = (gate) => gateContext(gate.stage, gate.review_scenarios ?? 'all', gate.hero_scenarios ?? scenarios().map((x) => x.id));
const optional = (p) => { try { return readJson(join(LAB, p)); } catch { return null; } };
function sayWords(id) {
  const words = wordsReport(readJson(join(GATES, id, 'gate.json')), { live: optional(`stages/live/${id}/live.json`), rules: optional('stages/rules.json')?.rules ?? [] });
  if (words) console.log(words);
}

if (cmd === 'build') {
  if (liveFlag && !LIVE_MODES.includes(liveFlag)) { console.error(`--live is one of ${LIVE_MODES.join(', ')}, not "${liveFlag}"`); process.exit(2); }
  if (!gateId || !input) { console.error('usage: gate.mjs build <gateId> <reviewOrStageDir> [--stage <stage>] [--live ideas|rounds|final] [--keep N] [--title "…"] [--intro "…"] [--ask "…"] [--only id,id]'); process.exit(2); }
  const srcDir = resolve(LAB, input);
  const isReview = existsSync(join(srcDir, 'review.json')) || existsSync(join(srcDir, 'synthesis.json'));
  const review = existsSync(join(srcDir, 'review.json')) ? readJson(join(srcDir, 'review.json')) : null;
  const synthesis = existsSync(join(srcDir, 'synthesis.json')) ? readJson(join(srcDir, 'synthesis.json')) : {};
  const criticsByDir = isReview ? loadCriticNotes(srcDir) : {};
  const auditsByDir = isReview ? loadAuditNotes(srcDir) : {};

  let stage = stageFlag ?? synthesis.stage ?? review?.stage ?? null;
  if (!stage) {
    const r = rel(srcDir);
    const m = r.match(/(?:^|\/)stages\/(probes|F0|sculpt|harden|visual|F3)(?:\/|$)/);
    stage = m ? (m[1] === 'probes' ? 'Probes' : m[1]) : 'F0';
  }

  let dirEntries = [];
  if (review?.directions?.length) {
    dirEntries = review.directions.filter((d) => !d.rival);
  } else if (Array.isArray(synthesis.order) && synthesis.order.length) {
    dirEntries = synthesis.order.map((id) => {
      const d = synthesis.per_direction?.[id]?.dir ?? join('stages', stage, id);
      return { id, dir: d };
    });
  } else {
    // A stage folder itself, or one direction's own folder: the first set, then the next, each by id.
    if (!existsSync(srcDir)) { console.error(`No folder at ${input}.`); process.exit(1); }
    dirEntries = (existsSync(join(srcDir, 'meta.json')) && existsSync(join(srcDir, 'captures/manifest.json')) ? [srcDir]
      : readdirSync(srcDir).filter((d) => !NOT_DIRECTIONS.has(d)).map((d) => join(srcDir, d)).filter(holdsDirection))
      .map((d) => ({ id: basename(d), dir: rel(d), set: setOf(readMeta(d)) }))
      .sort(bySet);
  }

  // Honor synthesis display ordering (clustered by mental model) when available.
  if (Array.isArray(synthesis.order) && synthesis.order.length) {
    const pos = new Map(synthesis.order.map((id, i) => [id, i]));
    dirEntries = [...dirEntries].sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999));
  }

  const only = onlyFlag ? new Set(ids(onlyFlag)) : null;
  const missing = [...(only ?? [])].filter((id) => !dirEntries.some((d) => d.id === id));
  if (missing.length) { console.error(`${rel(srcDir)} has no ${missing.join(', ')}. It has: ${dirEntries.map((d) => d.id).join(', ')}`); process.exit(1); }
  const ctx = gateContext(stage, review?.scenarios ?? 'all');
  const { heroIds, heroLimited } = ctx;
  const read = dirEntries.filter((d) => !only || only.has(d.id))
    .map((entry) => readItem(entry, ctx, { syn: synthesis.per_direction?.[entry.id], critics: criticsByDir[entry.id], audit: auditsByDir[entry.id] }));
  const items = tellApart(read, read.map((it) => it.name));

  const levelKey = CONFIG_LEVELS[stage] ? stage : Object.keys(CONFIG_LEVELS).find((k) => k.toLowerCase() === stage.toLowerCase());
  const gateScenarios = withSyntheticScenarios(
    scenarios().map((sc) => ({ id: sc.id, person: sc.person, goal: sc.goal, ...(sc.title ? { title: sc.title } : {}) })),
    items,
  );
  publish({
    gate_id: gateId,
    lab_name: LAB_NAME,
    stage,
    ...(liveFlag ? { live: { mode: liveFlag } } : {}),
    source: rel(srcDir),
    review_scenarios: review?.scenarios ?? 'all',
    title: title ?? `Gate: review ${stage}`,
    ask: askFlag ?? (levelKey ? CONFIG_LEVELS[levelKey].ask : null),
    intro: intro ?? `Review ${items.length} direction(s) and say what you think in your own words, on a direction, a part, or anything on screen.`,
    keep_target: keep,
    clusters: synthesis.clusters ?? [],
    open_axes: synthesis.open_axes ?? [],
    hero_scenarios: heroLimited ? [...heroIds] : null,
    fulfilled_notes: collectFulfilledNotes(items),
    questions: sanitizeQuestions(synthesis.questions),
    scenarios: gateScenarios,
    items,
  });
  console.log(`gate ${gateId} (${stage}): ${items.length} direction(s), ${items.reduce((n, i) => n + i.images.length, 0)} image(s), ${items.reduce((n, i) => n + (i.slots?.length ?? 0), 0)} variation slot(s)`);
  sayWords(gateId);
} else if (cmd === 'add') {
  const gatePath = join(GATES, gateId ?? '', 'gate.json');
  const want = ids(onlyFlag);
  if (!gateId || !want.length) { console.error('usage: gate.mjs add <gateId> --only id,id [--set 2]'); process.exit(2); }
  if (!existsSync(gatePath)) { console.error(`No gate at ${rel(gatePath)}.`); process.exit(1); }
  holdGate(gateId);
  const gate = readJson(gatePath);
  if (gate.status !== 'live') { console.error(`${gateId} isn't open (${gate.status ?? 'no status'}): build it again to open it.`); process.exit(1); }
  // Beside the directions the gate already has, unless told where.
  const from = input ?? (gate.items ?? []).map((it) => it.dir && dirname(it.dir)).find(Boolean) ?? `stages/${gate.stage}`;
  const gone = want.filter((id) => !existsSync(join(LAB, from, id)) || !holdsDirection(join(LAB, from, id)));
  if (gone.length) { console.error(`${from} has no direction ${gone.join(', ')}. Nothing was added.`); process.exit(1); }
  const bare = want.filter((id) => !existsSync(join(LAB, from, id, 'captures/manifest.json')));
  if (bare.length) { console.error(`${bare.join(', ')} ${bare.length > 1 ? 'have' : 'has'} no pictures yet: run pipeline.mjs post-build first. Nothing was added.`); process.exit(1); }
  const ctx = contextOf(gate);
  const fresh = want.map((id) => { const it = readItem({ id, dir: `${from}/${id}` }, ctx); return setFlag ? { ...it, set: setFlag, role: it.role ?? null } : it; });
  const here = new Set((gate.items ?? []).map((it) => it.id));
  const items = [...(gate.items ?? []).map((it) => fresh.find((f) => f.id === it.id) ?? it), ...fresh.filter((f) => !here.has(f.id)).sort(bySet)];
  writeJsonAtomic(gatePath, {
    ...gate,
    revision: (gate.revision ?? 1) + 1,
    updated_at: new Date().toISOString(),
    fulfilled_notes: collectFulfilledNotes(items),
    scenarios: withSyntheticScenarios(gate.scenarios, items),
    items: tellApart(items, items.map((it) => readMeta(join(LAB, it.dir ?? '')).name ?? it.name)),
  });
  console.log(`gate ${gateId} (rev ${(gate.revision ?? 1) + 1}): added ${fresh.filter((f) => !here.has(f.id)).map((f) => f.id).join(', ') || 'nothing new'}${fresh.some((f) => here.has(f.id)) ? `, read ${fresh.filter((f) => here.has(f.id)).map((f) => f.id).join(', ')} again` : ''}; ${items.length} in all`);
  sayWords(gateId);
} else if (cmd === 'refresh') {
  if (!gateId) { console.error('usage: gate.mjs refresh <gateId>'); process.exit(2); }
  const gatePath = join(GATES, gateId, 'gate.json');
  if (!existsSync(gatePath)) { console.error(`No gate at ${rel(gatePath)}.`); process.exit(1); }
  holdGate(gateId);
  const gate = readJson(gatePath);
  const ctx = contextOf(gate);
  let totalSlots = 0;
  let dirsWithSlots = 0;
  // Everything a live round can change is read again. Ids and the order of the directions stay, so the owner
  // keeps their place; what only a synthesis or the owner said stays too.
  const names = [];
  const read = (gate.items ?? []).map((it) => {
    names.push(it.name);
    if (it.kind !== 'direction') return it;
    const dir = itemDir(it);
    if (!dir) return it;
    const meta = readMeta(dir);
    if (meta.name) names[names.length - 1] = meta.name;
    const cap = buildCaptures({ ...ctx, dir, meta });
    const images = cap?.images ?? it.images ?? [];
    const frames = cap ? cap.frames : it.frames ?? null;
    const slots = readSlots(dir);
    if (slots.length) { totalSlots += slots.length; dirsWithSlots++; }
    const hasStates = existsSync(join(dir, 'states.json'));
    const said = ownWords(meta);
    return {
      ...it,
      dir: rel(dir),
      ...('set' in it && ROLES.includes(meta.role) ? { role: meta.role } : {}),
      ...builtOn(dir, meta),
      one_liner: said.one_liner || it.one_liner || '',
      bet: said.bet ?? it.bet ?? null,
      tradeoff: said.tradeoff ?? it.tradeoff ?? null,
      gives_up: said.gives_up ?? it.tradeoff ?? null,
      assumes: meta.assumes ?? it.assumes ?? [],
      recommended: false,
      thesis: thesisOf(gate.stage, dir) ?? it.thesis ?? null,
      slots,
      profiles: readProfiles(dir),
      // Parts someone listed by hand or a synthesis found are kept until the screens carry their own.
      parts: buildParts({ stage: gate.stage, dir, meta, images, frames, id: it.id, given: existsSync(join(dir, 'captures/parts.json')) || meta.parts?.length ? null : it.parts ?? [] }),
      images,
      frames,
      ...(cap?.sketch ? { sketch: cap.sketch } : {}),
      prototype: prototypePath(dir) ?? it.prototype ?? null,
      prototype_starts: hasStates ? prototypeStarts(dir) : it.prototype_starts ?? [],
    };
  });
  const items = tellApart(read, names);
  const now = new Date().toISOString();
  const fulfilled = collectFulfilledNotes(items);
  const nextGate = {
    ...gate,
    revision: (gate.revision ?? 1) + 1,
    updated_at: now,
    fulfilled_notes: fulfilled,
    scenarios: withSyntheticScenarios(gate.scenarios?.map((s) => { const now = scenarios().find((x) => x.id === s.id)?.title; return now ? { ...s, title: now } : s; }), items),
    items,
  };
  writeJsonAtomic(gatePath, nextGate);
  const varPath = join(LAB, 'stages/gates', `${gateId}.variations.json`);
  if (existsSync(varPath)) {
    const req = readJson(varPath);
    const fulfilledSet = new Set(fulfilled);
    const requests = (req.requests ?? []).map((r) => ({ ...r, fulfilled: fulfilledSet.has(r.id) }));
    const allDone = !requests.length || requests.every((r) => r.fulfilled);
    writeJsonAtomic(varPath, { ...req, status: allDone ? 'ready' : (req.status === 'building' ? 'ready' : req.status), ready_at: now, revision: nextGate.revision, requests });
  }
  console.log(`gate ${gateId} refreshed (rev ${nextGate.revision}): ${totalSlots} slot(s) across ${dirsWithSlots} direction(s)${fulfilled.length ? `, fulfilled ${fulfilled.join(', ')}` : ''}`);
  sayWords(gateId);
} else if (cmd === 'record') {
  if (!gateId) { console.error('usage: gate.mjs record <gateId> [<feedback.json>]'); process.exit(2); }
  const fbPath = resolve(input ?? join(LAB, 'stages/gates', `${gateId}.feedback.json`));
  if (!existsSync(fbPath)) { console.error(`No feedback at ${rel(fbPath)}.`); process.exit(1); }
  const fb = readJson(fbPath);
  const gatePath = join(GATES, gateId, 'gate.json');
  const gate = existsSync(gatePath) ? readJson(gatePath) : null;
  const inferredPath = join(LAB, 'stages/gates', `${gateId}.verdicts.json`);
  const inferred = existsSync(inferredPath) ? readJson(inferredPath) : {};

  const notes = fb.notes ?? [];
  const words = (n) => (n?.text ?? '').trim();
  const isBox = (r) => !!r && (r.w > 0.005 || r.h > 0.005);
  const says = (n) => !!words(n) || !!n.about?.agent_note?.response || (isBox(n.about?.region) && !!n.kind && n.kind !== 'note');
  const slotPrefix = (n) => {
    const a = n.about ?? {};
    if (a.agent_note) {
      const r = a.agent_note.response;
      return `[${r === 'agree' ? 'agrees with' : r === 'disagree' ? 'disagrees with' : 'answering'} ${a.agent_note.by}: "${a.agent_note.issue}"${r === 'agree' && a.agent_note.suggestion ? ` Fix: "${a.agent_note.suggestion}"` : ''}]`;
    }
    if (!a.slot) return '';
    if (a.slot_scope === 'all') return `[slot:${a.slot}, all options]`;
    const v = a.variant_label ? `${a.variant} "${a.variant_label}"` : (a.variant ?? '');
    return `[slot:${a.slot}${v ? `=${v}` : ''}]`;
  };
  const line = (n) => [slotPrefix(n), isBox(n.about?.region) && n.kind && n.kind !== 'note' ? `[${n.kind}]` : '', words(n)].filter(Boolean).join(' ');
  const itemOf = (n) => (n.about?.direction ? (n.about.part ? `${n.about.direction}::${n.about.part}` : n.about.direction) : null);
  const isAnswer = (n) => !!n.about?.question;
  const isReason = (n) => !!n.about?.reason;
  const gateNote = notes.find((n) => n.id === 'gate');
  const marks = notes.filter((n) => !isAnswer(n) && !isReason(n) && n.id !== 'gate');

  const dirIds = gate ? gate.items.filter((i) => i.kind === 'direction').map((i) => i.id) : [...new Set(marks.map((n) => n.about?.direction).filter(Boolean))];
  // The live gates after the pick have one thing on them, and Submit approves it.
  const mode = gate?.live?.mode ?? { 'gate-live': 'rounds', 'gate-final': 'final' }[gateId] ?? null;
  const approves = mode === 'rounds' || mode === 'final';
  // The owner's pick outranks anything read out of their notes: that one is kept and the others go.
  const picked = [...(fb.picks ?? [])].reverse().find((p) => p?.pair === 'direction' && p.pick)?.pick ?? null;
  const pick = picked && dirIds.includes(picked) ? picked : null;
  if (picked && !pick) console.warn(`The pick is ${picked}, which isn't on this gate, so it was ignored.`);
  const fulfilledNotes = new Set(gate?.fulfilled_notes ?? collectFulfilledNotes(gate?.items ?? []));
  const saidOn = (item) => marks.filter((n) => says(n) && (item.includes('::') ? itemOf(n) === item : n.about?.direction === item));
  const noteFor = (item) => saidOn(item).map(line).join('\n');
  const noWords = dirIds.filter((d) => !marks.some((n) => n.about?.direction === d && says(n)));
  const verdictOf = (d) => (approves ? 'keep' : pick ? (d === pick ? 'keep' : 'scrap') : inferred[d] ?? null);
  const withVerdict = (v) => dirIds.filter((d) => v.includes(verdictOf(d)))
    .map((d) => ({ id: d, note: noteFor(d), ...(d === pick ? { picked: true } : {}) }));
  const isPartKey = (k) => k?.includes('::') && !k.includes('::slot:');
  // Parts marked keep: in the verdicts, on the note itself, or as the live loop heard it.
  const heardKeep = new Set((optional(`stages/live/${gateId}/live.json`)?.entries ?? []).filter((e) => e.intent === 'keep' && e.status !== 'undone').flatMap((e) => e.notes ?? []));
  const markedKeep = new Set(marks.filter((n) => n.about?.part && (n.kind === 'keep' || heardKeep.has(n.id))).map(itemOf));
  const partVerdict = (k) => inferred[k] ?? (markedKeep.has(k) ? 'keep' : null);
  const partKeys = [...new Set([...Object.keys(inferred).filter(isPartKey), ...marks.map(itemOf).filter(isPartKey)])];

  const variationRequests = marks
    .filter((n) => n.kind === 'variations' && says(n))
    .map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), direction: n.about?.direction ?? null, scenario: n.about?.scenario ?? null,
      ...(n.about?.frame ? { frame: n.about.frame } : {}), ...(n.about?.state ? { state: n.about.state } : {}),
      ...(n.about?.screen ? { screen: n.about.screen } : {}), ...(n.about?.part ? { part: n.about.part } : {}),
      ...(n.about?.element ? { element: n.about.element } : {}), ...(n.about?.slot ? { slot: n.about.slot, variant: n.about.variant ?? null } : {}),
      ...(n.about?.region ? { region: n.about.region } : {}), ...(n.crop ? { crop: n.crop } : {}),
      text: words(n), fulfilled: fulfilledNotes.has(n.id),
    }));

  const slotNotes = marks
    .filter((n) => says(n) && n.about?.slot)
    .map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), direction: n.about?.direction ?? null,
      slot: n.about.slot, ...(n.about.slot_label ? { slot_label: n.about.slot_label } : {}),
      variant: n.about.variant ?? null, ...(n.about.variant_label ? { variant_label: n.about.variant_label } : {}),
      ...(n.kind ? { kind: n.kind } : {}), text: words(n), ...(n.crop ? { crop: n.crop } : {}), about: n.about,
    }));

  const slotVerdicts = [];
  for (const [k, v] of Object.entries(inferred)) {
    const m = /^(.+?)::slot:(.+)$/.exec(k);
    if (m) slotVerdicts.push({ direction: m[1], slot: m[2], verdict: v });
  }

  const record = {
    gate: gateId,
    stage: gate?.stage ?? null,
    submitted: !!fb.submitted,
    submitted_at: fb.submitted_at ?? null,
    ...(approves ? { approved: !!fb.submitted, approved_at: fb.submitted_at ?? null } : {}),
    ...(pick ? { pick } : {}),
    note: words(gateNote),
    ...(gateNote?.after_submit || gateNote?.text_at_submit != null ? { note_after_submit: true, note_at_submit: gateNote.text_at_submit ?? null } : {}),
    kept: withVerdict(['keep']),
    nudged: withVerdict(['nudge']),
    scrapped: withVerdict(['scrap', 'drop']),
    parts: partKeys.filter(partVerdict).map((k) => { const [direction, part] = k.split('::'); return { direction, part, verdict: partVerdict(k), note: noteFor(k) }; }),
    ...(variationRequests.length ? { variation_requests: variationRequests } : {}),
    ...(slotNotes.length ? { slot_notes: slotNotes } : {}),
    ...(slotVerdicts.length ? { slot_verdicts: slotVerdicts } : {}),
    ...(fb.variants && Object.keys(fb.variants).length ? { active_variants: fb.variants } : {}),
    answers: notes.filter(isAnswer).filter((n) => words(n) || n.choice)
      .sort((a, b) => String(a.about.question).localeCompare(String(b.about.question), undefined, { numeric: true }))
      .map((n) => ({ id: n.about.question, question: n.question ?? gate?.questions?.find((q) => q.id === n.about.question)?.question ?? '', choice: n.choice ?? null, answer: words(n), ...(n.after_submit ? { after_submit: true } : {}) })),
    no_words_on: noWords.map((d) => ({ id: d })),
    unsorted: [...dirIds.filter((d) => !verdictOf(d)), ...partKeys.filter((k) => !partVerdict(k) && saidOn(k).length)]
      .map((id) => ({ id, note: noteFor(id) })),
    verdicts_inferred: Object.keys(inferred).length > 0,
    notes: marks.filter(says).map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), item: itemOf(n), about: n.about ?? {}, ...(n.kind ? { kind: n.kind } : {}),
      text: words(n), ...(n.crop ? { crop: n.crop } : {}), ...(n.voice?.trail?.length ? { trail: n.voice.trail } : {}),
      ...(n.after_submit ? { after_submit: true } : {}), ...(n.text_at_submit != null ? { text_at_submit: n.text_at_submit } : {}),
    })),
  };
  writeJson(join(LAB, 'stages/gates', `${gateId}.json`), record);
  console.log(JSON.stringify(record, null, 2));
  // Parts the owner marked keep on a direction they didn't keep go along with the one they did.
  const graftsPath = join(LAB, 'stages/gates', `${gateId}.grafts.json`);
  const grafted = existsSync(graftsPath) ? readJson(graftsPath) : {}; // the orchestrator adds to it, so what is there for this pick stays
  if (pick && !grafted[pick]) {
    const list = partKeys.filter((k) => partVerdict(k) === 'keep').map((k) => k.split('::')).filter(([d]) => d !== pick && dirIds.includes(d)).map(([from, partId]) => {
      const part = gate?.items.find((it) => it.id === from)?.parts?.find((p) => p.id === partId);
      const note = noteFor(`${from}::${partId}`);
      return { from, part: part?.name || partId, where: part?.where ?? null, ...(note ? { note } : {}) };
    });
    if (list.length) { writeJson(graftsPath, { ...grafted, [pick]: list }); console.warn(`\n${list.length} part(s) kept from others go into ${pick}: ${rel(graftsPath)}`); }
  }
  if (!record.submitted) console.warn('\nThe owner has not pressed Submit yet. Treat this record as a draft.');
  if (!approves && !pick && !Object.keys(inferred).length && dirIds.length) console.warn('\nThe owner has not picked one and nothing has been sorted: every direction is unsorted. The lab never picks for them.');
  if (record.unsorted.length) console.warn(`\n${record.unsorted.length} item(s) have no verdict. Write stages/gates/${gateId}.verdicts.json and run record again.`);
} else {
  console.error('usage: gate.mjs build <gateId> <reviewOrStageDir> [--stage S] [--live mode] | add <gateId> --only id,id [--set 2] | refresh <gateId> | record <gateId> [<feedback.json>]');
  process.exit(2);
}
