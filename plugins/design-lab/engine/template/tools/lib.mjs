import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAB = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const writeJson = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v, null, 2)); };
export const ensureDir = (p) => { mkdirSync(p, { recursive: true }); return p; };
export const rel = (p) => relative(LAB, p).split('\\').join('/');

// The lab's settings. lab.json is written at intake and edited by the orchestrator.
export const CONFIG = existsSync(join(LAB, 'lab.json')) ? readJson(join(LAB, 'lab.json')) : {};

// What each gate asks. A lab from version 2 keeps its lab.json, but a question it never reworded was about
// that version's gates, so it reads as this version's.
const ASKS = {
  F0: ['Which one or two ideas should we build, and which parts of the others? Looks come later.', 'React to anything you see. Pick one to build when you are ready, or ask for four more.'],
  sculpt: ['Which prototype should we carry on with? Use them, flip the variations, and say what to keep.', 'Use it and say what you think. Changes show up here while you carry on.'],
  harden: ['Does the full prototype work for every scenario? This is the last look before the visual design.', 'Every screen is here now. Sign off when it is right, or say what is not.'],
};
for (const [stage, [was, now]] of Object.entries(ASKS)) if (CONFIG.feedback_levels?.[stage]?.ask === was) CONFIG.feedback_levels[stage].ask = now;

// The live rounds: how long a note must sit still before it is read, how often someone new looks, and how
// many versions a doubt gets (lab.json "live").
export const LIVE = { settle_seconds: 4, fresh_eyes_every: 3, options: 2, ...CONFIG.live };

// Extra steps that are off unless the lab turns them on (lab.json "extras", runbook/extras.md).
export const EXTRAS = { visual_gate: false, polish_takes: 0, rivals: false, ...CONFIG.extras };

// Viewports every artifact is built, captured and walked at. The first one is the default.
export const VIEWPORTS = CONFIG.viewports ?? { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, mobile: true } };
export const DEFAULT_VIEWPORT = Object.keys(VIEWPORTS)[0];
export function viewportOptions(name) {
  const v = VIEWPORTS[name] ?? VIEWPORTS[DEFAULT_VIEWPORT];
  const mobile = v.mobile ?? v.width < 600;
  return { viewport: { width: v.width, height: v.height }, isMobile: mobile, hasTouch: mobile };
}

// Optional Tier 1 System 1 decision models (lab.json "decisions"): opt-in, off by default.
const DECISION_DEFAULTS = { enabled: false, providers: 'auto', keychain: true, gemini_resolution: 'medium', thresholds: { fail: 0.75, uncertain_low: 0.40, split: 0.30 } };
const rawDecisions = CONFIG.decisions && typeof CONFIG.decisions === 'object' ? CONFIG.decisions : {};
export const DECISIONS = {
  ...DECISION_DEFAULTS,
  ...rawDecisions,
  thresholds: { ...DECISION_DEFAULTS.thresholds, ...(rawDecisions.thresholds && typeof rawDecisions.thresholds === 'object' ? rawDecisions.thresholds : {}) },
};

export const REFS = join(LAB, 'references');
export const SAMPLE_DATA = join(LAB, 'data/sample-data.json');

// ---- Model families ----
// Claude always runs: it orchestrates and runs browser tasks (walks, interrogate, capture).
// Other CLI families (codex, gemini via agy, or custom adapters) now participate across ALL build
// and review stages — including sculpt, variations, visual directions and F3 takes — because the
// orchestrator's tools/pipeline.mjs runs capture.mjs + craft checks outside their sandbox.
export const ADAPTERS = {
  codex: {
    command: 'codex',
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
    command: 'agy',
    judge: ['-p', '{prompt}', '--output-format', 'json', '{model_args}', '{effort_args}'],
    work: ['-p', '{prompt}', '--mode', 'auto', '--sandbox', '--dangerously-skip-permissions', '--output-format', 'json', '{model_args}', '{effort_args}'],
    model_args: ['--model', '{model}'],
    effort_args: ['--effort', '{effort}'],
    strip_model_effort_suffix: true,
    image_args: null,
    output: 'json:response',
    cwd: '{lab}',
    version: ['--version'],
    model: 'gemini-4-neon',
    effort: 'high',
    concurrency: 4,
    judge_concurrency: 8,
    guard_hook: '.agents/hooks.json',
    model_prefix: 'gemini-',
  },
};
ADAPTERS.antigravity = ADAPTERS.gemini;

function normalizeFamilies(raw = {}) {
  const out = { claude: { name: 'claude', runner: 'workflow', browser: true } };
  for (const [name, value] of Object.entries(raw)) {
    if (name === 'claude' || value === false || value == null || value?.enabled === false) continue;
    const own = value === true ? {} : value;
    const base = ADAPTERS[name] ?? {};
    const model = own.model !== undefined ? own.model : name === 'codex' && CONFIG.codex_model ? CONFIG.codex_model : base.model ?? null;
    const concurrency = own.concurrency ?? base.concurrency ?? 4;
    const judge_concurrency = own.judge_concurrency ?? (own.concurrency != null ? own.concurrency : base.judge_concurrency ?? concurrency);
    out[name] = { name, runner: 'cli', browser: false, timeout_minutes: 30, ...base, ...own, model, concurrency, judge_concurrency };
  }
  return out;
}

export const FAMILIES = normalizeFamilies(CONFIG.families);
export const FAMILY_NAMES = Object.keys(FAMILIES);
export const OTHER_FAMILIES = FAMILY_NAMES.filter((f) => f !== 'claude');
export const familyOr = (wanted) => (wanted && FAMILIES[wanted] ? wanted : 'claude');
export const nthFamily = (i) => FAMILY_NAMES[i % FAMILY_NAMES.length];
export const nthOther = (i) => (OTHER_FAMILIES.length ? OTHER_FAMILIES[i % OTHER_FAMILIES.length] : 'claude');
export const familyLabel = (f) => (f ? f[0].toUpperCase() + f.slice(1) : f);

// Scenarios come from brief/people-and-scenarios.md:
// | # | Person | Entry | Goal | Success | Title |
export function scenarios() {
  const p = join(LAB, 'brief/people-and-scenarios.md');
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8').split('\n')
    .map((l) => l.match(/^\|\s*(\d+)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|(?:([^|]*)\|)?/))
    .filter(Boolean)
    .map((m) => ({
      n: Number(m[1]),
      id: `s${m[1].padStart(2, '0')}`,
      person: m[2].trim(),
      person_key: m[2].trim().replace(/\s*\([^)]*\)\s*/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'person',
      entry: m[3].trim(),
      goal: m[4].trim(),
      success: m[5].trim(),
      title: m[6]?.trim() || null, // the short name on the board; labs from before it have none
    }));
}

export function heroScenarios() {
  const want = (CONFIG.owner_scenarios ?? []).map(Number).filter(Boolean);
  const all = scenarios();
  return want.length ? all.filter((s) => want.includes(s.n)) : all;
}

// Group scenarios by person (stripping viewport parentheticals like "(phone)") for grouped persona walks.
export function scenariosByPerson(list = scenarios()) {
  const map = new Map();
  for (const s of list) {
    const key = s.person_key;
    if (!map.has(key)) map.set(key, { key, name: s.person.replace(/\s*\([^)]*\)\s*/g, '').trim() || s.person, scenarios: [] });
    map.get(key).scenarios.push(s);
  }
  return [...map.values()];
}

// Tracks scale the loop to the bet (lab.json "track"): how many ideas are written and by how many writers, how
// many are drawn first and next, and how many versions a doubt gets. The fields after `options` size the extras
// (all lenses at once, critics, walks, polish takes), which only run when asked for.
export const TRACKS = {
  full:     { probes: true,  ideas: 36, writers: 6, first: 4, next: 4, options: 2, lenses: 12, keep: { F0: 2, sculpt: 1 }, polish_takes: 3, walks: 'all',  critics: ['simplifier', 'power-user', 'first-time-user'] },
  standard: { probes: true,  ideas: 24, writers: 4, first: 4, next: 4, options: 2, lenses: 8,  keep: { F0: 2, sculpt: 1 }, polish_takes: 2, walks: 'all',  critics: ['simplifier', 'power-user'] },
  quick:    { probes: false, ideas: 12, writers: 4, first: 4, next: 0, options: 2, lenses: 4,  keep: { F0: 1, sculpt: 1 }, polish_takes: 2, walks: 'hero', critics: ['simplifier'] },
};
export const TRACK_NAME = TRACKS[CONFIG.track] ? CONFIG.track : 'full';
export const TRACK = TRACKS[TRACK_NAME];

export const AGENT_ROLES = {
  listener: ['live-listen.md'],
  reviewer: ['ideas.md', 'pick-different.md', 'audit.md', 'critic.md', 'synthesize.md', 'interrogate-static.md', 'reality-check.md'],
  walker: ['one-check.md', 'live-fresh.md', 'walker.md', 'interrogate.md', 'reproduce.md'],
  builder: [
    'framing-probe.md', 'draw-idea.md', 'live-build.md', 'live-riff.md', 'generate-F0.md', 'build-sculpt.md', 'build-variations.md',
    'subtract.md', 'build-harden.md', 'visual-direction.md', 'build-F3.md',
    'polish-F3.md', 'craft-fix.md', 'fix-defects.md', 'make-sample-data.md', 'handoff.md',
  ],
};
export const AGENT_PREFIX = CONFIG.claude_agents === undefined || CONFIG.claude_agents === 'design-lab-v2' ? 'design-lab' : CONFIG.claude_agents || null; // -v2: its old name
export const roleFor = (promptFile) => Object.keys(AGENT_ROLES).find((r) => AGENT_ROLES[r].includes(promptFile)) ?? null;

export function allLenses() {
  const p = join(LAB, 'lenses.json');
  if (!existsSync(p)) return [];
  return readJson(p).lenses ?? [];
}

export function lensById(id) {
  return allLenses().find((l) => l.id === id) ?? null;
}

// Active F0 lenses for this lab: skip "off": true, pick one per kind first when track wants fewer.
export function activeLenses() {
  const on = allLenses().filter((l) => !l.off);
  const want = Number(CONFIG.stages?.F0?.lenses) || TRACK.lenses;
  if (on.length <= want) return on;
  const seen = new Set();
  const first = on.filter((l) => !seen.has(l.kind) && seen.add(l.kind));
  const rest = on.filter((l) => !first.includes(l));
  const picked = new Set([...first, ...rest].slice(0, want));
  return on.filter((l) => picked.has(l));
}

// ---- Ideas (tools/ideas.mjs, jobs.mjs) ----
export const POOL = join(LAB, 'stages/ideas/pool.json');
export const CHOSEN = join(LAB, 'stages/ideas/chosen.json');
export const lensOf = (idea) => allLenses().find((l) => l.id === idea?.lens || l.name === idea?.lens) ?? null;
export const conceptId = (n, slug) => `f0-${String(n).padStart(2, '0')}-${slug}`;
// The first concepts, in the order they were chosen: [{ id, idea }]. The folder is stages/F0/<id>.
export function chosenConcepts() {
  try { return (parseLooseJson(readFileSync(CHOSEN, 'utf8')).chosen ?? []).map((c, i) => ({ id: conceptId(i + 1, c.slug), idea: c.id, name: c.name })); } catch { return []; }
}
// Every concept drawn or being drawn, with what the lab knows of where it came from (idea.json).
export function concepts() {
  const base = join(LAB, 'stages/F0');
  if (!existsSync(base)) return [];
  const read = (p) => { try { return readJson(p); } catch { return null; } };
  return readdirSync(base).filter((d) => d !== 'review' && statSync(join(base, d)).isDirectory()).sort()
    .map((id) => ({ id, dir: join(base, id), meta: read(join(base, id, 'meta.json')), idea: read(join(base, id, 'idea.json')), drawn: existsSync(join(base, id, 'frames')) }));
}
// How alike two short texts are, 0 to 1, by the words that carry meaning.
const SMALL = new Set('a an and are as at be but by for from has have i in into is it its like of on or our so that the their them then they this to up was what when where which who with you your'.split(' '));
export const wordsOf = (t) => new Set(String(t ?? '').toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => !SMALL.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, '')) ?? []);
export function alike(a, b) {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both ? both / (x.size + y.size - both) : 0;
}

// Standing craft rule exemptions for one direction: its meta.json, and the lens its idea came from. A concept
// keeps its id all the way through, so stages/F0/<id>/idea.json answers for the prototype too.
export function craftExemptionsFor(dir) {
  const out = new Set();
  const abs = resolve(LAB, dir);
  let meta = {};
  try { meta = readJson(join(abs, 'meta.json')); } catch { /* optional */ }
  for (const r of meta.craft_exemptions ?? []) out.add(r);
  for (const id of new Set([basename(abs), meta.id, meta.direction])) {
    if (!id) continue;
    try {
      const idea = readJson(join(LAB, 'stages/F0', id, 'idea.json'));
      for (const r of idea.craft_exemptions ?? []) out.add(r);
      return [...out];
    } catch { /* drawn from a lens, not from a written idea */ }
  }
  const strippedId = String(meta.id ?? '').replace(/-(r\d+|take-\d+)$/, '');
  const lens =
    lensById(meta.id ?? basename(abs))
    ?? (meta.direction ? lensById(meta.direction) : null)
    ?? (strippedId ? lensById(strippedId) : null)
    ?? lensById(basename(dirname(abs)));
  for (const r of lens?.craft_exemptions ?? []) out.add(r);
  return [...out];
}

export function activeCritics() {
  const configured = Array.isArray(CONFIG.critics) && CONFIG.critics.length ? CONFIG.critics : TRACK.critics;
  const dir = join(LAB, 'critics');
  if (!existsSync(dir)) return [];
  const avail = new Set(readdirSync(dir).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => f.replace('.md', '')));
  return configured.filter((c) => avail.has(c));
}

export function parseLooseJson(text) {
  const raw = String(text ?? '');
  try { const all = JSON.parse(raw); if (all && typeof all === 'object') return all; } catch { /* words around it */ }
  for (const m of raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    const body = m[1].trim();
    if (!body) continue;
    try {
      return JSON.parse(body);
    } catch {
      const s = body.indexOf('{');
      const e = body.lastIndexOf('}');
      if (s >= 0 && e >= s) {
        try { return JSON.parse(body.slice(s, e + 1)); } catch { /* try next fence */ }
      }
    }
  }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object found');
  return JSON.parse(raw.slice(start, end + 1));
}

export function listFiles(dir, test = () => true, skip = new Set(['captures', 'node_modules', 'packs', 'scratch', 'craft'])) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!skip.has(name)) out.push(...listFiles(p, test, skip)); }
    else if (test(p)) out.push(p);
  }
  return out.sort();
}

export function shuffle(items, seedText) {
  let h = createHash('sha256').update(seedText).digest().readUInt32LE(0) || 1;
  const rnd = () => ((h = (h ^ (h << 13)) >>> 0, h = (h ^ (h >>> 17)) >>> 0, h = (h ^ (h << 5)) >>> 0) / 4294967296);
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function playwright() {
  const raw = process.env.PLAYWRIGHT_FROM ?? CONFIG.playwright_from ?? join(LAB, 'package.json');
  const candidates = [...new Set([resolve(LAB, raw), resolve(process.cwd(), raw)])];
  for (const from of candidates) {
    if (!existsSync(from)) continue;
    const require = createRequire(from);
    for (const name of ['playwright', '@playwright/test']) {
      try { return require(name); } catch { /* try next */ }
    }
  }
  throw new Error('Playwright not found. Run `npm install` in the lab, or set PLAYWRIGHT_FROM to a package.json that depends on playwright.');
}

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
};
export async function serve(root) {
  const realRoot = realpathSync(resolve(root));
  const insideRoot = (p) => {
    const r = relative(realRoot, p);
    return r === '' || (!r.startsWith('..') && !isAbsolute(r));
  };
  const server = createServer((req, res) => {
    let decoded;
    try {
      decoded = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    if (decoded.includes('\0')) {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    const candidate = resolve(realRoot, decoded.replace(/^\/+/, ''));
    if (!insideRoot(candidate)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    try {
      let file = realpathSync(candidate);
      if (!insideRoot(file)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (statSync(file).isDirectory()) {
        file = realpathSync(join(file, 'index.html'));
        if (!insideRoot(file)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// Group key for a capture id: the scenario (s01..s99), an edge route, or "sketch".
export function groupOf(id) {
  const m = id.match(/-(s\d\d)(?:-|$)/) ?? id.match(/(edge-[a-z0-9]+)/);
  return m ? m[1] : 'sketch';
}
