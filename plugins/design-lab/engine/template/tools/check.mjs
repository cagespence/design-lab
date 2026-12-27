#!/usr/bin/env node
// Check setup, show how far the loop has got, and name the next step and runbook file.
//
//   node tools/check.mjs [--json]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { ADAPTERS, CONFIG, DECISIONS, EXTRAS, FAMILIES, LAB, OTHER_FAMILIES, POOL, SAMPLE_DATA, TRACK, TRACK_NAME, TRACKS, activeCritics, chosenConcepts, concepts, heroScenarios, parseLooseJson, playwright, readJson, scenarios } from './lib.mjs';

const asJson = process.argv.includes('--json');
const L = (p) => join(LAB, p);
const has = (p) => existsSync(L(p));
const read = (p) => (has(p) ? readFileSync(L(p), 'utf8') : '');
const dirs = (p) => (has(p) ? readdirSync(L(p)).filter((d) => statSync(L(`${p}/${d}`)).isDirectory()) : []);
const todo = (text) => (text.match(/\bTODO\b/g) ?? []).length;

const RUNBOOK_FILES = {
  0: 'runbook/0-probes.md',
  1: 'runbook/1-ideas.md',
  2: 'runbook/2-prototype.md',
  3: 'runbook/3-live.md',
  4: 'runbook/4-check.md',
  5: 'runbook/5-handoff.md',
};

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
warn(has('brief/frame.md') && todo(read('brief/frame.md')) === 0, 'brief/frame.md frames the problem (no TODO left)', 'Write the frame with /design-lab:new.');
warn(!CONFIG.track || TRACKS[CONFIG.track], `lab.json "track" is full, standard or quick (found ${CONFIG.track ?? 'none: full'})`, 'Set "track" in lab.json.');
const heroes = heroScenarios();
warn(!(CONFIG.owner_scenarios ?? []).length || heroes.length === CONFIG.owner_scenarios.length, 'lab.json "owner_scenarios" name scenarios that exist', 'Use scenario numbers from brief/people-and-scenarios.md.');
need(todo(read('brief/spec.md')) === 0 && read('brief/spec.md').length > 400, 'brief/spec.md is written (no TODO left)', 'Finish brief/spec.md.');
need(todo(read('brief/people-and-scenarios.md')) === 0, 'brief/people-and-scenarios.md is written (no TODO left)', 'Finish brief/people-and-scenarios.md.');
const sc = scenarios();
need(sc.length >= 3, `at least 3 scenarios parse from the table (found ${sc.length})`, 'Use the table | # | Person | Entry | Goal | Success | with numbered rows.');
need(has('lenses.json') && (readJson(L('lenses.json')).lenses ?? []).length >= 4, 'lenses.json has lenses for the ideas', 'Copy lenses.json from the engine library and adapt it.');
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
  need(seen.session_id === SESSION, 'This Claude Code session was started in the lab folder, so the isolation guard is loaded', `Quit, then start Claude Code in the lab folder (cd "${LAB}" && claude) and run /design-lab:run again.`);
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
  const statusDoc = has('stages/decisions/status.json') ? (() => { try { return readJson(L('stages/decisions/status.json')); } catch { return null; } })() : null;
  const checked = Boolean((statusDoc?.available_providers ?? []).length || process.env.JEV_TOKEN || process.env.TYPESAFE_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  warn(checked, `decisions enabled (providers: ${DECISIONS.providers ?? 'auto'})`, 'Run `node tools/decide.mjs status` to verify provider credentials.');
}

// ---- Progress ----
const safe = (p) => { try { return parseLooseJson(readFileSync(L(p), 'utf8')); } catch { return null; } };
const gate = (id) => (has(`stages/gates/${id}.json`) ? readJson(L(`stages/gates/${id}.json`)) : null);
const keptIds = (g) => (g ? [...(g.kept ?? []), ...(g.nudged ?? [])].map((d) => d.id) : []);
const captured = (stage, ids) => ids.length > 0 && ids.every((id) => has(`stages/${stage}/${id}/captures/manifest.json`));
// craft.mjs empties to_fix after the last allowed round: what is left then goes on the bug list, it doesn't hold anything up.
const craftDone = (stage, ids) => ids.length > 0 && ids.every((id) => {
  const c = safe(`stages/${stage}/${id}/craft-check.json`);
  return !!c && !(c.to_fix ?? []).length;
});
const ready = (stage, ids) => captured(stage, ids) && craftDone(stage, ids);
const every = (stage, ids, file) => ids.length > 0 && ids.every((id) => has(`stages/${stage}/${id}/${file}`));
const spoke = (id) => { const f = safe(`stages/gates/${id}.feedback.json`); return !!f && ((f.notes ?? []).length > 0 || (f.picks ?? []).length > 0); };

// The owner's real gates, and those of version 2, which count as the furthest point it reached.
const g1 = gate('gate-1');
const g2 = gate('gate-2');
const g3 = gate('gate-3');
const gFinal = gate('gate-final') ?? g3;
const rounds = safe('stages/live/gate-live/live.json');
const ideasLive = safe('stages/live/gate-1/live.json');
const waiting = (l) => !!l.open_round || (l.entries ?? []).some((e) => ['queued', 'building'].includes(e.status));

const probeIds = dirs('stages/probes').filter((d) => d.startsWith('probe-'));
const areaScouted = areas.length > 0 && areas.every((a) => has(`references/${a.id}/INDEX.md`));
const chosen = chosenConcepts();
const drawn = concepts();
const oldConcepts = drawn.filter((c) => !c.idea && c.meta).map((c) => c.id); // drawn from a lens: version 2, or the wall of concepts
const firstIds = chosen.length ? chosen.map((c) => c.id) : oldConcepts;
const secondIds = drawn.filter((c) => c.idea?.set === 2).map((c) => c.id);

const pickIds = g2 && keptIds(g2).length ? keptIds(g2) : keptIds(g1);
const liveIds = rounds?.targets?.map((t) => t.id) ?? pickIds;
// Finish pressed while the design system is still to go on: that first. (skip_look: they finished without it.)
const roundsOver = !!rounds?.finish_asked_at ? !waiting(rounds) && !(rounds.flow_approved_at && rounds.phase === 'flow' && !rounds.skip_look) : !!gate('gate-live');
const finished = rounds?.finish_asked_at ? Date.parse(rounds.finish_asked_at) : 0;
// A full prototype counts when it was built from the live rounds; one from version 2 came before them.
const full = roundsOver && liveIds.every((id) => safe(`stages/harden/${id}/builder.json`)?.gate);
const checks = liveIds.map((id) => (full ? safe(`stages/harden/${id}/one-check.json`) : null));
const checked = checks.length > 0 && checks.every(Boolean);
const mustFix = checks.some((c) => c?.would_change_mind?.length);
const cut = liveIds.length > 0 && liveIds.every((id) => has(`stages/sculpt/${id}/cuts.md`) && statSync(L(`stages/sculpt/${id}/cuts.md`)).mtimeMs >= finished);
const handedOff = has('stages/handoff') && readdirSync(L('stages/handoff')).some((f) => f.endsWith('-handoff.md') && !f.startsWith('.'));

// A live gate is open from the moment it is on the board until it is recorded (gate-live: until Finish).
const over = { 'gate-1': !!g1 || !!g2 || !!gFinal, 'gate-live': roundsOver || !!gFinal, 'gate-final': !!gFinal };
const openGate = Object.keys(over).reverse().find((g) => !over[g] && has(`stages/live/${g}/live.json`)) ?? null;
const openNote = (g) => `${g} is open and the owner may be talking. Listen first: node tools/live.mjs wait ${g} (in the background). What to do now: node tools/live.mjs next ${g}`;
const publish = (g, stage, mode, only) => `node tools/gate.mjs build ${g} stages/${stage} --stage ${stage}${only ? ` --only ${only}` : ''} --live ${mode}, node tools/live.mjs start ${g} --mode ${mode} --dir stages/${stage}${only ? ` --only ${only}` : ''}, open the board, ping the owner, and listen`;
const post = (stage, extra = '') => `node tools/pipeline.mjs post-build ${stage}${extra} (then craft-fix if anything is left, at most 2 rounds)`;

const liveList = liveIds.join(',') || '<id>';
// Version 2 asked for notes at a gate that no longer exists. What the owner already said there must not be lost.
const unread = !rounds && !g2 && spoke('gate-2') ? ' The owner already left notes on the old gate (stages/gates/gate-2.feedback.json): once it is started, add each with node tools/live.mjs say gate-live "their exact words".' : '';
const look = !rounds && gate('gate-3a-visual') ? ' The look the owner chose earlier is in stages/gates/gate-3a-visual.json: use it when the design system goes on, and don\'t ask again.' : '';
const polish = [EXTRAS.visual_gate && 'the visual directions gate', EXTRAS.polish_takes > 0 && `${EXTRAS.polish_takes} polish takes`, EXTRAS.rivals && 'rivals'].filter(Boolean);
const extras = polish.length ? ` Turned on in lab.json for before this (runbook/extras.md): ${polish.join(', ')}.` : '';

const steps = [
  { id: 'framing probes', section: '0', skip: !TRACK.probes, done: !!gate('gate-0-probes') || over['gate-1'] || has('stages/probes/.confirmed'), next: probeIds.length >= 2 && captured('probes', probeIds) ? 'node tools/gate.mjs build gate-0-probes stages/probes --stage Probes, open the board, then record it' : 'node tools/jobs.mjs probes, then node tools/pipeline.mjs post-build probes --no-jev' },
  { id: 'scout', section: '0', done: over['gate-1'] || areaScouted || has('stages/ideas/pool.json') || oldConcepts.length > 0, next: 'node tools/refs-cache.mjs list (import what covers an area), then node tools/jobs.mjs scout. Don\'t wait for it: go on with node tools/jobs.mjs ideas' },
  { id: 'ideas written', section: '1', done: over['gate-1'] || firstIds.length > 0, next: existsSync(POOL) ? 'node tools/jobs.mjs pick-different, then node tools/ideas.mjs chosen' : 'node tools/jobs.mjs ideas, then node tools/ideas.mjs collect' },
  { id: 'first four drawn', section: '1', done: over['gate-1'] || !!ideasLive || ready('F0', firstIds), next: every('F0', firstIds, 'meta.json') ? post('F0') : 'node tools/jobs.mjs draw-ideas, then node tools/pipeline.mjs post-build F0' },
  { id: 'gate 1 open', section: '1', done: over['gate-1'] || !!ideasLive, next: publish('gate-1', 'F0', 'ideas') },
  { id: 'next four', section: '1', optional: true, done: over['gate-1'] || (secondIds.length > 0 && ready('F0', secondIds)), next: 'node tools/jobs.mjs next-four gate-1 (when the owner asks for more)' },
  { id: 'gate 1 (pick)', section: '1', done: over['gate-1'], next: openNote('gate-1') },
  { id: 'first prototype', section: '2', done: !!rounds || over['gate-live'] || ready('sculpt', pickIds), next: every('sculpt', pickIds, 'app/index.html') ? post('sculpt') : 'node tools/jobs.mjs build-sculpt gate-1, then node tools/pipeline.mjs post-build sculpt' },
  { id: 'live rounds', section: '3', done: over['gate-live'], next: rounds ? openNote('gate-live') : `${publish('gate-live', 'sculpt', 'rounds', liveList)}.${unread}${look}` },
  { id: 'subtract', section: '4', done: !!gFinal || full || cut, next: 'node tools/jobs.mjs subtract sculpt gate-live' },
  { id: 'remaining screens', section: '4', done: !!gFinal || (full && ready('harden', liveIds)), next: full && every('harden', liveIds, 'app/index.html') ? post('harden', ' --profiles') : 'node tools/jobs.mjs build-harden gate-live, then node tools/pipeline.mjs post-build harden --profiles' },
  { id: 'one check', section: '4', done: !!gFinal || checked, next: 'node tools/jobs.mjs one-check harden' },
  { id: 'fixes', section: '4', done: !!gFinal || (checked && (!mustFix || every('harden', liveIds.filter((_, i) => checks[i].would_change_mind?.length), 'defects-fixed.md'))), next: 'node tools/jobs.mjs fix-defects harden, then node tools/pipeline.mjs post-build harden --profiles' },
  { id: 'reality check', section: '4', skip: !CONFIG.product_repo, done: !!gFinal || (full && every('harden', liveIds, 'reality-check.md')), next: `node tools/jobs.mjs reality-check ${liveIds[0] ?? '<id>'} --from harden (runbook/extras.md)` },
  { id: 'bugs that can wait', section: '4', done: !!gFinal || (full && every('harden', liveIds, 'bugs.json')), next: 'node tools/jobs.mjs bugs harden' },
  { id: 'gate final (sign-off)', section: '4', done: !!gFinal, next: has('stages/live/gate-final/live.json') ? openNote('gate-final') : `${publish('gate-final', 'harden', 'final', liveList)}.${extras}` },
  { id: 'handoff', section: '5', done: !!g3 || handedOff, next: `node tools/jobs.mjs handoff ${liveIds[0] ?? '<id>'} --from harden` },
];

// While a live gate is open it comes before everything else, whatever is missing before it.
const nextStep = steps.find((s) => s.id === { 'gate-1': 'gate 1 (pick)', 'gate-live': 'live rounds', 'gate-final': 'gate final (sign-off)' }[openGate])
  ?? steps.find((s) => !s.skip && !s.optional && !s.done)
  ?? { id: 'complete', section: null, next: `The loop is done.${handedOff ? '' : ' For a handoff under 500 words: node tools/jobs.mjs handoff <id> --from <stage>'}` };
// The one check takes a while, and the owner can still write on the live rounds until the sign-off is open.
if (nextStep.section === '4' && !openGate && rounds && !rounds.closed_at) nextStep.next += '. Meanwhile keep listening: node tools/live.mjs wait gate-live (in the background)';
const blocking = setup.filter((s) => !s.ok && !s.warning);
const warnings = setup.filter((s) => !s.ok && s.warning);

const result = {
  lab: CONFIG.name ?? null,
  track: TRACK_NAME,
  setup,
  open_gate: openGate,
  progress: steps.map(({ id, section, skip, optional, done }) => ({ id, section, ...(skip ? { skip: true } : {}), ...(optional ? { optional: true } : {}), done })),
  next: { step: nextStep.id, runbook_file: nextStep.section != null ? RUNBOOK_FILES[nextStep.section] : null, detail: nextStep.next },
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`design-lab · ${CONFIG.name ?? '(unnamed)'} · track: ${TRACK_NAME}\n`);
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
    const mark = s.skip ? 'skip' : s.done ? 'done' : s.id === nextStep.id ? 'NEXT' : s.optional ? 'more' : '    ';
    console.log(`  [${mark}] ${s.id}`);
  }
  console.log(`\nNext: ${result.next.step}${result.next.runbook_file ? ` (${result.next.runbook_file})` : ''}`);
  console.log(`  ${result.next.detail}`);
}
process.exitCode = blocking.length ? 1 : 0;
