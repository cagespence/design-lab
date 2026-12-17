// End-to-end test of the engine's tools on a throwaway lab. No agents run: the test writes the
// files agents would write (directions, judge reports, walks, decisions) and checks that every
// tool reads and writes them correctly. The lab runs three model families (Claude, Codex and
// Gemini) against fake codex and agy (Antigravity, the Gemini family's CLI) on PATH, then Claude alone.
//
//   node test/smoke.mjs [--keep]
//
// Needs Playwright with Chromium. Set PLAYWRIGHT_FROM to a package.json that depends on
// playwright or @playwright/test, or run `npm install` in test/.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = join(REPO, 'plugins/design-lab/engine');
const keep = process.argv.includes('--keep');
const ROOT = mkdtempSync(join(tmpdir(), 'design-lab-smoke-'));
const LAB = join(ROOT, 'lab');
const BIN = join(ROOT, 'bin');
// Fake CLIs come first on PATH, so the real codex or agy never runs.
const env = { ...process.env, PATH: `${BIN}:${process.env.PATH}`, PLAYWRIGHT_FROM: process.env.PLAYWRIGHT_FROM ?? join(REPO, 'test/package.json') };

// A fake model CLI: logs each call to <BIN>/calls-<name>.jsonl and answers like the real one would.
// It can read the probe's note and write the probe's file; it can't see images.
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
else if (!writable) answer = JSON.stringify({ spec_check: 'fake', scores: {}, ranking: [], notes: {} });
${name === 'codex' ? "fs.writeFileSync(val('-o'), answer);" : "console.log(JSON.stringify({ response: answer, stats: {} }));"}
`;
mkdirSync(BIN, { recursive: true });
for (const [n, body] of [['codex', FAKE('codex')], ['agy', FAKE('agy')],
  ['slowcli', '#!/usr/bin/env node\nif (process.argv[2] === \'--version\') process.exit(0);\nsetTimeout(() => {}, 60000);\n'],
  ['echocli', '#!/usr/bin/env node\nif (process.argv[2] === \'--version\') process.exit(0);\nconsole.log(\'echo: \' + process.argv.slice(2).join(\' \').slice(0, 80));\n']]) {
  writeFileSync(join(BIN, n), body);
  chmodSync(join(BIN, n), 0o755);
}
const calls = (n) => (existsSync(join(BIN, `calls-${n}.jsonl`)) ? readFileSync(join(BIN, `calls-${n}.jsonl`), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

let failures = 0;
let browser = null;
let passes = 0;
const ok = (cond, what, detail = '') => {
  if (cond) { passes++; console.log(`  ok   ${what}`); } else { failures++; console.log(`  FAIL ${what}${detail ? `\n       ${detail}` : ''}`); }
};
const section = (t) => console.log(`\n${t}`);
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: LAB, env, encoding: 'utf8', ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
  return r;
};
const node = (...args) => run(process.execPath, args);
// For a tool that talks to a server running in this process: spawnSync would block the server.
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

try {
  // ---------------------------------------------------------------- syntax
  section('Syntax');
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const scripts = walk(ENGINE).filter((p) => /\.(mjs|js)$/.test(p));
  const bad = scripts.filter((p) => spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' }).status !== 0 && !p.endsWith('claude-batch.js'));
  ok(!bad.length, `${scripts.length} scripts pass node --check`, bad.join(', '));
  const wf = readFileSync(join(ENGINE, 'template/workflows/claude-batch.js'), 'utf8').replace('export const meta', 'const meta');
  let wfOk = true;
  try { new Function('args', 'phase', 'log', 'parallel', 'agent', `return (async () => { ${wf} })`); } catch (e) { wfOk = false; console.log(e.message); }
  ok(wfOk, 'workflows/claude-batch.js parses as a workflow body');
  const boardHtml = join(ENGINE, 'template/board/app/index.html');
  ok(existsSync(boardHtml) && /<script[^>]+src="[^"]+\.js"/.test(readFileSync(boardHtml, 'utf8')), 'the built board ships in template/board/app');
  for (const f of ['.claude-plugin/marketplace.json', 'plugins/design-lab/.claude-plugin/plugin.json']) {
    let j = null; try { j = JSON.parse(readFileSync(join(REPO, f), 'utf8')); } catch { /* fails below */ }
    const ver = j?.version ?? j?.plugins?.[0]?.version;
    ok(j?.name === 'design-lab' && ver === '0.7.0', `${f} is valid JSON at 0.7.0`);
  }
  for (const s of ['new', 'run', 'report']) {
    const md = readFileSync(join(REPO, `plugins/design-lab/skills/${s}/SKILL.md`), 'utf8');
    ok(new RegExp(`^---\\nname: ${s}\\ndescription: .+\\n---`, 'm').test(md), `skill ${s} has name and description frontmatter`);
  }

  for (const a of ['judge', 'walker', 'builder']) {
    const md = readFileSync(join(REPO, `plugins/design-lab/agents/${a}.md`), 'utf8');
    const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const tools = (fm.match(/^tools: (.+)$/m)?.[1] ?? '').split(/,\s*/);
    ok(new RegExp(`^name: ${a}$`, 'm').test(fm) && /^description: .+/m.test(fm) && /^model: \w+/m.test(fm) && tools.includes('Read') && !tools.some((t) => /^mcp__|Browser|WebFetch/.test(t)) && (a !== 'judge' || !tools.includes('Bash')),
      `agent ${a} sets name, description, model and tools in frontmatter, with no browser tools${a === 'judge' ? ' and no shell' : ''}`);
  }

  // ---------------------------------------------------------------- init
  section('Init');
  run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB, '--name', 'Smoke Lab', '--no-git'], { cwd: ROOT });
  ok(has('RUNBOOK.md') && has('tools/jobs.mjs') && has('seats/interface-designer.md') && has('lenses.json') && has('.engine.json'), 'init copies the template, library and engine record');
  ok(R('lab.json').name === 'Smoke Lab', 'init sets the lab name');
  ok(!R('lab.json').stages?.F2?.walks && R('lab.json').decisions?.enabled === false && R('lab.json').decisions?.mode === 'shadow', 'init template leaves F2.walks to track defaults and keeps decisions opt-in shadow');
  const hookCfg = R('.claude/settings.json').hooks?.PreToolUse?.[0];
  ok(hookCfg && /tools\/guard\.mjs/.test(hookCfg.hooks[0].command) && ['Read', 'Write', 'Bash', 'mcp__Claude_Browser__navigate'].every((t) => new RegExp(hookCfg.matcher).test(t)) && !new RegExp(hookCfg.matcher).test('Agent'),
    'init registers the isolation guard as a PreToolUse hook in the lab');
  const refused = run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB], { cwd: ROOT, allowFail: true });
  ok(refused.status !== 0, 'init refuses a folder that is not empty');

  // ---------------------------------------------------------------- fixture brief
  const cfg = R('lab.json');
  Object.assign(cfg, {
    subject: 'a smoke-test product for booking meeting rooms',
    generic_baseline: 'a calendar grid with a booking form',
    first_class: [
      { id: 'phone', name: 'Phone', definition: 'The phone version is designed for the phone.' },
      { id: 'agent', name: 'Agent', definition: 'An agent can book and change rooms for a person, in the app or from another client.' },
    ],
    edge_cases: ['no rooms free', 'no access to a building'],
    constraints: ['at most 3 bookings per person per day'],
    families: { claude: true, codex: true, gemini: true },
    councils: { F0: ['interface-designer', 'ai-native', 'complexity-critic', 'accessibility', 'glance-reader', 'power-user'], F1: ['interface-designer', 'complexity-critic', 'accessibility', 'power-user'], F2: ['interface-designer', 'accessibility', 'glance-reader', 'power-user'], F3: ['interface-designer', 'accessibility', 'glance-reader', 'power-user'] },
    references: { source: 'folder', collection_id: null, intent: 'smoke' },
  });
  W('lab.json', cfg);
  W('brief/spec.md', `# Rooms: capability spec\n\n## Key concepts\n\nA room has a capacity and a building. A booking holds a room for a time.\n\n## Capabilities\n\n### 1. Booking\n\n1.1 A person books a free room for a time range.\n1.2 A person changes or cancels their booking.\n\n### 2. Finding\n\n2.1 A person finds a free room that fits a group.\n\n## Limits\n\nAt most 3 bookings per person per day.\n\n## Reading rules\n\n1. A room is free when no booking overlaps the range.\n`);
  W('brief/people-and-scenarios.md', `# Rooms: people and scenarios\n\n## People\n\n| Person | Relationship | Cares about |\n|---|---|---|\n| **Organizer** | Books rooms | Speed |\n\n## Scenarios\n\n| # | Person | Entry | Goal | Success |\n|---|---|---|---|---|\n| 1 | Organizer | Blank | Book a room for 6 people tomorrow at 10 | A confirmed booking shows |\n| 2 | Organizer | Link | Move a meeting to another room | The booking shows the new room |\n| 3 | Organizer (phone) | Notification | Cancel a booking | The booking is gone |\n| 4 | Agent | Another client | Book a room for a person | The person sees the booking |\n`);
  W('references/areas.json', { areas: [{ id: 'finding', question: 'How do products show free rooms?', calibration_question: 'Which screen finds a free room faster?' }, { id: 'booking', question: 'How do products confirm a booking?', calibration_question: 'Which screen confirms more clearly?' }] });
  W('data/sample-data.json', { _about: 'smoke', rooms: [{ id: 'r1', name: 'Fjord', capacity: 6 }] });

  // ---------------------------------------------------------------- rubrics + check
  section('Rubrics and check');
  tool('rubrics.mjs');
  const stages = R('rubrics/stages.json').stages;
  ok(stages.F1.categories.some((c) => c.id === 'agent') && stages.F1.categories.some((c) => c.id === 'phone'), 'first-class surfaces become F1 categories');
  ok(stages.F2.categories.find((c) => c.id === 'edge_cases').definition.includes('no rooms free'), 'edge cases fill the F2 rubric');
  ok(/calendar grid/.test(stages.F0.categories.find((c) => c.id === 'distinctiveness').definition), 'the generic baseline fills the F0 rubric');
  const FAMS = ['claude', 'codex', 'gemini'];
  const balanced = (st) => Object.values(st).every((s) => FAMS.every((f) => s.council.filter((c) => c.family === f).length >= (s.council.length >= 6 ? 2 : 1)));
  ok(balanced(stages), 'every council seats every family (two each at six seats)', JSON.stringify(Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.council.map((c) => c.family)]))));
  const check = JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { allowFail: true }).stdout);
  ok(check.setup.some((s) => s.ok && /codex CLI/.test(s.what)) && check.setup.some((s) => s.ok && /agy CLI/.test(s.what)) && check.setup.some((s) => s.ok && /gemini's guard hook/.test(s.what)), 'check.mjs finds each family\'s CLI');
  const blocking = check.setup.filter((s) => !s.ok && !s.warning);
  ok(!blocking.length, 'check.mjs finds no setup problems in the fixture', blocking.map((b) => b.what).join('; '));
  ok(check.next.step === 'scout', `check.mjs names the next step (${check.next.step})`);

  // ---------------------------------------------------------------- references (fake scout)
  section('References, calibration, rivals');
  const lib = await import(join(LAB, 'tools/lib.mjs'));
  const { chromium } = lib.playwright();
  browser = await chromium.launch();
  const shot = async (html, out, w = 800, h = 500) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.setContent(html); mkdirSync(dirname(join(LAB, out)), { recursive: true }); await p.screenshot({ path: join(LAB, out) }); await p.close(); };
  const products = ['acme', 'globex', 'initech', 'umbrella'];
  for (const area of ['finding', 'booking']) {
    const rows = [];
    for (const [i, prod] of products.entries()) {
      const f = `${prod}-0${i + 1}.png`;
      await shot(`<body style="margin:0;background:hsl(${i * 70},50%,85%);font:32px system-ui;padding:40px">${prod} ${area}</body>`, `references/${area}/${f}`, i === 3 ? 390 : 800, i === 3 ? 844 : 500);
      rows.push(`| ${f} | ${prod} | ${area} screen | why | https://example.com |`);
    }
    W(`references/${area}/INDEX.md`, `| File | Product | Shows | Why | Source |\n|---|---|---|---|---|\n${rows.join('\n')}\n`);
  }
  tool('calibration.mjs', 'pairs', '2');
  const pairs = R('calibration/pairs.json');
  ok(pairs.length === 4 && pairs.every((p) => p.a.file.split('/').pop().split('-')[0] !== p.b.file.split('/').pop().split('-')[0]), 'calibration pairs hold two different products each');
  ok(has('calibration/pack/pairs.json'), 'calibration writes a judge pack');
  tool('gate.mjs', 'pairs', 'calibration', 'calibration/pairs.json');
  const calGate = R('board/gates/calibration/gate.json');
  ok(calGate.items.length === 4 && calGate.lab_name === 'Smoke Lab' && calGate.status === 'live', 'gate pairs builds the live calibration board');
  W('stages/gates/calibration.feedback.json', { format: 1, gate: 'calibration', submitted: true,
    picks: pairs.map((p) => ({ pair: p.id, pick: 'a' })),
    notes: pairs.map((p, i) => ({ id: `n${i + 1}`, about: { pair: p.id, side: 'a', reason: true }, text: 'clearer' })) });
  tool('gate.mjs', 'record', 'calibration');
  const calRec = R('stages/gates/calibration.json');
  ok(calRec.picks.length === 4 && calRec.picks.every((p) => p.note === 'clearer'), 'gate record reads calibration picks and reasons');
  // The owner picks "a" everywhere. Claude agrees half the time; Codex always, except two seats;
  // Gemini always, except one.
  for (const seat of ['interface-designer', 'ai-native', 'complexity-critic', 'glance-reader', 'power-user', 'accessibility']) {
    W(`calibration/judges/${seat}-claude.json`, { picks: pairs.map((p, i) => ({ id: p.id, pick: i % 2 ? 'b' : 'a' })) });
    W(`calibration/judges/${seat}-codex.json`, { picks: pairs.map((p) => ({ id: p.id, pick: ['power-user', 'glance-reader'].includes(seat) ? 'b' : 'a' })) });
    W(`calibration/judges/${seat}-gemini.json`, { picks: pairs.map((p) => ({ id: p.id, pick: seat === 'power-user' ? 'b' : 'a' })) });
  }
  W('calibration/judges-r2/interface-designer-claude.json', { picks: pairs.map((p) => ({ id: p.id, pick: 'a' })) });
  tool('calibration.mjs', 'score');
  const fams = R('calibration/seat-families.json');
  ok(fams['power-user'].family === 'claude' && fams['glance-reader'].family === 'gemini' && fams['complexity-critic'].family === 'codex', 'calibration picks the best of three families per seat, lab.json order on a tie', JSON.stringify(fams));
  ok(R('calibration/agreement.json').find((r) => r.seat === 'interface-designer' && r.family === 'claude').total === 8, 'calibration pools every judges* folder');
  tool('rubrics.mjs');
  const calibrated = R('rubrics/stages.json');
  ok(calibrated.built_from.calibration, 'rubrics use the calibration results');
  ok(balanced(calibrated.stages) && calibrated.stages.F0.council.some((c) => c.moved), 'rubrics move seats so every family keeps its minimum', JSON.stringify(calibrated.stages.F0.council));
  tool('rivals.mjs', '--count', '2');
  const rivals = readdirSync(join(LAB, 'stages/F3/rivals'));
  ok(rivals.length === 2 && rivals[0] === 'rival-acme', `rivals prefer the owner's calibration picks (${rivals.join(', ')})`);
  ok(R('stages/F3/rivals/rival-umbrella/captures/manifest.json')?.[0]?.viewport === 'phone' || R(`stages/F3/rivals/${rivals[1]}/captures/manifest.json`).length > 0, 'rivals lay out screens as a direction');

  // shoot.mjs against a local page (including --measure)
  const srv = await lib.serve(join(LAB, 'references'));
  W('references/page.html', '<style>button{height:36px;padding:8px 14px;border-radius:8px;box-shadow:0 1px 2px rgba(0,0,0,.1)}</style><h1>hello</h1><button>Save</button>');
  const shotRun = await runAsync(['tools/shoot.mjs', `${srv.url}/page.html`, 'stages/tmp/shoot.png', '--viewport', 'phone', '--measure']);
  srv.close();
  const meas = has('stages/tmp/shoot.measure.json') ? R('stages/tmp/shoot.measure.json') : null;
  ok(shotRun.status === 0 && has('stages/tmp/shoot.png'), 'shoot.mjs screenshots a page', shotRun.out.trim());
  ok(meas && meas.typography?.length > 0 && meas.controls?.some((c) => c.text === 'Save' && c.height === 36) && Array.isArray(meas.surfaces) && Array.isArray(meas.animations), 'shoot.mjs --measure records computed typography, controls, surfaces and animations');

  // ---------------------------------------------------------------- F0
  section('F0: capture, council, noise, gate');
  const F0 = [['f0-01-document', 'claude'], ['f0-02-canvas', 'codex'], ['f0-03-table', 'gemini']];
  for (const [id, family] of F0) {
    const bad = id === 'f0-02-canvas' ? '<button style="background:#fff;color:#f4f4f4">Save</button><button></button>' : '<button>Book</button>';
    W(`stages/F0/${id}/thesis.md`, `# ${id}\n\nIdea.`);
    W(`stages/F0/${id}/meta.json`, { id, name: id, family, one_liner: 'x', concept_count: 5 });
    W(`stages/F0/${id}/sketch.html`, `<body style="margin:0"><section data-frame="${id}-desktop" data-viewport="desktop" data-caption="Desktop" style="width:1440px;height:900px">${bad}</section><section data-frame="${id}-phone" data-viewport="phone" data-caption="Phone" style="width:390px;height:844px"><button>Book</button></section></body>`);
    tool('capture.mjs', 'frames', `stages/F0/${id}`);
  }
  ok(F0.every(([id]) => R(`stages/F0/${id}/captures/manifest.json`).length === 2), 'capture frames writes one image per viewport');
  const qa = R('stages/F0/f0-02-canvas/captures/qa.json');
  ok(qa.some((q) => q.kind === 'unreadable') && qa.some((q) => q.kind === 'no-label'), 'capture flags unreadable and unlabeled controls');
  ok(R('stages/F0/f0-01-document/captures/qa.json').length === 0, 'capture passes readable controls');
  // Overflow fixture: flags page overflow + un-ellipsized clipped text, ignores intentional ellipsis.
  W('stages/F0/f0-overflow/sketch.html', `<body style="margin:0"><section data-frame="f0-overflow-phone" data-viewport="phone" data-caption="Overflow" style="width:390px;height:844px"><div style="width:500px">Wide bar</div><div style="width:60px;overflow:hidden;white-space:nowrap">Clipped text without ellipsis here</div><div style="width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Intentional ellipsis truncation</div></section></body>`);
  const ovRun = run(process.execPath, ['tools/capture.mjs', 'frames', 'stages/F0/f0-overflow']);
  const ovQa = R('stages/F0/f0-overflow/captures/qa.json');
  ok(ovQa.some((q) => q.kind === 'overflow' && q.axis === 'page') && ovQa.some((q) => q.kind === 'overflow' && q.axis === 'element' && /Clipped/.test(q.text)) && !ovQa.some((q) => /Intentional/.test(q.text ?? '')), 'capture flags page and clipped-text overflow while skipping intentional ellipsis', JSON.stringify(ovQa));
  ok(/overflow/i.test(ovRun.stdout) && !/contrast undefined/.test(ovRun.stdout), 'capture prints overflow entries with their own message');
  rmSync(join(LAB, 'stages/F0/f0-overflow'), { recursive: true, force: true });

  const council = (dir, stage, ids) => { tool('pack.mjs', stage, dir, ...ids.map((id) => `stages/${stage}/${id}`)); return R(`${dir}/council.json`); };
  const fakeRound = (dir, round, bump = 0) => {
    const c = R(`${dir}/council.json`); const map = R(`${dir}/mapping.json`);
    const cats = R('rubrics/stages.json').stages[c.stage].categories.map((x) => x.id);
    for (const { seat, family } of c.seats) {
      const scores = {}; const notes = {};
      for (const [label, id] of Object.entries(map[seat])) {
        const built = c.directions.find((d) => d.id === id).family;
        const base = 6 + c.directions.findIndex((d) => d.id === id) * 0.5 + (built === family ? 1 : 0) + bump;
        scores[label] = Object.fromEntries([...cats.map((k) => [k, Math.min(10, base)]), ['concept_count', 5]]);
        notes[label] = { strengths: ['clear'], problems: [{ where: 'frame 1', problem: 'p', fix: 'f', severity: 'low' }] };
      }
      const ranking = Object.keys(scores).sort((a, b) => scores[b][cats[0]] - scores[a][cats[0]]);
      W(`${dir}/${round}/${seat}.json`, `Here you go:\n${JSON.stringify({ spec_check: 'ok', scores, ranking, notes })}`);
    }
  };
  const f0 = council('stages/F0/council', 'F0', F0.map(([id]) => id));
  ok(f0.seats.length === 6 && f0.directions.find((d) => d.id === 'f0-03-table').family === 'gemini', 'pack writes the council with builder families');
  const firstSeat = f0.seats[0].seat;
  ok(readdirSync(join(LAB, 'stages/F0/council/packs', firstSeat)).includes('A') && has(`stages/F0/council/packs/${firstSeat}/A/thesis.md`), 'pack writes blind labeled folders');
  fakeRound('stages/F0/council', 'round1');
  tool('score.mjs', 'stages/F0/council', '--round', 'round1');
  tool('deliberation.mjs', 'stages/F0/council');
  ok(readdirSync(join(LAB, 'stages/F0/council/packs', firstSeat, 'others')).length === 5, 'deliberation hands each seat the other reports');
  fakeRound('stages/F0/council', 'round2');
  council('stages/F0/council-noise', 'F0', F0.map(([id]) => id));
  fakeRound('stages/F0/council-noise', 'round2', 0.05);
  tool('score.mjs', 'stages/F0/council', '--round', 'round2', '--compare', 'stages/F0/council-noise');
  const summary = R('stages/F0/council/summary.json');
  ok(summary.ranking.length === 3 && Object.values(summary.directions).every((d) => typeof d.cross === 'number' && typeof d.balanced === 'number' && Object.keys(d.by_family).length === 3), 'score adds cross-family, balanced and per-family scores');
  ok(FAMS.every((f) => summary.own_family_bias[f] > 0.5), `score measures each family's own-family bias (${JSON.stringify(summary.own_family_bias)})`);
  ok(summary.families.join() === FAMS.join() && summary.cross_family_ranking.length === 3 && summary.family_balanced_ranking.length === 3, 'summary lists the families and the two extra rankings');
  ok(/Gemini seats/.test(readFileSync(join(LAB, 'stages/F0/council/summary.md'), 'utf8')), 'summary.md has a column per family');
  ok(Math.abs(R('stages/noise.json').F0.mean_abs_diff - 0.05) < 0.01, 'score --compare writes stages/noise.json');
  W('stages/F0/council/chair.json', { per_direction: { 'f0-01-document': { summary: 's', strengths: ['a'], top_problems: ['b'] } }, recommended_keep: ['f0-03-table'], questions: ['Should the agent confirm before booking?', 'One room list or a map?'], grafts: [] });
  W('stages/F0/council/chair.md', '# Chair\n\nok');
  const g1 = tool('gate.mjs', 'build', 'gate-1', 'stages/F0/council', '--keep', '2').stdout;
  const gate1 = R('board/gates/gate-1/gate.json');
  ok(gate1.lab_name === 'Smoke Lab' && gate1.questions.length === 2 && gate1.noise_floor > 0, 'gate build writes lab name, questions and noise floor');
  ok(gate1.items.every((i) => 'cross' in i.scores && Object.keys(i.scores.by_family).length === 3 && 'tie_with_above' in i && 'artifact_url' in i), 'gate items carry per-family and cross scores, tie flag and page link');
  ok(gate1.families.join() === FAMS.join(), 'gate.json lists the families for the board');
  ok(gate1.status === 'live' && R('board/gates/calibration/gate.json').status === 'closed', 'gate build makes the new gate live and closes the last one');
  ok(gate1.questions.every((q) => /^q\d+$/.test(q.id)) && gate1.questions[0].question === 'Should the agent confirm before booking?' && gate1.items.every((i) => i.images.every((im) => has(im.src))), 'gate questions normalize strings with ids and text, and images point at lab files');
  W('stages/gates/gate-1.feedback.json', { format: 1, gate: 'gate-1', submitted: true, notes: [
    { id: 'gate', about: { gate: true }, text: 'good start' },
    { id: 'n1', about: { direction: 'f0-01-document' }, text: 'yes' },
    { id: 'n2', about: { direction: 'f0-03-table' }, text: 'fewer columns' },
    { id: 'n3', about: { direction: 'f0-02-canvas' }, text: 'graft the map' },
    { id: 'a2', about: { question: 'q2' }, choice: 'both', text: '' },
    { id: 'a1', about: { question: 'q1' }, choice: null, text: 'Only for rooms over 10 people' },
  ] });
  tool('gate.mjs', 'record', 'gate-1');
  const draft = R('stages/gates/gate-1.json');
  ok(draft.unsorted.length === 3 && !draft.verdicts_inferred && draft.note === 'good start', 'gate record keeps words without a verdict as unsorted');
  W('stages/gates/gate-1.verdicts.json', { 'f0-01-document': 'keep', 'f0-03-table': 'nudge', 'f0-02-canvas': 'scrap' });
  tool('gate.mjs', 'record', 'gate-1');
  const rec = R('stages/gates/gate-1.json');
  ok(rec.submitted && rec.kept.length === 1 && rec.nudged.length === 1 && rec.scrapped.length === 1 && rec.nudged[0].note === 'fewer columns', 'gate record sorts keep, nudge and scrap from the verdicts file');
  ok(rec.answers.length === 2 && rec.answers[0].id === 'q1' && rec.answers[1].choice === 'both', 'gate record keeps question answers in order');

  // ---------------------------------------------------------------- F1
  section('F1: storyboards and contact sheets');
  const F1 = ['f0-01-document', 'f0-03-table'];
  for (const id of F1) {
    const frames = [1, 2].flatMap((s) => ['desktop', 'phone'].map((vp, k) => `<section data-frame="${id}-s0${s}-${k + 1}" data-viewport="${vp}" data-caption="S${s} ${vp}" style="width:${vp === 'phone' ? 390 : 1440}px;height:${vp === 'phone' ? 844 : 900}px"><button>Book</button></section>`));
    frames.push(`<section data-frame="${id}-overview" data-viewport="desktop" data-caption="Overview" style="width:1440px;height:900px">x</section>`);
    frames.push(`<section data-frame="${id}-edge-empty" data-viewport="desktop" data-caption="No rooms free" style="width:1440px;height:900px">x</section>`);
    W(`stages/F1/${id}/storyboard.html`, `<body style="margin:0">${frames.join('')}</body>`);
    W(`stages/F1/${id}/meta.json`, { id, name: id, one_liner: 'x', key_frames: [`${id}-s01-1`] });
    W(`stages/F1/${id}/builder.json`, { stage: 'F1', family: id.includes('01') ? 'claude' : 'gemini' });
    tool('capture.mjs', 'frames', `stages/F1/${id}`);
  }
  council('stages/F1/council', 'F1', F1);
  const s1 = R('stages/F1/council/council.json').seats[0].seat;
  const sheets = readdirSync(join(LAB, 'stages/F1/council/packs', s1, 'A'));
  ok(['s01.png', 's02.png', 'edges.png', 'screens.png'].every((f) => sheets.includes(f)), `pack makes scenario, edge and other-screen sheets (${sheets.join(', ')})`);
  const caps = R(`stages/F1/council/packs/${s1}/captions.json`);
  ok(Object.values(caps).some((c) => c.startsWith('Other screens')) && !Object.values(caps).some((c) => /NaN/.test(c)), 'contact sheet captions name other screens, never "Scenario NaN"');
  tool('pack.mjs', 'F1', 'stages/F1/council-s1', ...F1.map((id) => `stages/F1/${id}`), '--scenarios', '1');
  const filtered = readdirSync(join(LAB, 'stages/F1/council-s1/packs', s1, 'A'));
  ok(filtered.includes('s01.png') && !filtered.includes('s02.png') && filtered.includes('screens.png'), '--scenarios keeps edge and other-screen sheets');

  // ---------------------------------------------------------------- F2
  section('F2: prototypes, walks, gate with prototypes');
  const F2 = ['f0-01-document', 'f0-03-table'];
  for (const id of F2) {
    W(`stages/F2/${id}/app/index.html`, `<!doctype html><link rel="stylesheet" href="app.css"><body><div id="app"></div><script src="app.js"></script></body>`);
    W(`stages/F2/${id}/app/app.css`, 'body{font:16px system-ui}');
    W(`stages/F2/${id}/app/app.js`, `const r=()=>{document.getElementById('app').innerHTML='<h1>'+(location.hash||'#home')+'</h1><button>Book</button>'};addEventListener('hashchange',r);r();`);
    W(`stages/F2/${id}/states.json`, [
      { id: `${id}-s01-1`, hash: '#home', viewport: 'desktop', caption: 'Home' },
      { id: `${id}-s01-2`, hash: '#book', viewport: 'phone', caption: 'Book' },
      { id: `${id}-edge-empty`, hash: '#empty', viewport: 'desktop', caption: 'Empty' },
    ]);
    W(`stages/F2/${id}/meta.json`, { id, name: id, one_liner: 'x', key_states: [`${id}-s01-1`] });
    W(`stages/F2/${id}/builder.json`, { stage: 'F2', family: 'claude' });
    tool('capture.mjs', 'states', `stages/F2/${id}`);
    for (const [s, vp, met] of [[1, 'desktop', true], [2, 'phone', false]]) W(`stages/F2/${id}/walks/s0${s}-${vp}.json`, { scenario: s, viewport: vp, met_success_condition: met, actions: 4, dead_ends: met ? [] : ['no cancel'], confusions: [] });
    tool('walks-summary.mjs', `stages/F2/${id}`);
  }
  ok(R('stages/F2/f0-01-document/captures/manifest.json').length === 3, 'capture states writes one image per state');
  ok(R('stages/F2/f0-01-document/walks/summary.json').met === 1 && R('stages/F2/f0-01-document/walks/summary.json').dead_clicks === 0, 'walks-summary counts met scenarios and dead clicks');
  // Live walker.mjs test: dead clicks report "Nothing on screen changed.", warn at 3, and feed walks-summary dead_clicks.
  {
    const wSess = 'f0-01-document-s01-desktop';
    const wUrl = `file://${join(LAB, 'stages/F2/f0-01-document/app/index.html')}#home`;
    try {
      tool('walker.mjs', 'start', wSess, wUrl, 'desktop', 'stages/F2/f0-01-document/walks/shots/smoke');
      const c1 = tool('walker.mjs', wSess, 'click', '1').stdout;
      tool('walker.mjs', wSess, 'click', '1');
      const c3 = tool('walker.mjs', wSess, 'click', '1').stdout;
      tool('walker.mjs', wSess, 'stop');
      const wLog = readFileSync(join(LAB, `stages/tmp/walker/${wSess}.log.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      ok(/Nothing on screen changed/.test(c1) && /3 actions in a row changed nothing/.test(c3) && wLog.filter((e) => e.changed === false).length === 3, 'walker detects dead clicks on try 1, warns after 3 unchanged actions, and logs changed:false');
      tool('walks-summary.mjs', 'stages/F2/f0-01-document');
      const ws = R('stages/F2/f0-01-document/walks/summary.json');
      ok(ws.dead_clicks === 3 && ws.walks.find((w) => w.scenario === 1 && w.viewport === 'desktop').dead_clicks === 3 && /Dead clicks/.test(ws.markdown), 'walks-summary aggregates dead_clicks from walker session logs');
    } finally {
      run(process.execPath, ['tools/walker.mjs', wSess, 'stop'], { allowFail: true });
    }
  }
  council('stages/F2/council', 'F2', F2);
  ok(readdirSync(join(LAB, 'stages/F2/council/packs', R('stages/F2/council/council.json').seats[0].seat, 'A')).includes('walks.md'), 'F2 packs include walks.md');
  fakeRound('stages/F2/council', 'round2');
  tool('score.mjs', 'stages/F2/council', '--round', 'round2');
  W('stages/F2/f0-01-document/artifact.json', { url: 'https://claude.ai/artifact/example' });
  tool('gate.mjs', 'build', 'gate-3', 'stages/F2/council', '--keep', '1');
  const gate3 = R('board/gates/gate-3/gate.json');
  const item = gate3.items.find((i) => i.id === 'f0-01-document');
  ok(item.prototype === 'stages/F2/f0-01-document/app/index.html' && has(item.prototype), 'gate items point at the prototype where it was built');
  ok(item.prototype_starts.length === 3 && item.artifact_url === 'https://claude.ai/artifact/example', 'gate items list start states and the page link');
  ok(item.frames.length === 3 && item.frames.some((f) => f.group.startsWith('Scenario 1: Book a room')), 'gate frames are grouped with scenario titles');
  ok(R('board/gates/gate-1/gate.json').status === 'closed', 'earlier gates stay on the board, closed');

  // ---------------------------------------------------------------- parts, hero scenarios, taste
  section('Gate parts, hero scenarios, taste check and taste library');
  const labJson = R('lab.json');
  W('lab.json', { ...labJson, owner_scenarios: [1] });
  tool('rubrics.mjs');
  fakeRound('stages/F1/council', 'round2');
  tool('score.mjs', 'stages/F1/council', '--round', 'round2');
  W('stages/F1/council/chair.json', {
    recommended_keep: ['f0-01-document'],
    per_direction: { 'f0-01-document': { summary: 's', strengths: ['a'], top_problems: ['tight header'], defects: ['totals do not add up'],
      parts: [{ id: 'p1', name: 'Headline sentence', what: 'the answer first', where: 'f0-01-document-s01-1' }, { id: 'p2', name: 'Change list', what: 'inline diff', where: 'f0-01-document-s02-1' }] } },
    questions: [{ question: 'Sentence or no sentence?', directions: ['f0-01-document'] }, 'Phone authoring?'],
  });
  W('stages/F1/f0-01-document/meta.json', { id: 'f0-01-document', name: 'Document', one_liner: 'x', key_frames: ['f0-01-document-s01-1'], assumes: [{ part: 'question to chart', needs: 'AI that reads intent' }] });
  W('stages/F1/f0-01-document/taste-check.json', { violations: [{ rule: 'no inline change list', where: ['f0-01-document-s02-1'], what: 'x', fix: 'y', needs_owner: false }, { rule: 'a', what: 'conflict', needs_owner: true }], respected: [] });
  tool('gate.mjs', 'build', 'gate-2', 'stages/F1/council', '--keep', '1');
  const gate2 = R('board/gates/gate-2/gate.json');
  const doc2 = gate2.items.find((i) => i.id === 'f0-01-document');
  ok(gate2.hero_scenarios?.join() === 's01' && doc2.images.some((im) => im.hero === false && /Scenario 2/.test(im.caption)) && doc2.images.some((im) => im.hero === true && /Scenario 1/.test(im.caption)), 'gate build marks hero scenarios and folds the rest');
  ok(doc2.parts.length === 2 && doc2.parts[0].frame === 'f0-01-document-s01-1' && has(doc2.parts[0].src) && doc2.parts[1].frame === 'f0-01-document-s02-1', 'gate parts point at their frames');
  ok(doc2.defects.length === 1 && doc2.top_problems.join() === 'tight header' && doc2.assumes.length === 1, 'gate items carry defects apart from design problems, and assumptions');
  ok(doc2.taste_check?.found === 2 && doc2.taste_check.open.length === 1 && !doc2.taste_check.fixed, 'gate items carry the taste check result');
  ok(typeof gate2.questions[0] === 'object' && gate2.questions[0].directions[0] === 'f0-01-document' && gate2.questions[1].question === 'Phone authoring?', 'questions can name their directions and normalize plain strings');
  W('stages/gates/gate-2.feedback.json', { format: 1, gate: 'gate-2', submitted: true, notes: [
    { id: 'n1', about: { direction: 'f0-01-document', frame: 'f0-01-document-s01-1', part: 'p1' }, text: 'love it' },
    { id: 'n2', about: { direction: 'f0-01-document', frame: 'f0-01-document-s02-1', part: 'p2', region: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } }, kind: 'remove', text: '' },
  ] });
  W('stages/gates/gate-2.verdicts.json', { 'f0-01-document': 'keep', 'f0-01-document::p1': 'keep', 'f0-01-document::p2': 'drop' });
  tool('gate.mjs', 'record', 'gate-2');
  const rec2 = R('stages/gates/gate-2.json');
  ok(rec2.kept.length === 1 && rec2.scrapped.length === 1 && rec2.scrapped[0].by_default && rec2.parts.length === 2 && rec2.parts[1].verdict === 'drop' && rec2.parts[1].note === '[remove]', 'gate record keeps part verdicts apart from direction verdicts, and scraps an unrecommended direction with no words');
  env.DESIGN_LAB_TASTE = join(ROOT, 'taste-library');
  tool('taste.mjs', 'record', 'gate-2');
  const ex = R('taste/exemplars.json');
  ok(ex.some((e) => e.part === 'Headline sentence' && e.verdict === 'kept' && has(e.image)) && ex.some((e) => e.part === 'Change list' && e.verdict === 'dropped'), 'taste record keeps part verdicts as exemplars with images');
  ok(ex.some((e) => !e.part && e.direction === 'f0-01-document' && e.verdict === 'kept' && has(e.image)) && /Headline sentence/.test(readFileSync(join(LAB, 'taste/README.md'), 'utf8')), 'taste record keeps direction verdicts and writes taste/README.md');
  const noGate = run(process.execPath, ['tools/taste.mjs', 'record', 'gate-9'], { allowFail: true });
  ok(noGate.status !== 0, 'taste record refuses a gate with no board data');
  tool('taste.mjs', 'export');
  const libDir = join(ROOT, 'taste-library', 'smoke-lab');
  ok(existsSync(join(libDir, 'exemplars.json')) && JSON.parse(readFileSync(join(libDir, 'picks.json'), 'utf8')).length === 4 && readdirSync(join(libDir, 'img')).length >= 4, 'taste export writes exemplars, calibration picks and images to the library');
  // A second lab picks up the first lab's taste, and calibrates from it on the quick track.
  const LAB2 = join(ROOT, 'lab2');
  spawnSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB2, '--name', 'Second Lab', '--no-git'], { env, encoding: 'utf8' });
  const lab2 = (...a) => spawnSync(process.execPath, a, { cwd: LAB2, env, encoding: 'utf8' });
  const cfg2 = JSON.parse(readFileSync(join(LAB2, 'lab.json'), 'utf8'));
  writeFileSync(join(LAB2, 'lab.json'), JSON.stringify({ ...cfg2, track: 'quick', families: { claude: true } }, null, 2));
  const imp = lab2('tools/taste.mjs', 'import');
  ok(/1 lab\(s\).*4 calibration picks/.test(imp.stdout) && existsSync(join(LAB2, 'taste/library/smoke-lab/img')), 'taste import copies other labs\' exemplars and picks', imp.stderr);
  const cal = lab2('tools/taste.mjs', 'calibration');
  const cal2 = existsSync(join(LAB2, 'stages/gates/calibration.json')) ? JSON.parse(readFileSync(join(LAB2, 'stages/gates/calibration.json'), 'utf8')) : {};
  ok(cal.status === 0 && cal2.picks?.length === 4 && readdirSync(join(LAB2, 'calibration/pack')).length === 9, 'taste calibration records the owner\'s earlier picks and a judge pack', cal.stderr);
  lab2('tools/jobs.mjs', 'generate-F0');
  ok(JSON.parse(readFileSync(join(LAB2, 'stages/runs/generate-F0.claude-1.json'), 'utf8')).count === 4, 'the quick track runs 4 lenses, one of each kind first');
  const check2 = JSON.parse(lab2('tools/check.mjs', '--json').stdout);
  ok(check2.track === 'quick' && check2.skipped.includes('F1 council') && check2.skipped.includes('noise floor') && !check2.progress.some((p) => p.id === 'gate 2'), 'check.mjs follows the quick track and skips F1 and the noise council');
  // Taste check jobs: one check per direction; a fix only where the check found something to fix.
  tool('jobs.mjs', 'taste-check', 'F1');
  const tcRuns = [...(has('stages/runs/taste-check-F1.families.json') ? R('stages/runs/taste-check-F1.families.json') : []), ...(has('stages/runs/taste-check-F1.claude-1.json') ? R('stages/runs/taste-check-F1.claude-1.json').tasks : [])];
  ok(tcRuns.length === 2, `taste-check makes one job per direction (${tcRuns.length})`);
  tool('jobs.mjs', 'taste-fix', 'F1');
  const fixRun = R('stages/runs/taste-fix-F1.claude-1.json');
  ok(fixRun.count === 1 && fixRun.tasks[0].values.DIRECTION_ID === 'f0-01-document', 'taste-fix runs only where the check found violations');
  W('lab.json', labJson);
  tool('rubrics.mjs');

  // ---------------------------------------------------------------- Tier 1 decisions (offline --mock)
  section('Tier 1 decisions (offline mock): decide, screen-gate, triage, taste screen');
  {
    const stOff = JSON.parse(tool('decide.mjs', 'status', '--json').stdout);
    ok(stOff.enabled === false && stOff.mode === 'shadow', 'decide.mjs status reports disabled shadow defaults');
    const dt = JSON.parse(tool('decide.mjs', 'test', '--mock', '--json').stdout);
    ok(dt.mock === true && dt.answers?.has_clutter?.type === 'noul' && dt.answers?.verdict?.choice && typeof dt.answers.verdict.margin === 'number', 'decide.mjs test --mock returns normalized answers');
    const sgOff = tool('screen-gate.mjs', 'stages/F2/f0-01-document').stdout;
    ok(/disabled|skipped/i.test(sgOff) && !has('stages/F2/f0-01-document/screen-gate.json'), 'screen-gate.mjs skips cleanly when decisions are disabled');
    tool('screen-gate.mjs', 'stages/F2/f0-01-document', '--mock', '--box');
    const sg = R('stages/F2/f0-01-document/screen-gate.json');
    ok(sg.mode === 'shadow' && sg.screens?.length === 3 && has('stages/F2/f0-01-document/screen-gate.md') && sg.routing, 'screen-gate --mock --box writes screen-gate.json and screen-gate.md');
    W('stages/F2/f0-01-document/interrogate/merged.json', { direction: 'f0-01-document', findings: [{ id: 'm1', status: 'reproduced', severity: 'high', rule: 'spec 1.1', viewport: 'desktop', steps: ['open #home'], saw: 'broken', should: 'work' }], dismissed: [] });
    tool('screen-gate.mjs', 'compare', 'stages/F2/f0-01-document');
    ok(has('stages/F2/f0-01-document/screen-gate-compare.json'), 'screen-gate compare calibrates against interrogate/merged.json and walks');
    // Advisory triage: writes triage.json/.md and never touches verdicts.json.
    const prevVerdicts = readFileSync(join(LAB, 'stages/gates/gate-2.verdicts.json'), 'utf8');
    tool('triage.mjs', 'gate-2', '--mock');
    const tri = R('stages/gates/gate-2.triage.json');
    ok(tri.advisory === true && tri.notes?.length >= 1 && has('stages/gates/gate-2.triage.md') && readFileSync(join(LAB, 'stages/gates/gate-2.verdicts.json'), 'utf8') === prevVerdicts, 'triage.mjs writes advisory D31 levels/verdicts without overwriting verdicts.json');
    // Full-frame visual taste pre-screen (both stage-level and direct direction dir).
    tool('taste.mjs', 'screen', 'F1', '--mock');
    const ts = R('stages/F1/f0-01-document/taste-screen.json');
    ok(ts.frames?.length === 6 && ts.advisory === true, 'taste.mjs screen --mock scans 100% of captured frames');
    tool('taste.mjs', 'screen', 'stages/F1/f0-01-document', '--mock');
    const tsDir = R('stages/F1/f0-01-document/taste-screen.json');
    ok(tsDir.direction === 'f0-01-document' && tsDir.frames?.length === 6, 'taste.mjs screen <dir> --mock works on a single direction directory (e.g. F3 r<N>)');
    // check.mjs warns (non-blocking) when decisions.enabled is true, and clears once decide.mjs status writes status.json (no secrets).
    const decCfg = R('lab.json');
    W('lab.json', { ...decCfg, decisions: { ...(decCfg.decisions ?? {}), enabled: true, mode: 'shadow' } });
    const decCheck = JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { allowFail: true }).stdout);
    ok(decCheck.setup.some((x) => x.warning && /decisions/i.test(x.what)), 'check.mjs surfaces non-blocking advisory status when decisions are enabled');
    const stJson = R('stages/decisions/status.json');
    ok(has('stages/decisions/status.json') && !JSON.stringify(stJson).includes('token_value') && 'auth' in stJson, 'decide.mjs status writes stages/decisions/status.json with sources only');
    W('lab.json', decCfg);
  }

  // ---------------------------------------------------------------- standalone HTML frames + in-gate variations
  section('Standalone HTML frames & in-gate variation slots');
  {
    // Standalone F0 sketch HTML + F1 standalone frame with declarative variation slots (including a bad-contrast variant caught by QA).
    const stDir = 'stages/F0/f0-standalone';
    W(`${stDir}/styles.css`, '*{box-sizing:border-box}html,body{margin:0;font:16px system-ui}[hidden]{display:none!important}header{padding:12px 16px;background:#fff;border-bottom:1px solid #ddd}');
    W(`${stDir}/frames/f0-standalone-desktop.html`, '<!doctype html><html data-frame="f0-standalone-desktop" data-viewport="desktop" data-caption="Standalone desktop"><head><link rel="stylesheet" href="../styles.css"></head><body><header><h1>Rooms</h1><button>Book</button></header></body></html>');
    tool('capture.mjs', 'frames', stDir);
    const stMan = R(`${stDir}/captures/manifest.json`);
    ok(stMan.length === 1 && stMan[0].standalone === true && stMan[0].width === 1440 && stMan[0].height === 900 && stMan[0].source === `${stDir}/frames/f0-standalone-desktop.html` && has(stMan[0].file),
      'capture frames captures standalone HTML pages at true viewport size and records standalone/source/dimensions');
    rmSync(join(LAB, stDir), { recursive: true, force: true });

    // Standalone F1 frame with declarative variation slots + per-variant QA check.
    const f1Var = 'stages/F1/f1-var-check';
    W(`${f1Var}/styles.css`, '*{box-sizing:border-box}html,body{margin:0;font:16px system-ui}[hidden]{display:none!important}');
    W(`${f1Var}/frames/f1-var-check-s01-1.html`, `<!doctype html><html data-frame="f1-var-check-s01-1" data-viewport="desktop" data-caption="Step 1"><head><link rel="stylesheet" href="../styles.css"></head><body>
      <div data-var-slot="header" data-var-slot-label="Header bar" data-var-scope="global" data-var-note="n9">
        <div data-var-opt="original" data-var-label="Original"><header><button style="color:#111;background:#fff">Book</button></header></div>
        <div data-var-opt="bad" data-var-label="Low contrast" hidden><header><button style="color:#f5f5f5;background:#fff">Ghost</button></header></div>
      </div></body></html>`);
    tool('capture.mjs', 'frames', f1Var);
    const f1Qa = R(`${f1Var}/captures/qa.json`);
    const f1Slots = R(`${f1Var}/captures/slots.json`);
    ok(f1Qa.some((q) => q.slot === 'header' && q.variant === 'bad' && q.kind === 'unreadable'), 'capture frames runs Tier 0 QA on every declarative variation option and tags slot+variant', JSON.stringify(f1Qa));
    ok(f1Slots.length === 1 && f1Slots[0].id === 'header' && f1Slots[0].scope === 'global' && f1Slots[0].from_note === 'n9' && f1Slots[0].options.every((o) => has(o.crop)),
      'capture frames writes captures/slots.json with slot metadata and option crops');
    rmSync(join(LAB, f1Var), { recursive: true, force: true });

    // Full in-gate variations loop on live F2 gate-3 (before Submit!):
    // 1. Owner leaves an unfulfilled [variations] mark on f0-01-document.
    W('stages/gates/gate-3.feedback.json', {
      format: 1, gate: 'gate-3', submitted: false, picks: [],
      notes: [{ id: 'n1', number: 1, kind: 'variations', text: 'Try compact and split search headers', about: { direction: 'f0-01-document', scenario: 's01', state: '#home', region: { x: 0, y: 0, w: 1, h: 0.1 } } }],
    });
    W('stages/gates/gate-3.variations.json', { gate: 'gate-3', status: 'requested', requests: [{ id: 'n1', direction: 'f0-01-document' }] });
    // 2. jobs.mjs variations works mid-gate (before Submit) and moves variations status to "building".
    tool('jobs.mjs', 'variations', 'F2', 'gate-3');
    const varRun = R('stages/runs/variations-gate-3.claude-1.json');
    const varBrief = R('stages/gates/gate-3.variation-brief.f0-01-document.json');
    ok(varRun.count === 1 && varRun.tasks[0].prompt_file === 'build-variations.md' && varRun.tasks[0].agent === 'builder' && varRun.tasks[0].values.COUNT === '3',
      'jobs.mjs variations dispatches a build-variations.md builder task before final Submit');
    ok(varBrief.requests.length === 1 && varBrief.requests[0].id === 'n1' && R('stages/gates/gate-3.variations.json').status === 'building',
      'jobs.mjs variations writes the per-direction variation brief and marks status building');
    // 3. Builder adds 3 new options + original to stages/F2/f0-01-document/app/ and re-captures.
    W('stages/F2/f0-01-document/app/app.js', `
      const OPTS = [
        { id: 'original', label: 'Original', html: '<header data-var-slot="header"><h1>Original</h1><button>Book</button></header>' },
        { id: 'compact', label: 'Compact row', html: '<header data-var-slot="header"><span>Compact</span><button>Book</button></header>' },
        { id: 'split', label: 'Split search', html: '<header data-var-slot="header"><span>Split</span><input aria-label="Search"><button>Book</button></header>' },
        { id: 'tabs', label: 'Tabbed nav', html: '<header data-var-slot="header"><nav><button>Rooms</button><button>Mine</button></nav></header>' },
      ];
      let active = 'original';
      const r = () => {
        const cur = OPTS.find((o) => o.id === active) || OPTS[0];
        document.getElementById('app').innerHTML = cur.html + '<main><h2>' + (location.hash || '#home') + '</h2></main>';
      };
      window.gateSlots = () => [{ id: 'header', label: 'Header bar', scope: 'global', from_note: 'n1', active, options: OPTS.map(({ id, label }) => ({ id, label })) }];
      window.gateSetSlot = (id, opt) => { if (id === 'header' && OPTS.some((o) => o.id === opt)) { active = opt; r(); } };
      addEventListener('hashchange', r); r();
    `);
    tool('capture.mjs', 'states', 'stages/F2/f0-01-document');
    const f2Slots = R('stages/F2/f0-01-document/captures/slots.json');
    ok(f2Slots.length === 1 && f2Slots[0].options.length === 4 && f2Slots[0].options.every((o) => has(o.crop)) && R('stages/F2/f0-01-document/captures/qa.json').length === 0,
      'capture states discovers window.gateSlots(), captures all 4 option crops, and clears per-variant QA');
    // 4. gate.mjs refresh updates gate-3 in place without closing it.
    tool('gate.mjs', 'refresh', 'gate-3');
    const g3Ref = R('board/gates/gate-3/gate.json');
    const g3Doc = g3Ref.items.find((i) => i.id === 'f0-01-document');
    ok(g3Ref.revision === 2 && g3Ref.fulfilled_notes?.includes('n1') && g3Doc.slots?.length === 1 && R('stages/gates/gate-3.variations.json').status === 'ready',
      'gate.mjs refresh bumps revision, attaches slots, marks n1 fulfilled, and sets variations status ready');
    // 5. Owner leaves variant-anchored notes and submits; gate.mjs record + taste.mjs record capture controlled exemplars.
    W('stages/gates/gate-3.feedback.json', {
      format: 1, gate: 'gate-3', submitted: true, picks: [],
      variants: { 'f0-01-document': { header: 'split' } },
      notes: [
        { id: 'n1', number: 1, kind: 'variations', text: 'Try compact and split search headers', about: { direction: 'f0-01-document', scenario: 's01', state: '#home', region: { x: 0, y: 0, w: 1, h: 0.1 } } },
        { id: 'n2', number: 2, text: 'Split search feels clearest; bring compact height from option 2', about: { direction: 'f0-01-document', scenario: 's01', state: '#home', slot: 'header', slot_label: 'Header bar', variant: 'split', variant_label: 'Split search', variant_index: 3, variant_total: 4, region: { x: 0, y: 0, w: 1, h: 0.1 } } },
      ],
    });
    W('stages/gates/gate-3.verdicts.json', { 'f0-01-document': 'keep', 'f0-01-document::slot:header': 'split' });
    tool('gate.mjs', 'record', 'gate-3');
    const g3Rec = R('stages/gates/gate-3.json');
    ok(g3Rec.variation_requests?.length === 1 && g3Rec.variation_requests[0].fulfilled === true && g3Rec.slot_notes?.length === 1 && g3Rec.slot_notes[0].variant === 'split' && g3Rec.active_variants?.['f0-01-document']?.header === 'split',
      'gate.mjs record surfaces fulfilled variation_requests, slot_notes, and passive active_variants');
    tool('taste.mjs', 'record', 'gate-3');
    const ex3 = R('taste/exemplars.json').filter((e) => e.gate === 'gate-3' && /Header bar/.test(e.part ?? ''));
    ok(ex3.length === 4 && ex3.find((e) => e.verdict === 'picked')?.caption === 'Split search' && ex3.filter((e) => e.verdict === 'passed').length === 3 && ex3.every((e) => has(e.image)),
      'taste.mjs record saves controlled picked/passed exemplars with slot crops from inferred slot verdicts');
  }

  // ---------------------------------------------------------------- jobs
  section('jobs.mjs: every task');
  W('stages/gates/gate-3.json', { gate: 'gate-3', submitted: true, note: '', kept: [], nudged: F2.map((id) => ({ id, note: '' })), scrapped: [], picks: [], answers: [] });
  W('stages/gates/gate-3.mixes.json', [{ id: 'mix-01-document', base: 'f0-01-document', thesis: 't', stance: 'confirm big rooms' }]);
  W('stages/gates/gate-1.grafts.json', { 'f0-01-document': [{ from: 'f0-02-canvas', part: 'map', where: 'S1' }] });
  W('stages/F2/f0-03-table/interrogate/merged.json', { direction: 'f0-03-table', findings: [{ id: 'm1', status: 'reproduced', severity: 'med', rule: 'spec 1.2', viewport: 'desktop', steps: ['open #home'], saw: 'x', should: 'y' }], dismissed: [] });
  const cases = [
    ['scout', []], ['calibrate', []], ['generate-F0', []],
    ['judge', ['stages/F0/council']], ['deliberate', ['stages/F0/council']], ['chair', ['stages/F0/council', '--keep', '2']],
    ['subtract', ['F0', 'gate-1']], ['build', ['F1', 'gate-1']],
    ['walks', ['F2']], ['walks', ['F2', '--viewports', 'phone', '--scenarios', '1,3']],
    ['interrogate', ['F2']], ['reproduce', ['F2']], ['fix-defects', ['F2']], ['graft', ['F2', 'gate-1', '--from', 'F0']],
    ['combine', ['F2', 'F2-mix', 'gate-3']], ['matrix', ['F2', 'stages/F2/council']], ['best-of', ['F2', 'stages/F2/council', '--base', 'f0-01-document']],
    ['port', ['f0-01-document', '--from', 'F2']], ['polish', ['f0-01-document', '--round', '1', '--council', 'stages/F2/council']],
    ['variations', ['F2', 'gate-3', '--force']],
    ['handoff', ['f0-01-document', '--from', 'F2']],
    ['judge', ['stages/F0/council', '--family', 'codex']], ['judge', ['stages/F0/council', '--family', 'gemini']],
  ];
  const prompts = new Set(readdirSync(join(LAB, 'prompts')));
  for (const [task, args] of cases) {
    readdirSync(join(LAB, 'stages/runs')).forEach((f) => rmSync(join(LAB, 'stages/runs', f)));
    const out = tool('jobs.mjs', task, ...args).stdout;
    const files = readdirSync(join(LAB, 'stages/runs'));
    const claude = files.filter((f) => f.includes('.claude-')).map((f) => R(`stages/runs/${f}`));
    const cli = files.filter((f) => f.endsWith('.families.json')).flatMap((f) => R(`stages/runs/${f}`));
    const used = [...claude.flatMap((c) => c.tasks.map((t) => t.prompt_file)), ...cli.map((j) => j.prompt.match(/prompts\/(\S+\.md)/)[1])];
    const missing = [...new Set(used)].filter((p) => !prompts.has(p));
    const countsOk = claude.every((c) => c.count === c.tasks.length && c.tasks.length <= 10);
    const forced = args.includes('--family') ? args[args.indexOf('--family') + 1] : null;
    const forcedOk = !forced || (cli.length > 0 && cli.every((j) => j.family === forced) && !claude.length);
    ok(claude.length + cli.length > 0 && countsOk && forcedOk && !missing.length, `jobs ${task} ${args.join(' ')}: ${out.split('\n')[0]}`, missing.length ? `missing prompts: ${missing.join(', ')}` : '');
  }
  {
    // Every Claude task from a prompt with a role runs as that plugin agent type.
    readdirSync(join(LAB, 'stages/runs')).forEach((f) => rmSync(join(LAB, 'stages/runs', f)));
    const all = [];
    for (const [task, args] of cases) {
      tool('jobs.mjs', task, ...args);
      for (const f of readdirSync(join(LAB, 'stages/runs')).filter((f) => f.includes('.claude-'))) all.push(R(`stages/runs/${f}`));
    }
    const roles = { 'judge.md': 'judge', 'chair.md': 'judge', 'deliberate.md': 'judge', 'calibrate.md': 'judge', 'walker.md': 'walker', 'interrogate.md': 'walker', 'reproduce.md': 'walker', 'generate-F0.md': 'builder', 'build-F1.md': 'builder', 'build-F2.md': 'builder', 'build-F3.md': 'builder', 'build-variations.md': 'builder', 'polish-F3.md': 'builder', 'build-best-of.md': 'builder', 'fix-defects.md': 'builder', 'handoff.md': 'builder' };
    const tasks = all.flatMap((r) => r.tasks);
    const wrong = tasks.filter((t) => roles[t.prompt_file] && t.agent !== roles[t.prompt_file]).map((t) => `${t.prompt_file}→${t.agent}`);
    ok(all.every((r) => r.agent_prefix === 'design-lab') && !wrong.length && tasks.filter((t) => t.prompt_file === 'scout.md').every((t) => !t.agent),
      'Claude run files name the plugin agent type for judges, walkers and builders', wrong.join(', '));
  }
  const jobsOf = (task, ...args) => {
    readdirSync(join(LAB, 'stages/runs')).forEach((f) => rmSync(join(LAB, 'stages/runs', f)));
    tool('jobs.mjs', task, ...args);
    const files = readdirSync(join(LAB, 'stages/runs'));
    return {
      claude: files.filter((f) => f.includes('.claude-')).flatMap((f) => R(`stages/runs/${f}`).tasks),
      cli: files.filter((f) => f.endsWith('.families.json')).flatMap((f) => R(`stages/runs/${f}`)),
    };
  };
  const calDefault = jobsOf('calibrate');
  const calSeats = jobsOf('calibrate', '--seats', 'interface-designer,ai-native');
  const calAll = jobsOf('calibrate', '--all-seats');
  ok(calDefault.claude.length === 6 && calAll.claude.length > calDefault.claude.length && calSeats.claude.length === 2 && calSeats.cli.length === 4,
    `calibrate defaults to active council seats (${calDefault.claude.length} vs ${calAll.claude.length} all), and --seats filters (${calSeats.claude.length})`);
  ok(calDefault.claude.every((t) => t.effort === 'low' && !t.schema) && calDefault.cli.every((j) => j.effort === 'low'),
    'calibrate runs at low effort on both Claude and CLI families without duplicate schema output');
  const gen = jobsOf('generate-F0');
  const genCount = (f) => (f === 'claude' ? gen.claude.length : gen.cli.filter((j) => j.family === f).length);
  ok(genCount('claude') === 6 && genCount('codex') === 5 && genCount('gemini') === 5 && gen.cli.every((j) => j.mode === 'work' && j.effort === 'medium') && gen.claude.every((t) => t.effort === 'medium'), `F0 lenses take turns across three families at medium effort (${FAMS.map(genCount).join('/')})`);
  const f0Judge = jobsOf('judge', 'stages/F0/council');
  const f2Judge = jobsOf('judge', 'stages/F2/council');
  const f0Delib = jobsOf('deliberate', 'stages/F0/council');
  const f0Chair = jobsOf('chair', 'stages/F0/council', '--keep', '2');
  ok(f0Judge.claude.every((t) => t.effort === 'medium' && !t.schema) && f0Judge.cli.every((j) => j.effort === 'medium')
    && f2Judge.claude.every((t) => t.effort === 'high') && f2Judge.cli.every((j) => j.effort === 'high')
    && f0Delib.cli.every((j) => j.effort === 'medium' && /disagreed/.test(j.image_note ?? ''))
    && f0Chair.claude.every((t) => t.effort === 'medium' && !t.schema),
    'F0 judges/deliberation/chair run at medium effort without duplicate schema, F2 judges stay high, and deliberation scopes image re-reads');
  const intr = jobsOf('interrogate', 'F2');
  ok(intr.claude.every((t) => t.prompt_file === 'interrogate.md') && intr.cli.map((j) => j.family).join() === 'codex,gemini' && intr.cli.every((j) => j.mode === 'judge' && j.out.endsWith('interrogate/static.json')), 'static interrogation takes turns across the non-Claude families');
  readdirSync(join(LAB, 'stages/runs')).forEach((f) => rmSync(join(LAB, 'stages/runs', f)));
  tool('jobs.mjs', 'walks', 'F2');
  const walkTasks = readdirSync(join(LAB, 'stages/runs')).flatMap((f) => R(`stages/runs/${f}`).tasks ?? []);
  ok(walkTasks.length === 2 * 2 * 4, `walks cover every scenario at every viewport (${walkTasks.length} tasks)`);
  // Tier 0 QA fail-fast: non-empty qa.json skips walks unless --force is passed.
  W('stages/F2/f0-03-table/captures/qa.json', [{ id: 'f0-03-table-s01-1', kind: 'overflow', axis: 'page', by_px: 20 }]);
  const qaSkipped = jobsOf('walks', 'F2');
  const qaForced = jobsOf('walks', 'F2', '--force');
  ok(qaSkipped.claude.length === 8 && qaSkipped.claude.every((t) => t.values.DIRECTION_ID === 'f0-01-document') && qaForced.claude.length === 16, 'walks skips prototypes with qa.json entries unless --force is passed');
  W('stages/F2/f0-03-table/captures/qa.json', []);
  // Tier 1 --funnel: reads screen-gate.json, walks hero + flagged + unscreened scenarios + audit sample.
  W('stages/F2/f0-01-document/screen-gate.json', { mode: 'gate', routing: { s01: 'pass', s02: 'uncertain_or_split', s03: 'pass' } });
  const fun = jobsOf('walks', 'F2', '--funnel');
  const docFun = fun.claude.filter((t) => t.values.DIRECTION_ID === 'f0-01-document');
  ok(docFun.length < 8 && docFun.some((t) => t.values.SCENARIO === 2) && docFun.some((t) => t.values.SCENARIO === 4), `walks --funnel trims clear-pass scenarios while keeping flagged and unscreened ones (${docFun.length} of 8)`);
  ok(R('stages/F1/f0-01-document/builder.json').family === 'claude' && R('stages/F1/f0-03-table/builder.json').family === 'codex', 'F1 builders take turns across families');

  // ---------------------------------------------------------------- family-batch on fake CLIs
  section('family-batch: fake codex and agy CLIs');
  council('stages/F0/council-cli', 'F0', F0.map(([id]) => id));
  const cj = jobsOf('judge', 'stages/F0/council-cli');
  const cliSeats = R('stages/F0/council-cli/council.json').seats.filter((x) => x.family !== 'claude');
  ok(cj.cli.length === cliSeats.length && cj.cli.length === 4, `judge jobs go to each seat's family (${cj.cli.map((j) => j.family).join(', ')})`);
  const fb = node('tools/family-batch.mjs', 'stages/runs/judge-F0-council-cli.families.json').stdout;
  ok(cliSeats.every((x) => has(`stages/F0/council-cli/round1/${x.seat}.json`) && readFileSync(join(LAB, `stages/F0/council-cli/round1/${x.seat}.json.done`), 'utf8').trim() === '0'), 'every judge job writes its output and a .done of 0', fb.trim().split('\n').slice(-1)[0]);
  const packImages = (seat) => { const w = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? w(p) : [p]; }); return w(join(LAB, 'stages/F0/council-cli/packs', seat)).filter((f) => f.endsWith('.png')).length; };
  const codexSeat = cliSeats.find((x) => x.family === 'codex').seat;
  const geminiSeat = cliSeats.find((x) => x.family === 'gemini').seat;
  const ccAll = calls('codex').filter((c) => c.cwd.endsWith(`packs/${codexSeat}`));
  const gcAll = calls('agy').filter((c) => c.prompt.includes(`packs/${geminiSeat}/`));
  const [cc, gc] = [ccAll.at(-1), gcAll.at(-1)];
  ok(cc && cc.argv.includes('read-only') && cc.argv.filter((a) => a === '-i').length === packImages(codexSeat) && packImages(codexSeat) > 0 && cc.argv.includes('gpt-6.2-astra'), `codex judges run read-only with every pack image attached (${packImages(codexSeat)}) and the default model`);
  ok(gc && !gc.argv.includes('--dangerously-skip-permissions') && !gc.argv.includes('plan') && gc.argv.join(' ').includes('--model gemini-4-neon') && gc.argv.join(' ').includes('--effort medium') && gc.prompt.includes('The images for this task') && (gc.prompt.match(/\.png/g) ?? []).length === packImages(geminiSeat) && realpathSync(gc.cwd) === realpathSync(LAB), 'gemini judges run through agy from the lab without write permission, pass --effort, list the images in the prompt, and pin a Gemini model');
  // Upgraded-lab compatibility: lab.json pinning "gemini-4-neon-high" strips the suffix when a job overrides effort, and keeps it otherwise.
  const prevFams = R('lab.json');
  W('lab.json', { ...prevFams, families: { ...prevFams.families, gemini: { model: 'gemini-4-neon-high' } } });
  const compatJobs = [
    { family: 'gemini', mode: 'judge', effort: 'low', dir: 'stages/tmp', out: 'stages/tmp/compat-low.json', prompt: 'return {}', label: 'compat low' },
    { family: 'gemini', mode: 'judge', dir: 'stages/tmp', out: 'stages/tmp/compat-default.json', prompt: 'return {}', label: 'compat default' },
  ];
  W('stages/tmp/compat-jobs.json', compatJobs);
  node('tools/family-batch.mjs', 'stages/tmp/compat-jobs.json');
  const recentAgy = calls('agy').slice(-2);
  const lowCall = recentAgy.find((c) => c.argv.includes('--effort'));
  const defCall = recentAgy.find((c) => !c.argv.includes('--effort'));
  ok(lowCall?.argv.join(' ').includes('--model gemini-4-neon --effort low') && defCall?.argv.join(' ').includes('--model gemini-4-neon-high'),
    'upgraded labs with gemini-4-neon-high strip the effort suffix when a job overrides effort and keep it otherwise');
  W('lab.json', prevFams);
  const again = node('tools/family-batch.mjs', 'stages/runs/judge-F0-council-cli.families.json').stdout;
  ok((again.match(/skipped/g) ?? []).length === 4, 'running the batch again skips finished jobs');
  for (const fam of ['codex', 'gemini']) {
    const d = `stages/tmp/work-${fam}`;
    mkdirSync(join(LAB, d), { recursive: true });
    node('tools/family-batch.mjs', '--one', fam, 'work', d, `${d}/.cli-final.md`, `Create the file ${join(LAB, d, 'ok.txt')} holding exactly the word hello. Then reply "done".`);
  }
  ok(readFileSync(join(LAB, 'stages/tmp/work-codex/ok.txt'), 'utf8') === 'hello' && calls('codex').at(-1).argv.includes('workspace-write'), 'a codex worker runs in workspace-write and writes in its folder');
  ok(readFileSync(join(LAB, 'stages/tmp/work-gemini/ok.txt'), 'utf8') === 'hello' && calls('agy').at(-1).argv.join(' ').includes('--sandbox --dangerously-skip-permissions') && readFileSync(join(LAB, 'stages/tmp/work-gemini/.cli-final.md'), 'utf8') === 'done', 'a gemini worker runs through agy sandboxed with permissions skipped (the guard hook limits it), and its JSON response is saved');

  // A custom CLI family, a timeout, and a family with no adapter.
  const famCfg = R('lab.json');
  W('lab.json', { ...famCfg, families: { ...famCfg.families, echo: { command: join(BIN, 'echocli'), judge: ['--say', '{prompt}'], work: ['{prompt}'], output: 'stdout' }, slow: { command: join(BIN, 'slowcli'), judge: ['{prompt}'], work: ['{prompt}'], output: 'stdout', timeout_minutes: 0.02 } } });
  node('tools/family-batch.mjs', '--one', 'echo', 'judge', 'stages/tmp', 'stages/tmp/echo.txt', 'hello from the lab');
  ok(/^echo: --say hello from the lab/.test(readFileSync(join(LAB, 'stages/tmp/echo.txt'), 'utf8')), 'a custom family from lab.json runs its command and saves stdout');
  const slow = run(process.execPath, ['tools/family-batch.mjs', '--one', 'slow', 'judge', 'stages/tmp', 'stages/tmp/slow.txt', 'wait'], { allowFail: true });
  ok(slow.status === 1 && readFileSync(join(LAB, 'stages/tmp/slow.txt.done'), 'utf8').trim() === '124' && /stopped after/.test(readFileSync(join(LAB, 'stages/tmp/slow.txt.log'), 'utf8')), 'a job past its timeout is stopped with exit 124');
  const listed = node('tools/families.mjs').stdout;
  ok(['Claude', 'Codex', 'Gemini', 'Echo', 'Slow'].every((n) => listed.includes(n)) && /fake codex 1\.0/.test(listed), 'families.mjs lists every family and its CLI version');
  W('lab.json', { ...famCfg, families: { ...famCfg.families, mystery: true } });
  const mystery = JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { allowFail: true }).stdout);
  ok(mystery.setup.some((x) => !x.ok && /families\.mystery/.test(x.what)), 'check.mjs flags a family with no adapter');
  W('lab.json', famCfg);

  const probe = run(process.execPath, ['tools/families.mjs', 'test'], { allowFail: true });
  const pass = (what) => (probe.stdout.match(new RegExp(`ok {3,}${what}`, 'g')) ?? []).length;
  ok(pass('judge reads a file') === 2 && pass('judge leaves its folder as it was') === 2 && pass('worker writes in its folder') === 2, 'families.mjs test checks reading, read-only and writing per family', probe.stdout.slice(-600));
  ok(probe.status === 1 && (probe.stdout.match(/FAIL judge sees an image/g) ?? []).length === 2, 'families.mjs test fails a family that can\'t see images');

  // ---------------------------------------------------------------- Claude alone
  section('Claude alone');
  W('lab.json', { ...famCfg, families: { claude: true, codex: false, gemini: false } });
  tool('rubrics.mjs');
  ok(Object.values(R('rubrics/stages.json').stages).every((x) => x.council.every((c) => c.family === 'claude')), 'with only Claude on, every seat is a Claude seat');
  const solo = [jobsOf('calibrate'), jobsOf('generate-F0'), jobsOf('interrogate', 'F2'), jobsOf('graft', 'F2', 'gate-1', '--from', 'F0'), jobsOf('judge', 'stages/F0/council')];
  ok(solo.every((j) => j.cli.length === 0 && j.claude.length > 0), 'no job goes to a family that is off, even for seats packed on one');
  const badFlag = run(process.execPath, ['tools/jobs.mjs', 'judge', 'stages/F0/council', '--family', 'codex'], { allowFail: true });
  ok(badFlag.status !== 0 && /not on/.test(badFlag.stderr), '--family refuses a family that is off');
  council('stages/F2/council-solo', 'F2', F2);
  fakeRound('stages/F2/council-solo', 'round2');
  tool('score.mjs', 'stages/F2/council-solo', '--round', 'round2');
  const soloSum = R('stages/F2/council-solo/summary.json');
  ok(soloSum.families.join() === 'claude' && !Object.keys(soloSum.own_family_bias).length && Object.values(soloSum.directions).every((d) => d.cross == null && !d.split) && !soloSum.cross_family_ranking.length, 'one family: no cross score, bias or extra rankings');
  const soloCheck = JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { allowFail: true }).stdout);
  ok(soloCheck.setup.some((x) => x.warning && !x.ok && /second model family/.test(x.what)) && !soloCheck.setup.some((x) => !x.ok && !x.warning && /CLI/.test(x.what)), 'check.mjs warns, but does not block, with Claude alone');
  W('lab.json', famCfg);
  tool('rubrics.mjs');

  // ---------------------------------------------------------------- guard + doctor
  section('Isolation guard and doctor');
  const REAL = realpathSync(LAB);
  const guard = (input) => { const r = spawnSync(process.execPath, ['tools/guard.mjs'], { cwd: LAB, env, encoding: 'utf8', input: JSON.stringify({ cwd: REAL, ...input }) }); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null; };
  const denied = (input) => guard(input)?.permissionDecision === 'deny';
  const agentCall = (tool_name, tool_input) => ({ agent_id: 'a1', agent_type: 'design-lab:builder', tool_name, tool_input });
  ok(!denied({ tool_name: 'Read', tool_input: { file_path: REPO + '/README.md' } }) && !denied({ tool_name: 'mcp__Claude_Browser__navigate', tool_input: {} }), 'the guard leaves the orchestrator alone');
  ok(denied(agentCall('Read', { file_path: REPO + '/README.md' })) && denied(agentCall('Glob', { pattern: REPO + '/**/*.md' })) && denied(agentCall('Grep', { pattern: 'x', path: '..' })), 'the guard refuses a lab agent\'s reads outside the lab');
  ok(!denied(agentCall('Read', { file_path: 'brief/spec.md' })) && !denied(agentCall('Grep', { pattern: 'x' })) && !denied(agentCall('Write', { file_path: REAL + '/stages/F0/x/thesis.md' })), 'the guard allows reads and writes inside the lab');
  ok(denied(agentCall('Write', { file_path: REAL + '/stages/F0/council/round1/digger.json', content: '{"a": "bad "quote""}' }))
    && !denied(agentCall('Write', { file_path: REAL + '/stages/F0/council/round1/digger.json', content: '{"a": "good \\"quote\\""}' })),
    'the guard blocks malformed JSON writes (e.g. unescaped quotes) before they hit disk and allows valid JSON');
  ok(denied(agentCall('Write', { file_path: join(tmpdir(), 'scratch.js') })) && denied(agentCall('Edit', { file_path: REAL + '/taste.md' })) && denied(agentCall('Write', { file_path: REAL + '/brief/spec.md' })) && denied(agentCall('Write', { file_path: REAL + '/board/app/index.html' })) && denied(agentCall('Write', { file_path: REAL + '/board/gates/gate-1/gate.json' })), 'the guard refuses writes outside the lab, to orchestrator files and anywhere under board/');
  ok(denied(agentCall('mcp__Claude_Browser__navigate', {})) && denied(agentCall('mcp__claude-in-chrome__computer', {})) && !denied(agentCall('mcp__3689852d__search_screens', {})), 'the guard refuses shared browser tools, not other MCP tools');
  ok(denied(agentCall('Bash', { command: 'cat > /tmp/x.js <<EOF' })) && denied(agentCall('Bash', { command: 'ls ../../' })) && !denied(agentCall('Bash', { command: `node ${REAL}/tools/walker.mjs start s1 "file://${REAL}/stages/F2/x/app/index.html#s01-start" desktop stages/F2/x/walks/shots/s1` })), 'the guard reads Bash commands for paths outside the lab');
  ok(denied(agentCall('Bash', { command: 'security find-generic-password -s JEV_TOKEN -w' }))
    && denied(agentCall('Bash', { command: 'node tools/decide.mjs test' }))
    && denied(agentCall('Bash', { command: 'node tools/screen-gate.mjs F2' }))
    && denied(agentCall('Bash', { command: 'node tools/triage.mjs gate-1' }))
    && denied(agentCall('Bash', { command: 'node tools/taste.mjs screen F2' }))
    && denied(agentCall('Bash', { command: 'node tools/taste.mjs --mock screen F2' }))
    && !denied(agentCall('Bash', { command: 'cat tools/decide.mjs' }))
    && !denied({ tool_name: 'Bash', tool_input: { command: 'node tools/decide.mjs status' } }),
    'the guard blocks Keychain and orchestrator-only decision scripts (including flag-first taste screen) while allowing reads and orchestrator runs');
  const agy = (mode, name, args) => { const r = spawnSync(process.execPath, ['agy-guard.mjs'], { cwd: join(LAB, '.agents'), env: { ...env, DESIGN_LAB_MODE: mode }, encoding: 'utf8', input: JSON.stringify({ hookEventName: 'PreToolUse', cwd: REAL, toolCall: { name, args } }) }); return JSON.parse(r.stdout).decision; };
  ok(R('.agents/hooks.json')['lab-isolation-guard']?.PreToolUse?.[0]?.hooks?.[0]?.command === 'node ./agy-guard.mjs'
    && agy('work', 'write_file', { Path: join(tmpdir(), 'x.txt'), Content: 'x' }) === 'deny'
    && agy('work', 'write_file', { Path: REAL + '/stages/F0/x/a.md', Content: 'x' }) === 'allow'
    && agy('work', 'write_file', { Path: REAL + '/stages/F0/x/meta.json', Content: '{bad json' }) === 'deny'
    && agy('work', 'write_file', { Path: REAL + '/stages/F0/x/meta.json', Content: '{"ok":true}' }) === 'allow'
    && agy('work', 'run_command', { CommandLine: 'ls ../../' }) === 'deny'
    && agy('judge', 'read_file', { Path: REAL + '/brief/spec.md' }) === 'allow'
    && agy('judge', 'write_file', { Path: REAL + '/stages/F0/x/a.md', Content: 'x' }) === 'deny'
    && agy('judge', 'run_command', { CommandLine: 'ls' }) === 'deny', 'the agy hook applies the guard to Gemini jobs, and keeps judges from writing or running commands');
  const dsDir = join(ROOT, 'ds-source');
  mkdirSync(dsDir, { recursive: true });
  const cfgDs = R('lab.json');
  W('lab.json', { ...cfgDs, design_system: { ...(cfgDs.design_system ?? {}), source: dsDir } });
  ok(!denied(agentCall('Read', { file_path: join(dsDir, 'tokens.json') })) && denied(agentCall('Write', { file_path: join(dsDir, 'tokens.json') })), 'the design system source is readable but not writable');
  W('lab.json', { ...cfgDs, guard: { enabled: false } });
  ok(!denied(agentCall('Read', { file_path: REPO + '/README.md' })) && JSON.parse(tool('check.mjs', '--json').stdout).setup.some((x) => x.warning && !x.ok && /guard is on/.test(x.what)), 'guard.enabled false turns the guard off, and check.mjs warns');
  W('lab.json', cfgDs);
  const doc = JSON.parse(run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'doctor', LAB, '--json'], { cwd: ROOT, allowFail: true }).stdout);
  ok(['node', 'playwright', 'chromium'].every((id) => doc.checks.find((c) => c.id === id)) && doc.checks.find((c) => c.id === 'node').ok && doc.checks.find((c) => c.id === 'playwright').ok, `lab.mjs doctor checks Node, Playwright and Chromium (${doc.ok ? 'ready' : 'not ready'})`);

  // ---------------------------------------------------------------- check progress + upgrade
  section('Check and upgrade');
  const later = JSON.parse(run(process.execPath, ['tools/check.mjs', '--json'], { allowFail: true }).stdout);
  ok(later.progress.find((p) => p.id === 'gate 1').done && later.progress.find((p) => p.id === 'noise floor').done, 'check.mjs sees gate 1 and the noise floor');
  writeFileSync(join(LAB, 'prompts/judge.md'), `${readFileSync(join(LAB, 'prompts/judge.md'), 'utf8')}\nLab-specific fix.\n`);
  // An engine file an older engine installed, which this engine no longer ships.
  writeFileSync(join(LAB, 'tools/old-runner.sh'), 'echo old\n');
  const engineRec = R('.engine.json');
  engineRec.files['tools/old-runner.sh'] = createHash('sha256').update(readFileSync(join(LAB, 'tools/old-runner.sh'))).digest('hex').slice(0, 16);
  W('.engine.json', engineRec);
  const up = run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'upgrade', LAB, '--dry-run'], { cwd: ROOT }).stdout;
  ok(/prompts\/judge\.md/.test(up) && /1 updated/.test(up) && /1 removed/.test(up), 'upgrade --dry-run finds the lab\'s edited prompt and the retired file');
  run(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'upgrade', LAB], { cwd: ROOT });
  const backups = readdirSync(join(LAB, '.engine-backup'));
  ok(backups.length === 1 && existsSync(join(LAB, '.engine-backup', backups[0], 'prompts/judge.md')) && !/Lab-specific fix/.test(readFileSync(join(LAB, 'prompts/judge.md'), 'utf8')), 'upgrade backs up the edited prompt and restores the engine version');
  ok(R('lab.json').name === 'Smoke Lab' && has('brief/spec.md'), 'upgrade leaves lab-owned files alone');
  ok(!has('tools/old-runner.sh') && !existsSync(join(LAB, '.engine-backup', backups[0], 'tools/old-runner.sh')), 'upgrade removes a retired engine file, without a backup when the lab left it alone');

} catch (err) {
  failures++;
  console.log(`\nCRASH: ${err.stack ?? err}`);
} finally {
  await browser?.close().catch(() => {});
}

console.log(`\n${passes} passed, ${failures} failed.${keep ? ` Lab kept at ${LAB}` : ''}`);
if (!keep) rmSync(ROOT, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
