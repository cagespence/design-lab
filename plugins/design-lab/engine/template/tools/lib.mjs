import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAB = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const writeJson = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2)); };
export const ensureDir = (p) => { mkdirSync(p, { recursive: true }); return p; };
export const rel = (p) => relative(LAB, p);

// The lab's settings. lab.json is written at intake and edited by the orchestrator.
export const CONFIG = existsSync(join(LAB, 'lab.json')) ? readJson(join(LAB, 'lab.json')) : {};
// Viewports every prototype is built, captured and walked at. The first one is the default.
// "mobile": true (or a width under 600) turns on touch and the mobile user agent.
export const VIEWPORTS = CONFIG.viewports ?? { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, mobile: true } };
export const DEFAULT_VIEWPORT = Object.keys(VIEWPORTS)[0];
export function viewportOptions(name) {
  const v = VIEWPORTS[name] ?? VIEWPORTS[DEFAULT_VIEWPORT];
  const mobile = v.mobile ?? v.width < 600;
  return { viewport: { width: v.width, height: v.height }, isMobile: mobile, hasTouch: mobile };
}
export const REFS = join(LAB, 'references');
export const SAMPLE_DATA = join(LAB, 'data/sample-data.json');

// ---- Model families ----
// Claude always runs: it orchestrates, and it runs every task that needs a browser. Other families
// run through their command-line tool. lab.json "families" turns them on:
//   "families": { "claude": true, "codex": true, "gemini": { "model": "<model id>" } }
// true uses the built-in adapter below; an object overrides any of its fields; false or a missing
// key turns the family off. A family with no built-in adapter needs "command", "judge" and "work".
//
// Adapter fields. Arguments are lists; placeholders: {dir} the job's folder, {out} the output file,
// {lab} the lab, {prompt} the prompt, {model}. {model_args} expands to model_args when a model is
// set, else to nothing; {image_args} expands to image_args once per image.
//   command      the executable
//   judge, work  arguments for a read-only judge job, and for a worker that writes in {dir}
//   model_args   how to pass the model
//   image_args   how to attach one image, or null: the prompt then lists the image paths and the
//                agent opens them with its own file tool
//   output       "file" (the tool writes {out}), "stdout", or "json:<field>" (stdout is JSON)
//   cwd          the folder the tool runs in
//   version      arguments that print the version, to check the tool is installed
//   concurrency  jobs at a time for this family (default 4)
//   timeout_minutes  a job is stopped after this long (default 30)
export const ADAPTERS = {
  codex: {
    command: 'codex',
    // read-only: the sandbox blocks every write. workspace-write: writes only inside {dir}.
    judge: ['exec', '--skip-git-repo-check', '{model_args}', '-s', 'read-only', '-C', '{dir}', '{image_args}', '-o', '{out}', '--', '{prompt}'],
    work: ['exec', '--skip-git-repo-check', '{model_args}', '-s', 'workspace-write', '-C', '{dir}', '-o', '{out}', '--', '{prompt}'],
    model_args: ['-m', '{model}'],
    image_args: ['-i', '{image}'],
    output: 'file',
    cwd: '{dir}',
    version: ['--version'],
    model: 'gpt-6.2-astra',
  },
  gemini: {
    command: 'gemini',
    // Headless, the default approval mode denies every write and shell tool. yolo approves them, and
    // --sandbox (Seatbelt on macOS, a container elsewhere) keeps writes inside the lab folder.
    judge: ['--approval-mode', 'default', '--output-format', 'json', '{model_args}', '-p', '{prompt}'],
    work: ['--approval-mode', 'yolo', '--sandbox', '--output-format', 'json', '{model_args}', '-p', '{prompt}'],
    model_args: ['-m', '{model}'],
    image_args: null,
    output: 'json:response',
    cwd: '{lab}',
    version: ['--version'],
    model: null,
  },
};

function normalizeFamilies(raw = {}) {
  const out = { claude: { name: 'claude', runner: 'workflow', browser: true } };
  for (const [name, value] of Object.entries(raw)) {
    if (name === 'claude' || value === false || value == null || value?.enabled === false) continue;
    const own = value === true ? {} : value;
    const base = ADAPTERS[name] ?? {};
    // lab.json "codex_model" is the older way to set the Codex model.
    const model = own.model !== undefined ? own.model : name === 'codex' && CONFIG.codex_model ? CONFIG.codex_model : base.model ?? null;
    out[name] = { name, runner: 'cli', browser: false, concurrency: 4, timeout_minutes: 30, ...base, ...own, model };
  }
  return out;
}

export const FAMILIES = normalizeFamilies(CONFIG.families);
// Every family that's on, Claude first, then in lab.json order.
export const FAMILY_NAMES = Object.keys(FAMILIES);
export const OTHER_FAMILIES = FAMILY_NAMES.filter((f) => f !== 'claude');
// A family that's off falls back to Claude.
export const familyOr = (wanted) => (wanted && FAMILIES[wanted] ? wanted : 'claude');
// Spread work across families in turn: nthFamily over every family, nthOther over the non-Claude
// ones (Claude when there are none), for a second opinion from a different family.
export const nthFamily = (i) => FAMILY_NAMES[i % FAMILY_NAMES.length];
export const nthOther = (i) => (OTHER_FAMILIES.length ? OTHER_FAMILIES[i % OTHER_FAMILIES.length] : 'claude');
export const familyLabel = (f) => (f ? f[0].toUpperCase() + f.slice(1) : f);

// rubrics/stages.json is built from rubrics/base.json and lab.json by tools/rubrics.mjs.
const stagesPath = join(LAB, 'rubrics/stages.json');
export const STAGES = existsSync(stagesPath) ? readJson(stagesPath).stages : new Proxy({}, {
  get(_, key) { if (typeof key === 'string' && /^F\d/.test(key)) throw new Error('rubrics/stages.json is missing. Run: node tools/rubrics.mjs'); return undefined; },
});

// Scenarios come from the table in brief/people-and-scenarios.md:
// | # | Person | Entry | Goal | Success |
export function scenarios() {
  const p = join(LAB, 'brief/people-and-scenarios.md');
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8').split('\n')
    .map((l) => l.match(/^\|\s*(\d+)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|/))
    .filter(Boolean)
    .map((m) => ({ n: Number(m[1]), id: `s${m[1].padStart(2, '0')}`, person: m[2].trim(), entry: m[3].trim(), goal: m[4].trim(), success: m[5].trim() }));
}

// Judges sometimes wrap JSON in fences or prose. Take the outermost object.
export function parseLooseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object found');
  return JSON.parse(text.slice(start, end + 1));
}

export function listFiles(dir, test = () => true, skip = new Set(['captures', 'node_modules', 'packs', 'scratch'])) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!skip.has(name)) out.push(...listFiles(p, test, skip)); }
    else if (test(p)) out.push(p);
  }
  return out.sort();
}

// Deterministic shuffle from a string seed, so a pack can be rebuilt exactly.
export function shuffle(items, seedText) {
  let h = createHash('sha256').update(seedText).digest().readUInt32LE(0) || 1;
  const rnd = () => ((h = (h ^ (h << 13)) >>> 0, h = (h ^ (h >>> 17)) >>> 0, h = (h ^ (h << 5)) >>> 0) / 4294967296);
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Playwright: from PLAYWRIGHT_FROM (a package.json path that depends on it), lab.json
// "playwright_from", or the lab's own node_modules (run `npm install` in the lab).
export function playwright() {
  const from = process.env.PLAYWRIGHT_FROM ?? CONFIG.playwright_from ?? join(LAB, 'package.json');
  const require = createRequire(resolve(LAB, from));
  for (const name of ['playwright', '@playwright/test']) {
    try { return require(name); } catch { /* try the next one */ }
  }
  throw new Error('Playwright not found. Run `npm install` in the lab, or set PLAYWRIGHT_FROM to a package.json that depends on playwright.');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
export async function serve(root) {
  const server = createServer((req, res) => {
    const path = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    try {
      const file = statSync(path).isDirectory() ? join(path, 'index.html') : path;
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// Group key for a capture id: the scenario (s01..s99), an edge route, or "sketch".
export function groupOf(id) {
  const m = id.match(/-(s\d\d)(?:-|$)/) ?? id.match(/(edge-[a-z0-9]+)/);
  return m ? m[1] : 'sketch';
}
