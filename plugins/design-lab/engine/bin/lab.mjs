#!/usr/bin/env node
// Create or upgrade a design lab.
//
//   node lab.mjs init <dir> [--name "Checkout"] [--no-git] [--force]
//   node lab.mjs upgrade <dir> [--dry-run] [--to-v3]
//   node lab.mjs doctor [dir] [--json]
//   node lab.mjs version
//
// init copies the engine template and library (critics, lenses) into <dir>, records installed
// engine files in <dir>/.engine.json, and runs `git init`. Each lab is self-contained.
//
// A version 2 lab is upgraded in place. Its records stay as they are, and it carries on from the furthest gate
// it reached (tools/check.mjs reads them); lab.json is the lab's own and is never touched, since every setting
// it lacks has a default.
//
// A lab started on version 1 gets the new gate board and keeps its own loop: it numbers its gates differently,
// so this version would misread how far it had got. --to-v3 (or --to-v2, its old name) moves one over at the
// only place the two meet, once gate 1 (the F0 pick) is recorded and nothing after it is.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(ENGINE, 'template');
const LIBRARY = join(ENGINE, 'library');
const PLUGIN_JSON = join(ENGINE, '..', '.claude-plugin', 'plugin.json');
const VERSION = existsSync(PLUGIN_JSON) ? JSON.parse(readFileSync(PLUGIN_JSON, 'utf8')).version : '3.0.0';

// Paths (relative to the lab) that the engine owns. Everything else belongs to the lab.
const ENGINE_OWNED = [
  'tools',
  'workflows',
  'prompts',
  'board/app',
  '.claude/launch.json',
  '.claude/settings.json',
  '.agents',
  'AGENTS.md',
  'CLAUDE.md',
  'RUNBOOK.md',
  'runbook',
  'PROCESS.md',
  'data/README.md',
  '.gitignore',
];

const args = process.argv.slice(2);
const has = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const name = flag('--name');
const noGit = has('--no-git');
const force = has('--force');
const dryRun = has('--dry-run');
const move = [has('--to-v3'), has('--to-v2')].some(Boolean);
const asJson = has('--json');
const [cmd, dirArg] = args;

// What the gate board needs. Nothing else in a lab imports these, so a v1 lab can have the new ones.
const BOARD = ['board/app', 'tools/board.mjs', 'tools/live-core.mjs', 'tools/voice.mjs', 'tools/voice-worker.py', 'prompts/voice-clean.md'];

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);
function walk(root, base = root) {
  if (!existsSync(root)) return [];
  if (statSync(root).isFile()) return [relative(base, root)];
  return readdirSync(root).flatMap((n) => walk(join(root, n), base));
}
const engineFiles = () => ENGINE_OWNED.flatMap((p) => walk(join(TEMPLATE, p), TEMPLATE)).sort();

const EXECUTABLES = ['tools/shoot.mjs', 'tools/check.mjs', 'tools/guard.mjs', 'tools/pipeline.mjs', 'tools/live.mjs', 'tools/voice-worker.py', '.agents/agy-guard.mjs'];

function ensureExecutables(lab) {
  for (const f of EXECUTABLES) {
    const p = join(lab, f);
    if (existsSync(p)) {
      try { chmodSync(p, 0o755); } catch { /* best effort */ }
    }
  }
}

function writeEngineRecord(lab) {
  const files = Object.fromEntries(engineFiles().map((f) => [f, sha(join(lab, f))]));
  writeFileSync(join(lab, '.engine.json'), JSON.stringify({ engine_version: VERSION, installed: new Date().toISOString(), files }, null, 2));
}

function findPlaywright(dir) {
  const tries = [];
  if (process.env.PLAYWRIGHT_FROM) tries.push({ from: resolve(process.env.PLAYWRIGHT_FROM), why: 'PLAYWRIGHT_FROM' });
  if (dir && existsSync(join(dir, 'lab.json'))) {
    const cfg = JSON.parse(readFileSync(join(dir, 'lab.json'), 'utf8'));
    if (cfg.playwright_from) tries.push({ from: resolve(dir, cfg.playwright_from), why: 'lab.json playwright_from' });
  }
  if (dir) tries.push({ from: join(dir, 'package.json'), why: 'the lab' });
  tries.push({ from: join(process.cwd(), 'package.json'), why: 'the current folder' });
  for (const t of tries) {
    for (const pkg of ['playwright', '@playwright/test']) {
      try { const req = createRequire(t.from); const path = req.resolve(pkg); return { pw: req(pkg), where: path, why: t.why }; } catch { /* next */ }
    }
  }
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const req = createRequire(join(root, 'noop.js'));
    for (const pkg of ['playwright', '@playwright/test']) {
      if (existsSync(join(root, pkg))) return { pw: req(join(root, pkg)), where: join(root, pkg), why: 'a global npm install' };
    }
  } catch { /* no npm */ }
  return null;
}

function browserCache() {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== '0') return process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (process.platform === 'darwin') return join(homedir(), 'Library/Caches/ms-playwright');
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA ?? homedir(), 'ms-playwright');
  return join(homedir(), '.cache/ms-playwright');
}

function doctor(dir) {
  const checks = [];
  const add = (id, ok, detail, fix = null, required = true) => checks.push({ id, ok, required, detail, fix });
  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 20, `Node ${process.versions.node}`, 'Install Node 20 or later (https://nodejs.org).');
  const found = findPlaywright(dir);
  add('playwright', !!found, found ? `Playwright from ${found.why} (${found.where})` : 'No Playwright found yet',
    dir ? 'Run `npm install` in the lab.' : 'Nothing to do now: `npm install` in the new lab adds it.', !!dir);
  let chromium = false;
  let detail;
  if (found) {
    try {
      const exe = found.pw.chromium.executablePath();
      const m = exe.match(/^(.*)[\\/]chromium-(\d+)[\\/]/);
      const shell = m ? join(m[1], `chromium_headless_shell-${m[2]}`) : null;
      chromium = existsSync(exe) || (shell && existsSync(shell));
      detail = existsSync(exe) ? `Chromium at ${exe}` : chromium ? `Chromium headless shell at ${shell}` : `This Playwright wants Chromium build ${m?.[2] ?? '?'}, which isn't installed`;
    } catch (e) { detail = `Couldn't ask Playwright for Chromium: ${e.message}`; }
  } else {
    const cache = browserCache();
    const builds = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium')) : [];
    chromium = builds.length > 0;
    detail = chromium ? `Chromium builds in ${cache}: ${builds.join(', ')} (the lab's check confirms the build its Playwright wants)` : `No Chromium in ${cache}`;
  }
  add('chromium', chromium, detail, dir ? 'Run `npx playwright install chromium` in the lab.' : 'After creating the lab, run `npx playwright install chromium` in it.');
  const voiceWorker = join(TEMPLATE, 'tools/voice-worker.py');
  const voicePythons = [
    process.env.DESIGN_LAB_VOICE_PYTHON,
    join(homedir(), '.design-lab/voice/.venv/bin/python'),
    join(homedir(), '.design-lab-v2/voice/.venv/bin/python'), // from when v2 was a plugin of its own
    join(homedir(), 'Repositories/scribe/.venv/bin/python'),
  ].filter(Boolean);
  const foundPy = voicePythons.find((p) => existsSync(p));
  let voiceOk = false;
  let voiceDetail = 'Not configured (optional — enables point-and-talk review on the gate board)';
  if (foundPy) {
    try {
      execFileSync(foundPy, ['-B', voiceWorker, '--check'], { stdio: 'pipe', timeout: 10000 });
      voiceOk = true;
      voiceDetail = `Local MLX Whisper + Silero VAD via ${foundPy}`;
    } catch {
      voiceDetail = `Found ${foundPy}, but mlx-whisper or silero-vad failed to import`;
    }
  }
  add('voice', voiceOk, voiceDetail,
    'Optional (macOS Apple Silicon): python3 -m venv ~/.design-lab/voice/.venv && ~/.design-lab/voice/.venv/bin/pip install mlx-whisper silero-vad numpy (or set DESIGN_LAB_VOICE_PYTHON).',
    false);
  return checks;
}

const isV1 = (lab, record) => (record.engine_version ? Number(record.engine_version.split('.')[0]) < 2
  : existsSync(join(lab, 'rubrics')) || existsSync(join(lab, 'tools/rubrics.mjs')));

function backup(lab, root, f) { mkdirSync(dirname(join(root, f)), { recursive: true }); cpSync(join(lab, f), join(root, f)); }

// The new board on a v1 lab. The rest of the lab, and the version it says it is, stay as they are.
function upgradeBoard(lab, record, backupRoot) {
  const files = BOARD.flatMap((p) => walk(join(TEMPLATE, p), TEMPLATE));
  const old = walk(join(lab, 'board/app'), lab).filter((f) => !files.includes(f));
  const kept = [];
  for (const f of [...files, ...old]) {
    const dst = join(lab, f);
    if (existsSync(dst) && record.files[f] !== sha(dst) && !(files.includes(f) && sha(join(TEMPLATE, f)) === sha(dst))) { kept.push(f); if (!dryRun) backup(lab, backupRoot, f); }
  }
  if (!dryRun) {
    for (const f of old) { rmSync(join(lab, f)); delete record.files[f]; }
    for (const f of files) { mkdirSync(dirname(join(lab, f)), { recursive: true }); cpSync(join(TEMPLATE, f), join(lab, f)); record.files[f] = sha(join(lab, f)); }
    ensureExecutables(lab);
    writeFileSync(join(lab, '.engine.json'), JSON.stringify({ ...record, board_version: VERSION }, null, 2));
  }
  console.log(`${dryRun ? 'Would give' : 'Gave'} ${lab} the ${VERSION} gate board. Its loop stays on ${record.engine_version ?? 'version 1'}: finish it with /design-lab:run as before.`);
  if (kept.length) console.log(`  The lab had changed these; ${dryRun ? 'they would be' : 'old copies are'} in ${relative(lab, backupRoot)}/:\n    ${kept.join('\n    ')}`);
}

// Why a v1 lab can't move to this version's loop now, or null. Reads the gates by what they were about, not their numbers.
function blockedMove(lab) {
  const gates = existsSync(join(lab, 'board/gates')) ? readdirSync(join(lab, 'board/gates')).filter((id) => existsSync(join(lab, 'board/gates', id, 'gate.json'))) : [];
  const stage = (id) => JSON.parse(readFileSync(join(lab, 'board/gates', id, 'gate.json'), 'utf8')).stage;
  const recorded = (id) => existsSync(join(lab, 'stages/gates', `${id}.json`));
  if (!recorded('gate-1') || !gates.includes('gate-1') || stage('gate-1') !== 'F0') return { why: "Gate 1, where you pick from the first ideas, isn't recorded yet. Record it, then try again." };
  const later = gates.filter((id) => !['calibration', 'gate-1'].includes(id));
  const done = later.find(recorded);
  if (done) return { why: `It's past the point where the versions meet: ${done} (${stage(done)}) is recorded. Finish it on version 1.` };
  const said = later.find((id) => { const p = join(lab, 'stages/gates', `${id}.feedback.json`); if (!existsSync(p)) return false; const f = JSON.parse(readFileSync(p, 'utf8')); return f.submitted || f.notes?.length || f.picks?.length; });
  if (said) return { why: `You've already left notes on ${said} (${stage(said)}), and version 3 has no such step to read them. Finish it on version 1.` };
  return { later };
}

// Where a version 2 lab carries on, in words. tools/check.mjs says the same with the commands.
function resumesAt(lab) {
  const recorded = (id) => existsSync(join(lab, 'stages/gates', `${id}.json`));
  const kept = (id) => { const g = JSON.parse(readFileSync(join(lab, 'stages/gates', `${id}.json`), 'utf8')); return [...(g.kept ?? []), ...(g.nudged ?? [])].map((d) => d.id); };
  if (recorded('gate-3')) return 'It is finished, and stays finished.';
  if (recorded('gate-2')) return `It carries on in the live rounds, with the prototype you picked (${kept('gate-2').join(', ') || 'see gate-2'}).`;
  if (recorded('gate-1')) {
    const ids = kept('gate-1');
    const built = ids.length && ids.every((id) => existsSync(join(lab, 'stages/sculpt', id, 'app/index.html')));
    return built ? 'It carries on in the live rounds, with the prototypes it already has.' : 'It carries on from your pick: the first prototype comes next, then the live rounds.';
  }
  const drawn = existsSync(join(lab, 'stages/F0')) && readdirSync(join(lab, 'stages/F0')).some((d) => existsSync(join(lab, 'stages/F0', d, 'meta.json')));
  return drawn ? 'It carries on at the first gate, with the concepts already drawn.' : 'Nothing is picked yet, so it starts on the new first phase: many written ideas, four of them drawn.';
}

if (cmd === 'version') {
  console.log(VERSION);
} else if (cmd === 'doctor') {
  const checks = doctor(dirArg ? resolve(dirArg) : null);
  const failed = checks.filter((c) => c.required && !c.ok);
  if (asJson) console.log(JSON.stringify({ ok: !failed.length, checks }, null, 2));
  else {
    for (const c of checks) console.log(`${c.ok ? 'ok  ' : c.required ? 'MISSING' : 'later'}  ${c.id}: ${c.detail}${!c.ok && c.fix ? `\n         ${c.fix}` : ''}`);
    console.log(failed.length ? `\n${failed.length} to fix before the loop can run.` : '\nReady.');
  }
  process.exitCode = failed.length ? 1 : 0;
} else if (cmd === 'init') {
  if (!dirArg) { console.error('usage: lab.mjs init <dir> [--name "…"] [--no-git] [--force]'); process.exit(2); }
  const lab = resolve(dirArg);
  if (existsSync(lab) && readdirSync(lab).filter((f) => f !== '.git' && f !== '.DS_Store').length && !force) {
    console.error(`${lab} is not empty. Pick a new folder, or pass --force to copy the template over it.`);
    process.exit(1);
  }
  mkdirSync(lab, { recursive: true });
  cpSync(TEMPLATE, lab, { recursive: true, force: true });
  cpSync(join(LIBRARY, 'critics'), join(lab, 'critics'), { recursive: true, force: true });
  cpSync(join(LIBRARY, 'lenses.json'), join(lab, 'lenses.json'), { force: true });
  for (const d of ['stages/gates', 'stages/runs', 'board/gates']) mkdirSync(join(lab, d), { recursive: true });
  ensureExecutables(lab);
  if (name) {
    const p = join(lab, 'lab.json');
    const cfg = JSON.parse(readFileSync(p, 'utf8'));
    cfg.name = name;
    writeFileSync(p, `${JSON.stringify(cfg, null, 2)}\n`);
  }
  writeEngineRecord(lab);
  if (!noGit && !existsSync(join(lab, '.git'))) {
    try { execFileSync('git', ['init', '-q'], { cwd: lab }); } catch { console.warn('git init failed; the lab works without git.'); }
  }
  console.log(`Created a design-lab lab in ${lab} (engine ${VERSION}).

Next:
  1. cd ${relative(process.cwd(), lab) || '.'}
  2. npm install && node ${join(ENGINE, 'bin/lab.mjs')} doctor .   (checks Playwright & Chromium)
  3. Open Claude Code in that folder and run /design-lab:new to frame the problem and run probes,
     or fill in lab.json and brief/ yourself and follow RUNBOOK.md.
  4. node tools/check.mjs shows what's missing and the next step.`);
} else if (cmd === 'upgrade') {
  if (!dirArg) { console.error('usage: lab.mjs upgrade <dir> [--dry-run] [--to-v3]'); process.exit(2); }
  const lab = resolve(dirArg);
  if (!existsSync(join(lab, 'lab.json'))) { console.error(`${lab} has no lab.json. Is it a design lab?`); process.exit(1); }
  const record = existsSync(join(lab, '.engine.json')) ? JSON.parse(readFileSync(join(lab, '.engine.json'), 'utf8')) : { files: {} };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = join(lab, '.engine-backup', stamp);
  const v1 = isV1(lab, record);
  const major = Number((record.engine_version ?? '').split('.')[0]) || null;
  if (move && !v1) { console.error(`${lab} is past version 1 already. Leave out --to-v3: upgrade does the rest.`); process.exit(1); }
  let aside = [];
  if (v1) {
    const { why, later } = blockedMove(lab);
    if (!move) {
      upgradeBoard(lab, record, backupRoot);
      if (!why) console.log('  It could also move to the version 3 loop now: run this again with --to-v3.');
      process.exit(0);
    }
    if (why) { console.error(`Can't move ${lab} to version 3. ${why}\nNothing was changed. Without --to-v3 it gets the new gate board only.`); process.exit(1); }
    // An open v1 gate would sit where this version puts its own.
    aside = later;
    if (!dryRun) for (const id of later) {
      const to = join(lab, 'stages/v1-gates', id); mkdirSync(to, { recursive: true });
      renameSync(join(lab, 'board/gates', id), join(to, 'board'));
      for (const f of readdirSync(join(lab, 'stages/gates')).filter((n) => n.startsWith(`${id}.`))) renameSync(join(lab, 'stages/gates', f), join(to, f));
    }
    if (!existsSync(join(lab, 'critics')) && !dryRun) cpSync(join(LIBRARY, 'critics'), join(lab, 'critics'), { recursive: true });
  }
  const report = { added: [], updated: [], removed: [], backed_up: [], unchanged: 0 };
  const current = engineFiles();
  for (const f of Object.keys(record.files).filter((f) => !current.includes(f) && existsSync(join(lab, f)))) {
    if (record.files[f] !== sha(join(lab, f))) {
      report.backed_up.push(f);
      if (!dryRun) { mkdirSync(dirname(join(backupRoot, f)), { recursive: true }); cpSync(join(lab, f), join(backupRoot, f)); }
    }
    report.removed.push(f);
    if (!dryRun) rmSync(join(lab, f));
  }
  for (const f of current) {
    const src = join(TEMPLATE, f);
    const dst = join(lab, f);
    if (!existsSync(dst)) { report.added.push(f); if (!dryRun) { mkdirSync(dirname(dst), { recursive: true }); cpSync(src, dst); } continue; }
    if (sha(src) === sha(dst)) { report.unchanged += 1; continue; }
    const editedLocally = record.files[f] && record.files[f] !== sha(dst);
    if (editedLocally || !record.files[f]) {
      report.backed_up.push(f);
      if (!dryRun) { mkdirSync(dirname(join(backupRoot, f)), { recursive: true }); cpSync(dst, join(backupRoot, f)); }
    }
    report.updated.push(f);
    if (!dryRun) cpSync(src, dst);
  }
  const labCritics = existsSync(join(lab, 'critics')) ? readdirSync(join(lab, 'critics')) : [];
  const newCritics = readdirSync(join(LIBRARY, 'critics')).filter((s) => !labCritics.includes(s));
  if (!dryRun) {
    ensureExecutables(lab);
    writeEngineRecord(lab);
  }
  console.log(`${dryRun ? 'Would upgrade' : 'Upgraded'} ${lab} from engine ${record.engine_version ?? 'unknown'} to ${VERSION}.`);
  console.log(`  ${report.added.length} added, ${report.updated.length} updated, ${report.removed.length} removed, ${report.unchanged} unchanged.`);
  if (report.removed.length) console.log(`  Removed (no longer part of the engine): ${report.removed.join(', ')}`);
  if (report.backed_up.length) console.log(`  The lab had changed these; ${dryRun ? 'they would be' : 'old copies are'} in ${relative(lab, backupRoot)}/ — merge back any lab-specific fixes:\n    ${report.backed_up.join('\n    ')}`);
  if (aside.length) console.log(`  Version 3 goes from the first ideas straight to a clickable prototype, so ${aside.join(', ')} ${dryRun ? 'would be' : 'is'} set aside in stages/v1-gates/.`);
  if (newCritics.length && !(move && dryRun)) console.log(`  New library critics you may want (copy from ${relative(lab, join(LIBRARY, 'critics'))}): ${newCritics.join(', ')}`);
  if (v1 || major === 2) console.log(`  ${resumesAt(lab)}`);
  console.log('  Then run: node tools/check.mjs');
} else {
  console.error('usage: lab.mjs init <dir> [--name "…"] | upgrade <dir> [--dry-run] [--to-v3] | doctor [dir] [--json] | version');
  process.exit(2);
}
