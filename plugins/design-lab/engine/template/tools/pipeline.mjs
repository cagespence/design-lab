#!/usr/bin/env node
// Per-direction deterministic post-build pipeline: collapses the orchestrator's multi-command
// capture -> craft check chain into one idempotent command, so fast
// directions never sit idle waiting on slower siblings.
//
//   node tools/pipeline.mjs post-build <stage|dir> [--only id,id] [--states id,id | --frames id,id] [--round N] [--dark] [--profiles] [--no-jev] [--mock]
//   node tools/pipeline.mjs status
//
// --only picks directions. --states and --frames pick screens inside them: only those are captured and checked.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, readJson, rel, writeJson } from './lib.mjs';
import { NOT_DIRECTIONS, inLive, pickFrames, pickStates } from './captures.mjs';

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const has = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
const onlyFlag = flag('--only');
const screensFlag = flag('--states') ?? flag('--frames');
const screens = screensFlag ? screensFlag.split(',').map((s) => s.trim()).filter(Boolean) : null;
const round = Number(flag('--round', '0'));
const dark = has('--dark');
const profiles = has('--profiles');
const noJev = has('--no-jev');
const mock = has('--mock');
const [cmd, target] = argv;

function runNode(script, args) {
  const r = spawnSync(process.execPath, [join(LAB, 'tools', script), ...args], { cwd: LAB, encoding: 'utf8' });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.status ?? 1;
}

const isDirArtifact = (d) =>
  existsSync(join(d, 'app/index.html')) || existsSync(join(d, 'states.json')) || existsSync(join(d, 'meta.json'));

function metaIdOf(d) {
  try { return readJson(join(d, 'meta.json')).id ?? null; } catch { return null; }
}

function findDirs(t) {
  const only = onlyFlag ? new Set(onlyFlag.split(',').map((s) => s.trim()).filter(Boolean)) : null;
  for (const c of [resolve(LAB, t), resolve(t)]) {
    if (existsSync(c) && statSync(c).isDirectory() && isDirArtifact(c)) {
      return [c];
    }
  }
  const base = existsSync(resolve(LAB, 'stages', t)) ? resolve(LAB, 'stages', t) : resolve(LAB, t);
  if (inLive(base) || !existsSync(base) || !statSync(base).isDirectory()) return []; // a live copy is named in full, never scanned for
  const out = [];
  for (const entry of readdirSync(base).sort()) {
    if (NOT_DIRECTIONS.has(entry)) continue;
    const p = join(base, entry);
    if (!statSync(p).isDirectory()) continue;
    if (isDirArtifact(p)) {
      const mid = metaIdOf(p);
      if (!only || only.has(entry) || (mid && only.has(mid))) out.push(p);
    } else {
      // Container directory (e.g. stages/F3/<winner>/{r0,take-1,...}): descend 1 level.
      for (const child of readdirSync(p).sort()) {
        if (NOT_DIRECTIONS.has(child)) continue;
        const cp = join(p, child);
        if (!statSync(cp).isDirectory() || !isDirArtifact(cp)) continue;
        const mid = metaIdOf(cp);
        if (!only || only.has(child) || only.has(`${entry}/${child}`) || (mid && only.has(mid))) out.push(cp);
      }
    }
  }
  return out;
}

if (cmd === 'status') {
  process.exit(runNode('check.mjs', argv.slice(1)));
}

if (cmd !== 'post-build' || !target) {
  console.error('usage: pipeline.mjs post-build <stage|dir> [--only id,id] [--states id,id | --frames id,id] [--round N] [--dark] [--profiles] [--no-jev] [--mock] | status');
  process.exit(2);
}

let dirs = findDirs(target);
if (!dirs.length) {
  console.error(`No direction folders found for "${target}".`);
  process.exit(1);
}
const modeOf = (d) => (existsSync(join(d, 'states.json')) || existsSync(join(d, 'app/index.html')) ? 'states' : 'frames');
// Which of the asked-for screens each folder has. An id nobody has is a mistake, not nothing to do.
const screensIn = new Map();
if (screens) {
  const known = [];
  for (const d of dirs) {
    const p = modeOf(d) === 'frames' ? pickFrames(d, screens) : existsSync(join(d, 'states.json')) ? pickStates(readJson(join(d, 'states.json')), screens) : { unknown: screens, known: [] };
    known.push(...p.known);
    screensIn.set(d, screens.filter((x) => !p.unknown.includes(x)));
  }
  const nobody = screens.filter((x) => ![...screensIn.values()].some((l) => l.includes(x)));
  if (!screens.length || nobody.length) {
    console.error(`No screen called ${nobody.join(', ') || '(nothing named)'} in "${target}". There are: ${known.join(', ')}`);
    process.exit(2);
  }
  dirs = dirs.filter((d) => screensIn.get(d).length);
}

const summary = [];
for (const d of dirs) {
  const id = basename(d);
  const mode = modeOf(d);
  const these = screens ? screensIn.get(d).join(',') : null;
  console.log(`\n── pipeline post-build: ${rel(d)} (${mode}) ──`);
  const capArgs = [mode, d, ...(these ? ['--only', these] : []), ...(dark && mode === 'states' ? ['--dark'] : []), ...(profiles && mode === 'states' ? ['--profiles'] : [])];
  const capExit = runNode('capture.mjs', capArgs);

  const qa = existsSync(join(d, 'captures/qa.json')) ? readJson(join(d, 'captures/qa.json')) : [];
  const craftArgs = [
    'check', d, '--round', String(round),
    ...(these ? ['--screens', these] : []),
    ...(dark ? ['--dark'] : []),
    ...(profiles && mode === 'states' ? ['--profiles'] : []),
    ...(noJev ? ['--no-jev'] : []),
    ...(mock ? ['--mock'] : []),
  ];
  const craftExit = existsSync(join(d, 'captures/manifest.json')) ? runNode('craft.mjs', craftArgs) : 1;
  const craftOpen = existsSync(join(d, 'craft-check.json')) ? (readJson(join(d, 'craft-check.json')).to_fix ?? []).length : 0;

  summary.push({
    id,
    dir: rel(d),
    mode,
    capture_ok: capExit === 0,
    qa_issues: qa.length,
    craft_exit: craftExit,
    craft_to_fix: craftOpen,
    ready: capExit === 0 && qa.length === 0 && craftExit === 0 && craftOpen === 0,
  });
}

const reportPath = join(LAB, 'stages/tmp', `pipeline-${target.replace(/[^\w-]+/g, '-')}.json`);
writeJson(reportPath, { ran_at: new Date().toISOString(), target, round, results: summary });

const needQa = summary.filter((s) => !s.capture_ok || s.qa_issues > 0);
const stepFailed = summary.filter((s) => !s.capture_ok || s.craft_exit !== 0);
const needCraft = summary.filter((s) => s.craft_to_fix > 0);
const ready = summary.filter((s) => s.ready);
console.log(`\nPipeline summary: ${ready.length}/${summary.length} ready.`);
if (needQa.length) console.log(`  Needs QA/capture fix: ${needQa.map((s) => `${s.id} (${s.qa_issues} qa)`).join(', ')}`);
if (stepFailed.length) console.log(`  Step failed: ${stepFailed.map((s) => `${s.id} (capture=${s.capture_ok ? 0 : 1}, craft=${s.craft_exit})`).join(', ')}`);
if (needCraft.length) console.log(`  Needs craft-fix r${round + 1}: ${needCraft.map((s) => `${s.id} (${s.craft_to_fix} findings)`).join(', ')} → node tools/jobs.mjs craft-fix ${target} --round ${round + 1}`);
process.exitCode = needQa.length || stepFailed.length ? 1 : 0;
