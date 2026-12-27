// End-to-end test of design-lab on throwaway labs, in four parts that run side by side:
//   1  syntax, packaging, init and upgrade (version 1 and version 2 labs)
//   2  the guards, for lab agents and for agy
//   3  the loop: probes, ideas, four drawn, four more, the pick, a prototype, live rounds, the check, sign-off, handoff
//   4  the extras: every older step that only runs when asked for, and the board on their gates
// The live rounds themselves are tested in test/live.mjs; here their files are written by hand.
//
//   PLAYWRIGHT_FROM=board-app/package.json node test/smoke.mjs [--only 1,3] [--keep]
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = join(REPO, 'plugins/design-lab/engine');
const VERSION = '3.0.0';
const keep = process.argv.includes('--keep');
const onlyAt = process.argv.indexOf('--only');
const parts = onlyAt < 0 ? ['1', '2', '3', '4'] : process.argv[onlyAt + 1].split(',');

// Each part has a lab of its own, so several run at once, each in its own process.
if (parts.length > 1) {
  const results = await Promise.all(parts.map((n) => new Promise((done) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--only', n, ...(keep ? ['--keep'] : [])], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('exit', (status) => { console.log(out.trimEnd()); done({ status, sum: out.match(/Summary: (\d+) passed, (\d+) failed/) }); });
  })));
  const [passed, failed] = [1, 2].map((i) => results.reduce((n, r) => n + Number(r.sum?.[i] ?? (i === 2 ? 1 : 0)), 0));
  console.log(`\nAll parts: ${passed} passed, ${failed} failed.`);
  process.exit(failed || results.some((r) => r.status) ? 1 : 0);
}

const ROOT = mkdtempSync(join(tmpdir(), 'design-lab-smoke-'));
const LAB = join(ROOT, 'lab');
const BIN = join(ROOT, 'bin');
const REFS_CACHE = join(ROOT, 'refs-cache');
const FAKE_REPO = join(ROOT, 'fake-product-repo');

const { CLAUDE_CODE_SESSION_ID: _session, ...parentEnv } = process.env;
const env = {
  ...parentEnv,
  PATH: `${BIN}:${parentEnv.PATH}`,
  PLAYWRIGHT_FROM: process.env.PLAYWRIGHT_FROM ? resolve(process.env.PLAYWRIGHT_FROM) : join(REPO, 'board-app/package.json'),
  DESIGN_LAB_REFS: REFS_CACHE,
};

const FAKE = (name) => `#!/usr/bin/env node
const fs = require('fs'); const path = require('path');
const argv = process.argv.slice(2);
if (argv[0] === '--version') { console.log('fake ${name} 1.0'); process.exit(0); }
const val = (f) => { const i = argv.indexOf(f); return i < 0 ? null : argv[i + 1]; };
const prompt = ${name === 'codex' ? "argv[argv.indexOf('--') + 1]" : "val('-p')"};
fs.appendFileSync(path.join(__dirname, 'calls-${name}.jsonl'), JSON.stringify({ argv: argv.map((a) => (a === prompt ? '<prompt>' : a)), cwd: process.cwd(), prompt }) + '\\n');
let answer = 'done';
const read = prompt.match(/Read the file (\\S+)\\. Reply/);
const make = prompt.match(/Create the file (\\S+) holding exactly the word (\\S+)\\./);
const writable = ${name === 'codex' ? "val('-s') === 'workspace-write'" : "argv.includes('--dangerously-skip-permissions')"};
if (read) answer = fs.readFileSync(read[1], 'utf8').trim();
else if (make && writable) fs.writeFileSync(make[1], make[2]);
else if (!writable) answer = JSON.stringify({ ok: true });
${name === 'codex' ? "fs.writeFileSync(val('-o'), answer);" : "console.log(JSON.stringify({ response: answer, stats: {} }));"}
`;

mkdirSync(BIN, { recursive: true });
mkdirSync(FAKE_REPO, { recursive: true });
writeFileSync(join(FAKE_REPO, 'README.md'), '# Existing Product\nAPI: /v1/rooms\n');
for (const [n, body] of [['codex', FAKE('codex')], ['agy', FAKE('agy')]]) {
  writeFileSync(join(BIN, n), body);
  chmodSync(join(BIN, n), 0o755);
}

let failures = 0;
let passes = 0;
let browser = null;
let boardProc = null;
const ok = (cond, what, detail = '') => {
  if (cond) { passes++; console.log(`  ok   ${what}`); }
  else { failures++; console.log(`  FAIL ${what}${detail ? `\n       ${detail}` : ''}`); }
};
const section = (t) => console.log(`\n${t}`);
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: LAB, env, encoding: 'utf8', ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r;
};
const node = (...args) => run(process.execPath, args);
const runAsync = (args) => new Promise((done) => {
  const p = spawn(process.execPath, args, { cwd: LAB, env });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('exit', (status) => done({ status, out }));
});
const tool = (name, ...args) => node(`tools/${name}`, ...args);
const W = (p, v) => { mkdirSync(dirname(join(LAB, p)), { recursive: true }); writeFileSync(join(LAB, p), typeof v === 'string' ? v : JSON.stringify(v, null, 2)); };
const R = (p) => JSON.parse(readFileSync(join(LAB, p), 'utf8'));
const has = (p) => existsSync(join(LAB, p));

const init = () => run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB, '--name', 'Rooms', '--no-git'], { cwd: ROOT });
const check = (dir = LAB) => JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { cwd: dir, allowFail: true, env: { ...env, DESIGN_LAB_SKIP_SESSION_CHECK: '1' } }).stdout);

// A lab with its brief written: meeting rooms, three scenarios, three model families (two of them fake).
function makeFixture() {
  const cfg = R('lab.json');
  Object.assign(cfg, {
    subject: 'meeting room booking and schedule coordination',
    generic_baseline: 'a calendar grid with a booking modal',
    track: 'full',
    owner_scenarios: [1, 2],
    first_class: [{ id: 'phone', name: 'Phone', definition: 'Designed for one hand on a phone.' }],
    edge_cases: ['no rooms free', 'no access to building'],
    constraints: ['at most 3 bookings per person per day'],
    families: { claude: true, codex: true, gemini: true },
    product_repo: FAKE_REPO,
    references: { source: 'folder', collection_id: null, library: REFS_CACHE, intent: 'smoke' },
    craft: { ...cfg.craft, product: 'Meeting room booking tool', audience: 'Office teams', content_note: 'Meeting titles and room capacities' },
  });
  W('lab.json', cfg);
  W('brief/frame.md', '# Rooms V2 — frame\n\n## Problem\nP1. People waste 10 minutes finding open rooms.\n');
  W('brief/spec.md', '# Rooms V2 — capability spec\n\n## Key concepts\nA room holds people for a time slot. A booking reserves a room.\n\n## Capabilities\n\n### 1. Finding & booking\n\n1.1 A person finds a free room that fits their group.\n1.2 A person books, moves or cancels their room.\n1.3 A person sees when no rooms fit or access is restricted.\n\n## Limits\nAt most 3 bookings per person per day.\n\n## Reading rules\n1. A room is free when no booking overlaps the requested range.\n');
  W('brief/people-and-scenarios.md', '# Rooms V2\n\n## People\n\n| Person | Relationship | Cares about |\n|---|---|---|\n| **Organizer** | Books rooms | Speed |\n| **Attendee** | Checks room | Clarity |\n\n## Scenarios\n\n| # | Person | Entry | Goal | Success |\n|---|---|---|---|---|\n| 1 | Organizer | Blank | Book a room for 6 people at 10 | Confirmed booking shown |\n| 2 | Organizer | Link | Move booking to another room | Updated room shown |\n| 3 | Attendee (phone) | Notification | Check room location | Room and floor visible |\n');
  W('references/areas.json', { areas: [{ id: 'finding', question: 'Inline availability vs timeline grid?' }, { id: 'booking', question: 'One-click book vs confirm sheet?' }] });
  W('data/sample-data.json', {
    _about: { lab: 'Rooms V2', today: '2026-12-19' },
    rooms: [{ id: 'r1', name: 'Fjord', capacity: 6, free: true }],
    profiles: {
      typical: { rooms: [{ id: 'r1', name: 'Fjord', capacity: 6, free: true }] },
      empty: { rooms: [] },
      stress: { rooms: Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, name: `Conference Room Ultra Long Name ${i} — Building North Wing`, capacity: 4 + (i % 12), free: i % 2 === 0 })) },
    },
  });

}

const makeProto = (stage, id, withProfiles = false, withSlots = true) => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:24px;font:15px system-ui;background:#fff;color:#111}
    @media(prefers-color-scheme:dark){body{background:#121316;color:#f3f4f6}}
    button{padding:8px 14px;border:1px solid #333;background:#fff;color:#111;cursor:pointer;height:36px}
    @media(prefers-color-scheme:dark){button{background:#1f232b;color:#f3f4f6;border-color:#555}}
    .row{display:flex;gap:8px;align-items:center}
  </style></head><body>
    <header data-var-slot="booking-confirm" data-var-slot-label="Booking flow" data-var-scope="global" class="row">
      <strong id="mode-lbl">One-click</strong>
      <button id="book-btn">Book Fjord</button>
    </header>
    <main data-main>
      <h1 id="title">Rooms</h1>
      <div id="status">Ready</div>
      <div id="list"></div>
    </main>
    <script>
      const PROFILES = {
        typical: [{ name: 'Fjord', cap: 6 }],
        empty: [],
        stress: Array.from({ length: 12 }, (_, i) => ({ name: 'Room ' + (i + 1) + ' North', cap: 4 + i }))
      };
      let activeProfile = 'typical';
      const ACTIVE_SLOTS = { 'booking-confirm': 'one-click' };
      function render() {
        const h = location.hash || '#s01-start';
        document.getElementById('title').textContent = h.includes('s02') ? 'Move booking' : 'Book a room';
        document.getElementById('mode-lbl').textContent = ACTIVE_SLOTS['booking-confirm'] === 'drawer' ? 'Confirm drawer' : 'One-click';
        const items = PROFILES[activeProfile] || [];
        document.getElementById('list').innerHTML = items.length
          ? items.map((r) => '<div>' + r.name + ' (' + r.cap + ')</div>').join('')
          : '<p>No rooms available</p>';
      }
      document.getElementById('book-btn').addEventListener('click', () => {
        document.getElementById('status').textContent = 'Confirmed: Fjord';
      });
      window.addEventListener('hashchange', render);
      window.gateScreen = () => (location.hash || '#s01-start') + ';profile=' + activeProfile;
      window.gateApplyScreen = (s) => { const m = String(s).match(/profile=(\\w+)/); if (m) activeProfile = m[1]; render(); };
      ${withSlots ? `
      window.gateSlots = () => [{
        id: 'booking-confirm', label: 'Booking flow', scope: 'global', active: ACTIVE_SLOTS['booking-confirm'],
        options: [{ id: 'one-click', label: 'One-click' }, { id: 'drawer', label: 'Confirm drawer' }]
      }];
      window.gateSetSlot = (sid, opt) => { ACTIVE_SLOTS[sid] = opt; render(); };` : ''}
      ${withProfiles ? `
      window.gateDataProfiles = () => ['typical', 'empty', 'stress'];
      window.gateSetDataProfile = (p) => { if (PROFILES[p]) { activeProfile = p; render(); } };` : ''}
      render();
    </script>
  </body></html>`;
  W(`stages/${stage}/${id}/app/index.html`, html);
  W(`stages/${stage}/${id}/meta.json`, { id, name: id, family: 'claude', one_liner: `${id} proto`, key_states: [`${id}-s01-start-desktop`], concept_count: 3, assumes: [] });
  W(`stages/${stage}/${id}/states.json`, [
    { id: `${id}-s01-start-desktop`, hash: '#s01-start', viewport: 'desktop', caption: 'Book a room' },
    { id: `${id}-s02-start-desktop`, hash: '#s02-start', viewport: 'desktop', caption: 'Move booking' },
  ]);
};


// ---------------------------------------------------------------- 1
async function packaging() {
  // ---------------------------------------------------------------- 1. Syntax & Packaging
  section('Syntax and packaging');
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const scripts = walk(ENGINE).filter((p) => /\.(mjs|js)$/.test(p));
  const bad = scripts.filter((p) => spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' }).status !== 0 && !p.endsWith('claude-batch.js'));
  ok(!bad.length, `${scripts.length} engine scripts pass node --check`, bad.join(', '));
  const wf = readFileSync(join(ENGINE, 'template/workflows/claude-batch.js'), 'utf8').replace('export const meta', 'const meta');
  let wfOk = true;
  try { new Function('args', 'phase', 'log', 'parallel', 'agent', `return (async () => { ${wf} })`); } catch (e) { wfOk = false; console.log(e.message); }
  ok(wfOk, 'workflows/claude-batch.js parses cleanly');
  const boardHtml = join(ENGINE, 'template/board/app/index.html');
  ok(existsSync(boardHtml) && /<script[^>]+src="[^"]+\.js"/.test(readFileSync(boardHtml, 'utf8')), 'built board ships in template/board/app');

  for (const f of ['.claude-plugin/marketplace.json', 'plugins/design-lab/.claude-plugin/plugin.json']) {
    const j = JSON.parse(readFileSync(join(REPO, f), 'utf8'));
    const ver = j?.version ?? j?.plugins?.[0]?.version;
    ok(j?.name === 'design-lab' && ver === VERSION, `${f} is valid JSON (design-lab @ ${VERSION})`);
  }
  for (const s of ['new', 'run']) {
    const md = readFileSync(join(REPO, `plugins/design-lab/skills/${s}/SKILL.md`), 'utf8');
    const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    ok(new RegExp(`^name: ${s}\\ndescription: .+`).test(fm), `skill ${s} has valid frontmatter`);
    if (s === 'run') ok(/^disable-model-invocation: true$/m.test(fm), 'skill run sets disable-model-invocation: true');
  }
  for (const a of ['builder', 'reviewer', 'walker', 'listener']) {
    const md = readFileSync(join(REPO, `plugins/design-lab/agents/${a}.md`), 'utf8');
    const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const tools = (fm.match(/^tools: (.+)$/m)?.[1] ?? '').split(/,\s*/);
    ok(new RegExp(`^name: ${a}$`, 'm').test(fm) && /^maxTurns: \d+/m.test(fm) && tools.includes('Read') && !tools.some((t) => /^mcp__|Browser|WebFetch/.test(t)) && (!['reviewer', 'listener'].includes(a) || !tools.includes('Bash')),
      `agent ${a} sets tools, model and maxTurns cleanly`);
  }

  const runbooks = readdirSync(join(ENGINE, 'template/runbook')).sort();
  ok(runbooks.join() === '0-probes.md,1-ideas.md,2-prototype.md,3-live.md,4-check.md,5-handoff.md,extras.md', 'the runbook has one file a phase, and the extras', runbooks.join());
  const checkSrc = readFileSync(join(ENGINE, 'template/tools/check.mjs'), 'utf8');
  ok([...checkSrc.matchAll(/'(runbook\/[\w-]+\.md)'/g)].every((m) => existsSync(join(ENGINE, 'template', m[1]))), 'every runbook file check.mjs names exists');
  // Every jobs.mjs command the runbook, the run skill and check.mjs name is one that jobs.mjs has.
  const jobsSrc = readFileSync(join(ENGINE, 'template/tools/jobs.mjs'), 'utf8');
  const named = [join(ENGINE, 'template/RUNBOOK.md'), join(ENGINE, 'template/tools/check.mjs'), ...runbooks.map((f) => join(ENGINE, 'template/runbook', f)), join(REPO, 'plugins/design-lab/skills/run/SKILL.md')]
    .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/jobs\.mjs ([a-z][\w-]+)/g)].map((m) => m[1]));
  const unknown = [...new Set(named)].filter((t) => !jobsSrc.includes(`task === '${t}'`));
  ok(named.length > 15 && !unknown.length, `all ${new Set(named).size} jobs.mjs commands the runbook names exist`, unknown.join(', '));

  // Verify v1 taste/calibration/scoring bloat is gone from template and every referenced prompt exists
  const removed = ['taste.md', 'tools/taste.mjs', 'tools/calibration.mjs', 'tools/score.mjs', 'tools/deliberation.mjs', 'tools/rubrics.mjs', 'rubrics/base.json'];
  ok(removed.every((p) => !existsSync(join(ENGINE, 'template', p))), 'removed legacy taste, calibration, scoring and rubric files');
  const libSrc = readFileSync(join(ENGINE, 'template/tools/lib.mjs'), 'utf8');
  const promptRefs = [...new Set([...libSrc.matchAll(/'([a-z0-9-]+\.md)'/gi)].map((m) => m[1]))];
  const missingPrompts = promptRefs.filter((f) => !existsSync(join(ENGINE, 'template/prompts', f)));
  ok(promptRefs.length >= 18 && !missingPrompts.length, `all ${promptRefs.length} prompts referenced in AGENT_ROLES exist`, missingPrompts.join(', '));
  const checkFiles = [
    ...walk(join(ENGINE, 'template/prompts')),
    ...walk(join(ENGINE, 'template/runbook')),
    ...walk(join(ENGINE, 'template/tools')),
    ...walk(join(REPO, 'plugins/design-lab/skills')),
    ...walk(join(REPO, 'plugins/design-lab/agents')),
  ].filter((p) => /\.(md|mjs|js)$/.test(p) && !p.endsWith('agents/judge.md')); // the judge is there for v1 labs
  const staleHits = [];
  for (const f of checkFiles) {
    const txt = readFileSync(f, 'utf8');
    const m = txt.match(/\b(taste\.md|taste-check|taste-fix|taste\.mjs|calibration\.mjs|score\.mjs|deliberation\.mjs|rubrics\.mjs|build-F1\.md|build-F2\.md)\b/);
    if (m) staleHits.push(`${f.replace(REPO + '/', '')}: ${m[1]}`);
  }
  ok(!staleHits.length, `zero stale v1 taste/calibration/scoring references across ${checkFiles.length} engine files`, staleHits.join('; '));

  section('Init and upgrade');
  run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB, '--name', 'Rooms', '--no-git'], { cwd: ROOT });
  ok(has('RUNBOOK.md') && has('runbook/0-probes.md') && has('runbook/5-handoff.md') && has('critics/simplifier.md') && has('lenses.json') && has('.engine.json'), 'init installs the template, critics and lenses');
  const refused = run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB], { cwd: ROOT, allowFail: true });
  ok(refused.status !== 0, 'init refuses non-empty directory');
  const upDry = run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'upgrade', LAB, '--dry-run'], { cwd: ROOT });
  ok(/Would upgrade/.test(upDry.stdout), 'upgrade --dry-run runs cleanly');

  // A lab from version 1: the new board and nothing else, unless it asks to move and stands where the two meet.
  const lab = (...a) => spawnSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), ...a], { cwd: ROOT, encoding: 'utf8' });
  const v1Lab = (name, gates) => {
    const dir = join(ROOT, name);
    lab('init', dir, '--no-git');
    const put = (p, v) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), typeof v === 'string' ? v : JSON.stringify(v)); };
    rmSync(join(dir, 'critics'), { recursive: true });
    put('RUNBOOK.md', 'version 1 runbook'); put('tools/taste.mjs', '// v1'); put('tools/board.mjs', '// v1 board'); put('board/app/assets/old.js', '// v1');
    put('.engine.json', { engine_version: '0.7.0', files: {} });
    for (const [id, stage, state] of gates) {
      put(`board/gates/${id}/gate.json`, { gate_id: id, stage });
      if (state === 'recorded') put(`stages/gates/${id}.json`, { gate_id: id });
      if (state === 'notes') put(`stages/gates/${id}.feedback.json`, { notes: [{ id: 'n1', text: 'Keep this' }] });
      if (state === 'opened') put(`stages/gates/${id}.feedback.json`, { notes: [] });
    }
    return { dir, up: (...a) => lab('upgrade', dir, ...a), at: (p) => join(dir, p), text: (p) => readFileSync(join(dir, p), 'utf8') };
  };
  const boardSrc = readFileSync(join(ENGINE, 'template/tools/board.mjs'), 'utf8');
  const meets = [['calibration', 'Calibration', 'recorded'], ['gate-1', 'F0', 'recorded'], ['gate-2', 'F1', 'opened']];
  const v1a = v1Lab('v1-board', meets);
  v1a.up('--dry-run');
  ok(v1a.text('tools/board.mjs') === '// v1 board' && existsSync(v1a.at('board/app/assets/old.js')), 'a v1 lab: upgrade --dry-run changes nothing');
  const v1aUp = v1a.up();
  const v1aRec = JSON.parse(v1a.text('.engine.json'));
  ok(v1aUp.status === 0 && v1a.text('tools/board.mjs') === boardSrc && !existsSync(v1a.at('board/app/assets/old.js')) && existsSync(v1a.at('board/app/index.html')), 'a v1 lab: upgrade brings the new board and clears the old one', v1aUp.stderr);
  ok(v1a.text('RUNBOOK.md') === 'version 1 runbook' && existsSync(v1a.at('tools/taste.mjs')) && !existsSync(v1a.at('critics')) && existsSync(v1a.at('board/gates/gate-2/gate.json')), 'a v1 lab: its loop and gates are left alone');
  ok(v1aRec.engine_version === '0.7.0' && v1aRec.board_version === VERSION && /--to-v3/.test(v1aUp.stdout), 'a v1 lab: still says version 1, and hears it could move');
  ok(walk(v1a.at('.engine-backup')).some((p) => p.endsWith('tools/board.mjs')), 'a v1 lab: what it had changed is backed up');
  ok(v1a.up().status === 0 && !/had changed/.test(v1a.up().stdout), 'a v1 lab: upgrading again finds nothing of its own to back up');
  // The board runs in a version 1 lab, next to that version's own tools: everything it imports has to come with it.
  const reach = (f, seen = new Set()) => { if (seen.has(f)) return seen; seen.add(f); for (const m of readFileSync(join(ENGINE, 'template/tools', f), 'utf8').matchAll(/from '\.\/([\w-]+\.mjs)'|import\('\.\/([\w-]+\.mjs)'\)/g)) reach(m[1] ?? m[2], seen); return seen; };
  const strangers = [...reach('board.mjs')].filter((f) => !v1a.text('.engine.json').includes(`"tools/${f}"`));
  ok(!strangers.length, 'a v1 lab: the new board comes with every tool it imports', strangers.join(', '));
  const v1aMove = v1a.up('--to-v3');
  ok(v1aMove.status === 0 && existsSync(v1a.at('stages/v1-gates/gate-2/board/gate.json')) && existsSync(v1a.at('stages/v1-gates/gate-2/gate-2.feedback.json')) && !existsSync(v1a.at('board/gates/gate-2')) && existsSync(v1a.at('stages/gates/gate-1.json')),
    '--to-v3 sets the open storyboard gate aside and keeps gate 1', v1aMove.stderr);
  ok(v1a.text('RUNBOOK.md') !== 'version 1 runbook' && readdirSync(v1a.at('critics')).length > 3 && JSON.parse(v1a.text('.engine.json')).engine_version === VERSION, '--to-v3 brings this loop and its critics');
  ok(v1a.up('--to-v3').status === 1, '--to-v3 on a lab past version 1 is refused');
  for (const [name, gates, why] of [
    ['v1-early', [['calibration', 'Calibration', 'recorded'], ['gate-1', 'F0', 'opened']], /isn't recorded yet/],
    ['v1-late', [['gate-1', 'F0', 'recorded'], ['gate-2', 'F1', 'recorded'], ['gate-3', 'F2', 'opened']], /gate-2 \(F1\) is recorded/],
    ['v1-noted', [['gate-1', 'F0', 'recorded'], ['gate-2', 'F1', 'notes']], /already left notes on gate-2/],
  ]) {
    const l = v1Lab(name, gates); const r = l.up('--to-v2'); // the flag's old name still works
    ok(r.status === 1 && why.test(r.stderr) && l.text('tools/board.mjs') === '// v1 board' && l.text('RUNBOOK.md') === 'version 1 runbook', `the move is refused, and changes nothing: ${name}`, r.stderr);
  }

  // A lab from version 2: the whole engine, in place, carrying on from the furthest gate it reached.
  section('Version 2 labs');
  const v2Lab = (name, files) => {
    const dir = join(ROOT, name);
    lab('init', dir, '--no-git');
    const put = (p, v) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), typeof v === 'string' ? v : JSON.stringify(v)); };
    const cfg = JSON.parse(readFileSync(join(dir, 'lab.json'), 'utf8'));
    for (const k of ['loop', 'live', 'extras']) delete cfg[k];
    cfg.feedback_levels.sculpt.ask = 'Which prototype should we carry on with? Use them, flip the variations, and say what to keep.';
    cfg.feedback_levels.harden.ask = 'In my own words: is it done?';
    put('lab.json', cfg);
    put('runbook/2-sculpt.md', 'version 2');
    const engine = JSON.parse(readFileSync(join(dir, '.engine.json'), 'utf8'));
    put('.engine.json', { ...engine, engine_version: '2.0.1', files: { ...engine.files, 'runbook/2-sculpt.md': 'x' } });
    for (const [p, v] of Object.entries(files)) put(p, v);
    return { dir, cfg: readFileSync(join(dir, 'lab.json'), 'utf8'), up: (...a) => lab('upgrade', dir, ...a) };
  };
  const picked = (id) => ({ kept: [{ id }], nudged: [], scrapped: [] });
  const built = (stage, id) => ({ [`stages/${stage}/${id}/app/index.html`]: '<main></main>', [`stages/${stage}/${id}/meta.json`]: { id }, [`stages/${stage}/${id}/captures/manifest.json`]: [], [`stages/${stage}/${id}/craft-check.json`]: { to_fix: [] } });
  const g1 = { 'stages/gates/gate-1.json': picked('f0-01-document') };
  const g2 = { ...g1, ...built('sculpt', 'f0-01-document'), 'stages/gates/gate-2.json': picked('f0-01-document') };
  for (const [name, files, says, step, detail] of [
    ['v2-new', {}, /starts on the new first phase/, 'framing probes', /probes/],
    ['v2-drawn', { ...built('F0', 'f0-01-document'), ...built('F0', 'f0-02-canvas'), 'stages/gates/gate-0-probes.json': {} }, /concepts already drawn/, 'gate 1 open', /build gate-1 stages\/F0/],
    ['v2-picked', g1, /the first prototype comes next/, 'first prototype', /build-sculpt gate-1/],
    ['v2-built', { ...g1, ...built('sculpt', 'f0-01-document'), 'stages/gates/gate-2.feedback.json': { notes: [{ id: 'n1', text: 'Too busy' }] } }, /live rounds, with the prototypes/, 'live rounds', /already left notes on the old gate/],
    ['v2-shaped', { ...g2, ...built('harden', 'f0-01-document') }, /live rounds, with the prototype you picked/, 'live rounds', /--only f0-01-document --live rounds/],
    ['v2-looked', { ...g2, 'stages/gates/gate-3a-visual.json': picked('v1-calm') }, /live rounds/, 'live rounds', /gate-3a-visual\.json/],
    ['v2-done', { ...g2, 'stages/gates/gate-3.json': picked('take-1') }, /stays finished/, 'complete', /loop is done/],
  ]) {
    const l = v2Lab(name, files);
    const dry = l.up('--dry-run');
    const up = l.up();
    const c = check(l.dir);
    ok(up.status === 0 && says.test(dry.stdout) && says.test(up.stdout) && c.next.step === step && detail.test(c.next.detail), `${name}: upgrades in place, says where it carries on, and check.mjs agrees (${c.next.step})`, `${up.stdout}\n${up.stderr}\n${c.next.detail}`);
    if (name !== 'v2-shaped') continue;
    const asks = JSON.parse(run(process.execPath, ['--input-type=module', '-e', `import { CONFIG, LIVE } from '${join(l.dir, 'tools/lib.mjs')}'; console.log(JSON.stringify([CONFIG.feedback_levels.sculpt.ask, CONFIG.feedback_levels.harden.ask, LIVE.settle_seconds]))`], { cwd: l.dir }).stdout);
    ok(readFileSync(join(l.dir, 'lab.json'), 'utf8') === l.cfg && !existsSync(join(l.dir, 'runbook/2-sculpt.md')) && existsSync(join(l.dir, 'runbook/3-live.md')) && JSON.parse(readFileSync(join(l.dir, '.engine.json'), 'utf8')).engine_version === VERSION, 'v2: the old runbook goes, lab.json is not touched');
    ok(!/carry on with/.test(asks[0]) && asks[1] === 'In my own words: is it done?' && asks[2] === 4, "v2: a gate question the lab never reworded reads as this version's, its own words stay");
  }
}

// ---------------------------------------------------------------- 2
async function guards() {
  section('Guards');
  init();
  const hook = (payload) => run(process.execPath, ['tools/guard.mjs'], { input: typeof payload === 'string' ? payload : JSON.stringify(payload) }).stdout;
  ok(/permissionDecision":"deny/.test(hook('{not-json')), 'guard fails closed on malformed JSON');
  ok(/permissionDecision":"deny/.test(hook('')), 'guard fails closed on empty stdin');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Read', tool_input: { file_path: '/etc/hosts' } })), 'guard denies reads outside lab');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Glob', tool_input: { pattern: '../../**/*.env' } })), 'guard denies Glob relative .. traversal');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Write', tool_input: { file_path: join(LAB, 'brief/spec.md'), content: 'x' } })), 'guard denies writes to brief/');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'echo hack > lab.json' } })), 'guard denies Bash writes to protected lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'echo x>lab.json' } })), 'guard denies tight redirection echo x>lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cat a>"brief/"spec.md' } })), 'guard denies mixed-quote redirection to brief/spec.md');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'exec 3<> lab.json' } })), 'guard denies read-write <> redirection to lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'rm brief/spec.md' } })), 'guard denies Bash mutators on protected brief/');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'ln -s gates stages/link && echo x > stages/link/gate-1.json' } })), 'guard blocks ln symlink creation outright');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cp --target-directory brief x' } })), 'guard denies cp --target-directory targeting protected brief');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cp -tbrief x' } })), 'guard denies attached cp -tbrief targeting protected brief');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node --eval="require(\'fs\').writeFileSync(\'lab.json\',\'x\')"' } })), 'guard denies node --eval= writing protected lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'echo "rm lab.json" | sh' } })), 'guard denies piped shell mutation of protected lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'echo x > .git/hooks/pre-commit' } })), 'guard denies writes into protected .git/');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'echo x > stages/runs/x.json' } })), 'guard denies writes into protected stages/runs/');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cat "$TMPDIR/secret.txt"' } })), 'guard denies Bash $TMPDIR escape');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd stages/F0 && cat ../../../etc/passwd' } })), 'guard denies relative .. traversal escaping lab after cd');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node tools/craft.mjs check F0' } })), 'guard blocks orchestrator-only craft.mjs');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node tools/gate.mjs build gate-1 stages/F0' } })), 'guard blocks orchestrator-only gate.mjs');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'security -q find-generic-password -s JEV_TOKEN' } })), 'guard blocks Keychain CLI even with flags');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'security -i' } })), 'guard blocks interactive Keychain CLI security -i');
  // Round 3 convergence regressions (#1-#7)
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: '! rm lab.json' } })), 'guard denies shell control keyword ! rm lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'if true; then rm lab.json; fi' } })), 'guard denies if/then wrapped rm lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: "if true; then node tools/cr'aft'.mjs check F0; fi" } })), 'guard denies if/then quoted orchestrator script craft.mjs');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: "if true; then secu'rity' find-generic-password -s JEV_TOKEN -w; fi" } })), 'guard denies if/then quoted Keychain security CLI');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'find . -name lab.json -exec env rm {} +' } })), 'guard denies find -exec with nested env wrapper');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'printf "%s\\n" lab.json | xargs -I{} env rm {}' } })), 'guard denies xargs with nested env wrapper');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'env -S "rm lab.json"' } })), 'guard denies env -S split-string mutation');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'env --split-string="rm lab.json"' } })), 'guard denies env --split-string= mutation');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node -e "console.log(require(\'fs\').readFileSync(\'/etc/hosts\', \'utf8\'))"' } })), 'guard denies node -e reading /etc/hosts');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node -e "require(\'fs\').readFileSync(\'/tmp/secret\')"' } })), 'guard denies node -e reading /tmp/secret');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'python3 -c "print(open(\'/etc/hosts\').read())"' } })), 'guard denies python3 -c reading /etc/hosts');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node -e "require(\'child_process\').execSync(\'cat /etc/hosts\')"' } })), 'guard denies node -e execSync reading /etc/hosts');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: "echo $'a\\'b' > lab.json" } })), 'guard handles ANSI-C $\'...\' quote escaping before > lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: "echo $'a\\'b'; rm lab.json" } })), 'guard handles ANSI-C $\'...\' quote escaping before ; rm lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'pushd stages/F0 && popd && rm lab.json' } })), 'guard tracks pushd/popd directory stack');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd stages/F0 && cd -- - && rm lab.json' } })), 'guard tracks cd -- - OLDPWD');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd stages/F0 | cat; rm lab.json' } })), 'guard ignores cd inside pipeline subshell');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd stages/F0/does-not-exist || rm lab.json' } })), 'guard keeps parent cwd on failed cd || branch');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'curl file://localhost/etc/hosts' } })), 'guard decodes file://localhost/etc/hosts and denies outside read');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'curl -sL -o lab.json https://example.com' } })), 'guard denies curl -o targeting protected lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'wget -q -O lab.json https://example.com' } })), 'guard denies wget -O targeting protected lab.json');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'echo hack > >(tee lab.json)' } })), 'guard denies process substitution >(tee lab.json)');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd data/README.md; rm lab.json' } })), 'guard checks isDirectory() on cd target (not just existsSync)');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd data & rm lab.json' } })), 'guard ignores backgrounded cd subshell cwd changes');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'false && cd data; rm lab.json' } })), 'guard retains pre-cd cwd after conditional && cd');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'if false; then cd data; fi; rm lab.json' } })), 'guard tracks if/else/fi branch cwd states');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node -pe "require(\'fs\').writeFileSync(\'lab.json\', \'x\')"' } })), 'guard catches bundled node -pe inline script');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: `node -e "require('fs').writeFileSync(new URL('file://${LAB}/lab.json'), 'x')"` } })), 'guard decodes file:// URLs in checkTok');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'wget -P stages/F0 -O lab.json https://example.com' } })), 'guard resolves wget -O against effCwd (not -P)');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'curl --output-dir brief -O example.com/spec.md' } })), 'guard checks protected curl --output-dir');
  ok(/permissionDecision":"deny/.test(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd data && cd ../references && pushd .. && pushd references && cd - && rm lab.json' } })), 'guard updates OLDPWD on pushd/popd');
  ok(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'curl -sL -o references/finding/acme.png https://example.com/a.png' } }).trim() === '', 'guard allows curl -o into non-protected references/ (zero false positive)');
  ok(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'cd stages/F0/f0-01-document && cat ../f0-01-document/meta.json' } }).trim() === '', 'guard allows cd <subdir> && cat ../<sibling> staying inside lab');
  ok(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node -e "const tools = [1]; console.log(tools)"' } }).trim() === '', 'guard allows benign node -e variable names like tools');
  ok(hook({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'node tools/capture.mjs frames stages/F0/f0-01-document' } }).trim() === '', 'guard allows builders to run capture.mjs (with craft-dom.mjs)');

  // Verify file:// URL with %20 spaces inside a lab under $HOME allows walker.mjs start (Finding #6)
  const homeSpaceRoot = mkdtempSync(join(homedir(), '.dlv2-smoke-space '));
  try {
    const spaceLab = join(homeSpaceRoot, 'my lab');
    run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', spaceLab, '--name', 'Space Lab', '--no-git'], { cwd: homeSpaceRoot });
    const spaceUrl = `file://${encodeURI(join(spaceLab, 'stages/harden/f0-01/app/index.html'))}#s01-start`;
    const spaceRes = run(process.execPath, [join(spaceLab, 'tools/guard.mjs')], {
      cwd: spaceLab,
      input: JSON.stringify({ agent_id: 'a1', tool_name: 'Bash', tool_input: { command: `node tools/walker.mjs start s1 ${spaceUrl} desktop` }, cwd: spaceLab }),
    }).stdout;
    ok(spaceRes.trim() === '', 'guard allows file:// URL with %20 spaces inside $HOME lab for walker.mjs start');
  } finally {
    rmSync(homeSpaceRoot, { recursive: true, force: true });
  }

  ok(hook({ session_id: 'sess-test-123', tool_name: 'Bash', tool_input: { command: 'node tools/check.mjs' } }).trim() === '', 'guard allows orchestrator and records session');
  ok(has('stages/tmp/guard-session.json') && R('stages/tmp/guard-session.json').session_id === 'sess-test-123', 'guard wrote session proof');

  // agy guard
  const agyHook = (payload, mode = 'judge', opts = {}) => run(process.execPath, [join(LAB, '.agents/agy-guard.mjs')], { input: typeof payload === 'string' ? payload : JSON.stringify(payload), env: { ...env, DESIGN_LAB_MODE: mode }, ...opts }).stdout;
  ok(/"decision":"deny"/.test(agyHook('', 'work')), 'agy-guard fails closed on empty stdin');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'write_file', args: { Path: join(LAB, 'stages/F0/x.txt'), Content: 'hi' } } }, 'judge')), 'agy-guard denies writes in read-only reviewer/judge mode');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'copy_file', args: { Source: 'stages/F0/a.txt', Target: 'stages/F0/b.txt' } } }, 'judge')), 'agy-guard denies non-read-only copy_file in judge mode');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'copy_file', args: { Source: 'stages/F0/a.txt', Destination: 'lab.json' } } }, 'work')), 'agy-guard write-checks copy_file against protected lab.json in work mode');
  ok(/"decision":"allow"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'grep_search', args: { SearchPath: 'stages/F0/f0-01-document', SearchPattern: '/api/rooms' } } }, 'judge')), 'agy-guard allows grep_search with /api/rooms SearchPattern (zero false positive)');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'write_file', args: { Path: 'spec.md', Content: 'x', Cwd: join(LAB, 'brief') } } }, 'work')), 'agy-guard resolves relative write paths against args.Cwd');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'write_file', args: { Path: 'lab.json', Content: '{}' } } }, 'work')), 'agy-guard denies relative-path writes to lab.json in work mode');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'read_file', args: { Path: './../../etc/passwd' } } }, 'work')), 'agy-guard denies relative ./../ traversal reads');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'mcp__claude-in-chrome__navigate', args: { url: 'https://example.com' } } }, 'work')), 'agy-guard blocks shared browser MCP tools');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'write_file', args: { path: join(LAB, 'stages/F0/bad.json'), content: '{bad json' } } }, 'work')), 'agy-guard validates lowercase args.content JSON');
  // Round 3 agy-guard regressions (#8-#10)
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { command_line: 'rm lab.json' } } }, 'work')), 'agy-guard extracts snake_case command_line case-insensitively');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { Command: 'rm lab.json' } } }, 'work')), 'agy-guard extracts PascalCase Command case-insensitively');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { unknown_field: 'rm lab.json' } } }, 'work')), 'agy-guard fails closed when command tool has no recognized command arg');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', cwd: LAB, toolCall: { name: 'write_file', args: { Path: 'pwn.txt', Content: 'x', Cwd: '../outside' } } }, 'work', { cwd: join(LAB, '.agents') })), 'agy-guard resolves relative Cwd ../outside against input.cwd when spawned in .agents/');
  ok(/"decision":"allow"/.test(agyHook({ hookEventName: 'PreToolUse', cwd: LAB, toolCall: { name: 'write_file', args: { Path: 'meta.json', Content: '{}', Cwd: 'stages/F0/f0-01' } } }, 'work', { cwd: join(LAB, '.agents') })), 'agy-guard allows relative Cwd stages/F0/f0-01 without double-applying when spawned in .agents/');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'search_web', args: { query: 'test' } } }, 'judge')), 'agy-guard blocks search_web in judge mode');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'search_web', args: { query: 'test' } } }, 'work')), 'agy-guard blocks search_web in work mode');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'read_url_content', args: { Url: 'https://example.com' } } }, 'judge')), 'agy-guard blocks read_url_content in judge mode');
  ok(/"decision":"deny"/.test(agyHook({ hookEventName: 'PreToolUse', toolCall: { name: 'read_url_content', args: { Url: 'https://example.com' } } }, 'work')), 'agy-guard blocks read_url_content in work mode');
  ok(!existsSync(join(ENGINE, 'template/stages')), 'template/stages stays clean (no stray agy-tools.log)');

  makeFixture();
  const badSession = run(process.execPath, ['tools/check.mjs', '--json'], { allowFail: true, env: { ...env, CLAUDE_CODE_SESSION_ID: 'wrong-session' } });
  ok(badSession.status === 1 && /started in the lab folder/.test(badSession.stdout), 'check.mjs blocks unguarded session mismatch');
  const goodSession = JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-test-123' } }).stdout);
  ok(goodSession.next.step === 'framing probes' && goodSession.next.runbook_file === 'runbook/0-probes.md', `check.mjs starts at the probes (${goodSession.next.step})`);
}

// ---------------------------------------------------------------- 3
async function loop() {
  init();
  makeFixture();
  section('Probes and scout');
  ok(check().next.step === 'framing probes', 'the loop starts with the probes');
  tool('jobs.mjs', 'probes', '--count', '3');
  ok(has('stages/runs/probes.claude-1.json') && has('stages/runs/probes.families.json'), 'jobs.mjs probes spreads across Claude, Codex & Gemini');
  for (const id of ['probe-01-minimal', 'probe-02-workflow']) {
    W(`stages/probes/${id}/meta.json`, { id, name: id, one_liner: 'Rough framing probe', bet: 'Minimal scope' });
    W(`stages/probes/${id}/thesis.md`, `# ${id}\n\nTests minimal framing.`);
    W(`stages/probes/${id}/frames/${id}-desktop.html`, `<!doctype html><html data-frame="${id}-desktop" data-viewport="desktop" data-caption="Probe"><body style="margin:0;padding:24px;font:16px system-ui"><main data-main><h1>Fjord</h1><button>Book</button></main></body></html>`);
  }
  tool('pipeline.mjs', 'post-build', 'probes', '--no-jev');
  ok(has('stages/probes/probe-01-minimal/captures/craft-dom.json') && has('stages/probes/probe-01-minimal/craft-check.json'), 'pipeline.mjs captures + writes craft-dom.json + craft-check.json');
  tool('gate.mjs', 'build', 'gate-0-probes', 'stages/probes', '--stage', 'Probes');
  const g0 = R('board/gates/gate-0-probes/gate.json');
  ok(g0.stage === 'Probes' && g0.items.length === 2 && g0.items[0].sketch?.html, 'gate.mjs builds Probes gate directly from raw folder');
  W('stages/gates/gate-0-probes.feedback.json', { format: 1, gate: 'gate-0-probes', submitted: true, notes: [{ id: 'gate', about: { gate: true }, text: 'Framing looks right.' }], picks: [] });
  tool('gate.mjs', 'record', 'gate-0-probes');
  ok(check().next.step === 'scout', `then the scout (${check().next.step})`);
  tool('jobs.mjs', 'scout');
  for (const area of ['finding', 'booking']) W(`references/${area}/INDEX.md`, `# ${area}\nMode: paradigm\n\n## Synthesis\n\n- Keep free rooms visible.\n`);

  // ---- Ideas
  section('Ideas: written, chosen, drawn');
  const first = check();
  ok(first.next.step === 'ideas written' && first.next.runbook_file === 'runbook/1-ideas.md', `then the ideas (${first.next.step})`);
  tool('jobs.mjs', 'ideas');
  const tasks = (name) => [...(has(`stages/runs/${name}.claude-1.json`) ? R(`stages/runs/${name}.claude-1.json`).tasks : []), ...(has(`stages/runs/${name}.families.json`) ? R(`stages/runs/${name}.families.json`) : [])];
  const value = (t, k) => t.values?.[k] ?? t.prompt?.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1];
  const writers = tasks('ideas');
  const bundles = writers.map((t) => JSON.parse(value(t, 'LENSES')).map((l) => l.id));
  ok(writers.length === 6 && writers.reduce((n, t) => n + Number(value(t, 'COUNT')), 0) === 36 && new Set(writers.map((t) => t.family ?? 'claude')).size === 3, 'six writers, 36 ideas, spread over three families');
  ok(new Set(bundles.flat()).size === bundles.flat().length && bundles.flat().length === R('lenses.json').lenses.length, 'every lens goes to exactly one writer');
  ok(writers.filter((t) => t.agent).every((t) => t.agent === 'reviewer') && writers.filter((t) => t.family).every((t) => t.mode === 'judge' && t.images.length === 0), 'writers only write their own file');

  const idea = (n, w, lens, model) => ({ name: `Idea ${w}${n}`, thesis: `Thesis ${w}${n} in one paragraph.`, mental_model: model, first_screen: `Screen ${w}${n}`, gives_up: 'Overview', lens });
  W('stages/ideas/w1.json', 'Here you go {really}:\n```json\n' + JSON.stringify({ ideas: [idea(1, 'A', 'f0-01-document', 'A page I edit as I read'), idea(2, 'A', 'f0-08-triage', 'A pile I clear before lunch')] }) + '\n```\nDone.');
  W('stages/ideas/w2.json', '{ "ideas": [ { "name": "Half');
  W('stages/ideas/w3.json', { ideas: [idea(1, 'C', 'Exception queue', 'The pile I clear before lunch'), idea(2, 'C', 'f0-02-canvas', 'A floor plan I walk through'), { name: 'No thesis' }] });
  const col1 = run(process.execPath, ['tools/ideas.mjs', 'collect'], { allowFail: true });
  ok(col1.status === 1 && /w2/.test(col1.stdout) && /--only w2/.test(col1.stdout) && R('stages/ideas/pool.json').ideas.length === 4, 'collect reads fenced JSON, names the broken file, and keeps the rest', col1.stdout + col1.stderr);
  ok(/i02 .* and i03 /.test(col1.stdout) && /"No thesis"\): left out/.test(col1.stdout), 'collect points out twins and ideas with something missing', col1.stdout);
  tool('jobs.mjs', 'ideas', '--only', 'w2');
  ok(tasks('ideas').length <= 6 && [...tasks('ideas')].some((t) => value(t, 'WRITER') === 'w2'), 'a writer can be run again on its own');
  W('stages/ideas/w2.json', { ideas: [idea(1, 'B', 'f0-13-calendar', 'A week with holes in it'), idea(2, 'B', 'f0-17-people', 'A promise to six colleagues'), idea(3, 'B', 'f0-15-absent', 'My calendar just handles it')] });
  tool('ideas.mjs', 'collect');
  const pool = R('stages/ideas/pool.json').ideas;
  ok(pool.length === 7 && pool.find((i) => i.name === 'Idea A1').id === 'i01' && pool.find((i) => i.name === 'Idea C1').lens === 'f0-08-triage' && new Set(pool.map((i) => i.id)).size === 7, 'collecting again keeps every id');
  const id = (n) => pool.find((i) => i.name === `Idea ${n}`).id;

  tool('jobs.mjs', 'pick-different');
  ok(value(tasks('pick-different')[0], 'COUNT') === '4' && value(tasks('pick-different')[0], 'POOL').endsWith('pool.json'), 'one judge picks four');
  const groups = [{ name: 'A pile I clear', ideas: [id('A2'), id('C1')] }, { name: 'A page', ideas: [id('A1')] }, { name: 'A place', ideas: [id('C2')] }, { name: 'Time', ideas: [id('B1')] }, { name: 'Nothing to open', ideas: [id('B2'), id('B3')] }];
  const choice = (n, slug, name) => ({ id: id(n), slug, name, why_different: `Only this one is about ${slug}` });
  W('stages/ideas/chosen.json', { groups, chosen: [choice('A2', 'pile', 'The pile'), choice('C1', 'pile', 'Another pile'), { id: 'i99', slug: 'x', name: 'x' }] });
  const bad = run(process.execPath, ['tools/ideas.mjs', 'chosen'], { allowFail: true });
  ok(bad.status === 1 && /has 3 idea\(s\), not 4/.test(bad.stdout) && /both from "A pile I clear"/.test(bad.stdout) && /i99 is not in the pool/.test(bad.stdout) && /used twice/.test(bad.stdout), 'ideas.mjs chosen lists every problem with a bad choice', bad.stdout);
  W('stages/ideas/chosen.json', '```json\n' + JSON.stringify({ groups, chosen: [choice('A2', 'pile', 'The pile'), choice('A1', 'page', 'The page'), choice('C2', 'floor', 'The floor plan'), choice('B1', 'week', 'The week')] }) + '\n```');
  tool('ideas.mjs', 'chosen');

  tool('jobs.mjs', 'draw-ideas');
  const F = ['f0-01-pile', 'f0-02-page', 'f0-03-floor', 'f0-04-week'];
  const draws = tasks('draw-ideas');
  const others = (own) => pool.filter((i) => i.name !== own).map((i) => i.name);
  ok(draws.length === 4 && F.every((f) => draws.some((t) => value(t, 'DIRECTION_ID') === f && value(t, 'SET') === '1' && value(t, 'ROLE') === 'first' && value(t, 'RULES_FILE') === 'none')), 'four concepts, one job each', draws.map((t) => value(t, 'DIRECTION_ID')).join());
  ok(F.every((f) => { const t = JSON.stringify([draws.find((x) => value(x, 'DIRECTION_ID') === f), readFileSync(join(LAB, `stages/F0/${f}/idea.json`), 'utf8')]); return !['pile', 'page', 'floor plan', 'week'].some((w) => !f.includes(w.split(' ')[0]) && t.includes(`The ${w}`)) && others(null).filter((n) => t.includes(n)).length <= 1; }) && !readFileSync(join(LAB, 'stages/F0/f0-01-pile/idea.json'), 'utf8').includes('Only this one'), 'each is handed its own idea and nothing of the others');
  ok(value(draws.find((t) => value(t, 'DIRECTION_ID') === 'f0-01-pile'), 'CRAFT_EXEMPTIONS') === '["no_history_on_work_surface"]', "a concept gets the craft exemptions of its idea's lens");
  if (has('stages/runs/draw-ideas.claude-1.json')) ok(run(process.execPath, ['tools/jobs.mjs', 'verify', 'stages/runs/draw-ideas.claude-1.json'], { allowFail: true }).status === 1, "idea.json alone doesn't pass for a drawn concept");

  const draw = (f, set, role, body = '<main data-main><h1>Fjord</h1><button>Book</button></main>') => {
    W(`stages/F0/${f}/meta.json`, { id: f, name: f.replace(/^f0-\d+-/, 'The '), family: 'claude', one_liner: `${f} pitch`, bet: 'One pile', tradeoff: 'No overview', set, role, concept_count: 2, assumes: [] });
    W(`stages/F0/${f}/thesis.md`, `# ${f}\n\nThesis.`);
    W(`stages/F0/${f}/frames/${f}-desktop.html`, `<!doctype html><html data-frame="${f}-desktop" data-viewport="desktop" data-caption="Desktop"><body style="margin:0;padding:24px;font:16px system-ui">${body}</body></html>`);
  };
  for (const f of F) draw(f, 1, 'first', f === 'f0-01-pile' ? '<main data-main><h1>Needs a room</h1><p>Edited 5m ago</p><button>Assign</button></main>' : undefined);
  tool('pipeline.mjs', 'post-build', 'F0', '--no-jev');
  ok(!R('stages/F0/f0-01-pile/captures/craft-dom.json').act.some((f) => f.check === 'timestamp'), 'the exemption holds in the craft check');
  const open1 = check();
  ok(open1.next.step === 'gate 1 open' && /--live ideas/.test(open1.next.detail), `drawn and checked: on to the gate (${open1.next.step})`);

  // ---- Reactions and the next four
  section('Reactions, the next four, the pick');
  tool('gate.mjs', 'build', 'gate-1', 'stages/F0', '--stage', 'F0', '--live', 'ideas');
  const live = (gate, mode, stage, ids, more = {}) => W(`stages/live/${gate}/live.json`, {
    format: 1, gate, mode, phase: 'flow', flow_approved_at: null, finish_asked_at: null, more_ideas: null, revision: 1, status: { doing: 'idle', text: '', round: null },
    targets: ids.map((t) => ({ id: t, name: t, dir: `stages/${stage}/${t}` })), entries: [], rounds: [], options: [], open_round: null, dont_undo: [], stop_asking: [], heard: {}, reading: {}, actions: [], fresh: { last_round: 0, runs: [] }, counters: {}, ...more,
  });
  live('gate-1', 'ideas', 'F0', F);
  const listening = check();
  ok(listening.open_gate === 'gate-1' && listening.next.step === 'gate 1 (pick)' && /live\.mjs next gate-1/.test(listening.next.detail), 'an open live gate comes first, and points at live.mjs next', listening.next.detail);
  ok(listening.progress.find((s) => s.id === 'next four').optional && !listening.progress.find((s) => s.id === 'next four').done, 'the next four are optional');

  const thin = tool('jobs.mjs', 'next-four', 'gate-1').stdout;
  const N0 = thin.match(/^Next four: (.+)$/m)[1].split(' ');
  ok(N0.length === 4 && N0[0].startsWith('f0-05-') && R(`stages/live/gate-1/briefs/next-${N0[0]}.json`).signal === 'thin', 'with nothing said yet it still finds four, and says the signal is thin', thin);
  const BEFORE = [
    { id: 'n1', about: { direction: 'f0-03-floor', element: { label: 'Free rooms' }, frame: 'f0-03-floor-desktop' }, text: 'Seeing the free rooms at a glance is lovely' },
    { id: 'n2', about: { direction: 'f0-04-week' }, text: 'I like the holes' },
    { id: 'n3', about: { direction: 'f0-02-page' }, kind: 'remove', text: 'SECRET hate this page' },
  ];
  const E1 = [{ id: 'e1', notes: ['n1'], source: 'owner', said: 'Seeing the free rooms at a glance is lovely', heard: 'Free rooms must be visible at once', intent: 'keep', target: 'f0-03-floor', screens: ['f0-03-floor-desktop'], status: 'answered' }];
  W('stages/rules.json', { format: 1, rules: [{ id: 'rule-1', text: 'No legends', on: true }] });
  // One they praised, two they had trouble with, a rule said while looking at the fourth.
  const heard1 = (n, target, said, intent, more = {}) => ({ id: `e${n}`, notes: [`t${n}`], source: 'owner', said, heard: `H${n}`, intent, route: 'record', reach: 'here', target, answer: `A${n}`, status: 'answered', ...more });
  const talked = [heard1(1, F[1], 'I like this a lot', 'keep'), heard1(2, F[0], 'way too much thinking', 'other'), heard1(3, F[3], 'clever, but would anyone get it', 'other'), heard1(4, null, 'no maths for staff', 'rule', { route: 'rule', reach: 'everywhere', status: 'queued', answer: null }), heard1(5, F[0], 'GONE', 'change', { status: 'undone' }), heard1(6, F[0], 'OLDER', 'other', { replaced_by: 'e2' }), heard1(7, F[1], 'maybe a list', 'doubt', { route: 'options', status: 'choose', answer: null }), heard1(8, F[1], 'stop asking', 'stop_asking')];
  const nextFour = (entries, notes = []) => {
    W('stages/gates/gate-1.feedback.json', { format: 1, gate: 'gate-1', submitted: false, picks: [], notes: [...entries.map((e) => ({ id: e.notes[0], about: { direction: e.target ?? F[2], ...(e.part ? { element: { label: e.part } } : {}) }, text: e.said })), ...notes] });
    live('gate-1', 'ideas', 'F0', F, { entries });
    return tool('jobs.mjs', 'next-four', 'gate-1').stdout.match(/^Next four: (.+)$/m)[1].split(' ').map((n) => R(`stages/live/gate-1/briefs/next-${n}.json`));
  };
  const t1 = nextFour(talked), against = t1[0].avoid.map((a) => a.heard).join();
  ok(against === 'H2,H3,H4,H7' && t1[0].avoid[0].concept === R(`stages/F0/${F[0]}/meta.json`).name && t1[0].avoid[0].said === 'way too much thinking' && t1[0].avoid[0].answer === 'A2' && [1, 2].every((i) => JSON.stringify(t1[i].avoid) === JSON.stringify(t1[0].avoid)), 'the three that listen get everything that gave trouble, by concept, with what was promised; not what was undone or replaced', JSON.stringify(t1[0].avoid));
  ok(!('avoid' in t1[3]) && !/H2|H3|thinking/.test(JSON.stringify(t1[3])), 'the one that ignores gets none of it');
  ok(t1[2].combine.map((c) => c.id).join() === `${F[1]},${F[2]}` && !t1[2].combine[1].disliked && t1[1].base.id === F[1], 'with one favourite, its partner is the one nothing was said against', JSON.stringify(t1[2].combine));
  const t2 = nextFour([...talked, heard1(9, F[2], 'too slow', 'change')]);
  ok(t2[2].combine[1].disliked?.length === 1 && t2[2].combine[1].disliked[0].heard, 'only when all the others were criticised is it one of those, and the brief says why', JSON.stringify(t2[2].combine[1]));
  const t3 = nextFour([...talked, heard1(9, F[2], 'nice', 'other'), heard1(10, F[3], 'keep this bit', 'keep', { part: 'The chain' })]);
  ok(t3[2].combine[1].id === F[3] && t3[2].combine[1].liked[0].part === 'The chain' && t3[1].base.id === F[3], 'a part they kept comes before praise, for the partner and for the second to build on', JSON.stringify(t3[2].combine.map((c) => c.id)));
  const t4 = nextFour([talked[1], talked[2]]);
  ok([t4[0], t4[1]].map((b) => b.base.id).sort().join() === [F[1], F[2]].sort().join(), 'with no praise at all, they build on the ones nobody criticised', t4.map((b) => b.base?.id).join());
  W('stages/gates/gate-1.feedback.json', { format: 1, gate: 'gate-1', submitted: false, picks: [], notes: BEFORE });
  live('gate-1', 'ideas', 'F0', F, { entries: E1 });
  const four = tool('jobs.mjs', 'next-four', 'gate-1').stdout;
  const N = four.match(/^Next four: (.+)$/m)[1].split(' ');
  const more = tasks('next-four-gate-1');
  const roleOf = (n) => value(more.find((t) => value(t, 'DIRECTION_ID') === n), 'ROLE');
  const briefs = N.map((n) => R(`stages/live/gate-1/briefs/next-${n}.json`));
  ok(N.map(roleOf).join() === 'builds_on,builds_on,combines,ignores' && N[0].startsWith('f0-05-') && N[3].startsWith('f0-08-') && more.every((t) => value(t, 'SET') === '2' && value(t, 'RULES_FILE').endsWith('stages/rules.json')) && N0.filter((n) => !N.includes(n)).every((n) => !has(`stages/F0/${n}`)), 'two build on, one combines, one ignores, with ids that carry on', N.join());
  ok(briefs[0].base.id === 'f0-03-floor' && briefs[1].base.id === 'f0-04-week' && briefs[0].reactions[0].part === 'Free rooms' && briefs[0].reactions[0].heard, 'the two build on what was liked, with the words that say so', JSON.stringify(briefs.slice(0, 2)));
  ok(briefs[2].combine.map((c) => c.id).join() === 'f0-03-floor,f0-04-week' && briefs[2].combine[0].liked.length === 1, 'one combines the parts they liked');
  const wild = JSON.stringify([briefs[3], R(`stages/F0/${N[3]}/idea.json`), more.find((t) => value(t, 'DIRECTION_ID') === N[3])]);
  ok(!/SECRET|lovely|holes"|reactions/.test(wild) && [id('B2'), id('B3')].includes(R(`stages/F0/${N[3]}/idea.json`).id) && briefs[3].exists.length === 4, 'the last one hears nothing of what was said, and comes from a way of thinking nobody drew', wild);
  ok(/post-build F0 --only/.test(four) && /gate\.mjs add gate-1 --only .* --set 2/.test(four), 'and it prints what to run next', four);
  for (const n of N) draw(n, 2, roleOf(n));
  tool('pipeline.mjs', 'post-build', 'F0', '--only', N.join(','), '--no-jev');
  tool('gate.mjs', 'add', 'gate-1', '--only', N.join(','), '--set', '2');
  const board = R('board/gates/gate-1/gate.json').items;
  ok(board.length === 8 && N.every((n) => board.find((i) => i.id === n)?.set === 2) && board.find((i) => i.id === N[3]).role === 'ignores', 'the commands it prints put them on the open board', board.map((i) => `${i.id}:${i.set}:${i.role}`).join());
  const baseOf = () => R('board/gates/gate-1/gate.json').items.filter((i) => i.base).map((i) => `${i.id}:${i.base}:${i.base_name}`).join(), based = `${N[0]}:f0-03-floor:The floor,${N[1]}:f0-04-week:The week`;
  const added = baseOf(), bare = R('board/gates/gate-1/gate.json');
  W('board/gates/gate-1/gate.json', { ...bare, items: bare.items.map(({ base, base_name, ...i }) => i) }); tool('gate.mjs', 'refresh', 'gate-1');
  ok(added === based && baseOf() === based, 'the two that build on one say which, by name, also after a refresh', `${added} / ${baseOf()}`);
  ok(run(process.execPath, ['tools/jobs.mjs', 'next-four', 'gate-1'], { allowFail: true }).status !== 0, 'four more a second time has to be asked for');

  W('stages/gates/gate-1.feedback.json', { ...R('stages/gates/gate-1.feedback.json'), submitted: true, picks: [{ pair: 'direction', pick: 'f0-03-floor' }] });
  tool('gate.mjs', 'record', 'gate-1');
  const rec = R('stages/gates/gate-1.json');
  ok([...rec.kept, ...rec.nudged].map((k) => k.id).join() === 'f0-03-floor', 'the pick is what the record keeps', JSON.stringify(rec.kept));

  // ---- The prototype and the live rounds
  section('The first prototype and live rounds');
  const P = 'f0-03-floor';
  ok(check().next.step === 'first prototype' && check().next.runbook_file === 'runbook/2-prototype.md', `picked: on to the prototype (${check().next.step})`);
  W('stages/live/gate-1/record.md', '# Record');
  tool('jobs.mjs', 'build-sculpt', 'gate-1');
  const sculpt = tasks('build-sculpt');
  ok(sculpt.length === 1 && value(sculpt[0], 'DIRECTION_ID') === P && value(sculpt[0], 'RULES_FILE').endsWith('rules.json') && value(sculpt[0], 'RECORD_FILE').endsWith('gate-1/record.md'), 'build-sculpt builds the pick, with the rules and the record');
  makeProto('sculpt', P, false, true);
  tool('pipeline.mjs', 'post-build', 'sculpt', '--no-jev');
  const toLive = check();
  ok(toLive.next.step === 'live rounds' && toLive.next.runbook_file === 'runbook/3-live.md' && toLive.next.detail.includes(`--only ${P} --live rounds`), `built: on to the live rounds (${toLive.next.step})`, toLive.next.detail);
  live('gate-live', 'rounds', 'sculpt', [P]);
  ok(check().open_gate === 'gate-live' && /live\.mjs next gate-live/.test(check().next.detail), 'the live rounds are open');
  W('stages/live/gate-live/briefs/o1.json', { option: 'o1', gate: 'gate-live', target: P, options: ['a', 'b'].map((key) => ({ key, dir: `stages/live/gate-live/options/o1/${key}`, angle: `Way ${key}` })) });
  tool('jobs.mjs', 'riffs', 'gate-live', 'o1');
  const riffs = tasks('riffs-gate-live-o1');
  ok(riffs.length === 2 && new Set(riffs.map((t) => t.family ?? 'claude')).size === 2 && riffs.every((t) => value(t, 'OUT_DIR').endsWith(`options/o1/${value(t, 'KEY')}`)) && riffs.find((t) => t.expect).expect.endsWith('option.json'), 'riffs: one job a version, each from another family');

  // ---- One check, sign-off, handoff
  section('One check, sign-off, handoff');
  const finish = new Date(Date.now() - 1000).toISOString();
  live('gate-live', 'rounds', 'sculpt', [P], { finish_asked_at: finish, entries: [{ id: 'e1', status: 'queued', source: 'owner' }] });
  ok(check().next.step === 'live rounds', 'Finish waits for what is still queued');
  live('gate-live', 'rounds', 'sculpt', [P], { finish_asked_at: finish });
  ok(check().next.step === 'subtract' && check().next.runbook_file === 'runbook/4-check.md', `finished: take away first (${check().next.step})`);
  tool('jobs.mjs', 'subtract', 'sculpt', 'gate-live');
  const cutJob = tasks('subtract-sculpt')[0];
  ok(value(cutJob, 'DIRECTION_ID') === P && value(cutJob, 'GATE_FILE') === 'none' && value(cutJob, 'RULES_FILE').endsWith('rules.json') && value(cutJob, 'RECORD_FILE') === 'none', 'subtract works on the live prototype, without a gate record');
  W(`stages/sculpt/${P}/cuts.md`, '# Cuts\nNone.');
  ok(check().next.step === 'remaining screens', `then the remaining screens (${check().next.step})`);
  makeProto('harden', P, true, false); // one from before the live rounds, as a version 2 lab has
  tool('jobs.mjs', 'build-harden', 'gate-live');
  ok(!has(`stages/harden/${P}/app/index.html`) && has(`stages/before-live/harden/${P}/app/index.html`) && value(tasks('build-harden')[0], 'IN_DIR').endsWith(`sculpt/${P}`), 'build-harden starts from the live prototype and sets an older full one aside');
  makeProto('harden', P, true, false);
  tool('pipeline.mjs', 'post-build', 'harden', '--profiles', '--no-jev');
  ok(check().next.step === 'one check', `then the one check (${check().next.step})`);
  tool('jobs.mjs', 'one-check', 'harden');
  const oneCheck = tasks('one-check-harden');
  ok(oneCheck.length === 1 && oneCheck[0].agent === 'walker' && value(oneCheck[0], 'VIEWPORTS') === 'desktop,phone' && value(oneCheck[0], 'URL').startsWith('file://') && value(oneCheck[0], 'OUT_FILE').endsWith('one-check.json'), 'one walker, both sizes');
  W(`stages/harden/${P}/one-check.json`, { would_change_mind: [{ screen: 's02-start', what: 'Moving a booking loses the first one', why: 'Work is lost' }], can_wait: [{ screen: 's01-start', what: 'The name is clipped', severity: 'low' }, { screen: 's01-start', what: 'Escape does nothing', severity: 'high' }], walked: [1, 2, 3] });
  ok(check().next.step === 'fixes', `something would change their mind: fix it (${check().next.step})`);
  tool('jobs.mjs', 'fix-defects', 'harden');
  ok(value(tasks('fix-defects-harden')[0], 'ONE_CHECK').endsWith('one-check.json') && value(tasks('fix-defects-harden')[0], 'FINDINGS') === 'none', 'fix-defects takes the one check by itself');
  W(`stages/harden/${P}/defects-fixed.md`, '# Fixed');
  ok(check().next.step === 'reality check', `product_repo is set, so the reality check runs (${check().next.step})`);
  W(`stages/harden/${P}/reality-check.md`, '# Fits');
  ok(check().next.step === 'bugs that can wait', `then the list of what can wait (${check().next.step})`);
  const craft = R(`stages/harden/${P}/craft-check.json`);
  W(`stages/harden/${P}/craft-check.json`, { ...craft, to_fix: [], left_after_last_round: [{ frame: 's01', check: 'long_label', text: 'Book this very long room' }] });
  tool('jobs.mjs', 'bugs', 'harden');
  const bugs = R(`stages/harden/${P}/bugs.json`);
  ok(bugs.map((b) => `${b.severity}:${b.from}`).join() === 'high:one_check,low:one_check,low:craft' && bugs.every((b) => b.what), 'bugs.json: what can wait and what the craft fixer left, worst first', JSON.stringify(bugs));
  ok(check().next.step === 'gate final (sign-off)' && /--live final/.test(check().next.detail), `then the sign-off (${check().next.step})`);
  live('gate-final', 'final', 'harden', [P]);
  ok(check().open_gate === 'gate-final' && check().next.runbook_file === 'runbook/4-check.md', 'the sign-off gate is open');
  W('stages/gates/gate-final.json', { gate: 'gate-final', kept: [{ id: P }], nudged: [] });
  ok(check().next.step === 'handoff' && check().next.runbook_file === 'runbook/5-handoff.md', `signed off: the handoff (${check().next.step})`);
  tool('jobs.mjs', 'handoff', P, '--from', 'harden');
  const hand = tasks(`handoff-${P}`)[0];
  ok(value(hand, 'IN_DIR').endsWith(`harden/${P}`) && value(hand, 'RECORD_FILES').endsWith('gate-1/record.md') && value(hand, 'BUGS_FILE').endsWith('bugs.json') && value(hand, 'RULES_FILE').endsWith('rules.json'), 'the handoff gets the records, the rules and the bugs');
  W(`stages/handoff/${P}-handoff.md`, '# Build it');
  ok(check().next.step === 'complete', `and it is done (${check().next.step})`);
}

// ---------------------------------------------------------------- 4
async function extras() {
  init();
  makeFixture();
  section('Extras: references and shoot --measure');
  const lib = await import(join(LAB, 'tools/lib.mjs'));
  const fencedParsed = lib.parseLooseJson('Summary {note} before fence:\n```json\n{"ok":true,"count":3}\n```\nTrailing {brace}');
  ok(fencedParsed?.ok === true && fencedParsed?.count === 3, 'lib.mjs parseLooseJson prefers fenced JSON block over braces in surrounding prose');
  const { chromium } = lib.playwright();
  browser = await chromium.launch();
  const shot = async (html, out, w = 800, h = 500) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.setContent(html); mkdirSync(dirname(join(LAB, out)), { recursive: true }); await p.screenshot({ path: join(LAB, out) }); await p.close(); };
  for (const area of ['finding', 'booking']) {
    for (const [i, prod] of ['acme', 'globex', 'initech', 'umbrella'].entries()) {
      await shot(`<body style="margin:0;background:#eef;font:24px system-ui;padding:30px">${prod} ${area}</body>`, `references/${area}/${prod}-0${i + 1}.png`);
      if (i === 0) await shot(`<body style="margin:0;background:#111;color:#eee;font:24px system-ui;padding:30px">${prod} dark</body>`, `references/${area}/${prod}-01-dark.png`);
    }
    W(`references/${area}/INDEX.md`, `# ${area}\nMode: paradigm\n\n| File | Product | Viewport | Shows | Why | Source | How I know |\n|---|---|---|---|---|---|---|\n| \`acme-01.png\` | Acme | desktop | List | Fast | https://example.com | measured |\n\n## Synthesis\n\n### Conventions\n- Keep free rooms visible.\n`);
  }
  const srv = await lib.serve(join(LAB, 'references'));
  W('references/page.html', '<style>button{height:36px;padding:8px 14px}</style><h1>Rooms</h1><button>Book</button>');
  const shootRes = await runAsync(['tools/shoot.mjs', `${srv.url}/page.html`, 'stages/tmp/shoot.png', '--viewport', 'phone', '--measure']);
  srv.close();
  ok(shootRes.status === 0 && has('stages/tmp/shoot.measure.json'), 'shoot.mjs --measure records computed DOM metrics');
  tool('refs-cache.mjs', 'export');
  ok(/finding/.test(tool('refs-cache.mjs', 'search', 'free rooms').stdout), 'refs-cache exports and searches cross-lab references');
  tool('refs-cache.mjs', 'import', 'finding', '--as', 'finding-copy');
  ok(has('references/finding-copy/INDEX.md'), 'refs-cache imports cached area into references/');
  rmSync(join(LAB, 'references/finding-copy'), { recursive: true, force: true });

  section('Extras: all lenses at once, craft checks, audit and synthesis');
  tool('jobs.mjs', 'generate-F0');
  ok(has('stages/runs/generate-F0.claude-1.json') && has('stages/runs/generate-F0.families.json'), 'generate-F0 spreads lenses across families');
  const f0Dirs = [
    { id: 'f0-01-document', family: 'claude', html: '<main data-main><h1>Fjord</h1><button>Book</button></main>', exempt: [] },
    { id: 'f0-02-canvas', family: 'codex', html: '<div style="border:1px solid #000;padding:12px;width:400px"><div style="border:1px solid #000;padding:8px"><p>Click here to drag a room onto the timeline.</p><button style="background:#fff;color:#f5f5f5">Save</button><button>Book this very long meeting room button now</button><button></button></div></div>', exempt: [] },
    { id: 'f0-08-triage', family: 'gemini', html: '<main data-main><h1>Needs room</h1><p>Edited 5m ago</p><button>Assign</button></main>', exempt: ['no_history_on_work_surface'] },
  ];
  for (const d of f0Dirs) {
    W(`stages/F0/${d.id}/meta.json`, { id: d.id, name: d.id, family: d.family, one_liner: `${d.id} pitch`, bet: `${d.id} bet`, concept_count: 3, craft_exemptions: d.exempt, assumes: [] });
    W(`stages/F0/${d.id}/thesis.md`, `# ${d.id}\n\nConcise 350-word thesis.`);
    W(`stages/F0/${d.id}/frames/${d.id}-desktop.html`, `<!doctype html><html data-frame="${d.id}-desktop" data-viewport="desktop" data-caption="Desktop"><body style="margin:0;padding:24px;font:16px system-ui">${d.html}</body></html>`);
  }
  tool('capture.mjs', 'frames', 'stages/F0/f0-02-canvas');
  const badQa = R('stages/F0/f0-02-canvas/captures/qa.json');
  const badDom = R('stages/F0/f0-02-canvas/captures/craft-dom.json');
  ok(badQa.some((q) => q.kind === 'unreadable') && badQa.some((q) => q.kind === 'no-label'), 'capture.mjs flags unreadable + unlabeled controls in qa.json');
  ok(badDom.act.some((f) => f.check === 'nested_box') && badDom.act.some((f) => f.check === 'instruction_text') && badDom.act.some((f) => f.check === 'long_label'), 'capture.mjs runs craft-dom.mjs and flags nested_box, instruction_text & long_label on pass 1');

  // Verify per-lens craft_exemptions suppress timestamp on f0-08-triage!
  tool('capture.mjs', 'frames', 'stages/F0/f0-08-triage');
  const exDom = R('stages/F0/f0-08-triage/captures/craft-dom.json');
  ok(exDom.exemptions.includes('no_history_on_work_surface') && !exDom.act.some((f) => f.check === 'timestamp'), 'craft_exemptions suppresses conflicting standing rule for f0-08-triage');

  // Fix f0-02-canvas and run pipeline + mock Jev craft check
  W('stages/F0/f0-02-canvas/frames/f0-02-canvas-desktop.html', '<!doctype html><html data-frame="f0-02-canvas-desktop" data-viewport="desktop" data-caption="Desktop"><body style="margin:0;padding:24px;font:16px system-ui"><main data-main><h1>Canvas</h1><button>Book</button></main></body></html>');
  tool('pipeline.mjs', 'post-build', 'F0', '--mock');
  ok(R('stages/F0/f0-02-canvas/captures/qa.json').length === 0 && R('stages/F0/f0-02-canvas/captures/craft-dom.json').act.length === 0, 'fixed direction passes qa.json and craft-dom.json cleanly');

  // Pack, binary audit & synthesis (NO scores!)
  tool('pack.mjs', 'F0', 'stages/F0/review', 'stages/F0/f0-01-document', 'stages/F0/f0-02-canvas', 'stages/F0/f0-08-triage');
  tool('jobs.mjs', 'audit', 'F0', 'stages/F0/review');
  tool('jobs.mjs', 'synthesize', 'stages/F0/review', '--keep', '2');
  W('stages/F0/review/audits/f0-01-document.json', { direction: 'f0-01-document', stage: 'F0', pass: true, gaps: [] });
  W('stages/F0/review/audits/f0-02-canvas.json', { direction: 'f0-02-canvas', stage: 'F0', pass: false, gaps: [{ rule: 'spec 1.3', what: 'Missing no-access state', severity: 'med', kind: 'defect' }] });
  W('stages/F0/review/synthesis.md', '# F0 Synthesis\nTwo distinct backbones.');
  W('stages/F0/review/synthesis.json', {
    stage: 'F0',
    order: ['f0-01-document', 'f0-02-canvas', 'f0-08-triage'],
    clusters: [{ name: 'Direct workspace', directions: ['f0-01-document', 'f0-02-canvas'], tradeoff: 'Structure vs freedom' }],
    standouts: ['f0-01-document', 'f0-02-canvas'],
    open_axes: [{ id: 'booking-confirm', label: 'Booking flow', question: 'One-click vs confirm sheet?', options: ['One-click', 'Inline confirm', 'Drawer'] }],
    per_direction: {
      'f0-01-document': { dir: 'stages/F0/f0-01-document', cluster: 'Direct workspace', bet: 'Inline live schedule doc', tradeoff: 'Less spatial overview', summary: 'Clean live doc', parts: [{ id: 'p1', name: 'Quick book bar', what: 'One-line book control', where: 'f0-01-document-desktop' }] },
      'f0-02-canvas': { dir: 'stages/F0/f0-02-canvas', cluster: 'Direct workspace', bet: 'Floorplan spatial board', tradeoff: 'Needs phone adaptation', summary: 'Spatial floorplan', parts: [] },
      'f0-08-triage': { dir: 'stages/F0/f0-08-triage', cluster: 'Queue', bet: 'Exception triage queue', tradeoff: 'Less browsing', summary: 'Queue-driven', parts: [] },
    },
    questions: [{ id: 'Q1', question: 'One-click book or confirm sheet?', directions: ['f0-01-document'] }],
  });
  tool('gate.mjs', 'build', 'gate-1', 'stages/F0/review', '--keep', '2');
  const g1Data = R('board/gates/gate-1/gate.json');
  ok(g1Data.items.length === 3 && g1Data.items[0].bet === 'Inline live schedule doc' && g1Data.items[0].scores === undefined && g1Data.noise_floor === undefined && g1Data.open_axes.length === 1, 'gate-1 carries cluster/bet/tradeoff/open_axes with zero numeric scores or noise floor');
  ok(g1Data.questions?.[0]?.id === 'q1', 'gate.mjs sanitizes uppercase synthesis question IDs (Q1 -> q1)');
  W('stages/gates/gate-1.feedback.json', { format: 1, gate: 'gate-1', submitted: true, notes: [{ id: 'n1', about: { direction: 'f0-01-document' }, text: 'Keep this backbone' }, { id: 'n2', about: { direction: 'f0-02-canvas' }, text: 'Also keep canvas to compare' }, { id: 'a1', about: { question: 'q1' }, choice: 'both', text: 'Try both as a variation axis' }], picks: [] });
  W('stages/gates/gate-1.verdicts.json', { 'f0-01-document': 'keep', 'f0-02-canvas': 'keep', 'f0-08-triage': 'scrap' });
  tool('gate.mjs', 'record', 'gate-1');
  W('stages/gates/gate-1.axes.json', g1Data.open_axes);

  section('Extras: two backbones, swappable axes, critics and variations (a version 2 lab half way)');
  tool('jobs.mjs', 'build-sculpt', 'gate-1');
  ok(has('stages/runs/build-sculpt.claude-1.json') && has('stages/runs/build-sculpt.families.json'), 'build-sculpt unlocks multi-family prototype building (Claude + Codex/Gemini)');
  // Verify jobs.mjs verify does NOT false-positive on pre-written builder.json!
  const verSculptBefore = run(process.execPath, ['tools/jobs.mjs', 'verify', 'stages/runs/build-sculpt.claude-1.json'], { allowFail: true });
  ok(verSculptBefore.status === 1, 'jobs.mjs verify rejects build-sculpt when only builder.json exists');

  makeProto('sculpt', 'f0-01-document', false, true);
  makeProto('sculpt', 'f0-02-canvas', false, true);
  tool('pipeline.mjs', 'post-build', 'sculpt', '--mock');
  ok(R('stages/sculpt/f0-01-document/captures/slots.json').length === 1, 'capture.mjs discovers pre-wired sculpt design axes (slots.json)');

  tool('pack.mjs', 'sculpt', 'stages/sculpt/review', 'stages/sculpt/f0-01-document', 'stages/sculpt/f0-02-canvas', '--blind', '--scenarios', '1,2');
  // Re-packing when stages/sculpt/review is passed in the directory list must skip utility folders without crashing
  tool('pack.mjs', 'sculpt', 'stages/sculpt/review', 'stages/sculpt/f0-01-document', 'stages/sculpt/f0-02-canvas', 'stages/sculpt/review', '--blind', '--scenarios', '1,2');
  const blindMap = R('stages/sculpt/review/mapping.json');
  const blindDocKey = Object.entries(blindMap).find(([, v]) => v === 'f0-01-document')?.[0];
  tool('jobs.mjs', 'critic', 'stages/sculpt/review');
  // Write blind critic JSON wrapped in markdown fences to verify unblinding + parseLooseJson
  W('stages/sculpt/review/critics/simplifier.json', '```json\n' + JSON.stringify({ critic: 'simplifier', stage: 'sculpt', directions: { [blindDocKey]: { strengths: ['Fast booking'], challenges: [{ where: 'header', issue: 'Mode label could fold into button', suggestion: 'Drop separate label' }] } } }, null, 2) + '\n```\n');
  W('stages/sculpt/review/synthesis.json', {
    stage: 'sculpt', order: ['f0-01-document', 'f0-02-canvas'], standouts: ['f0-01-document'],
    per_direction: {
      'f0-01-document': { dir: 'stages/sculpt/f0-01-document', bet: 'Inline schedule doc', tradeoff: 'Compact list', summary: 'Sharpest flow', parts: [] },
      'f0-02-canvas': { dir: 'stages/sculpt/f0-02-canvas', bet: 'Floorplan canvas', tradeoff: 'Busier on phone', summary: 'Spatial board', parts: [] },
    },
    questions: [],
  });
  tool('gate.mjs', 'build', 'gate-2', 'stages/sculpt/review', '--keep', '1');
  const g2Data = R('board/gates/gate-2/gate.json');
  ok(g2Data.items[0].critics.length === 1 && g2Data.items[0].slots.length === 1, 'gate-2 unblinds fenced critic challenges and surfaces pre-wired axes');

  // Test mid-gate variations + refresh
  W('stages/gates/gate-2.feedback.json', { format: 1, gate: 'gate-2', submitted: false, notes: [{ id: 'n9', kind: 'variations', about: { direction: 'f0-01-document', scenario: 's01', region: { x: 0.1, y: 0.1, w: 0.4, h: 0.1 } }, text: 'Try compact header' }], picks: [] });
  tool('jobs.mjs', 'variations', 'sculpt', 'gate-2');
  ok(has('stages/runs/variations-gate-2.claude-1.json') || has('stages/runs/variations-gate-2.families.json'), 'jobs.mjs variations creates variation task');
  tool('gate.mjs', 'refresh', 'gate-2');
  ok(R('board/gates/gate-2/gate.json').revision === 2, 'gate.mjs refresh increments revision atomically');

  // Lock in winner at Gate 2
  W('stages/gates/gate-2.feedback.json', { format: 1, gate: 'gate-2', submitted: true, variants: { 'f0-01-document': { 'booking-confirm': 'one-click' } }, notes: [{ id: 'n1', about: { direction: 'f0-01-document' }, text: 'Lock this one with one-click' }], picks: [] });
  W('stages/gates/gate-2.verdicts.json', { 'f0-01-document': 'keep', 'f0-02-canvas': 'scrap', 'f0-01-document::slot:booking-confirm': 'one-click' });
  tool('gate.mjs', 'record', 'gate-2');
  const g2Rec = R('stages/gates/gate-2.json');
  ok(Array.isArray(g2Rec.slot_verdicts) && g2Rec.slot_verdicts.some((sv) => sv.direction === 'f0-01-document' && sv.slot === 'booking-confirm' && sv.verdict === 'one-click'), 'gate.mjs record persists ::slot: verdicts in gate-2.json');

  section('Extras: data profiles, grouped walks, interrogation and the reality check');
  tool('jobs.mjs', 'subtract', 'sculpt', 'gate-2');
  W('stages/sculpt/f0-01-document/cuts.md', '# Cuts\nRemoved redundant label.');
  tool('jobs.mjs', 'build-harden', 'gate-2');
  makeProto('harden', 'f0-01-document', true, false);
  tool('pipeline.mjs', 'post-build', 'harden', '--profiles', '--no-jev');
  const profManifest = R('stages/harden/f0-01-document/captures/manifest.json');
  const profIds = R('stages/harden/f0-01-document/captures/profiles.json').map((p) => (typeof p === 'string' ? p : p.id));
  ok(profIds.join(',') === 'typical,empty,stress', 'capture.mjs --profiles discovers typical, empty, stress profiles');
  ok(profManifest.some((m) => m.profile === 'empty') && profManifest.some((m) => m.profile === 'stress'), 'capture.mjs --profiles captures empty and stress states');

  // Grouped per-persona walks!
  tool('jobs.mjs', 'walks', 'harden', '--by-persona', '--viewports', 'desktop');
  const walkRun = R('stages/runs/walks-harden-desktop.claude-1.json');
  ok(walkRun.tasks.length === 2 && walkRun.tasks.some((t) => t.values.PERSON === 'Organizer' && t.values.SCENARIOS === '1,2'), 'jobs.mjs walks --by-persona groups Organizer scenarios 1 & 2 into ONE session');

  // Drive real headless walker session with goto + profile, and verify walker sandbox!
  const url = `file://${join(LAB, 'stages/harden/f0-01-document/app/index.html')}#s01-start`;
  const badShots = run(process.execPath, ['tools/walker.mjs', 'start', 'bad-shots', url, 'desktop', 'brief'], { allowFail: true });
  const badHttp = run(process.execPath, ['tools/walker.mjs', 'start', 'bad-http', 'https://example.com', 'desktop'], { allowFail: true });
  const badEtc = run(process.execPath, ['tools/walker.mjs', 'start', 'bad-etc', '/etc/hosts', 'desktop'], { allowFail: true });
  const badSess = run(process.execPath, ['tools/walker.mjs', 'start', '../escape', url, 'desktop'], { allowFail: true });
  ok(badShots.status !== 0 && badHttp.status !== 0 && badEtc.status !== 0 && badSess.status !== 0, 'walker.mjs blocks shotsDir outside stages/, https:// URLs, /etc/hosts, and bad session names');
  tool('walker.mjs', 'start', 'smoke-org', url, 'desktop', join(LAB, 'stages/harden/f0-01-document/walks/shots/smoke-org'));
  const badGotoHttp = run(process.execPath, ['tools/walker.mjs', 'smoke-org', 'goto', 'https://example.com'], { allowFail: true });
  const badGotoEtc = run(process.execPath, ['tools/walker.mjs', 'smoke-org', 'goto', '/etc/hosts'], { allowFail: true });
  ok(badGotoHttp.status !== 0 && badGotoEtc.status !== 0, 'walker.mjs blocks goto to https://example.com and /etc/hosts');
  const clickOut = tool('walker.mjs', 'smoke-org', 'click', '1').stdout;
  const gotoOut = tool('walker.mjs', 'smoke-org', 'goto', '#s02-start').stdout;
  const profOut = tool('walker.mjs', 'smoke-org', 'profile', 'stress').stdout;
  tool('walker.mjs', 'smoke-org', 'stop');
  ok(/Confirmed: Fjord/.test(clickOut) && /Move booking/.test(gotoOut) && /Room 12 North/.test(profOut), 'walker.mjs drives click, goto #s02-start, and profile stress in one session');

  W('stages/harden/f0-01-document/walks/organizer-desktop.json', {
    direction: 'f0-01-document', person: 'Organizer', viewport: 'desktop', session: 'smoke-org',
    runs: [
      { scenario: 1, completed: true, met_success_condition: true, actions: 1, steps: [{ n: 1, did: 'click Book', saw: 'Confirmed', expected: 'Confirmed' }], dead_ends: [], confusions: [] },
      { scenario: 2, completed: true, met_success_condition: true, actions: 1, steps: [], dead_ends: [], confusions: [] },
    ],
  });
  tool('walks-summary.mjs', 'stages/harden/f0-01-document');
  const wSum = R('stages/harden/f0-01-document/walks/summary.json');
  ok(wSum.total === 2 && wSum.met === 2, 'walks-summary.mjs aggregates grouped per-persona runs');

  // Interrogate, reproduce, fix-defects & reality-check
  tool('jobs.mjs', 'interrogate', 'harden');
  tool('jobs.mjs', 'reproduce', 'harden');
  W('stages/harden/f0-01-document/interrogate/merged.json', { direction: 'f0-01-document', findings: [] });
  tool('jobs.mjs', 'fix-defects', 'harden');
  const fdRun = R('stages/runs/fix-defects-harden.claude-1.json');
  ok(fdRun.tasks[0].values.WALKS.endsWith('walks/summary.json'), 'fix-defects receives both interrogate findings and walks summary');
  W('stages/harden/f0-01-document/defects-fixed.md', '# Fixed\nNone.');
  tool('jobs.mjs', 'reality-check', 'f0-01-document', '--from', 'harden');
  ok(R('stages/runs/reality-check-f0-01-document.claude-1.json').tasks[0].values.PRODUCT_REPO === FAKE_REPO, 'jobs.mjs reality-check wires product_repo');
  W('stages/harden/f0-01-document/reality-check.md', '# Reality Check\nMatches /v1/rooms.');

  section('Extras: visual directions, rivals, polish takes, the board and handoff');
  tool('jobs.mjs', 'visual-directions', 'f0-01-document', '--from', 'harden', '--count', '3');
  ok(has('stages/runs/visual-f0-01-document.claude-1.json') && has('stages/runs/visual-f0-01-document.families.json'), 'visual-directions spreads across model families');
  for (const vid of ['v1-calm', 'v2-crisp']) {
    W(`stages/visual/${vid}/meta.json`, { id: vid, name: vid, one_liner: `${vid} tone` });
    W(`stages/visual/${vid}/frames/${vid}-desktop.html`, `<!doctype html><html data-frame="${vid}-desktop" data-viewport="desktop" data-caption="${vid}"><body style="margin:0;padding:24px;font:16px system-ui"><main data-main><h1>${vid}</h1><button>Book</button></main></body></html>`);
    if (vid === 'v1-calm') {
      W(`stages/visual/${vid}/frames/${vid}-desktop-dark.html`, `<!doctype html><html data-theme="dark" data-frame="${vid}-desktop-dark" data-viewport="desktop" data-caption="${vid} dark"><body style="margin:0;padding:24px;background:#111;color:#eee;font:16px system-ui"><main data-main><h1>${vid} dark</h1><button style="background:#222;color:#eee">Book</button></main></body></html>`);
      W(`stages/visual/${vid}/frames/${vid}-phone.html`, `<!doctype html><html data-frame="${vid}-phone" data-viewport="phone" data-caption="${vid} phone"><body style="margin:0;padding:16px;font:16px system-ui"><main data-main><h1>${vid}</h1><button>Book</button></main></body></html>`);
    }
  }
  tool('pipeline.mjs', 'post-build', 'visual', '--no-jev');
  tool('gate.mjs', 'build', 'gate-3a-visual', 'stages/visual', '--stage', 'visual');
  const g3a = R('board/gates/gate-3a-visual/gate.json');
  const v1Item = g3a.items.find((i) => i.id === 'v1-calm');
  ok(g3a.stage === 'visual' && v1Item?.images?.length === 3 && v1Item.images[0].id === 'v1-calm-desktop' && v1Item.images[2].theme === 'dark', 'gate-3a-visual preserves all 3 frames and sorts light desktop ahead of phone and dark');
  W('stages/gates/gate-3a-visual.feedback.json', { format: 1, gate: 'gate-3a-visual', submitted: true, notes: [{ id: 'n1', about: { direction: 'v1-calm' }, text: 'Go with calm' }], picks: [] });
  W('stages/gates/gate-3a-visual.verdicts.json', { 'v1-calm': 'keep', 'v2-crisp': 'scrap' });
  tool('gate.mjs', 'record', 'gate-3a-visual');

  tool('rivals.mjs', '--count', '2');
  const rivalMan = R('stages/F3/rivals/rival-acme/captures/manifest.json');
  ok(rivalMan.some((m) => m.theme === 'dark'), 'rivals.mjs preserves dark-mode rival captures without calibration');

  tool('jobs.mjs', 'port', 'f0-01-document', '--from', 'harden', '--visual', 'gate-3a-visual', '--family', 'codex');
  const portFam = R('stages/runs/port-f0-01-document.families.json');
  ok(realpathSync(portFam[0].dir) === realpathSync(join(LAB, 'stages/F3')), 'jobs.mjs port sets workspace dir to stages/F3 so Codex can write stages/F3/ds');
  tool('jobs.mjs', 'polish-parallel', 'f0-01-document', '--takes', '3', '--rivals');
  ok(has('stages/runs/polish-parallel-f0-01-document.claude-1.json') && has('stages/runs/polish-parallel-f0-01-document.families.json'), 'polish-parallel spreads takes across model families');

  makeProto('F3/f0-01-document', 'r0', true, false);
  makeProto('F3/f0-01-document', 'take-1', true, false);
  W('stages/F3/f0-01-document/take-1/meta.json', { id: 'f0-01-document-take-1', direction: 'f0-01-document', name: 'Document · Take 1', family: 'claude', one_liner: 'Take 1', key_states: ['take-1-s01-start-desktop'], concept_count: 3, assumes: [] });
  tool('pipeline.mjs', 'post-build', 'stages/F3/f0-01-document', '--dark', '--profiles', '--no-jev');
  const f3Man = R('stages/F3/f0-01-document/r0/captures/manifest.json');
  ok(f3Man.some((m) => m.theme === 'dark') && f3Man.some((m) => m.theme === 'dark' && m.profile === 'stress'), 'F3 pipeline captures light + dark modes AND dark data profiles');
  // Test mid-gate F3 post-build descending 1 level under stages/F3/<winner>/
  tool('pipeline.mjs', 'post-build', 'F3', '--only', 'take-1', '--dark', '--profiles', '--no-jev');
  // Test craft-fix targeting a single direction directory directly
  const origCraft = R('stages/F3/f0-01-document/r0/craft-check.json');
  W('stages/F3/f0-01-document/r0/craft-check.json', { ...origCraft, to_fix: [{ frame: 'r0-s01-start-desktop', check: 'long_label', detail: 'test' }] });
  tool('jobs.mjs', 'craft-fix', 'stages/F3/f0-01-document/r0', '--round', '1');
  ok(R('stages/runs/craft-fix-stages-F3-f0-01-document-r0-r1.claude-1.json').tasks.length === 1, 'jobs.mjs craft-fix handles a single direction folder directly');
  W('stages/F3/f0-01-document/r0/craft-check.json', origCraft);

  tool('gate.mjs', 'build', 'gate-3', 'stages/F3/f0-01-document', '--stage', 'F3', '--keep', '1');
  W('stages/gates/gate-3.feedback.json', { format: 1, gate: 'gate-3', submitted: true, notes: [{ id: 'n1', about: { direction: 'take-1' }, text: 'Ship take-1' }], picks: [] });
  W('stages/gates/gate-3.verdicts.json', { 'take-1': 'keep', r0: 'scrap' });
  tool('gate.mjs', 'record', 'gate-3');

  // Verify live Board app renders Gate 3 AND switches live Data Profiles in Playwright!
  const port = 4500 + Math.floor(Math.random() * 200);
  boardProc = spawn(process.execPath, [join(LAB, 'tools/board.mjs'), '--port', String(port), '--lab', LAB], { env });
  const boardUrl = await new Promise((resolveUrl, rejectUrl) => {
    const t = setTimeout(() => rejectUrl(new Error('board server start timeout')), 8000);
    boardProc.stdout.on('data', (d) => { const m = String(d).match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) { clearTimeout(t); resolveUrl(m[0]); } });
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await page.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  const consoleErrs = [];
  page.on('pageerror', (e) => consoleErrs.push(e.message));
  await page.goto(boardUrl, { waitUntil: 'networkidle' });
  await page.locator('.tile[data-dir="take-1"] .th').first().click();
  await page.waitForSelector('[data-testid="start"][data-profile]', { timeout: 6000 });
  const profBefore = await page.frameLocator('[data-testid="proto"]').locator('#list').textContent();
  await page.locator('[data-testid="start"]').click();
  await page.locator('.prof-b[data-profile="stress"]').click();
  await page.waitForTimeout(150);
  const profAfter = await page.frameLocator('[data-testid="proto"]').locator('#list').textContent();
  await page.locator('[data-testid="start"]').click();
  await page.locator('.prof-b[data-profile="empty"]').click();
  await page.waitForTimeout(150);
  const profEmpty = await page.frameLocator('[data-testid="proto"]').locator('#list').textContent();
  ok(profBefore.includes('Fjord') && profAfter.includes('Room 12 North') && profEmpty.includes('No rooms available'), 'live Gate Board toggles typical / stress / empty data profiles inside prototype iframe');

  // Check InfoPopover shows v2 bet/tradeoff, with the critic notes one click away, on Gate 2 (read-only)
  await page.goto(`${boardUrl}?gate=gate-2`, { waitUntil: 'networkidle' });
  await page.locator('.tile[data-dir="f0-01-document"] .th').first().click();
  await page.locator('[data-testid="where-dir"]').click();
  await page.locator('[data-testid="info"]').click();
  const infoText = await page.locator('[data-testid="info-pop"]').textContent();
  await page.locator('[data-testid="info-agents"]').click();
  const agentText = await page.locator('[data-testid="card-panel"]').textContent();
  ok(infoText.includes('Inline schedule doc') && /simplifier/i.test(agentText), 'InfoPopover shows v2 Bet and Trade-off, and leads to the unscored critic notes beside the design');
  ok(consoleErrs.length === 0, 'Gate Board renders v2 gates with zero page errors', consoleErrs.join('; '));
  await page.close();

  // Handoff (resolving meta.id + preserving base DIRECTION_ID + non-colliding out on Codex & Claude), verify & families test
  tool('jobs.mjs', 'handoff', 'f0-01-document-take-1', '--from', 'F3/f0-01-document', '--family', 'codex');
  const handoffFam = R('stages/runs/handoff-f0-01-document-take-1.families.json');
  ok(handoffFam[0].out.endsWith('.cli-f0-01-document-take-1-handoff.md'), 'jobs.mjs handoff avoids out/OUT_FILE collision on Codex/Gemini');
  tool('jobs.mjs', 'handoff', 'f0-01-document-take-1', '--from', 'F3/f0-01-document');
  const handoffRun = R('stages/runs/handoff-f0-01-document-take-1.claude-1.json');
  ok(handoffRun.tasks[0].values.IN_DIR.endsWith('stages/F3/f0-01-document/take-1') && handoffRun.tasks[0].values.DIRECTION_ID === 'f0-01-document',
    'jobs.mjs handoff resolves meta.id -> take-1 and passes base DIRECTION_ID');
  const verMissing = run(process.execPath, ['tools/jobs.mjs', 'verify', 'stages/runs/handoff-f0-01-document-take-1.claude-1.json'], { allowFail: true });
  ok(verMissing.status === 1 && has('stages/runs/handoff-f0-01-document-take-1.retry-1.claude-1.json'), 'jobs.mjs verify catches missing output and writes retry file');

  const famTest = run(process.execPath, ['tools/families.mjs', 'test'], { allowFail: true });
  ok(/ok\s+judge reads a file/.test(famTest.stdout) && /ok\s+worker writes in its folder/.test(famTest.stdout) && /ok\s+worker can't write outside the lab/.test(famTest.stdout),
    'families.mjs test passes file-read, workspace-write and escape checks against fake codex & agy CLIs', famTest.stdout.slice(-400));

  const finalCheck = check();
  ok(finalCheck.next.step === 'complete', `a version 2 lab with its last gate recorded is done (${finalCheck.next.step})`);
}

try {
  await { 1: packaging, 2: guards, 3: loop, 4: extras }[parts[0]]();
} catch (err) {
  failures++;
  console.error(`\nUNEXPECTED ERROR: ${err.stack ?? err.message}`);
} finally {
  if (boardProc) boardProc.kill();
  if (browser) await browser.close();
  if (!keep) rmSync(ROOT, { recursive: true, force: true });
  else console.log(`\nKept temp lab at ${LAB}`);
}

console.log(`\nSummary: ${passes} passed, ${failures} failed.`);
process.exit(failures ? 1 : 0);
