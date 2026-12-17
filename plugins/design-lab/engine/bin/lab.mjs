#!/usr/bin/env node
// Create or upgrade a design lab.
//
//   node lab.mjs init <dir> [--name "Checkout"] [--no-git] [--force]
//   node lab.mjs upgrade <dir> [--dry-run]
//   node lab.mjs doctor [dir] [--json]
//   node lab.mjs version
//
// doctor checks the machine: Node 20 or later, Playwright (from the lab, PLAYWRIGHT_FROM, the
// current folder or a global install) and a Chromium that Playwright can launch. It needs no lab;
// pass one to check the Playwright that lab will use.
//
// init copies the engine template and the library (seats, lenses) into <dir>, records which engine
// files it installed in <dir>/.engine.json, and runs `git init`. The lab is then self-contained: it
// works without this plugin, from its own CLAUDE.md and RUNBOOK.md.
//
// upgrade replaces the engine-owned files (tools, workflows, prompts, the board, the base rubric and
// the lab docs) with this engine's versions. A file the lab changed since it was installed is backed
// up to <dir>/.engine-backup/<time>/ first, and listed, so a lab-specific prompt fix is never lost.
// Engine files that this engine no longer ships are removed the same way.
// Lab-owned files (lab.json, brief/, seats/, lenses.json, references/, data/, taste.md, log.md,
// stages/, calibration/) are never touched.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(ENGINE, 'template');
const LIBRARY = join(ENGINE, 'library');
const PLUGIN_JSON = join(ENGINE, '..', '.claude-plugin', 'plugin.json');
const VERSION = existsSync(PLUGIN_JSON) ? JSON.parse(readFileSync(PLUGIN_JSON, 'utf8')).version : '0.0.0';

// Paths (relative to the lab) that the engine owns. Everything else belongs to the lab.
const ENGINE_OWNED = ['tools', 'workflows', 'prompts', 'board/app', '.claude/launch.json', 'rubrics/base.json', 'AGENTS.md', 'CLAUDE.md', 'RUNBOOK.md', 'PROCESS.md', 'data/README.md', '.gitignore', '.claude/settings.json', '.agents'];

const args = process.argv.slice(2);
const has = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const name = flag('--name');
const noGit = has('--no-git');
const force = has('--force');
const dryRun = has('--dry-run');
const asJson = has('--json');
const [cmd, dirArg] = args;

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);
function walk(root, base = root) {
  if (!existsSync(root)) return [];
  if (statSync(root).isFile()) return [relative(base, root)];
  return readdirSync(root).flatMap((n) => walk(join(root, n), base));
}
const engineFiles = () => ENGINE_OWNED.flatMap((p) => walk(join(TEMPLATE, p), TEMPLATE)).sort();

function writeEngineRecord(lab) {
  const files = Object.fromEntries(engineFiles().map((f) => [f, sha(join(lab, f))]));
  writeFileSync(join(lab, '.engine.json'), JSON.stringify({ engine_version: VERSION, installed: new Date().toISOString(), files }, null, 2));
}

// Where Playwright could come from, in the order a lab looks (tools/lib.mjs playwright()).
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
    for (const name of ['playwright', '@playwright/test']) {
      try { const req = createRequire(t.from); const path = req.resolve(name); return { pw: req(name), where: path, why: t.why }; } catch { /* next */ }
    }
  }
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const req = createRequire(join(root, 'noop.js'));
    for (const name of ['playwright', '@playwright/test']) {
      if (existsSync(join(root, name))) return { pw: req(join(root, name)), where: join(root, name), why: 'a global npm install' };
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
  // Playwright itself comes with the lab: `npm install` there adds it. Chromium is the machine's.
  add('playwright', !!found, found ? `Playwright from ${found.why} (${found.where})` : 'No Playwright found yet',
    dir ? 'Run `npm install` in the lab.' : 'Nothing to do now: `npm install` in the new lab adds it.', !!dir);
  let chromium = false;
  let detail;
  if (found) {
    try {
      const exe = found.pw.chromium.executablePath();
      // Headless runs can use the full Chromium or the headless shell of the same build.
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
  cpSync(join(LIBRARY, 'seats'), join(lab, 'seats'), { recursive: true, force: true });
  cpSync(join(LIBRARY, 'lenses.json'), join(lab, 'lenses.json'), { force: true });
  for (const d of ['stages/gates', 'stages/runs', 'calibration', 'board/gates']) mkdirSync(join(lab, d), { recursive: true });
  for (const f of ['tools/shoot.mjs', 'tools/check.mjs', 'tools/guard.mjs', 'tools/voice-worker.py', '.agents/agy-guard.mjs']) if (existsSync(join(lab, f))) execFileSync('chmod', ['+x', join(lab, f)]);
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
  console.log(`Created a design lab in ${lab} (engine ${VERSION}).

Next:
  1. cd ${relative(process.cwd(), lab) || '.'}
  2. npm install && node ${join(ENGINE, 'bin/lab.mjs')} doctor .   (it says if Chromium is missing)
  3. Open Claude Code in that folder and run /design-lab:new to write the brief with you,
     or fill in lab.json and brief/ yourself and follow RUNBOOK.md.
  4. node tools/check.mjs shows what's missing and the next step.`);
} else if (cmd === 'upgrade') {
  if (!dirArg) { console.error('usage: lab.mjs upgrade <dir> [--dry-run]'); process.exit(2); }
  const lab = resolve(dirArg);
  if (!existsSync(join(lab, 'lab.json'))) { console.error(`${lab} has no lab.json. Is it a design lab?`); process.exit(1); }
  const record = existsSync(join(lab, '.engine.json')) ? JSON.parse(readFileSync(join(lab, '.engine.json'), 'utf8')) : { files: {} };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = join(lab, '.engine-backup', stamp);
  const report = { added: [], updated: [], removed: [], backed_up: [], unchanged: 0 };
  const current = engineFiles();
  // Engine files this engine no longer ships: remove them, backing up any the lab changed.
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
  const labSeats = existsSync(join(lab, 'seats')) ? readdirSync(join(lab, 'seats')) : [];
  const newSeats = readdirSync(join(LIBRARY, 'seats')).filter((s) => !labSeats.includes(s));
  if (!dryRun) writeEngineRecord(lab);
  console.log(`${dryRun ? 'Would upgrade' : 'Upgraded'} ${lab} from engine ${record.engine_version ?? 'unknown'} to ${VERSION}.`);
  console.log(`  ${report.added.length} added, ${report.updated.length} updated, ${report.removed.length} removed, ${report.unchanged} unchanged.`);
  if (report.removed.length) console.log(`  Removed (no longer part of the engine): ${report.removed.join(', ')}`);
  if (report.backed_up.length) console.log(`  The lab had changed these; ${dryRun ? 'they would be' : 'old copies are'} in ${relative(lab, backupRoot)}/ — merge back any lab-specific fixes:\n    ${report.backed_up.join('\n    ')}`);
  if (newSeats.length) console.log(`  New library seats you may want (copy from ${relative(lab, join(LIBRARY, 'seats'))}): ${newSeats.join(', ')}`);
  console.log('  Then run: node tools/rubrics.mjs && node tools/check.mjs');
} else {
  console.error('usage: lab.mjs init <dir> [--name "…"] | upgrade <dir> [--dry-run] | doctor [dir] [--json] | version');
  process.exit(2);
}
