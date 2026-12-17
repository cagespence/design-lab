// Build a gate's data for the board, refresh an open gate in place, and record feedback afterwards.
//
//   node tools/gate.mjs build   <gateId> <councilDir> [--keep N] [--title "…"] [--intro "…"] [--ask "…"] [--only id,id]
//   node tools/gate.mjs pairs   <gateId> <pairsFile> [--title "…"] [--intro "…"]
//   node tools/gate.mjs refresh <gateId>
//   node tools/gate.mjs record  <gateId> [<feedback.json>]
//
// build/pairs write board/gates/<gateId>/gate.json (the data contract the board reads) and make it
// the live gate; earlier gates stay in place, read-only. refresh updates an existing live gate in
// place after an in-gate variations pass without closing the gate or touching council scores.
// Images and prototypes are referenced by lab-relative path at full resolution: nothing is copied or
// shrunk. The board's own server (tools/board.mjs) serves them. Open it with preview_start "board",
// or `node tools/board.mjs`.
//
// record reads the owner's feedback, stages/gates/<gateId>.feedback.json (written by the board),
// plus stages/gates/<gateId>.verdicts.json (the verdicts the orchestrator read from the words, D13),
// and writes the gate record stages/gates/<gateId>.json that taste.mjs and every later step read.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { CONFIG, LAB, ensureDir, heroScenarios, readJson, scenarios, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const keep = Number(flag('--keep', '0')) || null;
const title = flag('--title');
const intro = flag('--intro');
// D31: the one plain line saying what kind of feedback this gate is for (lab.json feedback_levels).
const askFlag = flag('--ask');
// --only <ids>: show only these directions (a combine round packs the base beside the mix for the
// council, but the owner reviews one direction at a time, D14).
const onlyFlag = flag('--only');
const [cmd, gateId, input] = args;
const GATES = join(LAB, 'board/gates');
const LAB_NAME = CONFIG.name ?? 'Design lab';
const CONFIG_LEVELS = CONFIG.feedback_levels ?? {};

// A file's path from the lab root: what the board and its server use.
const rel = (abs) => relative(LAB, abs).split('\\').join('/');

// Atomic JSON write so board.mjs's watcher never reads a half-written gate or variations file.
function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, path);
}

// A part's region on its frame, as fractions (x, y, w, h); anything else is dropped.
function validRegion(r) {
  if (!r || typeof r !== 'object') return null;
  const n = ['x', 'y', 'w', 'h'].map((k) => Number(r[k]));
  return n.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) && n[2] > 0 && n[3] > 0 ? { x: n[0], y: n[1], w: n[2], h: n[3] } : null;
}

// A prototype runs from where it was built, at its own address on the board's origin, so the board
// can read its DOM for comment mode (D37).
const prototypePath = (dir) => (existsSync(join(dir, 'app/index.html')) ? rel(join(dir, 'app/index.html')) : null);

// One entry per state the prototype can open on, in states.json order.
function prototypeStarts(dir) {
  if (!existsSync(join(dir, 'states.json'))) return [];
  const seen = new Set();
  return readJson(join(dir, 'states.json')).filter((s) => s.hash && !seen.has(s.hash) && seen.add(s.hash))
    .map((s) => ({ hash: s.hash, caption: s.caption ?? '' }));
}

// Variation slots captured on this direction (captures/slots.json written by capture.mjs).
function readSlots(dir) {
  const p = join(dir, 'captures/slots.json');
  if (!existsSync(p)) return [];
  try {
    const raw = readJson(p);
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

// Resolve a direction's folder on disk from an existing gate.json item.
function itemDir(it) {
  if (it.dir && existsSync(join(LAB, it.dir))) return join(LAB, it.dir);
  if (it.prototype) {
    const p = dirname(dirname(join(LAB, it.prototype)));
    if (existsSync(p)) return p;
  }
  const src = it.frames?.[0]?.src ?? it.images?.[0]?.src ?? it.sketch?.src;
  if (src) {
    const p = dirname(dirname(join(LAB, src)));
    if (existsSync(p)) return p;
  }
  return null;
}

// Build images, frames and optional sketch descriptor from a direction's captures/manifest.json.
function buildCaptures({ stage, dir, meta, councilScenarios = 'all', scenarioTitles, heroIds, heroLimited }) {
  const manifestPath = join(dir, 'captures/manifest.json');
  if (!existsSync(manifestPath)) return null;
  const manifest = readJson(manifestPath);
  const images = [];
  if (stage === 'F0') {
    for (const c of manifest) {
      images.push({
        src: rel(join(LAB, c.file)),
        caption: `${c.viewport}: ${c.caption}`,
        viewport: c.viewport,
        ...(c.shows ? { shows: c.shows } : {}),
        ...(c.standalone && c.source ? { html: rel(join(LAB, c.source)), width: c.width, height: c.height } : {}),
      });
    }
    const first = images[0];
    const sketch = first?.html
      ? { src: first.src, html: first.html, width: first.width, height: first.height, viewport: first.viewport, caption: first.caption, ...(first.shows ? { shows: first.shows } : {}) }
      : null;
    return { images, frames: null, sketch };
  }
  const judged = new Set(String(councilScenarios ?? 'all') === 'all'
    ? scenarios().map((s) => s.id)
    : String(councilScenarios).split(',').filter(Boolean).map((n) => `s${n.trim().replace(/^s/i, '').padStart(2, '0')}`));
  const scenarioOf = (c) => (c.id ?? basename(c.file)).match(/-(s\d\d)(?:-|$)/)?.[1];
  const keys = meta.key_frames ?? meta.key_states ?? [];
  const groupOf = (c) => { const s = scenarioOf(c); return s ? `Scenario ${Number(s.slice(1))}: ${scenarioTitles[s] ?? ''}`.replace(/: $/, '') : /-edge-/.test(c.id) ? 'Edge cases' : 'Other screens'; };
  const shown = manifest.filter((c) => c.theme !== 'dark' && (judged.has(scenarioOf(c)) || keys.includes(c.id) || /-edge-/.test(c.id) || !scenarioOf(c)));
  const order = (c) => (scenarioOf(c) ? Number(scenarioOf(c).slice(1)) : 99);
  const frames = [];
  for (const c of shown.map((c, k) => [c, k]).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([c]) => c)) {
    const sc = scenarioOf(c);
    const step = sc ? frames.filter((f) => f.scenario === sc).length + 1 : frames.length + 1;
    frames.push({
      id: c.id,
      src: rel(join(LAB, c.file)),
      viewport: c.viewport,
      caption: c.caption ?? '',
      shows: c.shows ?? '',
      group: groupOf(c),
      scenario: sc ?? null,
      step,
      key: keys.includes(c.id),
      ...(c.standalone && c.source ? { html: rel(join(LAB, c.source)), width: c.width, height: c.height } : {}),
    });
  }
  for (const kf of keys) {
    const i = frames.findIndex((f) => f.id === kf);
    if (i >= 0) images.push({ src: frames[i].src, caption: `Key frame · ${frames[i].group}`, start: i });
  }
  for (const g of [...new Set(frames.map((f) => f.group))]) {
    const i = frames.findIndex((f) => f.group === g);
    const sc = scenarioOf(frames[i]);
    images.push({ src: frames[i].src, caption: `${g} · ${frames.filter((f) => f.group === g).length} frames`, start: i, hero: !heroLimited || !sc || heroIds.has(sc) });
  }
  return { images, frames, sketch: null };
}

function collectFulfilledNotes(items) {
  return [...new Set((items ?? []).flatMap((it) => (it.slots ?? []).map((s) => s.from_note).filter(Boolean)))];
}

// A prototype the orchestrator also published as its own artifact: <dir>/artifact.json { "url": "…" }.
const artifactUrl = (dir) => (existsSync(join(dir, 'artifact.json')) ? readJson(join(dir, 'artifact.json')).url ?? null : null);

// Two councils on the same packs differ by about this much. Closer scores are a tie.
function noiseFloor(stage) {
  const p = join(LAB, 'stages/noise.json');
  const all = existsSync(p) ? readJson(p) : {};
  const own = all[stage] ?? Object.values(all).at(-1);
  return { value: own?.mean_abs_diff ?? CONFIG.noise_floor ?? 0.3, measured: !!own };
}

// Write the gate where the board reads it and make it the live gate. Any other live gate closes:
// it stays on the board, read-only, with the owner's feedback beside it.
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

if (cmd === 'build') {
  const councilDir = resolve(input);
  const summary = readJson(join(councilDir, 'summary.json'));
  const council = readJson(join(councilDir, 'council.json'));
  const mapping = readJson(join(councilDir, 'mapping.json'));
  const chair = existsSync(join(councilDir, 'chair.json')) ? readJson(join(councilDir, 'chair.json')) : {};
  const chairMd = existsSync(join(councilDir, 'chair.md')) ? readFileSync(join(councilDir, 'chair.md'), 'utf8') : '';
  const viewer = {};
  const scenarioTitles = Object.fromEntries(scenarios().map((s) => [s.id, s.goal]));
  // Hero scenarios lead each card; the rest fold away (the council, walks and taste check cover them).
  const heroIds = new Set(heroScenarios().map((s) => s.id));
  const heroLimited = heroIds.size < scenarios().length;
  const firstSeat = council.seats[0].seat;
  const labelOf = Object.fromEntries(Object.entries(mapping[firstSeat]).map(([l, id]) => [id, l]));
  const noise = noiseFloor(council.stage);
  // A combine round's mixes (stages/gates/<gate>.mixes.json): what each builds on and the side it takes.
  const mixes = Object.fromEntries((existsSync(join(LAB, 'stages/gates')) ? readdirSync(join(LAB, 'stages/gates')) : [])
    .filter((f) => f.endsWith('.mixes.json')).flatMap((f) => readJson(join(LAB, 'stages/gates', f))).map((m) => [m.id, m]));
  const nameOf = (id) => { for (const st of ['F2', 'F1', 'F3']) { const p = join(LAB, 'stages', st, id, 'meta.json'); if (existsSync(p)) return readJson(p).name ?? id; } return id; };
  const only = onlyFlag ? new Set(onlyFlag.split(',')) : null;
  const items = summary.ranking.filter((id) => !only || only.has(id)).map((id, rank) => {
    const d = summary.directions[id];
    const dir = join(LAB, d.dir);
    const meta = readJson(join(dir, 'meta.json'));
    let images = [];
    let sketch = null;
    const cap = buildCaptures({ stage: council.stage, dir, meta, councilScenarios: council.scenarios, scenarioTitles, heroIds, heroLimited });
    if (cap) {
      images = cap.images;
      if (cap.frames) viewer[id] = cap.frames;
      if (cap.sketch) sketch = cap.sketch;
    } else {
      const packLabelDir = join(councilDir, 'packs', firstSeat, labelOf[id]);
      for (const f of readdirSync(packLabelDir).filter((f) => f.endsWith('.png')).sort((a, b) => (b.startsWith('key-') - a.startsWith('key-')) || a.localeCompare(b))) {
        images.push({ src: rel(join(packLabelDir, f)), caption: f.startsWith('key-') ? 'Key frame' : f.replace('.png', '').replace(/^s(\d+)/, 'Scenario $1').replace('edges', 'Edge cases').replace('screens', 'Other screens') });
      }
    }
    const prev = rank > 0 ? summary.directions[summary.ranking[rank - 1]] : null;
    const c = chair.per_direction?.[id] ?? {};
    // Parts: the direction's key features, each on the frame that shows it best, with the region
    // it sits in when the chair gave one (D5, D36: the board draws them on the frame). At F0 the
    // frame is the sketch, which the board names <direction>@sketch.
    const frameList = viewer[id] ?? [];
    const parts = (c.parts ?? []).map((pt, k) => {
      const at = frameList.findIndex((f) => f.id === pt.where || (pt.where && f.id?.startsWith(pt.where)));
      const frame = council.stage === 'F0' ? `${id}@sketch` : at >= 0 ? frameList[at].id : null;
      return { id: pt.id ?? `p${k + 1}`, name: pt.name ?? '', what: pt.what ?? '', where: pt.where ?? null, frame, region: validRegion(pt.region), src: at >= 0 ? frameList[at].src : images[0]?.src ?? null };
    });
    const tc = existsSync(join(dir, 'taste-check.json')) ? readJson(join(dir, 'taste-check.json')) : null;
    const slots = readSlots(dir);
    return {
      kind: 'direction',
      id,
      dir: rel(dir),
      name: meta.name ?? id,
      one_liner: meta.one_liner ?? '',
      family: d.family ?? meta.family ?? null,
      scores: { overall: d.overall, cross: d.cross ?? null, balanced: d.balanced ?? null, by_family: d.by_family ?? {}, concept_count: d.concept_count_median },
      split: d.split,
      tie_with_above: !!prev && prev.overall != null && d.overall != null && Math.abs(prev.overall - d.overall) < noise.value,
      recommended: (chair.recommended_keep ?? []).includes(id),
      summary: c.summary ?? '',
      strengths: c.strengths ?? [],
      top_problems: c.top_problems ?? [],
      // Correctness problems (broken flows, wrong numbers, leaks): the loop fixes these before the
      // next stage whatever the owner decides, so the board folds them away.
      defects: c.defects ?? [],
      parts,
      slots,
      // Parts that depend on technology or data the brief doesn't say exists. North-star ideas are
      // welcome; the owner should just see what they lean on.
      assumes: meta.assumes ?? [],
      taste_check: tc ? { found: (tc.violations ?? []).length, fixed: existsSync(join(dir, 'taste-fixed.md')), open: (tc.violations ?? []).filter((v) => v.needs_owner).map((v) => v.what) } : null,
      ...(sketch ? { sketch } : {}),
      images,
      frames: viewer[id] ?? null,
      prototype: prototypePath(dir),
      prototype_starts: prototypeStarts(dir),
      artifact_url: artifactUrl(dir),
      thesis: council.stage === 'F0' && existsSync(join(dir, 'thesis.md')) ? readFileSync(join(dir, 'thesis.md'), 'utf8') : null,
      ...(mixes[id] ? { base: mixes[id].base, base_name: nameOf(mixes[id].base), stance: mixes[id].stance ?? 'none' } : {}),
    };
  });
  publish({
    gate_id: gateId,
    lab_name: LAB_NAME,
    stage: council.stage,
    council_scenarios: council.scenarios ?? 'all',
    // A combine round is built from F2's council, so its stage reads F2; the board names it by this.
    round: council.stage === 'F2' && /^gate-\d+b$/.test(gateId) ? 'combine' : null,
    title: title ?? `Gate: pick the ${council.stage} directions to carry forward`,
    ask: askFlag ?? CONFIG_LEVELS?.[council.stage]?.ask ?? null,
    intro: intro ?? `The council looked at ${items.length} directions. Say what you think in your own words, on a direction, a part or anything on a screen; the loop reads keep, change and drop from them. A direction you leave without words follows the judges' pick.`,
    keep_target: keep,
    noise_floor: noise.value,
    noise_measured: noise.measured,
    families: summary.families ?? [],
    own_family_bias: summary.own_family_bias ?? {},
    chair_md: chairMd,
    hero_scenarios: heroLimited ? [...heroIds] : null,
    fulfilled_notes: collectFulfilledNotes(items),
    // A question may name the directions it's about ({ question, directions }); the board shows it
    // on those cards as well as in the list.
    questions: (chair.questions ?? []).map((q, i) => (typeof q === 'string' ? { id: `q${i + 1}`, question: q } : { id: q.id ?? `q${i + 1}`, ...q })),
    scenarios: scenarios().map((sc) => ({ id: sc.id, person: sc.person, goal: sc.goal })),
    items,
  });
  console.log(`gate ${gateId}: ${items.length} directions, ${items.reduce((n, i) => n + i.images.length, 0)} images, ${items.filter((i) => i.tie_with_above).length} tie(s) at noise floor ${noise.value.toFixed(2)}${noise.measured ? '' : ' (default: no noise check run)'}`);
} else if (cmd === 'pairs') {
  const pairs = readJson(resolve(input));
  const items = pairs.map((p) => ({
    kind: 'pair',
    id: p.id,
    question: p.question,
    a: { src: rel(join(LAB, p.a.file)), caption: p.a.caption },
    b: { src: rel(join(LAB, p.b.file)), caption: p.b.caption },
  }));
  publish({
    gate_id: gateId,
    lab_name: LAB_NAME,
    stage: 'Calibration',
    title: title ?? 'Calibration: which screen is better?',
    intro: intro ?? 'Pick the better screen in each pair and say why in one sentence. The loop keeps the judges whose picks agree with yours, and your reasons start the taste file. There are no wrong answers.',
    items,
  });
  console.log(`gate ${gateId}: ${items.length} pairs`);
} else if (cmd === 'refresh') {
  if (!gateId) { console.error('usage: gate.mjs refresh <gateId>'); process.exit(2); }
  const gatePath = join(GATES, gateId, 'gate.json');
  if (!existsSync(gatePath)) { console.error(`No gate at ${rel(gatePath)}.`); process.exit(1); }
  const gate = readJson(gatePath);
  const scenarioTitles = Object.fromEntries(scenarios().map((s) => [s.id, s.goal]));
  const heroIds = new Set(gate.hero_scenarios ?? heroScenarios().map((s) => s.id));
  const heroLimited = Array.isArray(gate.hero_scenarios) && heroIds.size < scenarios().length;
  let totalSlots = 0;
  let dirsWithSlots = 0;
  const items = (gate.items ?? []).map((it) => {
    if (it.kind !== 'direction') return it;
    const dir = itemDir(it);
    if (!dir) return it;
    const meta = existsSync(join(dir, 'meta.json')) ? readJson(join(dir, 'meta.json')) : {};
    const slots = readSlots(dir);
    if (slots.length) { totalSlots += slots.length; dirsWithSlots++; }
    const cap = buildCaptures({ stage: gate.stage, dir, meta, councilScenarios: gate.council_scenarios ?? 'all', scenarioTitles, heroIds, heroLimited });
    const next = {
      ...it,
      dir: rel(dir),
      slots,
      prototype: prototypePath(dir) ?? it.prototype ?? null,
      prototype_starts: prototypeStarts(dir).length ? prototypeStarts(dir) : (it.prototype_starts ?? []),
    };
    if (cap) {
      next.images = cap.images;
      if (cap.frames) next.frames = cap.frames;
      if (cap.sketch) next.sketch = cap.sketch;
    }
    return next;
  });
  const now = new Date().toISOString();
  const fulfilled = collectFulfilledNotes(items);
  const nextGate = {
    ...gate,
    revision: (gate.revision ?? 1) + 1,
    updated_at: now,
    fulfilled_notes: fulfilled,
    items,
  };
  writeJsonAtomic(gatePath, nextGate);
  const varPath = join(LAB, 'stages/gates', `${gateId}.variations.json`);
  if (existsSync(varPath)) {
    const req = readJson(varPath);
    const fulfilledSet = new Set(fulfilled);
    const requests = (req.requests ?? []).map((r) => ({ ...r, fulfilled: fulfilledSet.has(r.id) }));
    const allDone = !requests.length || requests.every((r) => r.fulfilled);
    writeJsonAtomic(varPath, {
      ...req,
      status: allDone ? 'ready' : (req.status === 'building' ? 'ready' : req.status),
      ready_at: now,
      revision: nextGate.revision,
      requests,
    });
  }
  console.log(`gate ${gateId} refreshed (rev ${nextGate.revision}): ${totalSlots} variation slot(s) across ${dirsWithSlots} direction(s)${fulfilled.length ? `, fulfilled ${fulfilled.join(', ')}` : ''}`);
} else if (cmd === 'record') {
  // The owner's feedback from the board (data-contract.md, section 2).
  const fbPath = resolve(input ?? join(LAB, 'stages/gates', `${gateId}.feedback.json`));
  if (!existsSync(fbPath)) { console.error(`No feedback at ${rel(fbPath)}. Has the owner opened the board and written anything?`); process.exit(1); }
  const fb = readJson(fbPath);
  // The gate's data: board/gates/<gate>/gate.json, or the old single board/build/gate.json.
  const gatePath = [join(GATES, gateId, 'gate.json'), join(LAB, 'board/build/gate.json')].find((p) => existsSync(p) && readJson(p).gate_id === gateId);
  const gate = gatePath ? readJson(gatePath) : null;
  // D13: the board has no verdict buttons; the orchestrator reads the verdicts from the owner's
  // words and writes them to stages/gates/<gateId>.verdicts.json as { "<item>": "keep|nudge|scrap|drop" }.
  const inferredPath = join(LAB, 'stages/gates', `${gateId}.verdicts.json`);
  const inferred = existsSync(inferredPath) ? readJson(inferredPath) : {};

  const notes = fb.notes ?? [];
  const words = (n) => (n?.text ?? '').trim();
  const isBox = (r) => !!r && r.w > 0 && r.h > 0;
  // A box whose kind says it (remove, rework, variations) says something without words (D26).
  const says = (n) => !!words(n) || (isBox(n.about?.region) && !!n.kind && n.kind !== 'note');
  const slotPrefix = (n) => {
    const a = n.about ?? {};
    if (!a.slot) return '';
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
  const recommended = new Set(gate ? gate.items.filter((i) => i.recommended).map((i) => i.id) : []);
  const fulfilledNotes = new Set(gate?.fulfilled_notes ?? collectFulfilledNotes(gate?.items ?? []));
  // What was said on an item: a direction gathers everything on it (its frames, screens and parts);
  // a part (<direction>::<part>) only what is on that part.
  const saidOn = (item) => marks.filter((n) => says(n) && (item.includes('::') ? itemOf(n) === item : n.about?.direction === item));
  const noteFor = (item) => saidOn(item).map(line).join('\n');
  // Directions nothing says anything about: every recommended one goes forward, the rest stop (D2, D13).
  const noWords = dirIds.filter((d) => !marks.some((n) => n.about?.direction === d && says(n)));
  const verdictOf = (d) => inferred[d] ?? (noWords.includes(d) ? (recommended.has(d) ? 'keep' : 'scrap') : null);
  const withVerdict = (v) => dirIds.filter((d) => { const x = verdictOf(d); return v.includes(x); })
    .map((d) => ({ id: d, note: noteFor(d), ...(inferred[d] ? {} : { by_default: true }) }));
  const isPartKey = (k) => k?.includes('::') && !k.includes('::slot:');
  const partKeys = [...new Set([...Object.keys(inferred).filter(isPartKey), ...marks.map(itemOf).filter(isPartKey)])];

  const variationRequests = marks
    .filter((n) => n.kind === 'variations' && says(n))
    .map((n) => ({
      id: n.id,
      ...(n.number ? { number: n.number } : {}),
      direction: n.about?.direction ?? null,
      scenario: n.about?.scenario ?? null,
      ...(n.about?.frame ? { frame: n.about.frame } : {}),
      ...(n.about?.state ? { state: n.about.state } : {}),
      ...(n.about?.screen ? { screen: n.about.screen } : {}),
      ...(n.about?.part ? { part: n.about.part } : {}),
      ...(n.about?.element ? { element: n.about.element } : {}),
      ...(n.about?.slot ? { slot: n.about.slot, variant: n.about.variant ?? null } : {}),
      ...(n.about?.region ? { region: n.about.region } : {}),
      ...(n.crop ? { crop: n.crop } : {}),
      text: words(n),
      fulfilled: fulfilledNotes.has(n.id),
    }));

  const slotNotes = marks
    .filter((n) => says(n) && n.about?.slot)
    .map((n) => ({
      id: n.id,
      ...(n.number ? { number: n.number } : {}),
      direction: n.about?.direction ?? null,
      slot: n.about.slot,
      ...(n.about.slot_label ? { slot_label: n.about.slot_label } : {}),
      variant: n.about.variant ?? null,
      ...(n.about.variant_label ? { variant_label: n.about.variant_label } : {}),
      ...(n.kind ? { kind: n.kind } : {}),
      text: words(n),
      ...(n.crop ? { crop: n.crop } : {}),
      about: n.about,
    }));

  const record = {
    gate: gateId,
    submitted: !!fb.submitted,
    submitted_at: fb.submitted_at ?? null,
    note: words(gateNote),
    // The whole-gate note as sent, when it changed after Submit (spec 5.3).
    ...(gateNote?.after_submit || gateNote?.text_at_submit != null ? { note_after_submit: true, note_at_submit: gateNote.text_at_submit ?? null } : {}),
    kept: withVerdict(['keep']),
    nudged: withVerdict(['nudge']),
    scrapped: withVerdict(['scrap', 'drop']),
    picks: (fb.picks ?? []).map((p) => ({ id: p.pair, pick: p.pick, note: words(notes.find((n) => n.about?.pair === p.pair && isReason(n))), ...(p.after_submit ? { after_submit: true } : {}) })),
    // Per-part verdicts: { direction, part, verdict: keep|drop, note }. Kept parts of scrapped
    // directions are grafts; dropped parts of kept directions are cuts.
    parts: partKeys.filter((k) => inferred[k]).map((k) => { const [direction, part] = k.split('::'); return { direction, part, verdict: inferred[k], note: noteFor(k) }; }),
    // Variation requests made with the "Variations" mark kind, and notes made while inspecting variation slots.
    ...(variationRequests.length ? { variation_requests: variationRequests } : {}),
    ...(slotNotes.length ? { slot_notes: slotNotes } : {}),
    ...(fb.variants && Object.keys(fb.variants).length ? { active_variants: fb.variants } : {}),
    // "decide": the owner leaves it to the loop. "both": build or test both options.
    answers: notes.filter(isAnswer).filter((n) => words(n) || n.choice)
      .sort((a, b) => String(a.about.question).localeCompare(String(b.about.question), undefined, { numeric: true }))
      .map((n) => ({ id: n.about.question, question: n.question ?? gate?.questions?.find((q) => q.id === n.about.question)?.question ?? '', choice: n.choice ?? null, answer: words(n), ...(n.after_submit ? { after_submit: true } : {}) })),
    // Directions with no words, and what the lab does with them.
    no_words_on: noWords.map((d) => ({ id: d, recommended: recommended.has(d) })),
    // Words with no verdict yet, kept so nothing the owner wrote is lost. Write the verdicts file
    // from them and run record again.
    unsorted: [...dirIds.filter((d) => !verdictOf(d)), ...partKeys.filter((k) => !inferred[k] && saidOn(k).length)]
      .map((id) => ({ id, note: noteFor(id) })).filter((u) => u.note),
    verdicts_inferred: Object.keys(inferred).length > 0,
    // Every note as the board saved it: where it is (level, frame, part, element, slot/variant), its
    // box kind, its crop, and whether it came after Submit.
    notes: marks.filter(says).map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), item: itemOf(n), about: n.about ?? {}, ...(n.kind ? { kind: n.kind } : {}),
      text: words(n), ...(n.crop ? { crop: n.crop } : {}),
      ...(n.after_submit ? { after_submit: true } : {}), ...(n.text_at_submit != null ? { text_at_submit: n.text_at_submit } : {}),
    })),
  };
  writeJson(join(LAB, 'stages/gates', `${gateId}.json`), record);
  console.log(JSON.stringify(record, null, 2));
  if (!gate) console.warn(`\nNo gate data for ${gateId} in board/gates/: directions come from the notes only, and no_words_on is empty.`);
  if (!record.submitted) console.warn('\nThe owner has not pressed Submit yet. Treat this record as a draft.');
  if (record.unsorted.length) console.warn(`\n${record.unsorted.length} item(s) have words but no verdict. Read them, write stages/gates/${gateId}.verdicts.json, and run record again.`);
} else {
  console.error('usage: gate.mjs build <gateId> <councilDir> | pairs <gateId> <pairsFile> | refresh <gateId> | record <gateId> [<feedback.json>]');
  process.exit(2);
}
