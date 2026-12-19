#!/usr/bin/env node
// Check setup, show how far the v2 loop has got, and name the next step and runbook file.
//
//   node tools/check.mjs [--json]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { ADAPTERS, CONFIG, DECISIONS, FAMILIES, LAB, OTHER_FAMILIES, REFS, SAMPLE_DATA, TRACK, TRACK_NAME, TRACKS, activeCritics, activeLenses, heroScenarios, playwright, readJson, scenarios } from './lib.mjs';

const asJson = process.argv.includes('--json');
const L = (p) => join(LAB, p);
const has = (p) => existsSync(L(p));
const read = (p) => (has(p) ? readFileSync(L(p), 'utf8') : '');
const dirs = (p) => (has(p) ? readdirSync(L(p)).filter((d) => statSync(L(`${p}/${d}`)).isDirectory()) : []);
const images = (p) => (has(p) ? readdirSync(L(p)).filter((f) => /\.(png|webp|jpe?g)$/i.test(f)).length : 0);
const todo = (text) => (text.match(/\bTODO\b/g) ?? []).length;

const RUNBOOK_FILES = {
  0: 'runbook/0-probes.md',
  1: 'runbook/1-F0.md',
  2: 'runbook/2-sculpt.md',
  3: 'runbook/3-harden.md',
  4: 'runbook/4-finish.md',
};

// ---- Setup ----
const setup = [];
const need = (ok, what, fix) => setup.push({ ok: !!ok, what, fix });
const warn = (ok, what, fix) => setup.push({ ok: !!ok, what, fix, warning: true });

need(Number(process.versions.node.split('.')[0]) >= 20, `Node 20 or later (found ${process.versions.node})`, 'Install a newer Node.js.');
need(has('lab.json'), 'lab.json exists', 'Run the design-lab-v2:new skill, or copy lab.json from the engine template.');
need(CONFIG.name && !/TODO/.test(CONFIG.name), 'lab.json names the lab', 'Set "name" in lab.json.');
need(CONFIG.subject && !/TODO/.test(CONFIG.subject), 'lab.json says what the lab designs ("subject")', 'Set "subject" in lab.json.');
warn(CONFIG.generic_baseline && !/TODO/.test(CONFIG.generic_baseline), 'lab.json names the generic baseline to beat', 'Set "generic_baseline" in lab.json.');
need(Object.keys(CONFIG.viewports ?? {}).length || !CONFIG.viewports, 'lab.json has at least one viewport', 'Add "viewports" to lab.json.');
warn(has('brief/frame.md') && todo(read('brief/frame.md')) === 0, 'brief/frame.md frames the problem (no TODO left)', 'Write the frame with /design-lab-v2:new.');
warn(!CONFIG.track || TRACKS[CONFIG.track], `lab.json "track" is full, standard or quick (found ${CONFIG.track ?? 'none: full'})`, 'Set "track" in lab.json.');
const heroes = heroScenarios();
warn(!(CONFIG.owner_scenarios ?? []).length || heroes.length === CONFIG.owner_scenarios.length, 'lab.json "owner_scenarios" name scenarios that exist', 'Use scenario numbers from brief/people-and-scenarios.md.');
need(todo(read('brief/spec.md')) === 0 && read('brief/spec.md').length > 400, 'brief/spec.md is written (no TODO left)', 'Finish brief/spec.md.');
need(todo(read('brief/people-and-scenarios.md')) === 0, 'brief/people-and-scenarios.md is written (no TODO left)', 'Finish brief/people-and-scenarios.md.');
const sc = scenarios();
need(sc.length >= 3, `at least 3 scenarios parse from the table (found ${sc.length})`, 'Use the table | # | Person | Entry | Goal | Success | with numbered rows.');
need(has('lenses.json') && (readJson(L('lenses.json')).lenses ?? []).length >= 4, 'lenses.json has F0 lenses', 'Copy lenses.json from the engine library and adapt it.');
const criticFiles = activeCritics();
need(criticFiles.length >= 1, `critics/ has active critic lenses (found ${criticFiles.length})`, 'Copy critics/ from the engine library.');
const areas = has('references/areas.json') ? readJson(L('references/areas.json')).areas ?? [] : [];
need(areas.length && !areas.some((a) => /TODO/.test(a.id + a.question)), `references/areas.json lists scout areas (found ${areas.length})`, 'Write 3 to 6 areas in references/areas.json.');
need(existsSync(SAMPLE_DATA), 'data/sample-data.json exists', 'Generate it with prompts/make-sample-data.md (including typical, empty, stress profiles).');
if (CONFIG.design_system?.source) {
  const dsSrc = resolve(LAB, String(CONFIG.design_system.source).replace(/^~(?=$|\/)/, homedir()));
  need(existsSync(dsSrc), `lab.json design_system.source exists (${CONFIG.design_system.source})`, 'Fix "design_system.source" in lab.json or set it to null.');
}
need(has('tools/guard.mjs') && has('.claude/settings.json') && /guard\.mjs/.test(readFileSync(L('.claude/settings.json'), 'utf8')), 'The isolation guard is installed (.claude/settings.json)', 'Run `lab.mjs upgrade <lab>`.');

const SESSION = process.env.CLAUDE_CODE_SESSION_ID;
if (SESSION && process.env.DESIGN_LAB_SKIP_SESSION_CHECK !== '1') {
  let seen = {}; try { seen = readJson(L('stages/tmp/guard-session.json')); } catch { /* hook didn't run */ }
  need(seen.session_id === SESSION, 'This Claude Code session was started in the lab folder, so the isolation guard is loaded', `Quit, then start Claude Code in the lab folder (cd "${LAB}" && claude) and run /design-lab-v2:run again.`);
}
warn(CONFIG.guard?.enabled !== false, 'The isolation guard is on (lab.json "guard.enabled")', 'Turn it back on after the step that needed it.');

let pw = null;
try { pw = playwright(); } catch { /* reported below */ }
need(!!pw, 'Playwright can be loaded', 'Run `npm install` in the lab, or set PLAYWRIGHT_FROM.');
if (pw) {
  let exe = '';
  try { exe = pw.chromium.executablePath(); } catch { /* ignore */ }
  const m = exe.match(/^(.*)[\\/]chromium-(\d+)[\\/]/);
  const shell = m && existsSync(`${m[1]}/chromium_headless_shell-${m[2]}`);
  need(!!exe && (existsSync(exe) || !!shell), 'Chromium for this Playwright is installed', 'Run `npx playwright install chromium` in the lab.');
}

for (const name of OTHER_FAMILIES) {
  const fam = FAMILIES[name];
  if (fam.guard_hook) need(has(fam.guard_hook), `${name}'s guard hook is installed (${fam.guard_hook})`, 'Run `lab.mjs upgrade <lab>`.');
  if (fam.model_prefix) warn(String(fam.model ?? '').startsWith(fam.model_prefix), `${name} runs a ${fam.model_prefix}… model (${fam.model ?? 'default'})`, `Set lab.json families.${name}.model to a ${fam.model_prefix}… model.`);
  const custom = !ADAPTERS[name];
  if (custom && !(fam.command && Array.isArray(fam.judge) && Array.isArray(fam.work))) {
    need(false, `lab.json families.${name} defines its command-line tool`, 'Add "command", "judge" and "work" in lab.json.');
    continue;
  }
  let found = false;
  try { execFileSync(fam.command, fam.version ?? ['--version'], { stdio: 'ignore', timeout: 15_000 }); found = true; } catch { /* ignore */ }
  need(found, `the ${fam.command} CLI is on PATH (the ${name} family is on in lab.json)`, `Install ${fam.command}, or set "families": { "${name}": false }.`);
}
warn(OTHER_FAMILIES.length > 0, `a second model family is on (on: ${Object.keys(FAMILIES).join(', ')})`, 'Turn on codex or gemini in lab.json "families" for multi-family diversity.');
if (CONFIG.decisions?.enabled) {
  const mode = DECISIONS.mode ?? 'shadow';
  const validMode = ['shadow', 'gate'].includes(mode);
  const statusDoc = has('stages/decisions/status.json') ? (() => { try { return readJson(L('stages/decisions/status.json')); } catch { return null; } })() : null;
  const checked = Boolean((statusDoc?.available_providers ?? []).length || process.env.JEV_TOKEN || process.env.TYPESAFE_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  warn(validMode && checked, `decisions enabled (mode: ${mode}, providers: ${DECISIONS.providers ?? 'auto'})`, 'Run `node tools/decide.mjs status` to verify provider credentials.');
}

// ---- Progress ----
const lenses = activeLenses();
const gate = (id) => (has(`stages/gates/${id}.json`) ? readJson(L(`stages/gates/${id}.json`)) : null);
const keptIds = (g) => (g ? [...(g.kept ?? []), ...(g.nudged ?? [])].map((d) => d.id) : []);
const captured = (stage, ids) => ids.length > 0 && ids.every((id) => has(`stages/${stage}/${id}/captures/manifest.json`));
const craftDone = (stage, ids) => ids.length > 0 && ids.every((id) => {
  if (!has(`stages/${stage}/${id}/craft-check.json`)) return false;
  return !(readJson(L(`stages/${stage}/${id}/craft-check.json`)).to_fix ?? []).length;
});
const built = (stage, ids, file) => ids.length > 0 && ids.every((id) => has(`stages/${stage}/${id}/${file}`));

const g0 = gate('gate-0-probes');
const g1 = gate('gate-1');
const g2 = gate('gate-2');
const g3a = gate('gate-3a-visual');
const g3 = gate('gate-3');

const probeIds = dirs('stages/probes').filter((d) => d.startsWith('probe-'));
const sculptIds = keptIds(g1);
const winnerIds = keptIds(g2);
const needVisualGate = TRACK.visual_gate && !CONFIG.design_system?.source;
const f3dirs = dirs('stages/F3').filter((d) => !['review', 'ds', 'rivals', 'final'].includes(d)).sort();
const f3Id = winnerIds[0] ?? f3dirs[0] ?? null;
const f3Stage = f3Id ? `F3/${f3Id}` : null;
const keepF0 = CONFIG.stages?.F0?.keep ?? TRACK.keep.F0;
const polishTakes = Math.max(1, Number(CONFIG.stages?.F3?.polish_takes ?? TRACK.polish_takes ?? 3));
const takeIds = Array.from({ length: polishTakes }, (_, i) => `take-${i + 1}`);
const hasMeasure = (p) => (has(p) ? readdirSync(L(p)).some((f) => f.endsWith('.measure.json')) : false);
const isDeepScout = (a) => {
  const idx = `references/${a.id}/INDEX.md`;
  if (!has(idx)) return false;
  return /^Mode:\s*deep\b/mi.test(read(idx)) || images(`references/${a.id}`) >= 8 || hasMeasure(`references/${a.id}`);
};
const sculptTargets = sculptIds.length ? sculptIds.map((id) => `stages/sculpt/${id}`).join(' ') : 'stages/sculpt/f0-*';
const hardenStarted = winnerIds.length > 0 && winnerIds.every((id) =>
  has(`stages/harden/${id}/defects.md`)
  || has(`stages/harden/${id}/defects-fixed.md`)
  || has(`stages/harden/${id}/walks/summary.json`)
  || has(`stages/harden/${id}/walks-summary.json`)
  || has(`stages/harden/${id}/app/index.html`));
const hardenCraftRound = (() => {
  const id = winnerIds[0];
  if (!id || !has(`stages/harden/${id}/craft-check.json`)) return null;
  try {
    const r = readJson(L(`stages/harden/${id}/craft-check.json`)).round;
    return Number.isFinite(r) ? r : null;
  } catch { return null; }
})();
const nextHardenRound = (hardenCraftRound ?? 0) + 1;
const hardenNext = hardenStarted && !craftDone('harden', winnerIds)
  ? (captured('harden', winnerIds)
    ? `node tools/jobs.mjs craft-fix harden --round ${nextHardenRound}, then node tools/pipeline.mjs post-build harden --profiles --round ${nextHardenRound}`
    : 'node tools/pipeline.mjs post-build harden --profiles (then craft-fix if findings remain)')
  : 'node tools/jobs.mjs build-harden gate-2, then node tools/pipeline.mjs post-build harden --profiles';
const hasDsCopy = has('stages/F3/ds') && readdirSync(L('stages/F3/ds')).some((f) => !f.startsWith('.'));

const steps = [
  { id: 'framing probes', section: '0', skip: !TRACK.probes, done: !!g0 || !!g1 || (probeIds.length >= 2 && captured('probes', probeIds) && has('stages/probes/.confirmed')), next: 'node tools/jobs.mjs probes, pipeline post-build probes, gate build gate-0-probes stages/probes --stage Probes' },
  { id: 'paradigm scout', section: '0', done: !!g1 || (areas.length > 0 && areas.every((a) => has(`references/${a.id}/INDEX.md`))), next: 'node tools/refs-cache.mjs list (import cached patterns) or node tools/jobs.mjs scout --mode paradigm' },
  { id: 'F0 concepts', section: '1', done: !!g1 || (lenses.length > 0 && lenses.every((l) => has(`stages/F0/${l.id}/thesis.md`) && has(`stages/F0/${l.id}/meta.json`))), next: 'node tools/jobs.mjs generate-F0' },
  { id: 'F0 capture & craft', section: '1', done: !!g1 || (lenses.length > 0 && captured('F0', lenses.map((l) => l.id)) && craftDone('F0', lenses.map((l) => l.id))), next: 'node tools/pipeline.mjs post-build F0 (then craft-fix if findings remain)' },
  { id: 'F0 audit & synthesize', section: '1', done: !!g1 || has('stages/F0/review/synthesis.json'), next: 'pack F0 stages/F0/review stages/F0/f0-*, jobs audit F0 stages/F0/review, jobs synthesize stages/F0/review' },
  { id: 'gate 1 (pick backbones)', section: '1', done: !!g1, next: `node tools/gate.mjs build gate-1 stages/F0/review --keep ${keepF0}, open board, ping, record` },
  { id: 'deep decision scout', section: '2', done: !!g2 || (areas.length > 0 && areas.every(isDeepScout)), next: 'node tools/jobs.mjs scout --mode deep (targeted at surviving backbone patterns) && node tools/refs-cache.mjs export' },
  { id: 'sculpt backbones + axes', section: '2', done: !!g2 || (sculptIds.length > 0 && captured('sculpt', sculptIds) && craftDone('sculpt', sculptIds)), next: 'node tools/jobs.mjs build-sculpt gate-1, then node tools/pipeline.mjs post-build sculpt' },
  { id: 'sculpt critics & synthesize', section: '2', done: !!g2 || has('stages/sculpt/review/synthesis.json'), next: `pack sculpt stages/sculpt/review ${sculptTargets}, jobs audit sculpt stages/sculpt/review, jobs critic stages/sculpt/review, jobs synthesize stages/sculpt/review --keep 1` },
  { id: 'gate 2 (sculpt & lock)', section: '2', done: !!g2, next: 'node tools/gate.mjs build gate-2 stages/sculpt/review --keep 1, open board, flip axes/variations, record' },
  { id: 'subtract winner', section: '3', done: !!g3 || built('sculpt', winnerIds, 'cuts.md'), next: 'node tools/jobs.mjs subtract sculpt gate-2' },
  { id: 'harden full-spec + profiles', section: '3', done: !!g3 || (winnerIds.length > 0 && captured('harden', winnerIds) && craftDone('harden', winnerIds)), next: hardenNext },
  { id: 'harden walks & interrogate', section: '3', done: !!g3 || (built('harden', winnerIds, 'walks/summary.json') && built('harden', winnerIds, 'interrogate/merged.json')), next: 'jobs walks harden --by-persona, walks-summary, jobs interrogate harden, jobs reproduce harden' },
  { id: 'harden auto fix-defects', section: '3', done: !!g3 || built('harden', winnerIds, 'defects-fixed.md'), next: 'node tools/jobs.mjs fix-defects harden (then pipeline post-build harden --profiles)' },
  { id: 'brownfield reality check', section: '3', skip: !CONFIG.product_repo, done: !!g3 || built('harden', winnerIds, 'reality-check.md'), next: `node tools/jobs.mjs reality-check ${winnerIds[0] ?? '<id>'} --from harden` },
  { id: 'visual direction gate', section: '4', skip: !needVisualGate, done: !!g3a || !!g3, next: `node tools/jobs.mjs visual-directions ${winnerIds[0] ?? '<id>'}, pipeline post-build visual, gate build gate-3a-visual stages/visual --stage visual` },
  { id: 'copy design system tokens', section: '4', skip: !CONFIG.design_system?.source, done: !!g3 || hasDsCopy, next: `Copy tokens from ${CONFIG.design_system?.source ?? '<design_system.source>'} into stages/F3/ds/ (orchestrator only)` },
  { id: 'F3 port (r0)', section: '4', done: !!g3 || (!!f3Stage && captured(f3Stage, ['r0']) && craftDone(f3Stage, ['r0'])), next: `node tools/jobs.mjs port ${f3Id ?? '<id>'} --from harden${needVisualGate ? ' --visual gate-3a-visual' : ''}, then pipeline post-build stages/F3/${f3Id ?? '<id>'}/r0 --dark --profiles` },
  { id: 'F3 parallel polish takes', section: '4', done: !!g3 || (!!f3Stage && captured(f3Stage, takeIds) && craftDone(f3Stage, takeIds)), next: `node tools/jobs.mjs polish-parallel ${f3Id ?? '<id>'} --takes ${polishTakes}, then pipeline post-build stages/F3/${f3Id ?? '<id>'} --only ${takeIds.join(',')} --dark --profiles` },
  { id: 'final gate (gate 3)', section: '4', done: !!g3, next: `node tools/gate.mjs build gate-3 stages/F3/${f3Id ?? '<id>'} --stage F3, open board, pick winner, record, optional handoff` },
];

const live = steps.filter((s) => !s.skip);
const nextStep = live.find((s) => !s.done) ?? { id: 'complete', section: null, next: `Loop complete. Run \`node tools/jobs.mjs handoff <chosen-take> --from F3/${f3Id ?? '<winner>'}\` for a <500-word implementation handoff.` };
const blocking = setup.filter((s) => !s.ok && !s.warning);
const warnings = setup.filter((s) => !s.ok && s.warning);

const result = {
  lab: CONFIG.name ?? null,
  track: TRACK_NAME,
  setup,
  progress: steps.map(({ id, section, skip, done }) => ({ id, section, ...(skip ? { skip: true } : {}), done })),
  next: { step: nextStep.id, runbook_file: nextStep.section != null ? RUNBOOK_FILES[nextStep.section] : null, detail: nextStep.next },
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`design-lab-v2 · ${CONFIG.name ?? '(unnamed)'} · track: ${TRACK_NAME}\n`);
  if (blocking.length) {
    console.log(`Setup problems (${blocking.length} blocking):`);
    for (const b of blocking) console.log(`  FAIL ${b.what}\n       ${b.fix}`);
  } else {
    console.log('Setup: ok');
  }
  if (warnings.length) {
    console.log(`Warnings (${warnings.length}):`);
    for (const w of warnings) console.log(`  warn ${w.what}\n       ${w.fix}`);
  }
  console.log('\nProgress:');
  for (const s of steps) {
    const mark = s.skip ? 'skip' : s.done ? 'done' : s.id === nextStep.id ? 'NEXT' : '    ';
    console.log(`  [${mark}] ${s.id}`);
  }
  console.log(`\nNext: ${result.next.step}${result.next.runbook_file ? ` (${result.next.runbook_file})` : ''}`);
  console.log(`  ${result.next.detail}`);
}
process.exitCode = blocking.length ? 1 : 0;
