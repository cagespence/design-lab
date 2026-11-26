// Build the checkpoint board's data for a gate, and record the owner's decisions afterwards.
//
//   node tools/gate.mjs build  <gateId> <councilDir> [--keep N] [--title "…"] [--intro "…"]
//   node tools/gate.mjs pairs  <gateId> <pairsFile> [--title "…"] [--intro "…"]
//   node tools/gate.mjs record <gateId> <decisionsDump.json> [<gateDoc.json>]
//
// build/pairs write board/build/gate.json and board/build/img/<gateId>/*, then print the `files`
// maps to publish with board/index.html (root: board/build). Images are re-encoded as JPEG so a
// gate stays well under the publish size limit.
//
// One publish takes at most 255 files and an artifact version holds at most 511, so the maps come
// in chunks of 250 or fewer. The first chunk removes the files the last gate published (recorded in
// board/build/published.json); gate.json is always in the last chunk, so the board never points at
// images that aren't there yet. Publish every chunk, in order, to the same board url.
//
// record turns an ArtifactData dump of the `decisions` collection into stages/gates/<gateId>.json,
// including the owner's answers to the chair's questions.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { CONFIG, LAB, ensureDir, heroScenarios, readJson, scenarios, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const keep = Number(flag('--keep', '0')) || null;
const title = flag('--title');
const intro = flag('--intro');
const [cmd, gateId, input, extra] = args;
const BUILD = join(LAB, 'board/build');
const LAB_NAME = CONFIG.name ?? 'Design lab';
const CHUNK = 250;

function encode(src, gate, name) {
  const dir = ensureDir(join(BUILD, 'img', gate));
  const out = join(dir, name.replace(/\.(png|webp|jpe?g)$/i, '.jpg'));
  if (process.platform === 'darwin') {
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '72', '-Z', '1800', src, '--out', out], { stdio: 'ignore' });
  } else {
    // ImageMagick, where sips doesn't exist.
    execFileSync('convert', [src, '-resize', '1800x1800>', '-quality', '72', out], { stdio: 'ignore' });
  }
  return `img/${gate}/${basename(out)}`;
}

// Prototypes ship with the board so the owner can click through them: board/build/proto/<gate>/<id>/.
// The board opens them inside its own page, since a new tab can't reach the board's files.
function copyPrototype(dir, gate, id) {
  if (!existsSync(join(dir, 'app/index.html'))) return null;
  const out = join(BUILD, 'proto', gate, id);
  rmSync(out, { recursive: true, force: true });
  cpSync(join(dir, 'app'), out, { recursive: true });
  return `proto/${gate}/${id}/index.html`;
}

// One entry per state the prototype can open on, in states.json order.
function prototypeStarts(dir) {
  if (!existsSync(join(dir, 'states.json'))) return [];
  const seen = new Set();
  return readJson(join(dir, 'states.json')).filter((s) => s.hash && !seen.has(s.hash) && seen.add(s.hash))
    .map((s) => ({ hash: s.hash, caption: s.caption ?? '' }));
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

function printFiles(gate) {
  const files = ['gate.json'];
  for (const f of readdirSync(join(BUILD, 'img', gate))) files.push(`img/${gate}/${f}`);
  const proto = join(BUILD, 'proto', gate);
  if (existsSync(proto)) for (const f of readdirSync(proto, { recursive: true })) if (!statSync(join(proto, f)).isDirectory()) files.push(`proto/${gate}/${f}`);
  const publishedPath = join(BUILD, 'published.json');
  const before = existsSync(publishedPath) ? readJson(publishedPath) : [];
  const now = new Set(files);
  const removals = before.filter((f) => !now.has(f));
  writeJson(publishedPath, files);
  // Removals first, then this gate's files, gate.json last.
  const entries = [...removals.map((f) => [f, null]), ...files.filter((f) => f !== 'gate.json').map((f) => [f, f]), ['gate.json', 'gate.json']];
  const chunks = [];
  for (let i = 0; i < entries.length; i += CHUNK) chunks.push(Object.fromEntries(entries.slice(i, i + CHUNK)));
  if (files.length > 500) console.warn(`\nWARNING: ${files.length} files. An artifact version holds at most 511. Judge fewer scenarios, or drop prototypes the owner won't open.`);
  console.log(`\nPublish board/index.html with root "board/build", in ${chunks.length} publish(es) to the same url, in this order (${files.length} files, ${removals.length} removals):`);
  chunks.forEach((c, i) => console.log(`\n--- publish ${i + 1} of ${chunks.length} (${Object.keys(c).length} entries) ---\n${JSON.stringify(c)}`));
}

if (cmd === 'build') {
  const councilDir = resolve(input);
  const summary = readJson(join(councilDir, 'summary.json'));
  const council = readJson(join(councilDir, 'council.json'));
  const mapping = readJson(join(councilDir, 'mapping.json'));
  const chair = existsSync(join(councilDir, 'chair.json')) ? readJson(join(councilDir, 'chair.json')) : {};
  const chairMd = existsSync(join(councilDir, 'chair.md')) ? readFileSync(join(councilDir, 'chair.md'), 'utf8') : '';
  rmSync(join(BUILD, 'img', gateId), { recursive: true, force: true });
  rmSync(join(BUILD, 'proto', gateId), { recursive: true, force: true });
  const viewer = {};
  const scenarioTitles = Object.fromEntries(scenarios().map((s) => [s.id, s.goal]));
  // Hero scenarios lead each card; the rest fold away (the council, walks and taste check cover them).
  const heroIds = new Set(heroScenarios().map((s) => s.id));
  const heroLimited = heroIds.size < scenarios().length;
  const firstSeat = council.seats[0].seat;
  const labelOf = Object.fromEntries(Object.entries(mapping[firstSeat]).map(([l, id]) => [id, l]));
  const noise = noiseFloor(council.stage);
  const items = summary.ranking.map((id, rank) => {
    const d = summary.directions[id];
    const dir = join(LAB, d.dir);
    const meta = readJson(join(dir, 'meta.json'));
    const images = [];
    if (council.stage === 'F0') {
      for (const c of existsSync(join(dir, 'captures/manifest.json')) ? readJson(join(dir, 'captures/manifest.json')) : []) {
        images.push({ src: encode(join(LAB, c.file), gateId, `${id}-${c.viewport}.png`), caption: `${c.viewport}: ${c.caption}` });
      }
    } else if (existsSync(join(dir, 'captures/manifest.json'))) {
      // Every judged frame at full size, so the owner can step through a scenario and read it.
      // Gallery tiles (key frames, then each group's first frame) point into this sequence.
      const judged = new Set(String(council.scenarios ?? 'all') === 'all' ? scenarios().map((s) => s.id) : String(council.scenarios).split(',').filter(Boolean).map((n) => `s${n.padStart(2, '0')}`));
      const manifest = readJson(join(dir, 'captures/manifest.json'));
      const scenarioOf = (c) => (c.id ?? basename(c.file)).match(/-(s\d\d)(?:-|$)/)?.[1];
      const keys = meta.key_frames ?? meta.key_states ?? [];
      const groupOf = (c) => { const s = scenarioOf(c); return s ? `Scenario ${Number(s.slice(1))}: ${scenarioTitles[s] ?? ''}`.replace(/: $/, '') : /-edge-/.test(c.id) ? 'Edge cases' : 'Other screens'; };
      const shown = manifest.filter((c) => c.theme !== 'dark' && (judged.has(scenarioOf(c)) || keys.includes(c.id) || /-edge-/.test(c.id) || !scenarioOf(c)));
      const order = (c) => (scenarioOf(c) ? Number(scenarioOf(c).slice(1)) : 99);
      const frames = [];
      for (const c of shown.map((c, k) => [c, k]).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([c]) => c)) {
        frames.push({ id: c.id, src: encode(join(LAB, c.file), gateId, basename(c.file)), viewport: c.viewport, caption: c.caption ?? '', group: groupOf(c) });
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
      viewer[id] = frames;
    } else {
      const packLabelDir = join(councilDir, 'packs', firstSeat, labelOf[id]);
      for (const f of readdirSync(packLabelDir).filter((f) => f.endsWith('.png')).sort((a, b) => (b.startsWith('key-') - a.startsWith('key-')) || a.localeCompare(b))) {
        images.push({ src: encode(join(packLabelDir, f), gateId, `${id}-${f}`), caption: f.startsWith('key-') ? 'Key frame' : f.replace('.png', '').replace(/^s(\d+)/, 'Scenario $1').replace('edges', 'Edge cases').replace('screens', 'Other screens') });
      }
    }
    const prev = rank > 0 ? summary.directions[summary.ranking[rank - 1]] : null;
    const c = chair.per_direction?.[id] ?? {};
    // Parts: the direction's key features, each pointing at one frame or state. The owner keeps or
    // drops parts, which is how they actually think about directions once there are a few good ones.
    const frameList = viewer[id] ?? [];
    const parts = (c.parts ?? []).map((pt, k) => {
      const at = frameList.findIndex((f) => f.id === pt.where || (pt.where && f.id?.startsWith(pt.where)));
      return { id: pt.id ?? `p${k + 1}`, name: pt.name ?? '', what: pt.what ?? '', where: pt.where ?? null, start: at >= 0 ? at : null, src: at >= 0 ? frameList[at].src : images[0]?.src ?? null };
    });
    const tc = existsSync(join(dir, 'taste-check.json')) ? readJson(join(dir, 'taste-check.json')) : null;
    return {
      kind: 'direction',
      id,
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
      // Parts that depend on technology or data the brief doesn't say exists. North-star ideas are
      // welcome; the owner should just see what they lean on.
      assumes: meta.assumes ?? [],
      taste_check: tc ? { found: (tc.violations ?? []).length, fixed: existsSync(join(dir, 'taste-fixed.md')), open: (tc.violations ?? []).filter((v) => v.needs_owner).map((v) => v.what) } : null,
      images,
      frames: viewer[id] ?? null,
      prototype: copyPrototype(dir, gateId, id),
      prototype_starts: prototypeStarts(dir),
      artifact_url: artifactUrl(dir),
      thesis: council.stage === 'F0' && existsSync(join(dir, 'thesis.md')) ? readFileSync(join(dir, 'thesis.md'), 'utf8') : null,
    };
  });
  writeJson(join(BUILD, 'gate.json'), {
    gate_id: gateId,
    lab_name: LAB_NAME,
    stage: council.stage,
    title: title ?? `Gate: pick the ${council.stage} directions to carry forward`,
    intro: intro ?? `The council scored ${items.length} directions. Keep, nudge or scrap each one, then send your decisions. A nudge keeps the direction and tells its next builder what to change. A scrap note can name a part worth grafting into a kept direction.`,
    keep_target: keep,
    noise_floor: noise.value,
    noise_measured: noise.measured,
    families: summary.families ?? [],
    own_family_bias: summary.own_family_bias ?? {},
    chair_md: chairMd,
    hero_scenarios: heroLimited ? [...heroIds] : null,
    // A question may name the directions it's about ({ question, directions }); the board shows it
    // on those cards as well as in the list.
    questions: chair.questions ?? [],
    items,
  });
  console.log(`gate ${gateId}: ${items.length} directions, ${items.reduce((n, i) => n + i.images.length, 0)} images, ${items.filter((i) => i.tie_with_above).length} tie(s) at noise floor ${noise.value.toFixed(2)}${noise.measured ? '' : ' (default: no noise check run)'}`);
  printFiles(gateId);
} else if (cmd === 'pairs') {
  const pairs = readJson(resolve(input));
  rmSync(join(BUILD, 'img', gateId), { recursive: true, force: true });
  const items = pairs.map((p) => ({
    kind: 'pair',
    id: p.id,
    question: p.question,
    a: { src: encode(join(LAB, p.a.file), gateId, `${p.id}-a.png`), caption: p.a.caption },
    b: { src: encode(join(LAB, p.b.file), gateId, `${p.id}-b.png`), caption: p.b.caption },
  }));
  writeJson(join(BUILD, 'gate.json'), {
    gate_id: gateId,
    lab_name: LAB_NAME,
    stage: 'Calibration',
    title: title ?? 'Calibration: which screen is better?',
    intro: intro ?? 'Pick the better screen in each pair and say why in one sentence. The loop keeps the judges whose picks agree with yours, and your reasons start the taste file. There are no wrong answers.',
    items,
  });
  console.log(`gate ${gateId}: ${items.length} pairs`);
  printFiles(gateId);
} else if (cmd === 'record') {
  const found = [];
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (typeof v.item === 'string' && v.gate === gateId) found.push(v); else Object.values(v).forEach(walk); } };
  walk(JSON.parse(readFileSync(resolve(input), 'utf8')));
  const gateDoc = extra && existsSync(resolve(extra)) ? JSON.parse(readFileSync(resolve(extra), 'utf8')) : {};
  const docOf = (v) => { let r = null; const w = (x) => { if (r) return; if (x && typeof x === 'object') { if ('submitted' in x) r = x; else Object.values(x).forEach(w); } }; w(v); return r ?? {}; };
  const g = docOf(gateDoc);
  const parts = found.filter((d) => d.kind === 'part');
  found.splice(0, found.length, ...found.filter((d) => d.kind !== 'part'));
  const record = {
    gate: gateId,
    submitted: !!g.submitted,
    note: g.note ?? '',
    kept: found.filter((d) => d.verdict === 'keep').map((d) => ({ id: d.item, note: d.note ?? '' })),
    nudged: found.filter((d) => d.verdict === 'nudge').map((d) => ({ id: d.item, note: d.note ?? '' })),
    scrapped: found.filter((d) => d.verdict === 'scrap').map((d) => ({ id: d.item, note: d.note ?? '' })),
    picks: found.filter((d) => d.pick).map((d) => ({ id: d.item, pick: d.pick, note: d.note ?? '' })),
    // Per-part verdicts: { direction, part, verdict: keep|drop, note }. Kept parts of scrapped
    // directions are grafts; dropped parts of kept directions are cuts.
    parts: parts.filter((d) => d.verdict).map((d) => ({ direction: d.direction, part: d.part, verdict: d.verdict, note: d.note ?? '' })),
    // "decide": the owner leaves it to the loop. "both": build or test both options.
    answers: found.filter((d) => d.kind === 'question').sort((a, b) => Number(a.item.slice(1)) - Number(b.item.slice(1)))
      .map((d) => ({ id: d.item, question: d.question ?? '', choice: d.choice ?? null, answer: d.answer ?? '' })),
  };
  writeJson(join(LAB, 'stages/gates', `${gateId}.json`), record);
  console.log(JSON.stringify(record, null, 2));
  if (!record.submitted) console.warn('\nThe owner has not pressed "Send decisions" yet. Treat this record as a draft.');
} else {
  console.error('usage: gate.mjs build|pairs|record …');
  process.exit(2);
}
