// Run jobs on the model families other than Claude, through each family's command-line tool, and
// wait for all of them.
//
//   node tools/family-batch.mjs <jobs.json>
//   node tools/family-batch.mjs --one <family> <judge|work> <dir> <outFile> "<prompt>"
//
// jobs.json is what tools/jobs.mjs writes: [{ family, mode: "judge"|"work", dir, out, prompt, label?,
// images? }], paths relative to the lab or absolute. lab.json "families" says how to run each family
// (see the adapters in tools/lib.mjs). Families run side by side, each `concurrency` jobs at a time.
//
// A judge is read-only and sees `images` when the job lists them, else every image under `dir`. A
// worker writes only in `dir` (as far as the family's sandbox allows). The final message lands in
// `out`, the command and its output in `out.log`, and the exit code in `out.done` (124: timed out).
// Jobs whose `out.done` holds 0 are skipped, so a batch can run again after a failure.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { FAMILIES, LAB, listFiles, parseLooseJson, readJson, rel } from './lib.mjs';

const MAX_IMAGES = 40;
const IMAGE = /\.(png|webp|jpe?g)$/i;
const abs = (p) => resolve(LAB, p);
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));

const EFFORT_SUFFIX = /-(none|low|medium|high|xhigh|max)$/;

function resolveModelAndEffort(fam, jobEffort) {
  const rawModel = fam.model ?? '';
  const suffix = fam.strip_model_effort_suffix ? rawModel.match(EFFORT_SUFFIX) : null;
  if (jobEffort && fam.effort_args?.length) {
    return { model: suffix ? rawModel.slice(0, -suffix[0].length) : rawModel, effort: jobEffort };
  }
  if (!suffix && fam.effort && fam.effort_args?.length) {
    return { model: rawModel, effort: fam.effort };
  }
  return { model: rawModel, effort: '' };
}

function argsFor(fam, mode, vars, images) {
  const out = [];
  for (const a of fam[mode] ?? []) {
    if (a === '{model_args}') { if (vars.model) out.push(...(fam.model_args ?? []).map((x) => fill(x, vars))); }
    else if (a === '{effort_args}') { if (vars.effort) out.push(...(fam.effort_args ?? []).map((x) => fill(x, vars))); }
    else if (a === '{image_args}') { for (const image of images) out.push(...(fam.image_args ?? []).map((x) => fill(x, { ...vars, image }))); }
    else out.push(fill(a, vars));
  }
  return out;
}

async function runJob(job) {
  const out = abs(job.out);
  const done = `${out}.done`;
  const logFile = `${out}.log`;
  mkdirSync(dirname(out), { recursive: true });
  if (existsSync(out) && existsSync(done) && readFileSync(done, 'utf8').trim() === '0') return 'skipped (already done)';
  rmSync(done, { force: true });
  const log = (text) => appendFileSync(logFile, text);
  writeFileSync(logFile, '');
  const finish = (code, why) => { if (why) log(`\n[family-batch] ${why}\n`); writeFileSync(done, `${code}\n`); return code; };

  const fam = FAMILIES[job.family];
  if (!fam || fam.runner !== 'cli') return finish(2, `family "${job.family}" is not a command-line family that's on in lab.json`);
  const mode = job.mode ?? 'judge';
  if (!Array.isArray(fam[mode])) return finish(2, `lab.json families.${job.family} has no "${mode}" arguments`);
  const dir = abs(job.dir);

  let images = [];
  if (mode === 'judge') {
    images = Array.isArray(job.images)
      ? job.images.map(abs)
      : listFiles(dir, (p) => IMAGE.test(p), new Set(['node_modules', '.git', 'craft', 'scratch']));
    if (images.length > MAX_IMAGES) { log(`[family-batch] ${images.length} images; the judge sees the first ${MAX_IMAGES}\n`); images = images.slice(0, MAX_IMAGES); }
  }
  let prompt = job.prompt;
  if (images.length && !fam.image_args) {
    const note = job.image_note ?? 'The images for this task. Open and look at every one with your file-reading tool:';
    prompt += `\n\n${note}\n${images.map((i) => `- ${i}`).join('\n')}`;
  }
  const { model, effort } = resolveModelAndEffort(fam, job.effort ?? null);
  const vars = { dir, out, lab: LAB, prompt, model, effort };
  const argv = argsFor(fam, mode, vars, images);
  const cwd = fill(fam.cwd ?? '{dir}', vars);
  log(`$ ${fam.command} ${argv.map((a) => (a === prompt ? '"<prompt>"' : JSON.stringify(a))).join(' ')}\n  (cwd ${cwd}, ${images.length} image(s))\n\n`);

  const capture = (fam.output ?? 'file') !== 'file';
  const stdoutChunks = [];
  let timedOut = false;
  // DESIGN_LAB_MODE tells a family's own guard hook (.agents/agy-guard.mjs) whether this is a judge.
  const child = spawn(fam.command, argv, { cwd, env: { ...process.env, DESIGN_LAB_MODE: mode, DESIGN_LAB: LAB }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => { if (capture) stdoutChunks.push(d); log(d); });
  child.stderr.on('data', (d) => log(d));
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), 10_000).unref();
  }, (fam.timeout_minutes ?? 30) * 60_000);
  const code = await new Promise((ok) => {
    child.on('error', (e) => { log(`\n${e.message}\n`); ok(127); });
    child.on('close', (c) => ok(c ?? 1));
  });
  clearTimeout(timer);
  if (timedOut) return finish(124, `stopped after ${fam.timeout_minutes ?? 30} minutes (timeout_minutes)`);
  if (code !== 0) return finish(code, `${fam.command} exited ${code}`);

  const stdout = capture ? Buffer.concat(stdoutChunks).toString('utf8') : '';
  if (fam.output === 'stdout') writeFileSync(out, stdout);
  else if (fam.output?.startsWith('json:')) {
    const field = fam.output.slice(5);
    let value;
    try { value = field.split('.').reduce((o, k) => o?.[k], parseLooseJson(stdout)); } catch (e) { return finish(1, `stdout is not JSON: ${e.message}`); }
    if (typeof value !== 'string') return finish(1, `the JSON output has no "${field}" text`);
    writeFileSync(out, value);
  }
  if (!existsSync(out)) return finish(1, 'the tool exited 0 but wrote no output');
  if (mode === 'judge' && out.endsWith('.json')) {
    try {
      const parsed = parseLooseJson(readFileSync(out, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        rmSync(out, { force: true });
        return finish(1, 'judge output is not a JSON object');
      }
      writeFileSync(out, `${JSON.stringify(parsed, null, 2)}\n`);
    } catch (e) {
      rmSync(out, { force: true });
      return finish(1, `judge output is not valid JSON: ${e.message}`);
    }
  }
  return finish(0);
}

const args = process.argv.slice(2);
let jobs;
if (args[0] === '--one') {
  const [, family, mode, dir, out, prompt] = args;
  if (!prompt) { console.error('usage: family-batch.mjs --one <family> <judge|work> <dir> <outFile> "<prompt>"'); process.exit(2); }
  jobs = [{ family, mode, dir, out, prompt, label: `${family} ${mode}` }];
} else {
  if (!args[0]) { console.error('usage: family-batch.mjs <jobs.json> | --one <family> <mode> <dir> <out> "<prompt>"'); process.exit(2); }
  jobs = readJson(resolve(args[0]));
}

const results = [];
const byFamily = {};
for (const j of jobs) (byFamily[j.family] ??= []).push(j);
await Promise.all(Object.entries(byFamily).map(async ([family, list]) => {
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const job = list[next++];
      const label = job.label ?? `${family} ${rel(abs(job.out))}`;
      const started = Date.now();
      const r = await runJob(job);
      const mins = ((Date.now() - started) / 60000).toFixed(1);
      const status = typeof r === 'string' ? r : r === 0 ? `ok in ${mins} min` : `failed (exit ${r}) after ${mins} min, see ${rel(abs(job.out))}.log`;
      results.push({ family, label, status });
      console.log(`${label}: ${status}`);
    }
  };
  const famCfg = FAMILIES[family];
  const allJudge = list.every((j) => (j.mode ?? 'judge') === 'judge');
  const limit = allJudge ? (famCfg?.judge_concurrency ?? famCfg?.concurrency ?? 4) : (famCfg?.concurrency ?? 4);
  const n = Math.max(1, Math.min(limit, list.length));
  await Promise.all(Array.from({ length: n }, worker));
}));

const failed = results.filter((r) => r.status.startsWith('failed'));
const counts = Object.entries(byFamily).map(([f, l]) => `${f} ${l.length}`).join(', ');
console.log(`\n${jobs.length} job(s) (${counts}): ${jobs.length - failed.length} done, ${failed.length} failed.`);
process.exitCode = failed.length ? 1 : 0;
