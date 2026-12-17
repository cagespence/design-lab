// Check that the lab is set up, show how far the loop has got, and name the next step.
//
//   node tools/check.mjs [--json]
//
// The orchestrator runs this at the start of every session and after every step. Problems in the
// setup print first; the loop shouldn't start until they're fixed.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTERS, CONFIG, DECISIONS, FAMILIES, LAB, OTHER_FAMILIES, REFS, SAMPLE_DATA, TRACK, TRACK_NAME, TRACKS, activeLenses, heroScenarios, playwright, readJson, scenarios } from './lib.mjs';

const asJson = process.argv.includes('--json');
const L = (p) => join(LAB, p);
const has = (p) => existsSync(L(p));
const read = (p) => (has(p) ? readFileSync(L(p), 'utf8') : '');
const dirs = (p) => (has(p) ? readdirSync(L(p)).filter((d) => statSync(L(`${p}/${d}`)).isDirectory()) : []);
const images = (p) => (has(p) ? readdirSync(L(p)).filter((f) => /\.(png|webp|jpe?g)$/i.test(f)).length : 0);
const todo = (text) => (text.match(/\bTODO\b/g) ?? []).length;

// ---- Setup ----
const setup = [];
const need = (ok, what, fix) => setup.push({ ok: !!ok, what, fix });
const warn = (ok, what, fix) => setup.push({ ok: !!ok, what, fix, warning: true });

need(Number(process.versions.node.split('.')[0]) >= 20, `Node 20 or later (found ${process.versions.node})`, 'Install a newer Node.js.');
need(has('lab.json'), 'lab.json exists', 'Run the design-lab:new skill, or copy lab.json from the engine template.');
need(CONFIG.name && !/TODO/.test(CONFIG.name), 'lab.json names the lab', 'Set "name" in lab.json.');
need(CONFIG.subject && !/TODO/.test(CONFIG.subject), 'lab.json says what the lab designs ("subject")', 'Set "subject" in lab.json.');
warn(CONFIG.generic_baseline && !/TODO/.test(CONFIG.generic_baseline), 'lab.json names the generic baseline to beat', 'Set "generic_baseline" in lab.json.');
need(Object.keys(CONFIG.viewports ?? {}).length || !CONFIG.viewports, 'lab.json has at least one viewport', 'Add "viewports" to lab.json.');
warn(has('brief/frame.md') && todo(read('brief/frame.md')) === 0, 'brief/frame.md frames the problem (no TODO left)', 'Write the frame with the design-lab:new skill: problem, people and jobs, goals, non-goals, constraints, assumptions.');
warn(!CONFIG.track || TRACKS[CONFIG.track], `lab.json "track" is full, standard or quick (found ${CONFIG.track ?? 'none: full'})`, 'Set "track" in lab.json.');
const heroes = heroScenarios();
warn(!(CONFIG.owner_scenarios ?? []).length || heroes.length === CONFIG.owner_scenarios.length, 'lab.json "owner_scenarios" name scenarios that exist', 'Use scenario numbers from brief/people-and-scenarios.md.');
need(todo(read('brief/spec.md')) === 0 && read('brief/spec.md').length > 400, 'brief/spec.md is written (no TODO left)', 'Finish brief/spec.md.');
need(todo(read('brief/people-and-scenarios.md')) === 0, 'brief/people-and-scenarios.md is written (no TODO left)', 'Finish brief/people-and-scenarios.md.');
const sc = scenarios();
need(sc.length >= 3, `at least 3 scenarios parse from the table (found ${sc.length})`, 'Use the table | # | Person | Entry | Goal | Success | with numbered rows.');
need(has('lenses.json') && (readJson(L('lenses.json')).lenses ?? []).length >= 4, 'lenses.json has F0 lenses', 'Copy lenses.json from the engine library and adapt it.');
const areas = has('references/areas.json') ? readJson(L('references/areas.json')).areas ?? [] : [];
need(areas.length && !areas.some((a) => /TODO/.test(a.id + a.question)), `references/areas.json lists scout areas (found ${areas.length})`, 'Write 4 to 8 areas in references/areas.json.');
need(existsSync(SAMPLE_DATA), 'data/sample-data.json exists', 'Generate it with prompts/make-sample-data.md.');
const seatFiles = has('seats') ? readdirSync(L('seats')).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => f.replace('.md', '')) : [];
need(seatFiles.length >= 3, `seats/ has judge seats (found ${seatFiles.length})`, 'Copy seats from the engine library and write the persona seats.');
for (const [stage, list] of Object.entries(CONFIG.councils ?? {})) {
  const missing = list.filter((s) => !seatFiles.includes(s));
  need(!missing.length, `${stage} council seats exist`, `Missing seats/${missing.join('.md, seats/')}.md`);
}
const stale = has('rubrics/stages.json') && ['lab.json', 'rubrics/base.json', 'calibration/seat-families.json'].some((p) => has(p) && statSync(L(p)).mtimeMs > statSync(L('rubrics/stages.json')).mtimeMs);
need(has('rubrics/stages.json') && !stale, 'rubrics/stages.json is built and current', 'Run: node tools/rubrics.mjs');
need(has('tools/guard.mjs') && has('.claude/settings.json') && /guard\.mjs/.test(readFileSync(L('.claude/settings.json'), 'utf8')), 'The isolation guard is installed (.claude/settings.json)', 'Run the plugin\'s `engine/bin/lab.mjs upgrade <lab>`; it adds tools/guard.mjs and the hook.');
warn(CONFIG.guard?.enabled !== false, 'The isolation guard is on (lab.json "guard.enabled")', 'It is off, so lab agents can read and write outside the lab. Turn it back on after the step that needed it.');
let pw = null;
try { pw = playwright(); } catch { /* reported below */ }
need(!!pw, 'Playwright can be loaded', 'Run `npm install` in the lab, then `npx playwright install chromium`.');
if (pw) {
  // Headless runs can use either the full Chromium or its headless shell of the same build.
  let exe = '';
  try { exe = pw.chromium.executablePath(); } catch { /* reported below */ }
  const m = exe.match(/^(.*)[\\/]chromium-(\d+)[\\/]/);
  const shell = m && existsSync(`${m[1]}/chromium_headless_shell-${m[2]}`);
  need(!!exe && (existsSync(exe) || !!shell), 'Chromium for this Playwright is installed', 'Run `npx playwright install chromium` in the lab.');
}
for (const name of OTHER_FAMILIES) {
  const fam = FAMILIES[name];
  if (fam.guard_hook) need(has(fam.guard_hook), `${name}'s guard hook is installed (${fam.guard_hook})`, `${fam.command}'s own sandbox doesn't keep its file tools inside the lab. Run the plugin's \`engine/bin/lab.mjs upgrade <lab>\` to add it.`);
  if (fam.model_prefix) warn(String(fam.model ?? '').startsWith(fam.model_prefix), `${name} runs a ${fam.model_prefix}… model (${fam.model ?? 'the CLI default'})`, `${fam.command} also serves other families' models, so "${name}" could quietly run one of them and break the own-family measure. Set lab.json families.${name}.model to a ${fam.model_prefix}… model.`);
  const custom = !ADAPTERS[name];
  if (custom && !(fam.command && Array.isArray(fam.judge) && Array.isArray(fam.work))) {
    need(false, `lab.json families.${name} defines its command-line tool`, `"${name}" has no built-in adapter. Give it "command", "judge" and "work" (see tools/lib.mjs), or turn it off.`);
    continue;
  }
  let found = false;
  try { execFileSync(fam.command, fam.version ?? ['--version'], { stdio: 'ignore', timeout: 15_000 }); found = true; } catch { /* reported below */ }
  need(found, `the ${fam.command} CLI is on PATH (the ${name} family is on in lab.json)`, `Install and sign in to ${fam.command}, or set "families": { "${name}": false }. Then run: node tools/families.mjs test ${name}`);
}
warn(OTHER_FAMILIES.length > 0, `a second model family is on (on: ${Object.keys(FAMILIES).join(', ')})`, 'With Claude alone, councils can\'t measure own-family preference. Turn on codex, gemini or another CLI in lab.json "families" if you have one.');
if ((CONFIG.references?.source ?? 'web') === 'mobbin') warn(CONFIG.references?.collection_id, 'a Mobbin collection id is set', 'Create a collection with the Mobbin create_collection tool and save its id in lab.json references.collection_id.');
if (CONFIG.decisions?.enabled) {
  const mode = DECISIONS.mode ?? 'shadow';
  const validMode = ['shadow', 'gate'].includes(mode);
  const statusDoc = has('stages/decisions/status.json') ? (() => { try { return readJson(L('stages/decisions/status.json')); } catch { return null; } })() : null;
  const checked = Boolean((statusDoc?.available_providers ?? []).length || process.env.JEV_TOKEN || process.env.TYPESAFE_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  warn(validMode && checked, `decisions enabled (mode: ${mode}, providers: ${DECISIONS.providers ?? 'auto'})`, validMode ? 'Run `node tools/decide.mjs status` to verify provider credentials (env or Keychain).' : 'Set lab.json decisions.mode to "shadow" or "gate" (start in "shadow" until calibrated).');
}

// ---- Progress ----
const lenses = activeLenses();
const gate = (id) => (has(`stages/gates/${id}.json`) ? readJson(L(`stages/gates/${id}.json`)) : null);
const keptIds = (g) => (g ? [...g.kept, ...g.nudged].map((d) => d.id) : []);
const councilDone = (stage) => has(`stages/${stage}/council/chair.json`) || has(`stages/${stage}/council/chair.md`);
const built = (stage, ids, file) => ids.length > 0 && ids.every((id) => has(`stages/${stage}/${id}/${file}`));
const captured = (stage, ids) => ids.length > 0 && ids.every((id) => has(`stages/${stage}/${id}/captures/manifest.json`));
const g1 = gate('gate-1'), g2 = gate('gate-2'), g3 = gate('gate-3');
const f1 = keptIds(g1), f2 = TRACK.f1 ? keptIds(g2) : keptIds(g1);
// A taste check is done when it ran for every direction and anything it found was fixed.
const tasteDone = (stage, ids) => ids.length > 0 && ids.every((id) => {
  if (!has(`stages/${stage}/${id}/taste-check.json`)) return false;
  return !(readJson(L(`stages/${stage}/${id}/taste-check.json`)).violations ?? []).length || has(`stages/${stage}/${id}/taste-fixed.md`);
});
const f3dirs = dirs('stages/F3').filter((d) => !['ds', 'rivals', 'final'].includes(d));

const steps = [
  { id: 'scout', section: '2', done: areas.length > 0 && areas.every((a) => images(`references/${a.id}`) >= 6 && has(`references/${a.id}/INDEX.md`)), next: 'node tools/jobs.mjs scout' },
  { id: 'calibration pairs', section: '3', done: has('calibration/pairs.json'), next: has('taste/library/picks.json') ? 'node tools/taste.mjs calibration (reuses the owner\'s picks from the taste library), or node tools/calibration.mjs pairs ' + (TRACK.calibration === 'short' ? 1 : 2) : `node tools/calibration.mjs pairs ${TRACK.calibration === 'short' ? 1 : 2}` },
  { id: 'calibration gate', section: '3', done: !!gate('calibration'), next: 'node tools/gate.mjs pairs calibration calibration/pairs.json, open the board, ping, wait' },
  { id: 'calibration judges', section: '3', done: has('calibration/seat-families.json'), next: 'node tools/jobs.mjs calibrate, then node tools/calibration.mjs score and node tools/rubrics.mjs' },
  { id: 'F0 theses', section: '4', done: lenses.length > 0 && lenses.every((l) => has(`stages/F0/${l.id}/thesis.md`) && has(`stages/F0/${l.id}/meta.json`)), next: 'node tools/jobs.mjs generate-F0' },
  { id: 'F0 captures', section: '4', done: lenses.length > 0 && lenses.every((l) => has(`stages/F0/${l.id}/captures/manifest.json`)), next: 'for d in stages/F0/*/; do node tools/capture.mjs frames "$d"; done' },
  { id: 'F0 council', section: '4', done: councilDone('F0'), next: TRACK.deliberate_F0 ? 'pack, judge, score, deliberate, score, chair (RUNBOOK "Council steps")' : 'pack, judge, score --round round1, chair (single-round F0 on this track; RUNBOOK section 4)' },
  { id: 'noise floor', section: '4', skip: !TRACK.noise, done: has('stages/noise.json'), next: 'pack stages/F0/council-noise, judge round 1, score --compare' },
  { id: 'gate 1', section: '4', done: !!g1, next: 'node tools/gate.mjs build gate-1 stages/F0/council --keep N, open the board, ping, wait, record' },
  { id: 'F1 subtract', section: '5', skip: !TRACK.f1, done: built('F0', f1, 'cuts.md'), next: 'node tools/jobs.mjs subtract F0 gate-1' },
  { id: 'F1 storyboards', section: '5', skip: !TRACK.f1, done: captured('F1', f1), next: 'node tools/jobs.mjs build F1 gate-1, then capture frames' },
  { id: 'F1 taste check', section: '5', skip: !TRACK.f1, done: tasteDone('F1', f1), next: 'node tools/jobs.mjs taste-check F1, then taste-fix F1 and re-capture' },
  { id: 'F1 council', section: '5', skip: !TRACK.f1, done: councilDone('F1'), next: 'council steps on stages/F1/council' },
  { id: 'gate 2', section: '5', skip: !TRACK.f1, done: !!g2, next: 'node tools/gate.mjs build gate-2 stages/F1/council --keep N' },
  { id: 'F2 subtract', section: '6', done: built(TRACK.f1 ? 'F1' : 'F0', f2, 'cuts.md'), next: TRACK.f1 ? 'node tools/jobs.mjs subtract F1 gate-2' : 'node tools/jobs.mjs subtract F0 gate-1' },
  { id: 'F2 prototypes', section: '6', done: captured('F2', f2), next: `node tools/jobs.mjs build F2 ${TRACK.f1 ? 'gate-2' : 'gate-1'}, then capture states` },
  { id: 'F2 walks', section: '6', done: built('F2', f2, 'walks/summary.json'), next: 'node tools/jobs.mjs walks F2, then walks-summary per prototype' },
  { id: 'F2 interrogate', section: '6', done: built('F2', f2, 'interrogate/merged.json'), next: 'node tools/jobs.mjs interrogate F2, then reproduce F2' },
  { id: 'F2 taste check', section: '6', done: tasteDone('F2', f2), next: 'node tools/jobs.mjs taste-check F2, then taste-fix F2 and re-capture' },
  { id: 'F2 council', section: '6', done: councilDone('F2'), next: 'council steps on stages/F2/council (packs include walks.md)' },
  { id: 'gate 3', section: '6', done: !!g3, next: 'node tools/gate.mjs build gate-3 stages/F2/council --keep 1' },
  { id: 'F3 design system', section: '8', done: has('stages/F3/ds/README.md'), next: 'copy lab.json design_system.source into stages/F3/ds/, or let the port build one' },
  { id: 'F3 port', section: '8', done: f3dirs.some((d) => has(`stages/F3/${d}/r0/captures/manifest.json`)), next: 'node tools/jobs.mjs port <id> --from F2' },
  { id: 'F3 rivals', section: '8', done: dirs('stages/F3/rivals').length > 0, next: 'node tools/rivals.mjs' },
  { id: 'gate 4', section: '8', done: !!gate('gate-4'), next: 'polish rounds (one per polish_levels entry), then pack stages/F3/final and gate-4' },
];
const live = steps.filter((s) => !s.skip);
const firstOpen = live.find((s) => !s.done);
const optional = [
  dirs('stages').some((d) => /mix/.test(d)) ? 'combine round present' : null,
  has('stages/F2/flow-matrix.md') || dirs('stages').some((d) => has(`stages/${d}/flow-matrix.md`)) ? 'flow matrix present' : null,
  has('stages/best-of') ? 'best-of prototype present' : null,
].filter(Boolean);

const blocking = setup.filter((s) => !s.ok && !s.warning);
const result = {
  lab: CONFIG.name ?? null,
  setup_ok: blocking.length === 0,
  setup,
  track: TRACK_NAME,
  progress: live.map(({ id, section, done }) => ({ id, section, done })),
  skipped: steps.filter((s) => s.skip).map((s) => s.id),
  optional,
  next: blocking.length ? { step: 'fix setup', detail: blocking.map((b) => b.fix) } : firstOpen ? { step: firstOpen.id, runbook_section: firstOpen.section, detail: firstOpen.next } : { step: 'done', detail: 'Every stage is recorded. Run the flow matrix or a best-of build if the owner wants one.' },
};

if (asJson) { console.log(JSON.stringify(result, null, 2)); process.exit(0); }
console.log(`Lab: ${result.lab ?? '(unnamed)'}\n\nSetup`);
for (const s of setup) console.log(`  ${s.ok ? 'ok  ' : s.warning ? 'warn' : 'FIX '} ${s.what}${s.ok ? '' : `\n        → ${s.fix}`}`);
console.log('\nProgress');
console.log(`  track: ${TRACK_NAME}${result.skipped.length ? ` (skips ${result.skipped.join(', ')})` : ''}`);
for (const s of live) console.log(`  ${s.done ? '[x]' : '[ ]'} ${s.id}`);
if (optional.length) console.log(`  also: ${optional.join(', ')}`);
console.log(`\nNext: ${result.next.step}${result.next.runbook_section ? ` (RUNBOOK section ${result.next.runbook_section})` : ''}`);
for (const d of [].concat(result.next.detail)) console.log(`  ${d}`);
process.exitCode = blocking.length ? 1 : 0;
