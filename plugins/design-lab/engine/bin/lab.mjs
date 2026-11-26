#!/usr/bin/env node
// Create or upgrade a design lab.
//
//   node lab.mjs init <dir> [--name "Checkout"] [--no-git] [--force]
//   node lab.mjs upgrade <dir> [--dry-run]
//   node lab.mjs version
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
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(ENGINE, 'template');
const LIBRARY = join(ENGINE, 'library');
const PLUGIN_JSON = join(ENGINE, '..', '.claude-plugin', 'plugin.json');
const VERSION = existsSync(PLUGIN_JSON) ? JSON.parse(readFileSync(PLUGIN_JSON, 'utf8')).version : '0.0.0';

// Paths (relative to the lab) that the engine owns. Everything else belongs to the lab.
const ENGINE_OWNED = ['tools', 'workflows', 'prompts', 'board/index.html', 'rubrics/base.json', 'AGENTS.md', 'CLAUDE.md', 'RUNBOOK.md', 'PROCESS.md', 'data/README.md', '.gitignore'];

const args = process.argv.slice(2);
const has = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const name = flag('--name');
const noGit = has('--no-git');
const force = has('--force');
const dryRun = has('--dry-run');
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

if (cmd === 'version') {
  console.log(VERSION);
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
  for (const d of ['stages/gates', 'stages/runs', 'calibration', 'board/build']) mkdirSync(join(lab, d), { recursive: true });
  for (const f of ['tools/shoot.mjs', 'tools/check.mjs']) if (existsSync(join(lab, f))) execFileSync('chmod', ['+x', join(lab, f)]);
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
  2. npm install && npx playwright install chromium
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
  console.error('usage: lab.mjs init <dir> [--name "…"] | upgrade <dir> [--dry-run] | version');
  process.exit(2);
}
