// The tools a live round leans on, on a throwaway lab: capturing only what changed, the owner's rules,
// named parts, the gate (build, add, refresh, record) and the guard around the live loop's folder.
//
//   PLAYWRIGHT_FROM=board-app/package.json node test/live-tools.mjs [--keep]
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = join(REPO, 'plugins/design-lab/engine');
const ROOT = mkdtempSync(join(tmpdir(), 'design-lab-live-tools-'));
const LAB = join(ROOT, 'lab');
const { CLAUDE_CODE_SESSION_ID: _session, ...parentEnv } = process.env;
const env = { ...parentEnv, PLAYWRIGHT_FROM: process.env.PLAYWRIGHT_FROM ? resolve(process.env.PLAYWRIGHT_FROM) : join(REPO, 'board-app/package.json') };

let passes = 0, failures = 0;
const ok = (cond, what, detail = '') => {
  if (cond) { passes++; console.log(`  ok   ${what}`); }
  else { failures++; console.log(`  FAIL ${what}${detail ? `\n       ${detail}` : ''}`); }
};
const section = (t) => console.log(`\n${t}`);
const tool = (name, ...args) => {
  const r = spawnSync(process.execPath, [`tools/${name}`, ...args], { cwd: LAB, env, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const must = (name, ...args) => { const r = tool(name, ...args); if (r.status !== 0) throw new Error(`${name} ${args.join(' ')} exited ${r.status}\n${r.out}`); return r; };
const W = (p, v) => { mkdirSync(dirname(join(LAB, p)), { recursive: true }); writeFileSync(join(LAB, p), typeof v === 'string' ? v : JSON.stringify(v, null, 2)); };
const R = (p) => JSON.parse(readFileSync(join(LAB, p), 'utf8'));
const has = (p) => existsSync(join(LAB, p));
const at = (p) => statSync(join(LAB, p)).mtimeMs;
const list = (l) => l.join(',');

// A small prototype: each state is a hash, and says what its body holds.
const app = (bodies) => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:16px system-ui;background:#fff;color:#111}
  @media(prefers-color-scheme:dark){body{background:#111;color:#eee}} button{height:36px}</style></head><body><main id="m"></main><script>
  const B = ${JSON.stringify(bodies)}; let prof = 'typical';
  const draw = () => { document.getElementById('m').innerHTML = B[location.hash.slice(1)] + (prof === 'stress' ? '<p>Many rooms</p>' : ''); };
  window.gateDataProfiles = () => ['typical', 'stress']; window.gateSetDataProfile = (p) => { prof = p; draw(); };
  addEventListener('hashchange', draw); draw();</script></body></html>`;
const states = (...ids) => ids.map(([id, caption]) => ({ id, hash: `#${id}`, caption, viewport: 'desktop' }));
const PROTO = 'stages/sculpt/f0-02-inbox';
const bodies = {
  's01-start': '<div data-part="Room list" data-part-what="Free rooms first" style="position:absolute;left:144px;top:90px;width:720px;height:450px">Rooms</div>',
  's02-book': '<h1>Book</h1><div data-var-slot="confirm" data-var-slot-label="Confirm"><div data-var-opt="a" data-var-label="One tap">One tap</div><div data-var-opt="b" data-var-label="Ask first" hidden>Ask first</div></div>',
  's03-done': '<h1>Done</h1><p>Edited 5m ago</p>',
};
const frame = (id, body, more = '') => `<!doctype html><html data-frame="${id}" data-viewport="desktop" data-caption="Start"${more}><body style="margin:0;padding:24px;font:16px system-ui">${body}</body></html>`;

try {
  const init = spawnSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB, '--name', 'Rooms', '--no-git'], { cwd: ROOT, encoding: 'utf8' });
  if (init.status !== 0) throw new Error(init.stderr);
  W('brief/people-and-scenarios.md', '## People\n\n| # | Person | Entry | Goal | Success | Title |\n|---|---|---|---|---|---|\n| 1 | Ana | Desk | Find a free room | Sees one | Find a room |\n| 2 | Ana | Desk | Book a room | Booked | Book a room |\n| 3 | Ana | Desk | See it is booked | Knows | See it is done |\n');
  W(`${PROTO}/meta.json`, { id: 'f0-02-inbox', name: 'Inbox first', one_liner: 'Rooms arrive like mail' });
  W(`${PROTO}/states.json`, states(['s01-start', 'Free rooms'], ['s02-book', 'Book it'], ['s03-done', 'Booked']));
  W(`${PROTO}/app/index.html`, app(bodies));
  const { relocateCaptures, readManifest } = await import(pathToFileURL(join(LAB, 'tools/captures.mjs')).href);

  // ----------------------------------------------------------------
  section('1. Capture only what changed');
  must('capture.mjs', 'states', PROTO, '--dark', '--profiles');
  const cap = (n, d = PROTO) => R(`${d}/captures/${n}.json`);
  const full = cap('manifest');
  ok(full.length === 12 && full[0].id === 's01-start' && full[1].id === 's01-start--stress' && full[6].id === 's01-start-dark', 'a full capture lists light then dark, each state with its data profiles', list(full.map((c) => c.id)));
  const part = cap('parts')[0];
  ok(cap('parts').length === 1 && part.id === 'room-list' && part.name === 'Room list' && part.what === 'Free rooms first' && part.where === 's01-start', 'data-part gives a named part');
  ok(['x', 'y', 'w', 'h'].every((k, i) => Math.abs(part.region[k] - [0.1, 0.1, 0.5, 0.5][i]) < 0.002), 'its region is 0 to 1 of the image', JSON.stringify(part.region));

  const t1 = at(`${PROTO}/captures/s01-start.png`), t3 = at(`${PROTO}/captures/s03-done.png`), t2 = at(`${PROTO}/captures/s02-book-dark--stress.png`);
  W(`${PROTO}/app/index.html`, app({ ...bodies, 's02-book': `${bodies['s02-book']}<button></button><div data-part="Confirm bar">Sure?</div>`, 's09-new': '<h1>New</h1>' }));
  W(`${PROTO}/states.json`, states(['s01-start', 'Free rooms now'], ['s09-new', 'New one'], ['s02-book', 'Book it'], ['s03-done', 'Booked']));
  const t = Date.now();
  must('capture.mjs', 'states', PROTO, '--only', 's02-book,s09-new');
  const took = Date.now() - t;
  const some = cap('manifest');
  ok(list(some.filter((c) => c.theme === 'light' && !c.profile).map((c) => c.id)) === 's01-start,s09-new,s02-book,s03-done', '--only keeps the rest and puts a new state where states.json has it', list(some.map((c) => c.id)));
  ok(at(`${PROTO}/captures/s01-start.png`) === t1 && at(`${PROTO}/captures/s03-done.png`) === t3, 'the other pictures are left alone');
  ok(at(`${PROTO}/captures/s02-book-dark--stress.png`) > t2 && some.length === 13, 'a state is retaken with the dark and data-profile pictures it has', String(some.length));
  ok(some[0].caption === 'Free rooms now', 'a caption changed in states.json changes without a new picture');
  ok(cap('qa').some((q) => q.kind === 'no-label' && q.id === 's02-book') && cap('craft-dom').act.some((f) => f.frame === 's03-done' && f.check === 'timestamp'), 'qa.json gets the new problem, craft-dom.json keeps the old one');
  ok(list(cap('parts').map((p) => p.id)) === 'room-list,confirm-bar', 'parts.json keeps the old part and gains the new one');
  ok(cap('slots').length === 1 && list(cap('slots')[0].where) === 's02-book' && has(cap('slots')[0].options[1].crop), 'slots.json still has the variation and its pictures');
  ok(took < 8000, `two states take ${(took / 1000).toFixed(1)} s`);
  const manifestWas = readFileSync(join(LAB, PROTO, 'captures/manifest.json'), 'utf8');
  const unknown = tool('capture.mjs', 'states', PROTO, '--only', 's01-start,s77-nope');
  ok(unknown.status === 2 && /s77-nope/.test(unknown.out) && /s01-start, s09-new, s02-book, s03-done/.test(unknown.out) && readFileSync(join(LAB, PROTO, 'captures/manifest.json'), 'utf8') === manifestWas, 'an unknown id is refused, lists the known ones and changes nothing');
  W(`${PROTO}/states.json`, states(['s01-start', 'Free rooms'], ['s02-book', 'Book it'], ['s03-done', 'Booked']));
  W(`${PROTO}/app/index.html`, app(bodies));
  must('capture.mjs', 'states', PROTO, '--only', 's02-book');
  ok(!cap('manifest').some((c) => c.id.startsWith('s09')) && !has(`${PROTO}/captures/s09-new.png`) && !cap('qa').length && list(cap('parts').map((p) => p.id)) === 'room-list', 'a state gone from states.json is dropped, and a part that went is gone');
  W(`${PROTO}/states.json`, R(`${PROTO}/states.json`).map((s) => (s.id === 's01-start' ? { ...s, actions: [{ click: '#nothing' }] } : s)));
  const broken = tool('capture.mjs', 'states', PROTO, '--only', 's01-start');
  ok(broken.status === 1 && cap('manifest').some((c) => c.id === 's01-start') && has(`${PROTO}/captures/s01-start.png`), "a state that can't be captured fails, and keeps its last picture");
  W(`${PROTO}/states.json`, states(['s01-start', 'Free rooms'], ['s02-book', 'Book it'], ['s03-done', 'Booked']));

  // ----------------------------------------------------------------
  section("2. The live loop's copies");
  const LIVE = 'stages/live/gate-live';
  const WORK = `${LIVE}/work/f0-02-inbox`;
  W(`${LIVE}/live.json`, { format: 1, gate: 'gate-live', mode: 'rounds', targets: [{ id: 'f0-02-inbox', name: 'Inbox first', dir: PROTO }], entries: [], rounds: [], options: [] });
  cpSync(join(LAB, PROTO), join(LAB, WORK), { recursive: true });
  ok(relocateCaptures(join(LAB, WORK)) === 2 && cap('manifest', WORK).every((c) => c.file.startsWith(`${WORK}/captures/`) && has(c.file)) && cap('slots', WORK)[0].options.every((o) => o.crop.startsWith(WORK)), 'relocateCaptures points a copied folder at itself');
  ok(relocateCaptures(join(LAB, WORK)) === 0, 'and has nothing to do the second time');
  cpSync(join(LAB, PROTO), join(LAB, `${LIVE}/options/o1/a`), { recursive: true });
  must('capture.mjs', 'states', `${LIVE}/options/o1/a`, '--only', 's01-start');
  ok(cap('manifest', `${LIVE}/options/o1/a`).every((c) => c.file.startsWith(`${LIVE}/options/o1/a/`)), '--only in a copy also corrects the pictures it keeps');
  ok(readManifest(join(LAB, PROTO))[0].file === `${PROTO}/captures/s01-start.png`, 'reading a manifest where it was made changes nothing');

  // ----------------------------------------------------------------
  section("3. The owner's rules and settled findings");
  W('stages/rules.json', { format: 1, rules: [
    { id: 'rule-1', text: 'No legends on charts', on: true, check: { never_selector: '.legend' } },
    { id: 'rule-2', text: 'Never say utilise', on: true, check: { never_text: '\\butilise\\b' } },
    { id: 'rule-3', text: 'Few words on a screen', on: true, check: { max_words_per_screen: 12 } },
    { id: 'rule-4', text: 'Calm, not busy', why: 'It is used all day', on: true, check: null },
    { id: 'rule-5', text: 'Broken pattern', on: true, check: { never_text: '(' } },
    { id: 'rule-6', text: 'No headings', on: false, check: { never_selector: 'h1' } },
    { id: 'rule-7', text: 'Broken selector', on: true, check: { never_selector: 'p..x' } },
  ] });
  W(`${WORK}/meta.json`, { id: 'f0-02-inbox', name: 'Inbox first', craft_exemptions: ['owner_rule', 'rule-1', 'no_history_on_work_surface'] });
  W(`${WORK}/app/index.html`, app({ ...bodies,
    's01-start': `${bodies['s01-start']}<svg width="200" height="40"><g class="legend"><text x="0" y="20">We UTILISE rooms</text></g></svg><p hidden class="legend">utilise</p>`,
    's02-book': '<p>One two three four five six seven eight nine ten eleven twelve thirteen</p><div style="height:3000px"></div><p>below the fold</p>',
    's03-done': '<h1>Done</h1><p>Click here to undo</p><p style="display:none">utilise</p>' }));
  const checkedOnly = must('craft.mjs', 'check', WORK, '--screens', 's01-start,s03-done', '--jev');
  let cc = R(`${WORK}/craft-check.json`);
  const own = cc.to_fix.filter((f) => f.check === 'owner_rule');
  ok(list(own.map((f) => `${f.rule}@${f.frame}`)) === 'rule-1@s01-start,rule-2@s01-start' && own.every((f) => f.status === 'act') && own[0].detail.includes('No legends on charts'), 'a rule with a check is found where it is broken, in a chart too, and names the rule', JSON.stringify(cc.to_fix.map((f) => [f.check, f.rule, f.frame])));
  ok(cc.exemptions.includes('owner_rule'), 'an exemption does not switch an owner rule off');
  ok(list(cc.rules_to_look_at.map((r) => r.id)) === 'rule-4,rule-5,rule-7' && /rule-5.*not a valid/.test(checkedOnly.out) && /rule-7.*not a valid/.test(checkedOnly.out), 'rules a script cannot check are listed to look at, broken checks with a warning', checkedOnly.out);
  ok(list(cc.screens) === 's01-start,s03-done' && cc.to_fix.every((f) => f.frame !== 's02-book') && cc.fidelity === 'sculpt' && !has('stages/decisions/craft-usage.jsonl'), '--screens looks at those screens only, by the rules of the stage the copy came from, without paid checks');
  const undoText = cc.to_fix.find((f) => f.check === 'instruction_text');
  W(`${WORK}/craft/fixed-r1.json`, { round: 1, items: [{ finding_ids: [undoText.id, own[0].id], frame: 's03-done', action: 'false_alarm', change: 'Its own words' }] });
  must('craft.mjs', 'check', WORK, '--screens', 's02-book,s03-done,s01-start', '--no-jev');
  cc = R(`${WORK}/craft-check.json`);
  ok(!cc.to_fix.some((f) => f.id === undoText.id) && cc.to_fix.some((f) => f.id === own[0].id), "a settled false alarm isn't raised again; an owner's rule can't be settled away");
  ok(cc.to_fix.some((f) => f.rule === 'rule-3' && f.frame === 's02-book' && /^the owner's rule "Few words on a screen": 13 words/.test(f.detail)), 'words are counted on what the screen shows', JSON.stringify(cc.to_fix.filter((f) => f.rule === 'rule-3')));
  rmSync(join(LAB, WORK, 'craft'), { recursive: true });
  must('craft.mjs', 'check', WORK, '--screens', 's03-done', '--no-jev');
  ok(!R(`${WORK}/craft-check.json`).to_fix.some((f) => f.id === undoText.id), 'it stays settled after the fix files are gone');
  cpSync(join(LAB, WORK, 'craft-check.json'), join(LAB, PROTO, 'craft-check.json'));
  rmSync(join(LAB, WORK, 'craft-check.json'));
  must('craft.mjs', 'check', WORK, '--screens', 's03-done', '--no-jev');
  ok(!R(`${WORK}/craft-check.json`).to_fix.some((f) => f.id === undoText.id), 'and in a new working copy, from the folder it was taken from');
  must('capture.mjs', 'states', WORK, '--only', 's01-start,s03-done');
  ok(cap('craft-dom', WORK).act.filter((f) => f.rule === 'rule-1' && f.frame === 's01-start').length === 1 && !cap('craft-dom', WORK).act.some((f) => f.id === undoText.id), 'the builder sees both while capturing');
  ok(tool('craft.mjs', 'check', WORK, '--screens', 's77', '--no-jev').status === 2, 'an unknown screen is an error');
  must('pipeline.mjs', 'post-build', PROTO, '--states', 's02-book', '--no-jev');
  ok(R(`${PROTO}/craft-check.json`).screens?.join() === 's02-book', 'pipeline --states captures and checks just those');
  ok(tool('pipeline.mjs', 'post-build', 'live', '--no-jev').status === 1 && tool('craft.mjs', 'check', 'live', '--no-jev').status === 2 && tool('pipeline.mjs', 'post-build', PROTO, '--states', 's77', '--no-jev').status === 2, 'stages/live is never scanned for directions, and an unknown state is an error');
  rmSync(join(LAB, 'stages/rules.json'));

  // ----------------------------------------------------------------
  section('4. The gate: build, add, refresh, record');
  const concept = (id, more = {}) => {
    W(`stages/F0/${id}/meta.json`, { id, name: `Idea ${id.slice(3, 5)}`, one_liner: 'A short line', bet: 'People scan first', gives_up: 'Less room for detail', ...more });
    W(`stages/F0/${id}/thesis.md`, '# Idea');
    W(`stages/F0/${id}/frames/${id}-desktop.html`, frame(`${id}-desktop`, '<div data-part="Quick bar" style="height:100px">Book</div><div data-part="Side list">Rooms</div>'));
  };
  for (const id of ['f0-02-b', 'f0-01-a', 'f0-03-c']) concept(id);
  W('stages/F0/f0-01-a/frames/more.html', frame('f0-01-a-more', '<p>More</p>'));
  must('pipeline.mjs', 'post-build', 'F0', '--no-jev');
  const moreAt = at('stages/F0/f0-01-a/captures/f0-01-a-more.png');
  must('pipeline.mjs', 'post-build', 'F0', '--frames', 'f0-01-a-desktop', '--no-jev');
  ok(at('stages/F0/f0-01-a/captures/f0-01-a-more.png') === moreAt && R('stages/F0/f0-01-a/captures/manifest.json').length === 2, 'frames --only keeps the other frames, and goes to the folder that has it');
  ok(tool('capture.mjs', 'frames', 'stages/F0/f0-01-a', '--only', 'nope').status === 2, 'an unknown frame is refused');

  must('gate.mjs', 'build', 'gate-1', 'stages/F0', '--stage', 'F0', '--live', 'ideas');
  const gate = (id = 'gate-1') => R(`board/gates/${id}/gate.json`);
  let g = gate();
  ok(g.live?.mode === 'ideas' && list(g.items.map((i) => i.id)) === 'f0-01-a,f0-02-b,f0-03-c' && g.items.every((i) => i.set === 1 && i.role === null && i.recommended === false), 'gate-1 is built from the stage folder, live, with no favourites');
  ok(g.items[0].bet === 'People scan first' && g.items[0].tradeoff === 'Less room for detail' && g.items[0].gives_up === 'Less room for detail' && g.ask, 'bet and what it gives up come from meta.json, the question from lab.json');
  ok(list(g.items[1].parts.map((p) => p.id)) === 'quick-bar,side-list' && g.items[1].parts[0].region.w > 0 && g.items[0].parts[0].frame === 'f0-01-a@f0-01-a-desktop', 'parts come with their place on the frame');
  ok(tool('gate.mjs', 'build', 'gate-1', 'stages/F0', '--live', 'loud').status === 2, 'an unknown live mode is refused');

  W('stages/gates/gate-1.feedback.json', { format: 1, gate: 'gate-1', submitted: false, notes: [{ id: 'n1', about: { direction: 'f0-01-a' }, text: 'Nice' }], picks: [] });
  const feedbackWas = readFileSync(join(LAB, 'stages/gates/gate-1.feedback.json'), 'utf8');
  concept('f0-05-e', { role: 'builds_on' }); concept('f0-04-d', { role: 'ignores' });
  ok(tool('gate.mjs', 'add', 'gate-1', '--only', 'f0-05-e', '--set', '2').status === 1 && gate().items.length === 3, 'a direction without pictures is not added');
  must('pipeline.mjs', 'post-build', 'F0', '--only', 'f0-04-d,f0-05-e', '--no-jev');
  must('gate.mjs', 'add', 'gate-1', '--only', 'f0-05-e,f0-04-d', '--set', '2');
  const revWas = g.revision; const firstWas = JSON.stringify(g.items[0]); g = gate();
  ok(list(g.items.map((i) => i.id)) === 'f0-01-a,f0-02-b,f0-03-c,f0-04-d,f0-05-e' && list(g.items.map((i) => i.set)) === '1,1,1,2,2' && g.items[4].role === 'builds_on', 'add puts the next set after the first');
  ok(g.status === 'live' && g.live.mode === 'ideas' && g.revision === revWas + 1 && JSON.stringify(g.items[0]) === firstWas && readFileSync(join(LAB, 'stages/gates/gate-1.feedback.json'), 'utf8') === feedbackWas, 'the gate stays open and nothing on it is lost');
  must('gate.mjs', 'refresh', 'gate-1');
  ok(list(gate().items.map((i) => i.set)) === '1,1,1,2,2', 'refresh keeps which set each one is in');
  const without = gate(); W('board/gates/gate-1/gate.json', { ...without, items: without.items.slice(0, 4) });
  await Promise.all([['refresh'], ['add', '--only', 'f0-05-e', '--set', '2'], ['refresh'], ['refresh']].map(([cmd, ...more]) => new Promise((done) => spawn(process.execPath, ['tools/gate.mjs', cmd, 'gate-1', ...more], { cwd: LAB, env, stdio: 'ignore' }).on('exit', done))));
  ok(gate().items.length === 5 && gate().revision === without.revision + 4 && !has('stages/tmp/gate-gate-1.lock'), 'an add and refreshes at the same moment all count', `${gate().items.length} items, revision ${gate().revision} after ${without.revision}`);
  ok(tool('gate.mjs', 'add', 'gate-1', '--only', 'f0-99-z').status === 1 && gate().items.length === 5, 'an unknown direction is an error and adds nothing');

  const rec = (id = 'gate-1') => { const r = must('gate.mjs', 'record', id); return { ...R(`stages/gates/${id}.json`), out: r.out }; };
  let r = rec();
  ok(!r.kept.length && !r.scrapped.length && r.unsorted.length === 5 && /never picks for them/.test(r.out) && !has('stages/gates/gate-1.grafts.json'), 'without a pick or verdicts everything is unsorted, and it says so');
  W('stages/gates/gate-1.verdicts.json', { 'f0-01-a': 'keep', 'f0-03-c::side-list': 'keep', 'f0-02-b::quick-bar': 'keep', 'f0-01-a::side-list': 'scrap' });
  W('stages/gates/gate-1.feedback.json', { format: 1, gate: 'gate-1', submitted: true, notes: [{ id: 'n1', about: { direction: 'f0-01-a' }, text: 'Nice' }, { id: 'n2', kind: 'keep', about: { direction: 'f0-04-d', part: 'quick-bar' }, text: 'Love this' }], picks: [{ pair: 'direction', pick: 'f0-02-b' }] });
  r = rec();
  ok(list(r.kept.map((d) => d.id)) === 'f0-02-b' && r.scrapped.length === 4 && r.pick === 'f0-02-b' && !r.unsorted.length, "the owner's pick is kept and the others go, whatever was read out of the notes");
  const grafts = R('stages/gates/gate-1.grafts.json');
  ok(list(Object.keys(grafts)) === 'f0-02-b' && list(grafts['f0-02-b'].map((x) => `${x.from}:${x.part}`)) === 'f0-03-c:Side list,f0-04-d:Quick bar' && grafts['f0-02-b'][0].where === 'f0-03-c-desktop', 'parts kept on others go to the one picked', JSON.stringify(grafts));
  W('stages/gates/gate-1.grafts.json', { mine: [] });
  rec();
  ok(R('stages/gates/gate-1.grafts.json').mine, 'a grafts file that exists is left alone');

  must('gate.mjs', 'build', 'gate-live', 'stages/sculpt', '--stage', 'sculpt', '--live', 'rounds');
  g = gate('gate-live');
  ok(g.items.length === 1 && g.items[0].prototype === `${PROTO}/app/index.html` && g.items[0].parts[0].frame === 's01-start', 'gate-live holds the one prototype, with its parts');
  W(`${PROTO}/meta.json`, { id: 'f0-02-inbox', name: 'Inbox, simpler', one_liner: 'New words' });
  W(`${PROTO}/states.json`, states(['s01-start', 'All rooms'], ['s03-done', 'Booked'], ['s03-undo', 'Undo it']));
  W(`${PROTO}/app/index.html`, app({ ...bodies, 's01-start': '<div data-part="Room map">Map</div>', 's03-undo': '<h1>Undo</h1>' }));
  must('capture.mjs', 'states', PROTO, '--only', 's01-start,s03-undo');
  must('gate.mjs', 'refresh', 'gate-live');
  const g2 = gate('gate-live'); const it = g2.items[0];
  ok(it.id === 'f0-02-inbox' && it.name === 'Inbox, simpler' && it.one_liner === 'New words' && g2.revision === g.revision + 1, 'refresh reads the name and line again, and the id stays');
  ok(list(it.prototype_starts.map((s) => s.caption)) === 'All rooms,Booked,Undo it' && list([...new Set(it.frames.filter((f) => f.theme === 'light').map((f) => f.id))]) === 's01-start,s03-done,s03-undo', 'new and removed states show', list(it.frames.map((f) => f.id)));
  ok(list(it.parts.map((p) => p.id)) === 'room-map' && it.slots.length === 0, 'parts and variations follow the screens');
  W('stages/gates/gate-live.feedback.json', { format: 1, gate: 'gate-live', submitted: true, submitted_at: '2026-01-01T00:00:00Z', notes: [], picks: [] });
  r = rec('gate-live');
  ok(r.approved === true && list(r.kept.map((d) => d.id)) === 'f0-02-inbox' && !r.unsorted.length, 'recording gate-live is an approval of the one thing on it');
  W(`${LIVE}/live.json`, { ...R(`${LIVE}/live.json`), entries: [{ id: 'e1', heard: Array(26).fill('word').join(' '), status: 'done' }], options: [{ id: 'o1', status: 'ready', question: 'How should r04 feel?', options: [{ key: 'a', name: 'Swipe' }, { key: 'b', name: 'Swipe' }] }] });
  W('stages/rules.json', { format: 1, rules: [{ id: 'rule-1', text: Array(13).fill('word').join(' '), on: true }] });
  const words = must('gate.mjs', 'refresh', 'gate-live').out;
  ok(/what was heard: over 25 words/.test(words) && /option question: uses a lab id/.test(words) && /option name: used twice/.test(words) && /rule: over 12 words/.test(words), 'the words the owner reads in the live loop are checked too', words);

  // ----------------------------------------------------------------
  section("5. The guard around the live loop's folder");
  const { decide } = await import(pathToFileURL(join(LAB, 'tools/guard.mjs')).href);
  const tryIt = (tool_name, tool_input, cwd = LAB) => decide({ agent_id: 'a1', tool_name, tool_input, cwd });
  const bash = (command, cwd) => tryIt('Bash', { command }, cwd);
  const file = (tool_name, p, cwd) => tryIt(tool_name, { file_path: p, content: '{}', old_string: 'a', new_string: 'b' }, cwd);
  const every = (what, wants, cases) => { const wrong = cases.filter(([, reason]) => !!reason === (wants === 'allowed')); ok(!wrong.length, `${wants}: ${what} (${cases.length})`, wrong.map(([c, why]) => `${c}${why ? ` → ${why}` : ''}`).join('\n       ')); };
  const L = LIVE;
  const open = [`${L}/work/f0-02-inbox/app/index.html`, `${L}/work/f0-02-inbox/round.json`, `${L}/options/o1/a/option.json`, `${L}/heard/4.json`, `${L}/fresh/f1.json`];
  const shut = [`${L}/live.json`, `${L}/listening.json`, `${L}/record.md`, `${L}/briefs/r04.json`, `${L}/rounds/r00/f0-02-inbox/meta.json`, `${L}/.lock`, `${L}/work`, `${L}/workshop/x.json`, `${L}/new.json`, 'stages/live/x.json', 'stages/live/work/x.json', `${L}/work/../live.json`, 'stages/rules.json'];
  every('Write and Edit where agents work', 'allowed', open.flatMap((p) => [[`Write ${p}`, file('Write', join(LAB, p))], [`Edit ${p}`, file('Edit', join(LAB, p))]]));
  every('Write and Edit anywhere else in it', 'refused', shut.flatMap((p) => [[`Write ${p}`, file('Write', join(LAB, p))], [`Edit ${p}`, file('Edit', join(LAB, p))], [`Write ./${p}`, file('Write', p)]]));
  every('relative paths from inside', 'refused', [['Write live.json', file('Write', 'live.json', join(LAB, L))], ['Write ../../../live.json', file('Write', '../../live.json', join(LAB, L, 'work/f0-02-inbox'))], ['echo > ../../live.json', bash('echo x > ../../live.json', join(LAB, L, 'work/f0-02-inbox'))]]);
  const sh = (cmds, cwd) => cmds.map((c) => [c, bash(c, cwd)]);
  every('commands where agents work', 'allowed', sh([
    `echo x > ${L}/work/f0-02-inbox/app/a.css`, `cp stages/F0/f0-01-a/meta.json ${L}/options/o1/a/`, `cp -r ${L}/work/f0-02-inbox/app ${L}/options/o1/a/`, `mkdir -p ${L}/options/o1/b/app`, `mkdir -p ${L}/heard`,
    `rm -rf ${L}/work/f0-02-inbox/app/old`, `rm ${L}/work/f0-02-inbox/app/*.bak`, `mv ${L}/work/f0-02-inbox/a.json ${L}/heard/`, `cd ${L}/work/f0-02-inbox && echo x > round.json && rm -f app/old.js`,
    `cd ${L}/options/o1/a && sed -i 's/a*/b/' app/index.html`, `node tools/capture.mjs states ${L}/work/f0-02-inbox --only s01-start`, `cd ${L}/work/f0-02-inbox && node ../../../../../tools/capture.mjs states . --only s01-start`,
    `cat ${L}/briefs/r04.json`, `cat ${L}/live.json stages/rules.json`, `grep -rn undo ${L}/rounds`, `cat tools/live.mjs`, `cp ${L}/rounds/r01/f0-02-inbox/app/index.html ${L}/work/f0-02-inbox/app/index.html`,
    `find ${L}/work/f0-02-inbox -name '*.bak' -delete`, `node -e "console.log(2 * 3)"`, 'chmod 644 stages/F0/f0-01-a/meta.json', 'cp stages/F0/f0-01-a/*.html stages/F0/f0-01-a/old/', 'mv stages/F0/f0-01-a/a.html stages/F0/f0-01-a/b.html',
  ]));
  every('reading it', 'allowed', [['Read live.json', tryIt('Read', { file_path: join(LAB, L, 'live.json') })], ['Grep', tryIt('Grep', { path: L, pattern: 'x' })], ['Glob', tryIt('Glob', { path: LAB, pattern: 'stages/live/**/*.json' })]]);
  every("commands on the tools' part of it", 'refused', sh([
    `echo x > ${L}/live.json`, `echo x>>${L}/record.md`, 'echo {} > stages/rules.json', `echo x > ./${L}/briefs/r04.json`, `echo x | tee ${L}/live.json`, `cp a.json ${L}/live.json`, `cp live.json ${L}/`, `cp stages/F0/f0-01-a/rules.json stages/`,
    'cp -r stages/F0/f0-01-a/. stages/', 'cp stages/F0/f0-01-a/* stages', `cp -r x/. ${L}`, `cp -t ${L} live.json`, `rsync -a stages/F0/f0-01-a/ stages/`, `rsync -a x ${L}/rounds/`, `rm -rf ${L}`, `rm -rf ${L}/rounds`, `rm -rf ${L}/work`, `rm ${L}/live.json`, 'rm stages/rules.json', 'rm -rf stages/live', 'rm -rf stages', 'rm -rf stages/*', 'rm stages/ru*',
    'rm -rf .', `rm ${L}/*.json`, `rm -rf ${L}/*/r00`, `mv ${L}/live.json x.json`, `mv x.json ${L}/live.json`, 'mv stages old', `mv ${L}/rounds/r01 ${L}/work/`, `mv live.json ${L}`, `cd ${L} && rm live.json`, `cd ${L} && echo x > live.json`, `cd ${L} && rm -rf *`,
    `cd ${L}/work && echo x > ../live.json`, `cd stages && rm -rf live`, `cd stages && echo '{}' > rules.json`, `cd stages/live; cd gate-live; mv rounds old`, `sed -i s/a/b/ ${L}/live.json`, `touch ${L}/listening.json`, `mkdir ${L}/rounds/r09`, `mkdir -p ${L}`, `truncate -s0 ${L}/live.json`, 'chmod -R 777 stages', `echo x > stages/liv?/gate-live/live.json`,
    `find ${L} -name '*.json' -delete`, 'find stages -name live.json -delete', `node -e "require('fs').writeFileSync('${L}/live.json','{}')"`, `python3 -c "open('stages/rules.json','w')"`, `python3 -c "import shutil; shutil.rmtree('stages')"`, `bash -c "rm -rf ${L}/rounds"`, `f=${L}/live.json; echo x > $f`,
    `tar -xf a.tar -C ${L}`, `curl -o ${L}/live.json https://example.com/a`, `node tools/capture.mjs states ${L}/rounds/r00/f0-02-inbox`, `ln -s ${L}/live.json x`,
  ]));
  every('the live tools', 'refused', sh(['node tools/live.mjs commit gate-live', 'node tools/live.mjs wait gate-live', "node tools/li'v'e.mjs undo gate-live r01", 'cd tools && node live.mjs status gate-live', './tools/live.mjs next', 'node tools/ideas.mjs collect', 'bash -c "node tools/ideas.mjs chosen"', `node -e "import('./tools/live-core.mjs').then((m) => m.update('.', 'gate-live', () => {}))"`, 'node tools/gate.mjs refresh gate-live']));
  ok(!decide({ tool_name: 'Bash', tool_input: { command: 'node tools/live.mjs commit gate-live' }, cwd: LAB }), 'allowed: the orchestrator itself');
  const agy = (name, args) => JSON.parse(spawnSync(process.execPath, ['.agents/agy-guard.mjs'], { cwd: LAB, encoding: 'utf8', env: { ...env, DESIGN_LAB_MODE: 'work' }, input: JSON.stringify({ hookEventName: 'PreToolUse', cwd: LAB, toolCall: { name, args } }) }).stdout).decision;
  ok(agy('write_file', { Path: `${L}/live.json`, Content: '{}' }) === 'deny' && agy('write_file', { Path: `${L}/options/o1/a/option.json`, Content: '{}' }) === 'allow' && agy('run_command', { CommandLine: `rm -rf ${L}/rounds` }) === 'deny', 'the other tool\'s guard holds the same line');
  const shots = (dir) => { const o = tool('walker.mjs', 'start', 'x', `${PROTO}/app/index.html`, 'desktop', dir).out; tool('walker.mjs', 'x', 'stop'); return o; };
  const [no, yes] = [shots(`${L}/rounds/r00`), shots(`${L}/work/f0-02-inbox/shots`)];
  ok(/protected folder/.test(no) && !/protected folder|Invalid|Error/.test(yes), "the walker's pictures go only where agents write", `${no}\n${yes}`);
} catch (err) {
  failures++;
  console.log(`\n  FAIL ${err.stack}`);
} finally {
  if (process.argv.includes('--keep')) console.log(`\nkept ${LAB}`);
  else rmSync(ROOT, { recursive: true, force: true });
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
