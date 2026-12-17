// Turn one loop step into run files: Claude tasks for workflows/claude-batch.js (at most 10 per
// file) and jobs for the other model families for tools/family-batch.mjs. Start the family file in
// the background, then run the Claude files one at a time.
//
//   node tools/jobs.mjs scout [--collection <id>]
//   node tools/jobs.mjs calibrate [--seats a,b] [--all-seats]
//   node tools/jobs.mjs generate-F0
//   node tools/jobs.mjs judge <councilDir>
//   node tools/jobs.mjs deliberate <councilDir>
//   node tools/jobs.mjs chair <councilDir> --keep N
//   node tools/jobs.mjs subtract <stage> <gateId>
//   node tools/jobs.mjs build <F1|F2> <gateId> [--from <stage>]
//   node tools/jobs.mjs variations <stage> <gateId> [--only id,id] [--count 3] [--force]
//   node tools/jobs.mjs combine <fromStage> <toStage> <gateId>   (reads stages/gates/<gateId>.mixes.json)
//   node tools/jobs.mjs walks <stage> [--scenarios 1,2|all] [--viewports desktop,phone] [--force] [--funnel]
//        (skips a prototype whose captures/qa.json lists problems unless --force; --funnel, or
//        lab.json decisions on in "gate" mode, walks only what <dir>/screen-gate.json flags)
//   node tools/jobs.mjs handoff <id> --from <stage>
//   node tools/jobs.mjs taste-check <stage> [--only id,id]          (before every gate from F1 on)
//   node tools/jobs.mjs taste-fix <stage>                          (fixes what taste-check found)
//   node tools/jobs.mjs interrogate <stage>
//   node tools/jobs.mjs reproduce <stage>
//   node tools/jobs.mjs fix-defects <stage> [--severities high,med]   (before a gate the owner reviews inside)
//   node tools/jobs.mjs graft <stage> <gateId>
//   node tools/jobs.mjs matrix <stage> <councilDir>
//   node tools/jobs.mjs best-of <stage> <councilDir> --base <id>
//   node tools/jobs.mjs port <id> --from <stage>                 (F3 round 0: the design system)
//   node tools/jobs.mjs polish <id> --round N --council <dir>    (F3 round N)
//
// Work is spread across the families that are on in lab.json ("families"): F0 lenses and F1
// builders take turns, judges sit on the family rubrics.mjs gave their seat, and second opinions
// (static interrogation, graft critiques) go to a family other than Claude when one is on.
// --family <name> moves every task of a step that the family can do to it, for example when Claude
// usage runs high. Browser steps (walks, interrogate in the browser, reproduce, F2 builds) stay on
// Claude, because the command-line families can't start a browser in their sandbox.
//
// Output: stages/runs/<name>.claude-<n>.json and stages/runs/<name>.families.json.
import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { AGENT_PREFIX, CONFIG, DECISIONS, FAMILIES, LAB, TRACK, activeLenses, ensureDir, familyOr, heroScenarios, nthFamily, nthOther, readJson, roleFor, scenarios, shuffle, writeJson } from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const collection = flag('--collection', CONFIG.references?.collection_id ?? null);
const keep = flag('--keep', '3');
const familyFlag = flag('--family');
const scenarioFlag = flag('--scenarios');
const viewportFlag = flag('--viewports');
const fromFlag = flag('--from');
const baseFlag = flag('--base');
const roundFlag = flag('--round');
const councilFlag = flag('--council');
const only = flag('--only');
const seatsFlag = flag('--seats');
const severitiesFlag = flag('--severities');
const countFlag = flag('--count', '3');
const bool = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };
const forceFlag = bool('--force');
const forceFunnel = bool('--funnel');
const allSeatsFlag = bool('--all-seats');
const [task, a1, a2, a3] = argv;
const L = (p) => join(LAB, p);
const RUNS = ensureDir(L('stages/runs'));
const PREV = { F1: 'F0', F2: TRACK.f1 ? 'F1' : 'F0', F3: 'F2' };
const NAME = CONFIG.name ?? 'the product';
const NO_WRITE = 'You cannot write files in this sandbox. Return the JSON object as your final message and nothing else; the lab saves it to OUT_FILE for you.';
const NO_WRITE_MD = 'You cannot write files in this sandbox. Return the markdown as your final message and nothing else; the lab saves it to OUT_FILE for you.';
const cliPrompt = (promptFile, values, extra = '') => [
  `You are one agent in a design lab at ${LAB}, designing ${NAME}. Read ${LAB}/AGENTS.md first and follow it. Then read ${LAB}/prompts/${promptFile} and follow it exactly.`,
  '', 'Values for this task:', `LAB=${LAB}`, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), '', extra,
].join('\n');

if (familyFlag && !FAMILIES[familyFlag]) throw new Error(`The ${familyFlag} family is not on in lab.json "families" (on: ${Object.keys(FAMILIES).join(', ')}).`);
const pick = (dflt) => familyOr(familyFlag ?? dflt);

const claude = [];
const cli = [];
let name = task;

// A worker on another family writes only inside its folder; a judge there is read-only and returns
// its output, which tools/family-batch.mjs saves to `out`.
function push({ family, label, promptFile, values, schema, effort, dir, out, images, imageNote, mode }) {
  if (family !== 'claude') {
    const m = mode ?? 'judge';
    const extra = m === 'judge' ? (out.endsWith('.md') ? NO_WRITE_MD : NO_WRITE) : '';
    cli.push({ family, mode: m, dir, out, images, ...(imageNote ? { image_note: imageNote } : {}), ...(effort ? { effort } : {}), label: `${label} (${family})`, prompt: cliPrompt(promptFile, values, extra) });
  } else {
    const agent = roleFor(promptFile);
    claude.push({ label, prompt_file: promptFile, values, ...(agent ? { agent } : {}), ...(schema ? { schema } : {}), ...(effort ? { effort } : {}) });
  }
}

function gateRecord(gateId) {
  const p = L(`stages/gates/${gateId}.json`);
  if (!existsSync(p)) throw new Error(`no ${gateId} record. Run tools/gate.mjs record first.`);
  return readJson(p);
}
const kept = (g) => [...g.kept, ...g.nudged].map((d) => d.id);
// Grafts the orchestrator assigned after a gate: { "<keptId>": [{ from, part, where }] }.
const grafts = (gateId) => { const p = L(`stages/gates/${gateId}.grafts.json`); return existsSync(p) ? readJson(p) : {}; };
// A command-line judge can't take 100+ images, so prototype reviews see only key and edge states.
const keyImages = (dir, max = 24) => {
  const manifest = join(dir, 'captures/manifest.json');
  if (!existsSync(manifest)) return [];
  const keys = new Set(readJson(join(dir, 'meta.json')).key_states ?? []);
  return readJson(manifest).filter((c) => c.theme !== 'dark' && (keys.has(c.id) || c.id.includes('edge-'))).slice(0, max).map((c) => L(c.file));
};
const prototypes = (stage) => readdirSync(L(`stages/${stage}`)).filter((d) => existsSync(L(`stages/${stage}/${d}/app/index.html`)));
const councilSlug = (dir) => relative(L('stages'), dir).replaceAll('/', '-');
const fileUrl = (dir) => `file://${join(dir, 'app/index.html')}`;

if (task === 'scout') {
  const source = CONFIG.references?.source ?? 'web';
  if (source === 'mobbin' && !collection) throw new Error('--collection <id> is required for Mobbin (create one with the Mobbin create_collection tool, then save it in lab.json references.collection_id)');
  for (const area of readJson(L('references/areas.json')).areas) {
    push({ family: 'claude', label: `scout ${area.id}`, promptFile: 'scout.md', values: { AREA: area.id, QUESTION: area.question, SOURCE: source, COLLECTION_ID: collection ?? 'none', INTENT: CONFIG.references?.intent ?? `Collect reference UI for designing ${NAME}.`, OUT_DIR: ensureDir(L(`references/${area.id}`)) } });
  }
} else if (task === 'calibrate') {
  const allSeatFiles = readdirSync(L('seats')).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => f.replace('.md', ''));
  const councilSeats = [...new Set(Object.values(CONFIG.councils ?? {}).flat())];
  let seats;
  if (seatsFlag) {
    const want = seatsFlag.split(',').map((s) => s.trim()).filter(Boolean);
    seats = allSeatFiles.filter((s) => want.includes(s));
    const missing = want.filter((s) => !allSeatFiles.includes(s));
    if (missing.length) throw new Error(`unknown seat(s) in --seats: ${missing.join(', ')}`);
  } else if (allSeatsFlag || !councilSeats.length) {
    seats = allSeatFiles;
  } else {
    seats = allSeatFiles.filter((s) => councilSeats.includes(s));
  }
  ensureDir(L('calibration/judges'));
  for (const seat of seats) {
    for (const family of Object.keys(FAMILIES)) {
      const out = L(`calibration/judges/${seat}-${family}.json`);
      push({ family, label: `calibrate ${seat}`, promptFile: 'calibrate.md', effort: 'low', values: { SEAT: seat, PAIRS_FILE: L('calibration/pack/pairs.json'), OUT_FILE: out }, dir: L('calibration/pack'), out });
    }
  }
} else if (task === 'generate-F0') {
  // Lenses take turns across the families, unless a lens names a family that's on.
  activeLenses().forEach((lens, i) => {
    const out = ensureDir(L(`stages/F0/${lens.id}`));
    const family = pick(FAMILIES[lens.family] ? lens.family : nthFamily(i));
    push({ family, label: `generate ${lens.id}`, promptFile: 'generate-F0.md', effort: 'medium', values: { DIRECTION_ID: lens.id, FAMILY: family, OUT_DIR: out }, mode: 'work', dir: out, out: join(out, '.cli-final.md') });
  });
} else if (task === 'judge' || task === 'deliberate') {
  const councilDir = resolve(a1);
  const council = readJson(join(councilDir, 'council.json'));
  const round = task === 'judge' ? 'round1' : 'round2';
  const effort = council.stage === 'F0' ? 'medium' : 'high';
  const imageNote = task === 'deliberate' ? 'Reference images in the pack (open only the ones where seats disagreed):' : null;
  ensureDir(join(councilDir, round));
  name = `${task}-${councilSlug(councilDir)}`;
  for (const { seat, family } of council.seats) {
    const pack = join(councilDir, 'packs', seat);
    const out = join(councilDir, round, `${seat}.json`);
    const values = task === 'judge'
      ? { STAGE: council.stage, SEAT: seat, PACK_DIR: pack, OUT_FILE: out }
      : { STAGE: council.stage, SEAT: seat, PACK_DIR: pack, MINE: join(councilDir, 'round1', `${seat}.json`), OTHERS_DIR: join(pack, 'others'), OUT_FILE: out };
    push({ family: pick(family), label: `${task} ${seat}`, promptFile: `${task}.md`, values, effort, dir: pack, out, imageNote });
  }
} else if (task === 'chair') {
  const councilDir = resolve(a1);
  const council = readJson(join(councilDir, 'council.json'));
  name = `chair-${councilSlug(councilDir)}`;
  // On another family the chair runs as a worker in the council folder, so it can write chair.md and chair.json.
  push({ family: pick('claude'), label: `chair ${council.stage}`, promptFile: 'chair.md', values: { STAGE: council.stage, COUNCIL_DIR: councilDir, KEEP: keep }, effort: 'medium', mode: 'work', dir: councilDir, out: join(councilDir, '.cli-chair.md') });
} else if (task === 'subtract') {
  const [stage, gateId] = [a1, a2];
  name = `subtract-${stage}`;
  for (const id of kept(gateRecord(gateId))) {
    const dir = L(`stages/${stage}/${id}`);
    push({ family: pick('claude'), label: `subtract ${id}`, promptFile: 'subtract.md', effort: 'medium', values: { DIRECTION_ID: id, DIR: dir, GATE_FILE: L(`stages/gates/${gateId}.json`) }, mode: 'work', dir, out: join(dir, '.cli-subtract.md') });
  }
} else if (task === 'build') {
  const [stage, gateId] = [a1, a2];
  if (!['F1', 'F2'].includes(stage)) throw new Error('build is for F1 or F2. F3 uses port and polish.');
  name = `build-${stage}`;
  const from = fromFlag ?? PREV[stage];
  const g = grafts(gateId);
  kept(gateRecord(gateId)).forEach((id, i) => {
    const out = ensureDir(L(`stages/${stage}/${id}`));
    // F1 builders take turns across the families. F2 builders check their work in a browser, so
    // they default to Claude.
    const family = pick(stage === 'F1' ? nthFamily(i) : 'claude');
    writeJson(join(out, 'builder.json'), { stage, family });
    push({ family, label: `build ${id}`, promptFile: `build-${stage}.md`, values: { DIRECTION_ID: id, FAMILY: family, IN_DIR: L(`stages/${from}/${id}`), GATE_FILE: L(`stages/gates/${gateId}.json`), GRAFTS: JSON.stringify(g[id] ?? []), OUT_DIR: out }, mode: 'work', dir: out, out: join(out, '.cli-final.md') });
  });
} else if (task === 'variations') {
  // In-gate variations micro-round: turn unfulfilled [variations] marks in an open (or submitted)
  // gate into in-place switchable variation slots (default 3 new options + Original = 4 total).
  const [stage, gateId] = [a1, a2];
  if (!stage || !gateId) throw new Error('usage: jobs.mjs variations <stage> <gateId> [--only id,id] [--count 3] [--force]');
  const fbPath = L(`stages/gates/${gateId}.feedback.json`);
  if (!existsSync(fbPath)) throw new Error(`no feedback at ${relative(LAB, fbPath)}`);
  const fb = readJson(fbPath);
  const gatePath = L(`board/gates/${gateId}/gate.json`);
  const gate = existsSync(gatePath) ? readJson(gatePath) : null;
  const fulfilled = forceFlag ? new Set() : new Set(gate?.fulfilled_notes ?? []);
  const onlySet = only ? new Set(only.split(',').filter(Boolean)) : null;
  const count = Math.max(1, Number(countFlag) || 3);
  const notes = fb.notes ?? [];
  const pending = notes.filter((n) => n?.kind === 'variations' && !fulfilled.has(n.id) && n.about?.direction && (!onlySet || onlySet.has(n.about.direction)));
  if (!pending.length) throw new Error(`no unfulfilled [variations] marks in ${gateId}`);

  const dirOf = (id) => {
    const it = gate?.items?.find((x) => x.kind === 'direction' && x.id === id);
    if (it?.dir && existsSync(L(it.dir))) return L(it.dir);
    if (it?.prototype && existsSync(dirname(dirname(L(it.prototype))))) return dirname(dirname(L(it.prototype)));
    const src = it?.frames?.[0]?.src ?? it?.images?.[0]?.src;
    if (src && existsSync(dirname(dirname(L(src))))) return dirname(dirname(L(src)));
    return L(`stages/${stage}/${id}`);
  };

  name = `variations-${gateId}`;
  const byDir = new Map();
  for (const n of pending) {
    const id = n.about.direction;
    if (!byDir.has(id)) byDir.set(id, []);
    byDir.get(id).push(n);
  }
  const gateNote = notes.find((n) => n.id === 'gate')?.text?.trim() ?? '';
  for (const [id, reqs] of byDir) {
    const dir = dirOf(id);
    if (!existsSync(dir)) throw new Error(`direction folder not found for ${id}: ${relative(LAB, dir)}`);
    const mode = existsSync(join(dir, 'app/index.html')) ? 'states' : 'frames';
    const existingSlots = existsSync(join(dir, 'captures/slots.json')) ? readJson(join(dir, 'captures/slots.json')) : [];
    const contextNotes = notes
      .filter((n) => n.id !== 'gate' && n.about?.direction === id && !reqs.includes(n) && ((n.text ?? '').trim() || (n.kind && n.kind !== 'note')))
      .map((n) => ({ id: n.id, ...(n.number ? { number: n.number } : {}), ...(n.kind ? { kind: n.kind } : {}), text: (n.text ?? '').trim(), about: n.about ?? {}, ...(n.crop ? { crop: n.crop } : {}) }));
    const briefPath = L(`stages/gates/${gateId}.variation-brief.${id}.json`);
    writeJson(briefPath, {
      gate: gateId,
      stage,
      direction: id,
      count,
      mode,
      gate_note: gateNote,
      requests: reqs.map((n) => ({ id: n.id, ...(n.number ? { number: n.number } : {}), text: (n.text ?? '').trim(), about: n.about ?? {}, ...(n.crop ? { crop: n.crop } : {}) })),
      context_notes: contextNotes,
      existing_slots: existingSlots,
      active_variants: fb.variants?.[id] ?? {},
    });
    // Variation builders check their work with capture.mjs (and qa.json across all options), so they stay on Claude.
    push({
      family: 'claude',
      label: `variations ${id} (${reqs.length})`,
      promptFile: 'build-variations.md',
      effort: 'high',
      values: { STAGE: stage, GATE_ID: gateId, DIRECTION_ID: id, DIR: dir, BRIEF_FILE: briefPath, MODE: mode, COUNT: String(count) },
    });
  }
  // If the board wrote a variations request status file, move it to "building" so the UI updates via SSE.
  const varStatusPath = L(`stages/gates/${gateId}.variations.json`);
  if (existsSync(varStatusPath)) {
    const cur = readJson(varStatusPath);
    writeJson(varStatusPath, { ...cur, status: 'building', started_at: new Date().toISOString() });
  }
} else if (task === 'combine') {
  // The owner asked to combine kept prototypes. stages/gates/<gateId>.mixes.json, written by the
  // orchestrator from the owner's notes: [{ "id", "base", "thesis", "stance" }]. One builder per mix.
  const [fromStage, toStage, gateId] = [a1, a2, a3];
  name = `combine-${toStage}`;
  const mixes = readJson(L(`stages/gates/${gateId}.mixes.json`));
  const g = grafts(gateId);
  const bases = [...new Set(mixes.map((m) => m.base))];
  for (const mix of mixes) {
    const out = ensureDir(L(`stages/${toStage}/${mix.id}`));
    writeJson(join(out, 'builder.json'), { stage: toStage, family: 'claude', base: mix.base });
    push({ family: 'claude', label: `combine ${mix.id}`, promptFile: 'build-mix.md', effort: 'high', values: {
      MIX_ID: mix.id, BASE_ID: mix.base, BASE_DIR: L(`stages/${fromStage}/${mix.base}`),
      OTHER_DIRS: bases.filter((b) => b !== mix.base).map((b) => L(`stages/${fromStage}/${b}`)).join(','),
      THESIS: mix.thesis, STANCE: mix.stance ?? 'none', GRAFTS: JSON.stringify(g[mix.id] ?? g[mix.base] ?? []),
      GATE_FILE: L(`stages/gates/${gateId}.json`), OUT_DIR: out,
    } });
  }
} else if (task === 'walks') {
  const stage = a1;
  // The quick and standard tracks walk only the hero scenarios unless lab.json says otherwise.
  const dflt = TRACK.walks === 'hero' ? heroScenarios().map((s) => s.n) : 'all';
  const plan = CONFIG.stages?.F2?.walks ?? Object.fromEntries(Object.keys(CONFIG.viewports ?? { desktop: 1, phone: 1 }).map((vp) => [vp, dflt]));
  const viewports = viewportFlag ? viewportFlag.split(',') : Object.keys(plan);
  name = `walks-${stage}-${viewports.join('+')}`;
  const all = scenarios().map((s) => s.n);
  const heroes = new Set(heroScenarios().map((s) => s.n));
  // With no owner_scenarios every scenario counts as a hero, which would make the funnel a no-op;
  // there it keeps only the flagged scenarios and the audit sample.
  const funnelHeroes = (CONFIG.owner_scenarios ?? []).length ? heroes : new Set();
  const listFor = (vp) => {
    const want = scenarioFlag ?? plan[vp] ?? 'all';
    // "hero" (lab.json stages.F2.walks) means the owner's hero scenarios.
    if (want === 'hero') return [...heroes];
    return want === 'all' ? all : (Array.isArray(want) ? want : String(want).split(',').map(Number));
  };
  // Tier 1 funnel: with --funnel, or decisions on in gate mode, a prototype that has a
  // screen-gate.json walks its hero scenarios, every scenario the screen routed to fail or
  // uncertain_or_split, and a seeded audit sample of the passing rest.
  const funnel = forceFunnel || (DECISIONS.enabled && DECISIONS.mode === 'gate');
  const auditShare = Number(DECISIONS.thresholds?.audit_sample ?? 0.1);
  const FLAGGED = new Set(['fail', 'uncertain_or_split', 'uncertain', 'split']);
  // Reads the routing for scenario n at viewport vp. Accepts { scenarios|items|results: [...] }, a
  // bare array, or a { routing: { s01 | 1 | s01-desktop: "<routing>" } } map.
  const routingFor = (gate, n, vp) => {
    const nn = `s${String(n).padStart(2, '0')}`;
    const map = gate?.routing && !Array.isArray(gate.routing) && typeof gate.routing === 'object' ? gate.routing : null;
    if (map) return map[`${nn}-${vp}`] ?? map[nn] ?? map[String(n)] ?? null;
    const rows = Array.isArray(gate) ? gate : gate?.scenarios ?? gate?.items ?? gate?.results ?? [];
    const sameScenario = (r) => [r.scenario, r.n, r.id, r.scenario_id].some((v) => v != null && (Number(v) === n || String(v) === nn));
    const hits = rows.filter((r) => r && sameScenario(r) && (r.viewport == null || r.viewport === vp));
    const routes = hits.map((r) => r.routing ?? r.route ?? r.decision).filter(Boolean);
    return routes.find((r) => FLAGGED.has(r)) ?? routes[0] ?? null;
  };
  for (const id of prototypes(stage)) {
    const dir = L(`stages/${stage}/${id}`);
    // Tier 0: a prototype with objective problems (captures/qa.json) gets fixed before anyone walks it.
    const qaFile = join(dir, 'captures/qa.json');
    if (!forceFlag && existsSync(qaFile)) {
      let qa = [];
      try { qa = readJson(qaFile); } catch { qa = []; }
      if (Array.isArray(qa) && qa.length) {
        console.warn(`${id}: skipped, captures/qa.json lists ${qa.length} objective problem(s) (unlabeled or unreadable controls, overflow). Fix them and re-capture, or pass --force to walk it anyway.`);
        continue;
      }
    }
    const gateFile = join(dir, 'screen-gate.json');
    let gate = null;
    if (funnel && existsSync(gateFile)) {
      try { gate = readJson(gateFile); } catch (e) { console.warn(`${id}: screen-gate.json unreadable (${e.message}); walking every planned scenario.`); }
    }
    for (const vp of viewports) {
      let list = listFor(vp);
      if (gate) {
        const unscreened = list.filter((n) => !funnelHeroes.has(n) && routingFor(gate, n, vp) == null);
        const flagged = list.filter((n) => {
          if (funnelHeroes.has(n)) return true;
          const r = routingFor(gate, n, vp);
          return r == null || FLAGGED.has(r);
        });
        const passing = list.filter((n) => !flagged.includes(n));
        const audit = shuffle(passing, `${id}-${vp}-${stage}-audit`).slice(0, Math.ceil(passing.length * auditShare));
        const keepSet = new Set([...flagged, ...audit]);
        const picked = list.filter((n) => keepSet.has(n));
        const extra = unscreened.length ? `, ${unscreened.length} unscreened` : '';
        console.log(`${id} ${vp}: funnel walks ${picked.length} of ${list.length} scenario(s) (${flagged.length - unscreened.length} hero/fail/uncertain${extra}, ${audit.length} audit), skips ${list.length - picked.length}.`);
        list = picked;
      }
      for (const n of list) {
        const nn = String(n).padStart(2, '0');
        push({ family: 'claude', label: `walk ${id} s${nn} ${vp}`, promptFile: 'walker.md', effort: 'medium', values: { DIRECTION_ID: id, URL: fileUrl(dir), SCENARIO: n, VIEWPORT: vp, SESSION: `${id}-s${nn}-${vp}`, OUT_FILE: join(dir, `walks/s${nn}-${vp}.json`) } });
      }
    }
  }
} else if (task === 'handoff') {
  // The chosen prototype, written up for the team that builds it for real.
  const id = a1;
  if (!id || !fromFlag) throw new Error('usage: jobs.mjs handoff <id> --from <stage>');
  name = `handoff-${id}`;
  const outFile = join(ensureDir(L('stages/handoff')), `${id}-handoff.md`);
  push({ family: 'claude', label: `handoff ${id}`, promptFile: 'handoff.md', effort: 'high', values: { DIRECTION_ID: id, IN_DIR: L(`stages/${fromFlag}/${id}`), OUT_FILE: outFile } });
} else if (task === 'taste-check' || task === 'taste-fix') {
  // Taste check: before a gate, one agent per direction holds the build to the owner's own words and
  // judgements (taste.md, taste/exemplars.json, brief/decisions.md) and lists every place it goes
  // against them. taste-fix then fixes only those places. Judges never see either: this is the
  // builders' side of the loop, so the owner doesn't have to catch the same thing twice.
  const stage = a1;
  name = `${task}-${stage}`;
  const ids = readdirSync(L(`stages/${stage}`)).filter((d) => existsSync(L(`stages/${stage}/${d}/meta.json`)) && (!only || only.split(',').includes(d)));
  ids.forEach((id, i) => {
    const dir = L(`stages/${stage}/${id}`);
    if (task === 'taste-check') {
      const out = join(dir, 'taste-check.json');
      // Reading captures needs no browser, so the check can run on any family.
      push({ family: pick(nthFamily(i)), label: `taste-check ${id}`, promptFile: 'taste-check.md', effort: 'high', values: { STAGE: stage, DIRECTION_ID: id, DIR: dir, OUT_FILE: out }, dir, out, images: keyImages(dir) });
    } else {
      const check = join(dir, 'taste-check.json');
      if (!existsSync(check) || !(readJson(check).violations ?? []).length) return;
      // Fixers re-capture their work in a browser, so they stay on Claude.
      push({ family: 'claude', label: `taste-fix ${id}`, promptFile: 'taste-fix.md', effort: 'high', values: { STAGE: stage, DIRECTION_ID: id, DIR: dir, CHECK_FILE: check } });
    }
  });
} else if (task === 'interrogate') {
  const stage = a1;
  name = `interrogate-${stage}`;
  prototypes(stage).forEach((id, i) => {
    const dir = L(`stages/${stage}/${id}`);
    ensureDir(join(dir, 'interrogate'));
    push({ family: 'claude', label: `interrogate ${id}`, promptFile: 'interrogate.md', effort: 'high', values: { DIRECTION_ID: id, URL: fileUrl(dir), SESSION: `${id}-interrogate`, OUT_FILE: join(dir, 'interrogate/browser.json') } });
    // The second, independent attempt reads the source, on a family other than Claude when one is
    // on (they take turns across prototypes), else on a second Claude agent.
    const out = join(dir, 'interrogate/static.json');
    push({ family: pick(nthOther(i)), label: `interrogate-static ${id}`, promptFile: 'interrogate-static.md', effort: 'high', values: { DIRECTION_ID: id, DIR: dir, OUT_FILE: out }, dir, out, images: keyImages(dir) });
  });
} else if (task === 'reproduce') {
  const stage = a1;
  name = `reproduce-${stage}`;
  for (const id of prototypes(stage)) {
    const dir = L(`stages/${stage}/${id}`);
    push({ family: 'claude', label: `reproduce ${id}`, promptFile: 'reproduce.md', effort: 'medium', values: { DIRECTION_ID: id, DIR: dir, URL: fileUrl(dir), SESSION: `${id}-reproduce`, OUT_FILE: join(dir, 'interrogate/merged.json') } });
  }
} else if (task === 'fix-defects') {
  // The owner reviews inside these prototypes at the next gate, so the defects that would break
  // their review are fixed first (D18). Reads each prototype's reproduced findings.
  const stage = a1;
  name = `fix-defects-${stage}`;
  const sev = severitiesFlag ?? 'high,med';
  for (const id of prototypes(stage)) {
    const dir = L(`stages/${stage}/${id}`);
    if (!existsSync(join(dir, 'interrogate/merged.json'))) { console.warn(`${id}: no interrogate/merged.json, skipped (run reproduce first)`); continue; }
    push({ family: 'claude', label: `fix-defects ${id}`, promptFile: 'fix-defects.md', effort: 'high', values: { DIRECTION_ID: id, DIR: dir, FINDINGS: join(dir, 'interrogate/merged.json'), SEVERITIES: sev }, mode: 'work', dir, out: join(dir, '.cli-final.md') });
  }
} else if (task === 'graft') {
  const [stage, gateId] = [a1, a2];
  name = `graft-${stage}`;
  const g = gateRecord(gateId);
  const from = fromFlag ?? PREV[stage];
  const dropped = g.scrapped.map((d) => L(`stages/${from}/${d.id}`)).join(',');
  kept(g).forEach((id, i) => {
    const dir = L(`stages/${stage}/${id}`);
    const out = join(dir, 'graft-critique.md');
    push({ family: pick(nthOther(i)), label: `graft ${id}`, promptFile: 'graft-critique.md', values: { DIRECTION_ID: id, DIR: dir, DROPPED: dropped || 'none', OUT_FILE: out }, dir, out, images: keyImages(dir) });
  });
} else if (task === 'matrix') {
  // Every flow in the brief, the prototype that does it best, and the owner's and the council's take.
  const [stage, councilArg] = [a1, a2];
  name = `matrix-${stage}`;
  const out = L(`stages/${stage}/flow-matrix`);
  push({ family: pick('claude'), label: `flow matrix ${stage}`, promptFile: 'flow-matrix.md', effort: 'high', values: { STAGE_DIR: L(`stages/${stage}`), COUNCIL_DIR: resolve(councilArg), OUT_BASE: out }, mode: 'work', dir: L(`stages/${stage}`), out: L(`stages/${stage}/.cli-matrix.md`) });
} else if (task === 'best-of') {
  const [stage, councilArg] = [a1, a2];
  if (!baseFlag) throw new Error('--base <prototype id> is required');
  name = `best-of-${stage}`;
  const out = ensureDir(L(`stages/best-of/best-of-${stage}`));
  const sources = prototypes(stage).map((id) => L(`stages/${stage}/${id}`));
  push({ family: 'claude', label: `best-of ${stage}`, promptFile: 'build-best-of.md', effort: 'high', values: { BASE_DIR: L(`stages/${stage}/${baseFlag}`), SOURCE_DIRS: sources.join(','), MATRIX: L(`stages/${stage}/flow-matrix.json`), CHAIR: join(resolve(councilArg), 'chair.md'), OUT_DIR: out } });
} else if (task === 'port') {
  const id = a1;
  if (!fromFlag) throw new Error('--from <stage> is required (the stage holding the chosen prototype)');
  name = `port-${id}`;
  const out = ensureDir(L(`stages/F3/${id}/r0`));
  push({ family: 'claude', label: `port ${id}`, promptFile: 'build-F3.md', effort: 'high', values: { DIRECTION_ID: id, IN_DIR: L(`stages/${fromFlag}/${id}`), DS_DIR: L('stages/F3/ds'), ROUND_ID: `${id}-r0`, OUT_DIR: out } });
} else if (task === 'polish') {
  // D31: one level of feedback per round (lab.json stages.F3.polish_levels), cycling.
  const levels = CONFIG.stages?.F3?.polish_levels ?? ['layout and hierarchy (level 4)', 'interaction and states (level 5)', 'wording (level 6)', 'visual surface (level 7)'];
  const levelFor = (k) => levels[(k - 1) % levels.length];
  const id = a1;
  const n = Number(roundFlag);
  if (!n || !councilFlag) throw new Error('--round N (1 or more) and --council <dir of the last round> are required');
  name = `polish-${id}-r${n}`;
  const out = ensureDir(L(`stages/F3/${id}/r${n}`));
  push({ family: pick('claude'), label: `polish ${id} r${n}`, promptFile: 'polish-F3.md', effort: 'high', values: { DIRECTION_ID: id, IN_DIR: L(`stages/F3/${id}/r${n - 1}`), COUNCIL_DIR: resolve(councilFlag), DS_DIR: L('stages/F3/ds'), ROUND_ID: `${id}-r${n}`, LEVEL: levelFor(n), OUT_DIR: out }, mode: 'work', dir: out, out: join(out, '.cli-final.md') });
} else {
  console.error('usage: see the header of tools/jobs.mjs');
  process.exit(2);
}

const files = [];
for (let i = 0; i < claude.length; i += 10) {
  const tasks = claude.slice(i, i + 10);
  const f = join(RUNS, `${name}.claude-${i / 10 + 1}.json`);
  // `count` lets the workflow refuse a run whose task list was cut short on the way in.
  writeJson(f, { lab: LAB, run: `${name} ${i / 10 + 1}`, count: tasks.length, agent_prefix: AGENT_PREFIX, tasks });
  files.push(f);
}
if (cli.length) writeJson(join(RUNS, `${name}.families.json`), cli);
const perFamily = Object.entries(cli.reduce((m, j) => ({ ...m, [j.family]: (m[j.family] ?? 0) + 1 }), {})).map(([f, n]) => `${n} ${f}`);
console.log(`${name}: ${claude.length} Claude task(s) in ${files.length} run file(s)${cli.length ? `, ${perFamily.join(', ')} job(s)` : ''}.`);
if (cli.length) console.log(`  1. Bash, in the background:  node tools/family-batch.mjs stages/runs/${basename(name)}.families.json`);
for (const [i, f] of files.entries()) console.log(`  ${cli.length ? i + 2 : i + 1}. Workflow  scriptPath=${LAB}/workflows/claude-batch.js  args=<the JSON in ${relative(LAB, f)}>`);
