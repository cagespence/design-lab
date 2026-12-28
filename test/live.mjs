// The live loop end to end on a throwaway lab (docs/LIVE.md): every live.mjs command, the state core, the races
// between the board and the orchestrator, and the server's endpoints and events. The agents are played by this
// file: it writes what a listener, a builder, a riffer and fresh eyes would.
//
//   PLAYWRIGHT_FROM=board-app/package.json node test/live.mjs [--keep]
//
// Pictures are only taken when Playwright finds a browser. Everything else needs nothing.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..'), ENGINE = join(REPO, 'plugins/design-lab/engine');
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'design-lab-live-')));
const LAB = join(ROOT, 'lab'), G = 'gate-live', T = 'f0-02-inbox', LIVE = `stages/live/${G}`;
const env = { ...process.env, PLAYWRIGHT_FROM: resolve(process.env.PLAYWRIGHT_FROM ?? join(REPO, 'board-app/package.json')), DESIGN_LAB_REFS: join(ROOT, 'refs') };
const quietEnv = { ...env, LIVE_NO_CAPTURE: '1' };

let passes = 0, failures = 0;
const ok = (cond, what, detail = '') => { if (cond) { passes++; console.log(`  ok   ${what}`); } else { failures++; console.log(`  FAIL ${what}${detail ? `\n       ${String(detail).slice(0, 1500)}` : ''}`); } };
const section = (t) => console.log(`\n${t}`);
const sleep = (t) => new Promise((r) => setTimeout(r, t));
const until = async (fn, t = 5000, every = 20) => { const end = Date.now() + t; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(every); } };
const p = (...a) => join(LAB, ...a), has = (f) => existsSync(p(f));
const W = (f, v) => { mkdirSync(dirname(p(f)), { recursive: true }); writeFileSync(p(f), typeof v === 'string' ? v : JSON.stringify(v, null, 2)); };
const R = (f) => JSON.parse(readFileSync(p(f), 'utf8')), text = (f) => readFileSync(p(f), 'utf8');
const run = (args, o = {}) => spawnSync(process.execPath, args, { cwd: LAB, env: o.env ?? quietEnv, encoding: 'utf8' });
const live = (...a) => run(['tools/live.mjs', ...a]);
const does = (...a) => { const r = live(...a); if (r.status !== 0) throw new Error(`live.mjs ${a.join(' ')} exited ${r.status}\n${r.stdout}\n${r.stderr}`); return r.stdout; };
const spawned = (args, o = {}) => { const c = spawn(process.execPath, args, { cwd: LAB, env: o.env ?? quietEnv }); let out = '', err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); const done = new Promise((r) => c.on('exit', (status) => r({ status, out, err, json: () => JSON.parse(out) }))); return { child: c, done }; };
const steps = (gate = G) => JSON.parse(does('next', gate, '--settle', '0')).steps;
const all = (gate) => steps(gate).map((s) => s.do), kinds = (gate) => all(gate).filter((k) => k !== 'fresh-eyes'); // that one comes round every third round
const state = (gate = G) => R(`stages/live/${gate}/live.json`);
const entry = (id, gate) => state(gate).entries.find((e) => e.id === id), lastEntry = (gate) => state(gate).entries.at(-1), lastRound = (gate) => state(gate).rounds.at(-1);
const FB = (gate) => `stages/gates/${gate}.feedback.json`;
const feedback = (gate) => (has(FB(gate)) ? R(FB(gate)) : { format: 1, gate, submitted: false, submitted_at: null, saved_at: null, notes: [], picks: [] });
const note = (gate, id, words, more = {}) => { const d = feedback(gate), at = new Date().toISOString(), i = d.notes.findIndex((n) => n.id === id), n = { id, about: { direction: T }, kind: 'note', text: words, written_at: at, updated_at: at, ...more }; if (i < 0) d.notes.push(n); else d.notes[i] = { ...d.notes[i], ...n }; W(FB(gate), d); };
const unnote = (gate, id) => { const d = feedback(gate); d.notes = d.notes.filter((n) => n.id !== id); W(FB(gate), d); };
const E = (notes, said, more = {}) => ({ notes: [].concat(notes), said, heard: `They mean: ${said}`, intent: 'change', reach: 'here', sure: true, route: 'build', task: `Make it so: ${said}`, target: T, screens: [], answer: null, assumed: null, repeat_of: null, question: null, ...more });
const RECORD = (notes, said, more = {}) => E(notes, said, { route: 'record', task: null, answer: 'Noted.', ...more });

// The listener: takes the notes, writes what it heard, and that is applied.
const listen = (gate = G) => { const out = does('listen', gate, '--settle', '0'), brief = out.split('\n')[0]; return brief.endsWith('.json') ? { out, ...R(brief) } : null; };
const answer = (gate, batch, entries, more = {}) => { W(`stages/live/${gate}/heard/${batch}.json`, { batch, entries, rules: [], keep: [], stop_asking: [], choose: [], undo: [], ...more }); return live('heard', gate, `stages/live/${gate}/heard/${batch}.json`); };
const hear = (entries, more, gate = G) => { const b = listen(gate), r = answer(gate, b.batch, entries, more); if (r.status) throw new Error(r.stderr); return r.stdout; };
// The builder: changes the page and says what it did.
const page = (dir) => `${dir}/app/index.html`;
const build = (line, { gate = G, screens = ['s01-start'], entries = null, ids = null, more = {} } = {}) => {
  const o = state(gate).open_round, brief = R(`stages/live/${gate}/briefs/${o.id}.json`);
  for (const t of o.targets) {
    const dir = `stages/live/${gate}/work/${t}`, file = has(page(dir)) ? page(dir) : `${dir}/frames/${t}-desktop.html`;
    if (ids?.includes(t) ?? true) W(file, text(file).replace('</main>', `<p>${line}</p></main>`));
    W(`${dir}/round.json`, { round: o.id, title: line, changed_screens: ids?.includes(t) ?? true ? screens : [], entries: entries ?? brief.entries.map((e) => ({ id: e.id, done: true, changed: [line], places: 1, ...(e.repeat_of ? { why_missed: 'The first fix only covered one screen.' } : {}) })), choices: [], ...more });
  }
  return brief;
};
const now = (t = T, dir = 'stages/sculpt') => text(page(`${dir}/${t}`)), says = (line) => now().includes(`<p>${line}</p>`);
const makeRound = (id, words, line, more) => { note(G, id, words); hear([E(id, words, more)]); does('open', G); build(line); does('commit', G); return lastRound(); };
const riff = (oid, key, line, more = {}) => { const dir = `${LIVE}/options/${oid}/${key}`; W(page(dir), text(page(dir)).replace('</main>', `<p>${line}</p></main>`)); W(`${dir}/option.json`, { key, name: line, gives_up: 'Harder to find', changed_screens: ['s01-start'], ...more }); };

const HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Inbox</title><style>body{font:16px/1.5 sans-serif;margin:32px;color:#111;background:#fff}button{height:44px;padding:0 16px}</style></head><body><main><h1>Requests</h1><button data-main>Approve</button></main></body></html>';
const prototype = (dir, id, name) => {
  W(page(dir), HTML); W(`${dir}/meta.json`, { id, name, one_liner: 'Approve requests from one list' });
  W(`${dir}/states.json`, [{ id: 's01-start', hash: '#s01-start', caption: 'The list, nothing open' }, { id: 's01-done', hash: '#s01-done', caption: 'Approved, with undo' }]);
  for (const s of ['s01-start', 's01-done']) W(`${dir}/captures/${s}.png`, 'not really a picture');
  W(`${dir}/captures/manifest.json`, ['s01-start', 's01-done'].map((s) => ({ id: s, file: `${dir}/captures/${s}.png`, viewport: 'desktop', caption: s, theme: 'light', hash: `#${s}` })));
};
const concept = (id, name) => {
  const dir = `stages/F0/${id}`;
  W(`${dir}/frames/${id}-desktop.html`, HTML.replace('<html', `<html data-frame="${id}-desktop" data-viewport="desktop" data-caption="The list"`)); W(`${dir}/meta.json`, { id, name }); W(`${dir}/thesis.md`, `# ${name}`); W(`${dir}/styles.css`, 'body{color:#111}');
  W(`${dir}/captures/${id}-desktop.png`, 'x'); W(`${dir}/captures/manifest.json`, [{ id: `${id}-desktop`, file: `${dir}/captures/${id}-desktop.png`, source: `${dir}/frames/${id}-desktop.html`, viewport: 'desktop', caption: 'The list', theme: 'light', standalone: true, width: 1440, height: 900 }]);
};

let board = null;
try {
  const init = spawnSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', LAB, '--name', 'Live test', '--no-git'], { env, encoding: 'utf8' });
  if (init.status) throw new Error(init.stdout + init.stderr);
  const core = await import(pathToFileURL(p('tools/live-core.mjs')).href);

  // ---------------------------------------------------------------- 1
  section('1. Nothing there yet, and starting');
  ok(kinds().join() === 'wait' && live('nonsense').status === 2 && live('open', G).status === 1, 'next works with no live state; a wrong command exits 2, a gate that was never started 1');
  const early = spawned(['tools/live.mjs', 'wait', G, '--settle', '0.3', '--max', '8']);
  await until(() => has(`${LIVE}/listening.json`));
  ok(core.isListening(LAB, G) && core.publicLive(LAB, G) === null, 'wait listens before the gate has any state');
  note(G, 'n1', 'the approve button feels small');
  const first = await early.done;
  ok(first.status === 0 && first.json().steps[0].do === 'start' && /start gate-live --mode rounds/.test(first.json().steps[0].run[0]), 'a note on a gate that was never started wakes it, and it says to start', first.out + first.err);
  prototype(`stages/sculpt/${T}`, T, 'Inbox first');
  does('start', G, '--mode', 'rounds', '--dir', 'stages/sculpt');
  const s0 = state();
  ok(s0.mode === 'rounds' && s0.phase === 'flow' && s0.targets[0].id === T && s0.targets[0].name === 'Inbox first' && s0.rounds[0].id === 'r00' && s0.rounds[0].kind === 'start', 'start makes the state');
  ok(has(page(`${LIVE}/rounds/r00/${T}`)) && has(page(`${LIVE}/work/${T}`)) && R(`${LIVE}/rounds/r00/${T}/captures/manifest.json`)[0].file === `${LIVE}/rounds/r00/${T}/captures/s01-start.png`, "start copies the version, and the copy's pictures point at the copy");
  does('start', G, '--mode', 'rounds', '--dir', 'stages/sculpt');
  ok(state().rounds.length === 1 && state().targets.length === 1, 'starting again changes nothing');
  W(`board/gates/${G}/gate.json`, { gate_id: G, status: 'live', stage: 'sculpt', title: 'Live', revision: 1, published_at: new Date().toISOString(), live: { mode: 'rounds' }, scenarios: [], items: [{ kind: 'direction', id: T, name: 'Inbox first', dir: `stages/sculpt/${T}`, images: [], frames: [], prototype: page(`stages/sculpt/${T}`) }] });

  // ---------------------------------------------------------------- 2
  section('2. Listening');
  const w1 = spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '20']);
  const n1 = (await w1.done).json();
  const l1 = n1.steps[0];
  ok(l1.do === 'listen' && l1.name === 'listener' && l1.agent === 'design-lab:listener' && l1.prompt === 'prompts/live-listen.md' && n1.steps.at(-1).do === 'wait', 'a note written while nothing was running is there at once', JSON.stringify(n1));
  ok(['LAB=', 'PROMPT=', 'BRIEF=', 'OUT_FILE='].every((k) => l1.message.includes(k)) && !l1.message.includes('\n'), 'the message for the listener is one paragraph with everything in it');
  const b1 = listen();
  ok(l1.brief === `${LIVE}/briefs/listen-1.json` && b1.out.includes(l1.message) && b1.notes[0].text === 'the approve button feels small' && b1.screens.length === 2 && b1.out_file === p(`${LIVE}/heard/1.json`), 'listen writes the brief next promised, with the same message');
  ok(!kinds().includes('listen') && state().status.doing === 'reading', "a note that is being read isn't handed out twice");
  const bad = answer(G, 1, [{ notes: ['n9'], said: 'make it pop', heard: '', intent: 'wish', reach: 'all', route: 'rule', target: 'f0-99', screens: ['s09'], repeat_of: 'e77' }], { rules: [{ entry: 4, text: '', check: { never_text: '(' } }], choose: [{ option: 'o9', choice: 'a' }] });
  ok(bad.status === 1 && ['no note "n9"', 'heard is empty', 'intent is one of', 'reach is', 'task is empty', 'f0-99', 's09', 'e77', 'rules[0].entry', 'text is empty', "isn't a regular expression", 'o9', 'n1 ('].every((x) => bad.stderr.includes(x)), 'a listener file that does not fit is refused with every problem at once', bad.stderr);
  ok(state().entries.length === 0 && !kinds().includes('apply-heard'), "nothing of it is applied, and it isn't offered again until it changes");
  const fake = answer(G, 1, [E('n1', 'the approve button is too tiny')]);
  ok(fake.status === 1 && /isn't what the owner wrote/.test(fake.stderr), "words the owner didn't say are refused");
  W(`${LIVE}/heard/1.json`, { batch: 1, entries: [E('n1', 'the approve button feels small', { heard: 'Approving on s01-start is easy to miss (e4)', screens: ['s01-start'] })] });
  ok(kinds().includes('apply-heard'), "the listener's corrected file wakes the loop");
  does('heard', G, `${LIVE}/heard/1.json`);
  ok(entry('e1').status === 'queued' && entry('e1').heard === 'Approving on “The list, nothing open” is easy to miss' && Object.keys(state().reading).length === 0, 'it is applied, and lab ids never reach the owner', entry('e1')?.heard);
  ok(/Nothing to do/.test(does('heard', G, `${LIVE}/heard/1.json`)) && state().entries.length === 1, 'applying it twice does nothing');
  const d0 = feedback(G); d0.saved_at = new Date().toISOString(); d0.notes[0].updated_at = d0.saved_at; d0.notes[0].crop = 'x.png'; W(FB(G), d0);
  ok(!kinds().includes('listen'), 'a note saved again with the same words is not read again');
  note(G, 'n1', 'the approve button feels small and hidden');
  ok(kinds().join() === 'listen,wait', 'an edited note is read again, and its old words are not built meanwhile', kinds().join());
  const b2 = listen();
  ok(b2.notes[0].edited && b2.notes[0].heard_before[0].id === 'e1', 'the brief says what was heard before');
  note(G, 'n1', 'the approve button feels small and hidden and grey');
  ok(!kinds().includes('listen'), 'changed again while the listener reads it: not yet');
  answer(G, b2.batch, [E('n1', 'small and hidden')]);
  ok(kinds()[0] === 'listen' && state().entries.length === 1 && entry('e2').status === 'queued', 'read again afterwards; the entry from the older words is gone', JSON.stringify(state().entries.map((e) => e.id)));
  hear([E('n1', 'small and hidden and grey', { screens: ['s01-start'] })]);
  note(G, 'n2', 'and the title is wrong'); hear([E('n2', 'the title is wrong')]);
  unnote(G, 'n2');
  ok(!steps().find((s) => s.do === 'build').entries.includes('e4') && !entry('e4'), 'a note deleted before it was built takes its work with it');
  const w2 = spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '20']);
  ok((await w2.done).json().steps[0].do === 'build', 'wait: queued work wakes it');
  core.update(LAB, G, (d) => { d.reading.n7 = { batch: 40, at: new Date(Date.now() - 13 * 60e3).toISOString(), hash: 'x' }; });
  note(G, 'n7', 'hello?');
  ok(kinds()[0] === 'listen', 'a listener that never came back: the note goes to a new one');
  hear([RECORD('n7', 'hello?', { intent: 'other' })]);

  // ---------------------------------------------------------------- 3
  section('3. A round');
  const step = steps().find((s) => s.do === 'build'), opened = does('open', G), brief = R(step.brief);
  ok(step.agent === 'design-lab:builder' && step.name === 'builder' && step.brief === `${LIVE}/briefs/r01.json` && opened.includes(step.message) && step.message.includes(`OUT=${p(`${LIVE}/work/${T}`)}`), 'open writes the brief next promised, with the same message for the builder');
  ok(brief.round === 'r01' && brief.base === 'r00' && brief.targets[0].work_dir === p(`${LIVE}/work/${T}`) && brief.entries[0].said === 'small and hidden and grey' && brief.entries[0].notes[0].text.endsWith('grey'), 'the brief has the work');
  ok(live('open', G).status === 1 && live('commit', G).status === 1 && state().status.doing === 'building' && /small and hidden/.test(state().status.text) && !/e\d|r01/.test(state().status.text), "a second round can't be opened over it; the board's line is in the owner's words", state().status.text);
  ok(kinds().join() === 'wait', 'nothing to do while the builder works');
  W(`${LIVE}/work/${T}/round.json`, '{"round": "r0'); ok(!kinds().includes('check'), 'a half-written round.json is not a finished builder');
  build('Approve is big', { entries: [] });
  const w3 = await spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '20']).done;
  ok(w3.json().steps[0].do === 'check', 'wait: a finished builder wakes it');
  const c1 = live('commit', G);
  ok(c1.status === 1 && /isn't in round.json/.test(c1.stderr) && !says('Approve is big') && kinds().join() === 'wait', 'commit refuses a report that leaves an entry out, shows nothing, and waits for the builder', c1.stderr);
  await sleep(5); build('Approve is big');
  ok(/clean/.test(does('check', G)) && kinds()[0] === 'commit', 'check, then commit');
  does('commit', G);
  const r1 = lastRound(), e3 = entry('e3');
  ok(r1.id === 'r01' && r1.n === 1 && r1.kind === 'change' && r1.before === 'r00' && r1.screens[T][0] === 's01-start' && says('Approve is big') && has(page(`${LIVE}/rounds/r01/${T}`)), 'the round is there: the design, its copy, and what changed');
  ok(e3.status === 'done' && e3.round === 'r01' && e3.changed[0] === 'Approve is big' && state().dont_undo.some((d) => d.entry === 'e3' && d.text === 'Approve is big') && state().open_round === null, 'the entry is done and goes on the do-not-undo list');
  ok(R(`stages/sculpt/${T}/captures/manifest.json`)[0].file === `stages/sculpt/${T}/captures/s01-start.png` && R(`board/gates/${G}/gate.json`).revision > 1 && text(`${LIVE}/record.md`).includes('Approve is big'), 'pictures point at the design again, the gate is refreshed, the record rewritten');

  note(G, 'n3', "stop putting legends everywhere. and I can't see totals");
  hear([E('n3', 'stop putting legends everywhere', { intent: 'rule', route: 'rule', reach: 'everywhere', target: null }), E('n3', "I can't see totals")], { rules: [{ entry: 0, text: 'No legends on charts', why: 'Slow to read', check: { never_selector: '.legend' } }] });
  const rule1 = R('stages/rules.json').rules[0];
  ok(rule1.id === 'rule-1' && rule1.on && rule1.said === 'stop putting legends everywhere' && rule1.from.entry === 'e6' && entry('e6').rule === 'rule-1' && entry('e6').status === 'queued', 'a rule from the first mention, and an entry to apply it');
  does('open', G); build('No legends', { entries: [{ id: 'e6', done: true, changed: ['No legends'], places: 7 }, { id: 'e7', done: false, why_not: 'The totals are not in the data' }] }); does('commit', G);
  ok(R('stages/rules.json').rules[0].applied[0].places === 7 && entry('e6').places === 7 && entry('e7').status === 'blocked' && /not in the data/.test(entry('e7').why_blocked), 'the rule knows where it was applied; what could not be done says why');
  note(G, 'n4', 'ugh. legends.');
  hear([E('n4', 'legends', { intent: 'rule', route: 'rule', reach: 'everywhere', repeat_of: 'rule-1' })]);
  does('open', G); const twice = R(`${LIVE}/briefs/r03.json`).entries[0];
  ok(R('stages/rules.json').rules[0].repeats === 1 && /say this twice/.test(twice.said_twice) && /every place/.test(twice.said_twice) && /why_missed/.test(twice.said_twice), 'a repeat counts against the rule, and the builder is told plainly');
  build('Legends gone from the export too', { entries: [{ id: twice.id, done: true, changed: ['Legends gone from the export too'] }] });
  const c2 = live('commit', G);
  ok(c2.status === 1 && /why_missed/.test(c2.stderr), 'commit refuses a repeat without why it was missed');
  await sleep(5); build('Legends gone from the export too'); does('commit', G);
  ok(entry(twice.id).status === 'done' && /only covered/.test(entry(twice.id).why_missed), 'and takes it with one');

  // ---------------------------------------------------------------- 4
  section('4. Undo, restore, and going back and forth');
  ok(live('undo', G, 'r09').status === 1 && live('undo', G, 'r00').status === 1, "what isn't there can't be undone");
  does('undo', G, 'r03');
  ok(!says('Legends gone from the export too') && says('No legends') && lastRound().kind === 'undo' && state().rounds[3].undone && entry(twice.id).status === 'undone', 'undo is a new round with the version before');
  ok(core.turnedDown(state()).includes('Legends gone from the export too') && !state().dont_undo.some((d) => d.entry === twice.id), 'what was undone is turned down, and off the do-not-undo list');
  does('undo', G, 'r02');
  ok(!says('No legends') && says('Approve is big') && state().rounds.length === 6, 'undoing the one before that is instant too');
  does('restore', G, 'r03');
  ok(says('Legends gone from the export too') && says('No legends') && entry(twice.id).status === 'done' && !state().rounds[3].undone && !core.turnedDown(state()).length, 'restore brings a taken-out version back, and everything it held is done again');
  does('restore', G, 'r00');
  ok(!says('Approve is big') && entry('e3').status === 'undone' && lastRound().title === 'Back to the start', 'back to the start');
  does('undo', G, lastRound().id);
  ok(says('Legends gone from the export too') && entry('e3').status === 'done' && state().dont_undo.some((d) => d.entry === 'e3'), 'a restore can be undone');
  does('undo', G, 'r01');
  ok(lastEntry().undoes === 'r01' && lastEntry().status === 'queued' && /rounds\/r00/.test(lastEntry().task) && says('Approve is big'), 'undoing something others were built on goes to the builder, with how it was before');
  ok(live('undo', G, 'r01').status === 1, 'pressing it twice does not queue it twice');
  does('open', G); build('Approve is small again'); does('commit', G);
  ok(state().rounds.find((r) => r.id === 'r01').undone && !state().rounds.find((r) => r.id === 'r02').undone && entry('e3').status === 'undone' && entry('e6').status === 'done' && lastRound().kind === 'undo', 'and when it has built that, only that round counts as undone');
  ok(state().rounds.every((r) => r.targets.every((t) => has(page(`${LIVE}/rounds/${r.id}/${t}`)))) && !readdirSync(p(LIVE)).some((f) => /^\.(swap|journal|lock)/.test(f)), 'every version is still there in full, and nothing is left lying about');

  section('5. While the builder is working');
  note(G, 'n5', 'show the amount first'); hear([E('n5', 'show the amount first')]); does('open', G);
  const openId = state().open_round.id;
  does('undo', G, 'r02'); does('restore', G, 'r00');
  ok(state().open_round.id === openId && !state().open_round.stale && state().entries.slice(-2).every((e) => e.status === 'queued') && !kinds().includes('build'), 'undo and restore wait for an open round');
  build('Amount first');
  const after = does('commit', G);
  ok(/Back to the start/.test(after) && !says('Amount first') && !says('No legends') && state().entries.slice(-2).every((e) => e.status !== 'queued' || e.undoes), 'the exact old version goes back when the round has ended, without a builder', after);
  does('restore', G, openId);
  core.update(LAB, G, (d) => { for (const e of d.entries) if (e.status === 'queued') { e.status = 'undone'; e.dropped = true; } });
  ok(says('Amount first'), 'and the round that was built meanwhile can be restored');

  // ---------------------------------------------------------------- 6
  section('6. Versions to compare');
  note(G, 'n8', 'approving feels clunky, dunno');
  hear([E('n8', 'approving feels clunky', { intent: 'doubt', sure: false, route: 'options', question: 'How should approving feel?', screens: ['s01-start'] })]);
  const os = steps().find((s) => s.do === 'options'), doubt = lastEntry().id;
  ok(/options gate-live e\d+$/.test(os.run[0]) && os.run[1] === 'node tools/jobs.mjs riffs gate-live o1', 'a doubt becomes versions to compare');
  does('options', G, doubt);
  const ob = R(`${LIVE}/briefs/o1.json`);
  ok(ob.options.length === 2 && ob.question === 'How should approving feel?' && ob.state === 's01-start' && has(page(`${LIVE}/options/o1/b`)) && entry(doubt).status === 'building' && state().status.doing === 'options' && kinds().join() === 'wait', 'each riffer gets a full copy');
  const jr = run(['tools/jobs.mjs', 'riffs', G, 'o1']);
  ok(jr.status === 0, 'jobs.mjs riffs takes the brief', jr.stderr);
  riff('o1', 'a', 'Swipe the row');
  ok(live('options-ready', G, 'o1').status === 1 && kinds().join() === 'wait', 'not before all of them are there');
  riff('o1', 'b', 'Hold to approve');
  ok(kinds()[0] === 'options-ready', 'the last one wakes the loop'); does('options-ready', G, 'o1');
  ok(state().options[0].status === 'ready' && state().options[0].options[1].name === 'Hold to approve' && entry(doubt).status === 'choose' && core.publicLive(LAB, G).options[0].options[0].prototype === page(`${LIVE}/options/o1/a`), "they're published, and it is the owner's turn");
  ok(live('choose', G, 'o1', 'z').status === 1, 'only what is there can be chosen');
  does('choose', G, 'o1', 'a');
  ok(says('Swipe the row') && lastRound().kind === 'options' && lastRound().turned_down[0] === 'Hold to approve' && entry(doubt).status === 'done' && state().options[0].status === 'chosen' && entry(doubt).round === lastRound().id, 'choosing is instant when nothing has changed since');
  ok(live('choose', G, 'o1', 'b').status === 1, 'and only once');
  const doubtful = (id, words) => { note(G, id, words); hear([E(id, words, { intent: 'doubt', sure: false, route: 'options', question: 'Which one?' })]); does('options', G, lastEntry().id, '--count', '1'); const s = state().options.at(-1); riff(s.id, 'a', words); does('options-ready', G, s.id); return s.id; };
  const o2 = doubtful('n9', 'maybe a list');
  does('choose', G, o2, 'now');
  ok(state().options.at(-1).choice === 'now' && !says('maybe a list') && core.turnedDown(state()).includes('maybe a list'), 'keeping it as it is turns the others down');
  const o3 = doubtful('n10', 'maybe cards'); does('choose', G, o3, 'a', '--words', 'but with the counter');
  ok(state().options.at(-1).status === 'merging' && kinds()[0] === 'build', 'chosen with a "but": the builder brings it in');
  does('open', G); const mb = R(`${LIVE}/briefs/${state().open_round.id}.json`);
  ok(mb.option.name === 'maybe cards' && mb.option.words === 'but with the counter' && mb.option.dir === p(`${LIVE}/options/${o3}/a`) && text(page(`${LIVE}/work/${T}`)).includes('maybe cards'), "the brief has the option's folder and the words, and the work starts from the option");
  build('Cards with the counter'); does('commit', G);
  ok(state().options.at(-1).status === 'chosen' && says('Cards with the counter') && lastRound().kind === 'options', 'and it is chosen once it is built');

  section('7. The version changes under an open round');
  const o4 = doubtful('n11', 'maybe tabs');
  note(G, 'n12', 'dates are wrong'); hear([E('n12', 'dates are wrong')]); does('open', G);
  const was = state().open_round.id; build('Dates fixed');
  does('choose', G, o4, 'a');
  const st = state().open_round;
  ok(says('maybe tabs') && lastRound().id === was && st.id !== was && st.stale && entry(lastRound().entries[0]).round === was, 'choosing is still instant; the open round moves up one and is stale');
  ok(steps()[0].do === 'commit' && /exits 3/.test(steps()[0].why), 'next says so');
  const stale = live('commit', G), rb = R(`${LIVE}/briefs/${st.id}.json`);
  ok(stale.status === 3 && stale.stderr.includes(`BRIEF=${p(`${LIVE}/briefs/${st.id}.json`)}`) && /scratch\/before/.test(stale.stderr) && says('maybe tabs') && !says('Dates fixed'), 'commit exits 3, shows nothing, and has the message for the builder', stale.stderr);
  ok(rb.base === was && text(page(rb.rebased.your_copy[T].slice(LAB.length + 1))).includes('Dates fixed') && text(page(`${LIVE}/work/${T}`)).includes('maybe tabs') && !has(`${LIVE}/work/${T}/round.json`) && kinds().join() === 'wait', "the work folder is the new version, with the builder's own copy beside it");
  build('Dates fixed'); does('commit', G);
  ok(says('maybe tabs') && says('Dates fixed') && lastRound().id === st.id && lastRound().before === was && state().rounds.every((r, i) => r.n === i), 'built again on the new version, both are there, and the numbers have no gaps');

  // ---------------------------------------------------------------- 8
  section("8. Rules off, and that's not what I meant");
  does('rule-off', G, 'rule-1');
  ok(!R('stages/rules.json').rules[0].on && R('stages/rules.json').rules[0].off_at && /Put back/.test(lastEntry().heard) && lastEntry().status === 'queued' && live('rule-off', G, 'rule-1').status === 1, 'a rule turned off: what it changed goes to the builder');
  does('open', G); build('Legends are back'); does('commit', G);
  const wrong = makeRound('n13', 'the list is too long', 'A shorter list'), w = wrong.entries[0];
  does('not-that', G, w, '--words', 'no, the dates are too far right');
  ok(!says('A shorter list') && entry(w).status === 'undone' && kinds()[0] === 'listen', 'its round is taken out, and the note goes back to the listener');
  const again = listen();
  ok(again.notes[0].was_heard.heard === 'They mean: the list is too long' && again.notes[0].was_heard.words.startsWith('no, the dates') && !again.record.some((x) => x.id === w), 'with what was heard wrongly');
  answer(G, again.batch, [E('n13', 'the dates are too far right')]);
  ok(lastEntry().status === 'queued' && !kinds().includes('listen'), 'and is heard anew');
  note(G, 'n14', 'and bigger names'); hear([E('n14', 'bigger names')]); does('open', G);
  const two = state().open_round.entries; build('Dates and names'); does('commit', G);
  does('not-that', G, two[1]);
  ok(entry(two[0]).status === 'done' && lastEntry().source === 'undo' && lastEntry().status === 'queued' && says('Dates and names'), 'one of several in a round: only that part is taken out');
  hear([RECORD('n14', 'bigger names', { intent: 'other' })]); does('open', G); does('not-that', G, two[0]); hear([E('n13', 'the list is too long')]);
  build('Names as before'); does('commit', G);
  does('open', G); const called = state().open_round.entries; for (const id of called) if (entry(id).notes.length) does('not-that', G, id);
  ok(state().entries.filter((e) => called.includes(e.id) && e.dropped).length > 0, 'while it is being built: called off');
  does('abandon', G); hear([RECORD('n13', 'too long', { intent: 'other' })]);
  core.update(LAB, G, (d) => { for (const e of d.entries) if (e.status === 'queued') { e.status = 'undone'; e.dropped = true; } });

  // ---------------------------------------------------------------- 9
  section('9. What a listener can press, keeps, questions, dropped rounds');
  const o5 = doubtful('n15', 'maybe a map');
  note(G, 'n16', 'why are you asking me this, just pick. and I like the undo');
  hear([RECORD('n16', 'why are you asking me this', { intent: 'stop_asking' }), RECORD('n16', 'I like the undo', { intent: 'keep' })], { stop_asking: [{ entry: 0, kind: 'layout detail' }], keep: [{ entry: 1, text: 'Undo stays next to the amount' }], choose: [{ option: o5, choice: 'a', words: null }] });
  ok(says('maybe a map') && state().stop_asking[0].kind === 'layout detail' && state().dont_undo.some((d) => d.text === 'Undo stays next to the amount'), 'chosen, kept, and not asked about again');
  note(G, 'n17', 'put that back'); hear([RECORD('n17', 'put that back', { intent: 'undo' })], { undo: [{ round: lastRound().id }] });
  ok(!says('maybe a map') && lastRound().kind === 'undo', 'an undo said in words is the same undo');
  note(G, 'n18', 'try harder'); hear([E('n18', 'try harder')]); const hard = lastEntry().id;
  does('open', G); build('Half done'); does('abandon', G, '--why', 'broke');
  ok(entry(hard).status === 'queued' && !text(page(`${LIVE}/work/${T}`)).includes('Half done') && !says('Half done'), 'abandon puts the work back and the entry in line');
  does('open', G); does('abandon', G, '--why', 'broke again');
  ok(entry(hard).status === 'blocked' && entry(hard).why_blocked && all().join() === 'fresh-eyes,wait', 'after two tries it is blocked, and says so to the owner', kinds().join());

  section('10. Fresh eyes');
  const fs = steps()[0];
  ok(fs.agent === 'design-lab:walker' && does('fresh', G).includes(fs.message) && !JSON.stringify(R(fs.brief)).includes('try harder') && all().join() === 'wait', 'after some rounds: a new agent, without the record');
  W(`${LIVE}/fresh/f1.json`, { verdict: 'fine' });
  ok(all()[0] === 'fresh-eyes' && live('fresh', G, `${LIVE}/fresh/f1.json`).status === 1 && all().join() === 'wait', 'an answer that does not fit is sent back');
  await sleep(5); W(`${LIVE}/fresh/f1.json`, { verdict: 'drifted', text: 'Approving is hard to find now on s01-start', evidence: [{ screen: 's01-start', what: 'three steps' }], question: 'How quick is approving?', task: 'Approving takes one step again' });
  does('fresh', G, `${LIVE}/fresh/f1.json`);
  ok(lastEntry().source === 'fresh_eyes' && lastEntry().route === 'options' && lastEntry().heard.includes('“The list, nothing open”') && state().fresh.last_round > 0 && kinds()[0] === 'options', 'drifted: the owner gets to compare');
  does('options', G, lastEntry().id);
  ok(R(`${LIVE}/briefs/${state().options.at(-1).id}.json`).options.length === 1, 'now, against one that is closer');
  does('not-that', G, lastEntry().id);

  // ---------------------------------------------------------------- 10b
  section('10b. The newest word wins');
  const same = (words) => state().dont_undo.some((d) => d.text === words), offs = () => core.turnedDown(state());
  makeRound('m1', 'group them by day', 'Grouped by day'); const dayLine = state().dont_undo.find((d) => d.text === 'Grouped by day');
  note(G, 'm2', 'no groups after all');
  const mb2 = listen(), wrongId = answer(G, mb2.batch, [E('m2', 'no groups after all', { replaces: 'd999' })]);
  ok(wrongId.status === 1 && /replaces: there is no .*d999/.test(wrongId.stderr), 'replacing what is not there is refused');
  answer(G, mb2.batch, [E('m2', 'no groups after all', { replaces: dayLine.id })]);
  ok(!same('Grouped by day') && offs().includes('Grouped by day'), 'a do-not-undo line that no longer holds is off the list, and turned down');
  does('open', G); const gb = R(`${LIVE}/briefs/${state().open_round.id}.json`);
  ok(!gb.dont_undo.some((d) => d.text === 'Grouped by day') && gb.turned_down.includes('Grouped by day'), 'in the builder brief too');
  build('No groups'); does('commit', G);
  ok(!same('Grouped by day') && same('No groups'), 'and it stays off once the new one is built');
  does('undo', G, lastRound().id);
  ok(same('Grouped by day') && !offs().includes('Grouped by day'), 'undoing the new one makes the old line count again');
  const keepLine = state().dont_undo.find((d) => d.text === 'Undo stays next to the amount').id;
  note(G, 'm3', 'move undo to the top'); hear([E('m3', 'move undo to the top', { replaces: keepLine })]); const m3 = lastEntry().id;
  ok(!same('Undo stays next to the amount') && offs().includes('Undo stays next to the amount'), 'a line in their own words goes the same way');
  does('not-that', G, m3);
  ok(same('Undo stays next to the amount') && !offs().includes('Undo stays next to the amount'), 'and is back when that was heard wrongly');
  hear([E('m3', 'move undo to the top')]); const m4 = lastEntry().id;
  note(G, 'm4', 'no, undo at the bottom'); hear([E('m4', 'undo at the bottom', { replaces: m4 })]); const m5 = lastEntry().id;
  ok(entry(m4).status === 'undone' && /changed your mind/.test(entry(m4).why_blocked) && steps().find((s) => s.do === 'build').entries.join() === m5, 'an entry still waiting is not built as well', JSON.stringify(steps()));
  note(G, 'm5', 'or in a menu'); hear([E('m5', 'or in a menu', { replaces: m5 })]); const m6 = lastEntry().id;
  ok(entry(m4).status === 'undone' && entry(m5).status === 'undone' && entry(m6).status === 'queued', 'three in a row: only the last');
  does('not-that', G, m6); hear([RECORD('m5', 'or in a menu', { intent: 'other' })]);
  ok(entry(m5).status === 'queued' && !entry(m5).why_blocked && entry(m4).status === 'undone', 'the one before is waiting again when the last was heard wrongly');
  does('open', G); note(G, 'm6', 'leave undo alone'); hear([E('m6', 'leave undo alone', { replaces: m5 })]); const m7 = lastEntry().id;
  ok(entry(m5).status === 'building' && entry(m7).status === 'queued', 'one that is being built is finished first');
  build('Undo at the bottom'); does('commit', G);
  ok(entry(m5).status === 'done' && !same('Undo at the bottom') && steps().find((s) => s.do === 'build').entries.join() === m7, 'the new one follows, and what it replaces is not protected');
  does('open', G); build('Undo as before'); does('commit', G);
  for (const ready of [false, true]) {
    note(G, `m7${ready}`, 'the give buttons feel odd'); hear([E(`m7${ready}`, 'the give buttons feel odd', { intent: 'doubt', sure: false, route: 'options', question: 'Which buttons?' })]); const q = lastEntry().id;
    does('options', G, q); const s = state().options.at(-1).id;
    if (ready) { riff(s, 'a', 'Round'); riff(s, 'b', 'Square'); does('options-ready', G, s); }
    note(G, `m8${ready}`, 'one where I hold it down'); hear([E(`m8${ready}`, 'one where I hold it down', { replaces: q })]); const h = lastEntry().id;
    ok(entry(q).status === 'undone' && core.setOf(state(), s).status === 'dropped' && live('choose', G, s, 'a').status === 1 && kinds().join() === 'build,wait', `versions ${ready ? 'nobody has chosen from' : 'still being made'} are dropped`, kinds().join());
    if (ready) { does('not-that', G, h); ok(entry(q).status === 'choose' && core.setOf(state(), s).status === 'ready', 'and can be chosen from again when that was heard wrongly'); hear([RECORD(`m8${ready}`, 'one where I hold it down')]); does('choose', G, s, 'now'); }
    else { does('open', G); build('Hold to give'); does('commit', G); }
  }
  note(G, 'm9', 'no tables ever'); hear([E('m9', 'no tables ever', { intent: 'rule', route: 'rule', reach: 'everywhere' })], { rules: [{ entry: 0, text: 'No tables' }] }); const noTables = lastEntry();
  note(G, 'm10', 'tables are fine'); hear([RECORD('m10', 'tables are fine', { replaces: noTables.rule })]);
  const ruleNow = (id) => R('stages/rules.json').rules.find((r) => r.id === id);
  ok(!ruleNow(noTables.rule).on && entry(noTables.id).status === 'undone' && kinds().join() === 'wait', 'a rule is off, nothing is put back, and what it still asked for is not built', kinds().join());
  does('not-that', G, lastEntry().id); hear([RECORD('m10', 'tables are fine', { intent: 'other' })]);
  ok(ruleNow(noTables.rule).on && entry(noTables.id).status === 'queued', 'back on when that was heard wrongly');
  does('open', G); build('Tables gone'); does('commit', G);
  note(G, 'm11', 'tables only to compare'); hear([E('m11', 'tables only to compare', { intent: 'rule', route: 'rule', reach: 'everywhere' })], { rules: [{ entry: 0, text: 'No tables, except to compare', replaces: noTables.rule }] });
  ok(!ruleNow(noTables.rule).on && ruleNow(noTables.rule).replaced_by === lastEntry().rule && ruleNow(lastEntry().rule).on && !same('Tables gone') && state().entries.at(-1).source === 'owner', 'a rule rewritten: the new one instead of the old, no put-back');
  does('open', G); build('Tables to compare'); does('commit', G);

  // ---------------------------------------------------------------- 11
  section('11. Two processes at once');
  const many = `import { update, updateRules, addRule, addEntry } from ${JSON.stringify(pathToFileURL(p('tools/live-core.mjs')).href)};
    for (let i = 0; i < 60; i++) { update(${JSON.stringify(LAB)}, ${JSON.stringify(G)}, (d) => { d.race = (d.race ?? 0) + 1; }); if (i % 6 === 0) updateRules(${JSON.stringify(LAB)}, (d) => { d.race = (d.race ?? 0) + 1; }); }`;
  W('race.mjs', many);
  const rev = state().revision, t0 = Date.now();
  const raced = await Promise.all([1, 2, 3].map(() => spawned(['race.mjs']).done));
  ok(raced.every((r) => r.status === 0) && state().race === 180 && state().revision === rev + 180 && R('stages/rules.json').race === 30, `180 writes from three processes, none lost (${Date.now() - t0} ms)`, raced.map((r) => r.err).join());
  W(`${LIVE}/.lock`, { pid: 999999, token: 'x' });
  const t1 = Date.now(); core.update(LAB, G, (d) => { d.race++; });
  ok(state().race === 181 && Date.now() - t1 < 1000 && !has(`${LIVE}/.lock`), 'a lock whose owner is gone is cleared');
  W(`${LIVE}/.lock`, { pid: process.pid, token: 'x' }); const old = new Date(Date.now() - 90e3); utimesSync(p(`${LIVE}/.lock`), old, old);
  core.update(LAB, G, (d) => { d.race++; }); ok(state().race === 182, 'and one that is far too old');
  const beforeThrow = text(`${LIVE}/live.json`);
  let threw = false; try { core.update(LAB, G, (d) => { d.race = 0; throw new Error('no'); }); } catch { threw = true; }
  ok(threw && text(`${LIVE}/live.json`) === beforeThrow && !has(`${LIVE}/.lock`), 'a change that fails half-way changes nothing');
  const cut = structuredClone(state()); cut.revision++; cut.cut = true;
  W(`${LIVE}/.journal.json`, { live: cut, puts: [{ from: `${LIVE}/rounds/r01/${T}`, to: `stages/sculpt/${T}` }] }); rmSync(p(`stages/sculpt/${T}/app`), { recursive: true });
  core.update(LAB, G, (d) => { d.race++; });
  ok(state().cut && says('Approve is big') && !has(`${LIVE}/.journal.json`), 'a crash in the middle of changing the design is finished by the next write');
  let whole = true;
  for (let i = 0; i < 5; i++) { // the owner presses a button at the very moment a round is shown
    note(G, `n3${i}`, `race ${i}`); hear([E(`n3${i}`, `race ${i}`)]); does('open', G); build(`Race ${i}`);
    const [c] = await Promise.all([spawned(['tools/live.mjs', 'commit', G]).done, spawned(['tools/live.mjs', 'restore', G, i % 2 ? 'r01' : 'r02']).done, spawned(['tools/live.mjs', 'choose', G, 'o9', 'a']).done]);
    if (c.status === 3) { build(`Race ${i}`); does('commit', G); }
    const v = core.versionRound(state(), T); whole &&= now() === text(page(`${LIVE}/rounds/${v.id}/${T}`)) && !state().open_round;
    core.update(LAB, G, (d) => { for (const e of d.entries) if (e.status === 'queued') { e.status = 'undone'; e.dropped = true; } });
  }
  ok(whole, 'a button pressed while a round is being shown: the design is always exactly one of its versions');
  note(G, 'n70', 'calmer, please'); hear([E('n70', 'calmer, please')]);
  const calm = spawned(['tools/live.mjs', 'wait', G, '--settle', '1', '--max', '20']);
  let up = null; calm.done.then((r) => { up = r; });
  await until(() => R(`${LIVE}/listening.json`).pid === calm.child.pid); await sleep(400);
  does('open', G); await sleep(2600);
  ok(up === null, "wait started beside the command for a step doesn't hand that step out again", up?.out);
  note(G, 'n71', 'and quieter'); await until(() => up, 4000);
  ok(up?.json().steps[0].do === 'listen', 'a new note still wakes it', up?.out);
  hear([RECORD('n71', 'and quieter', { intent: 'other' })]); build('Calmer'); does('commit', G);
  const wa = spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '3']);
  await until(() => R(`${LIVE}/listening.json`).pid === wa.child.pid);
  const second = spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '2']);
  const [ra, rb2] = await Promise.all([wa.done, second.done]);
  ok(ra.json().replaced === true && !ra.json().steps.length && rb2.json().steps.map((s) => s.do).join() === 'wait', 'a second wait takes over from the first; when nothing happens, the only step is wait', ra.out + rb2.out);

  // ---------------------------------------------------------------- 12
  section('12. The server');
  board = spawned(['tools/board.mjs', '--port', String(4600 + (process.pid % 900))]);
  let url = null; board.child.stdout.on('data', (d) => { url ??= /http:\/\/[\d.:]+\//.exec(String(d))?.[0]; });
  await until(() => url);
  const fetch = (u, o = {}) => globalThis.fetch(u, { ...o, headers: { ...o.headers, connection: 'close' } }); // this file blocks for seconds at a time, longer than a kept connection lives
  const api = `${url}api/gates/${G}`, post = (body, gate = G) => fetch(`${url}api/gates/${gate}/live/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const pub = await (await fetch(`${api}/live`)).json();
  ok(pub.gate === G && !('heard' in pub) && !('reading' in pub) && !('counters' in pub) && Array.isArray(pub.rules) && pub.rounds[1].snapshots[T].prototype === page(`${LIVE}/rounds/r01/${T}`) && pub.rounds[1].snapshots[T].images['s01-start'].endsWith('r01/f0-02-inbox/captures/s01-start.png'), 'GET live');
  W('board/gates/gate-old/gate.json', { gate_id: 'gate-old', status: 'closed', items: [] });
  ok((await fetch(`${url}api/gates/gate-old/live`)).status === 404 && (await post({ type: 'finish' }, 'gate-old')).status === 409 && (await post({ type: 'dance' })).status === 400 && (await post({ type: 'undo', round: 'r77' })).status === 400, '404 without live rounds, 409 when it is not the live gate, 400 with a reason');
  ok((await fetch(`${url}${page(`${LIVE}/rounds/r01/${T}`)}`)).status === 200 && (await Promise.all([page(`${LIVE}/work/${T}`), `${LIVE}/briefs/r01.json`, `files/${LIVE}/heard/1.json`].map(async (f) => (await fetch(`${url}${f}`)).status))).every((s) => s === 404), 'versions are served; work, briefs and heard are not');
  const events = [], stop = new AbortController();
  const stream = await fetch(`${api}/feedback/events`, { signal: stop.signal });
  (async () => { let buf = ''; const dec = new TextDecoder(); try { for await (const c of stream.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const b = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /event: (\w+)/.exec(b)?.[1]; if (ev) events.push({ ev, at: Date.now(), data: JSON.parse(/data: (.*)/s.exec(b)[1]) }); } } } catch { /* stopped */ } })();
  const next = async (fn, what) => { const n = events.length, at = Date.now(); await fn(); const e = await until(() => events.slice(n).find((x) => x.ev === 'live')); ok(e && e.at - at < 300, `event: ${what} (${e ? e.at - at : '?'} ms)`); return e?.data; };
  await sleep(150);
  await next(() => core.update(LAB, G, (d) => { d.race++; }), 'live.json changed by another process');
  await next(() => core.updateRules(LAB, (d) => { d.race++; }), 'rules.json changed');
  rmSync(p(`${LIVE}/listening.json`), { force: true }); await sleep(250);
  const heardNow = await next(() => W(`${LIVE}/listening.json`, { pid: 1, at: new Date(Date.now() - 59.7e3).toISOString() }), 'someone is listening');
  const goneQuiet = await until(() => events.findLast((x) => x.ev === 'live' && x.data.listening === false && x.at > events.at(-2)?.at), 2000);
  ok(heardNow?.listening === true && goneQuiet, 'and stops listening without any file changing');
  const n19 = makeRound('n19', 'round corners', 'Round corners');
  await until(() => events.findLast((x) => x.ev === 'live')?.data.rounds.at(-1).id === n19.id); await sleep(250); // its own events first
  const undone = await next(async () => { const r = await post({ type: 'undo', round: n19.id }); const a = await r.json(); ok(r.status === 200 && a.type === 'undo' && a.status === 'done' && a.by_server && !says('Round corners'), 'the undo button', JSON.stringify(a)); }, 'the undo is on the board');
  ok(undone.rounds.at(-1).kind === 'undo', 'with the round');
  const gateEvent = await until(() => events.findLast((x) => x.ev === 'gate'), 4000);
  ok(gateEvent, 'and the gate is refreshed');
  const waiting = spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '20']);
  await until(() => core.isListening(LAB, G));
  const [ap] = await Promise.all([post({ type: 'approve_flow' }).then((r) => r.json())]);
  const woke = (await waiting.done).json();
  ok(ap.status === 'pending' && !ap.by_server && state().flow_approved_at && woke.steps[0].do === 'design-system', "approving the flow is the lab's to do, and wakes it", JSON.stringify(woke.steps[0]));
  const both = await Promise.all([...Array(8)].map((_, i) => (i % 2 ? post({ type: 'restore', round: i % 4 === 1 ? 'r01' : 'r00' }).then((r) => r.status) : spawned(['tools/live.mjs', 'say', G, `chat ${i}`]).done.then((r) => r.status))));
  ok(both.filter((s) => s === 200).length >= 1 && both.every((s) => [0, 200, 400].includes(s)) && Object.keys(state().chat).length === 4, 'buttons and commands at the same moment', both.join());
  stop.abort();

  // ---------------------------------------------------------------- 13
  section('13. Said in the chat, and rules without a gate');
  const said = feedback(G).notes.filter((n) => n.from === 'chat');
  ok(new Set(Object.keys(state().chat)).size === 4 && said.every((n) => /^chat-\d+$/.test(n.id) && Object.keys(n.about).length === 0), 'say adds a note');
  const lost = feedback(G); lost.notes = lost.notes.filter((n) => n.from !== 'chat'); W(FB(G), lost);
  const cb = listen(); ok(cb.notes.length === 4, 'which is read even if an open board saved over it');
  answer(G, cb.batch, [RECORD(cb.notes.map((n) => n.id), 'chat 0', { intent: 'other' })]);
  ok(!kinds().includes('listen') && !Object.keys(state().chat).length, 'once');
  does('rule', 'Say students, never clients', '--said', 'they are students', '--check', '{"never_text":"\\\\bclients?\\\\b"}');
  const ru = R('stages/rules.json').rules.at(-1);
  ok(ru.said === 'they are students' && ru.check.never_text === '\\bclients?\\b' && live('rule', 'x', '--check', '{"never":1}').status === 1, 'rule adds one, and checks its check');

  // ---------------------------------------------------------------- 14
  section('14. The design system, and finishing');
  const lookStep = steps()[0];
  ok(lookStep.do === 'design-system' && /options gate-live look --count 3/.test(lookStep.run[0]), 'no design system: three looks');
  does('options', G, 'look'); const looks = state().options.at(-1).id;
  ok(state().options.at(-1).question === 'Which look fits?' && lastEntry().source === 'lab' && R(`${LIVE}/briefs/${looks}.json`).options.every((o) => o.angle) && live('options', G, 'look').status === 1, 'on the question which look fits');
  for (const k of ['a', 'b', 'c']) riff(looks, k, `Look ${k}`);
  does('options-ready', G, looks); ok(kinds().every((k) => k !== 'design-system'), "it waits for the owner's choice");
  does('choose', G, looks, 'b');
  ok(state().phase === 'look' && lastRound().kind === 'look' && state().actions.find((a) => a.type === 'approve_flow').status === 'done', 'choosing one puts it on');
  does('undo', G, lastRound().id);
  ok(state().phase === 'flow' && !state().flow_approved_at && !kinds().includes('design-system'), 'undoing the look opens the flow again, and nobody puts another one on by itself');
  note(G, 'n20', 'that green is horrible. otherwise good to go');
  hear([RECORD('n20', 'that green is horrible', { intent: 'change' }), RECORD('n20', 'good to go', { intent: 'approve' })]);
  const green = state().entries.at(-2).id;
  W('stages/F3/ds/README.md', '# Tokens'); W('stages/F3/ds/tokens.css', ':root{}');
  const ds = steps().find((s) => s.do === 'design-system');
  ok(ds && ds.run.at(-1) === 'node tools/live.mjs open gate-live --kind look', 'approving in words counts; with a design system it is a round');
  does('doing', G, 'design-system'); ok(steps().find((s) => s.do === 'design-system').in_progress, 'a step that was started is marked, so it does not wake anyone');
  does('open', G, '--kind', 'look'); const lb = R(`${LIVE}/briefs/${state().open_round.id}.json`);
  ok(lb.kind === 'look' && lb.ds_dir === p('stages/F3/ds') && lb.entries.some((e) => e.id === green), 'with the design system, and what they said about colour before');
  build('The design system is on'); does('commit', G);
  ok(state().phase === 'look' && lastRound().kind === 'look' && entry(green).status === 'done', 'and then the phase is look');
  const fin = await (await post({ type: 'finish' })).json();
  ok(fin.type === 'finish' && steps()[0].do === 'one-check' && steps()[0].read === 'runbook/4-check.md' && (await post({ type: 'finish' })).status === 400, 'finish: the one check');
  does('doing', G, 'one-check'); note(G, 'n21', 'one more thing');
  ok(kinds()[0] === 'listen' && steps().find((s) => s.do === 'one-check').in_progress, 'notes are still heard while it runs');

  // ---------------------------------------------------------------- 15
  section('15. Working with another tool');
  const out = join(ROOT, 'baton'); does('baton', G, '--out', out);
  const rec = JSON.parse(readFileSync(join(out, 'record.json'), 'utf8'));
  ok(['app/index.html', 'states.json', 'screens/s01-start.png', 'RECORD.md', 'RULES.md', 'HOW.md'].every((f) => existsSync(join(out, f))) && rec.gate === G && rec.base === core.versionRound(state(), T).id && rec.by === null, 'baton writes the folder');
  const change = (line) => writeFileSync(join(out, 'app/index.html'), readFileSync(join(out, 'app/index.html'), 'utf8').replace('</main>', `<p>${line}</p></main>`));
  change('Theirs'); writeFileSync(join(out, 'record.json'), JSON.stringify({ ...rec, by: 'antigravity', title: 'A calmer inbox', changed: ['Less on screen'], said: ['No sidebar, ever'], turned_down: ['A sidebar'], dont_undo: ['The big total'] }));
  does('submit', G, '--from', out, '--by', 'antigravity');
  const os2 = state().options.at(-1);
  ok(os2.status === 'ready' && os2.options[0].by === 'antigravity' && os2.options[0].name === 'A calmer inbox' && state().entries.some((e) => e.source === 'tool:antigravity' && e.said === 'No sidebar, ever' && e.status === 'answered') && state().dont_undo.some((d) => d.text === 'The big total'), 'submit: theirs against now, and what was decided there is known here');
  does('choose', G, os2.id, 'a');
  ok(says('Theirs') && lastRound().kind === 'outside' && lastRound().by === 'antigravity' && lastRound().changed[0] === 'Less on screen' && lastRound().turned_down.includes('A sidebar'), 'choosing it is a round by that tool');
  does('baton', G, '--out', out); change('Again'); does('submit', G, '--from', out, '--by', 'antigravity', '--as', 'round');
  ok(says('Again') && lastRound().by === 'antigravity', 'or straight as a round');
  does('submit', G, '--from', out, '--by', 'antigravity', '--as', 'round');
  ok(state().options.at(-1).status === 'ready', 'unless the version here has moved on: then beside it');
  does('choose', G, state().options.at(-1).id, 'now');
  ok(does('status', G).includes('rounds, look') && does('record', G).includes('record.md'), 'status and record');

  // ---------------------------------------------------------------- 16
  section('16. The last gate, and Submit');
  hear([E('n21', 'one more thing')]); note(G, 'n22', 'never read there');
  prototype(`stages/harden/${T}`, T, 'Inbox first');
  does('start', 'gate-final', '--mode', 'final', '--dir', 'stages/harden');
  const gf = state('gate-final');
  ok(gf.mode === 'final' && gf.phase === 'look' && gf.stop_asking.length === 1 && gf.dont_undo.some((d) => d.text === 'The big total') && gf.entries[0].said === 'one more thing' && gf.earlier.entries.some((e) => e.id === 'gate-live:e1' || e.id.startsWith('gate-live:')), 'what the owner said before still counts, and what was left comes first');
  ok(feedback('gate-final').notes[0]?.text === 'never read there' && kinds('gate-final')[0] === 'listen', 'a note nobody had read comes along');
  hear([RECORD('chat-1', 'never read there', { intent: 'other' })], {}, 'gate-final');
  ok(JSON.parse(does('next', G)).closed && state().actions.every((a) => a.status !== 'pending'), 'the gate before it is over');
  const from = state('gate-final').dont_undo.find((d) => d.entry?.startsWith('gate-live:')), nf = state('gate-final').entries[0];
  note('gate-final', 'x1', 'not like that any more'); hear([RECORD('x1', 'not like that any more', { replaces: [from.entry, nf.from] })], {}, 'gate-final');
  ok(!state('gate-final').dont_undo.some((d) => d.entry === from.entry) && entry(nf.id, 'gate-final').status === 'undone', 'something from the gate before can be replaced too');
  does('not-that', 'gate-final', lastEntry('gate-final').id); hear([RECORD('x1', 'not like that any more', { intent: 'other' })], {}, 'gate-final');
  ok(state('gate-final').dont_undo.some((d) => d.entry === from.entry) && entry(nf.id, 'gate-final').status === 'queued', 'and comes back the same way');
  const d1 = feedback('gate-final'); W(FB('gate-final'), { ...d1, submitted: true, submitted_at: new Date().toISOString() });
  ok(kinds('gate-final')[0] === 'build' && !kinds('gate-final').includes('record-gate'), 'signed off with something still to build: that first');
  does('open', 'gate-final'); build('One more thing', { gate: 'gate-final' }); does('commit', 'gate-final');
  ok(now(T, 'stages/harden').includes('One more thing') && steps('gate-final')[0].do === 'record-gate' && steps('gate-final')[0].run[0] === 'node tools/gate.mjs record gate-final', 'then the sign-off');
  W('stages/gates/gate-final.json', { submitted: true });
  ok(JSON.parse(does('next', 'gate-final')).closed === true, 'and then it is over');

  // ---------------------------------------------------------------- 17
  section('17. The ideas');
  rmSync(p('stages/live'), { recursive: true });
  for (const [id, name] of [['f0-01-list', 'List first'], ['f0-02-map', 'Map first'], ['f0-03-day', 'Day by day'], ['f0-04-chat', 'Ask for it']]) concept(id, name);
  W('board/gates/gate-1/gate.json', { gate_id: 'gate-1', status: 'live', stage: 'F0', published_at: new Date(Date.now() + 5000).toISOString(), live: { mode: 'ideas' }, items: ['f0-01-list', 'f0-02-map', 'f0-03-day', 'f0-04-chat'].map((id) => ({ kind: 'direction', id, images: [], frames: [] })) });
  does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0');
  note('gate-1', 'n1', 'never use tables', { about: { direction: 'f0-01-list' } }); note('gate-1', 'n2', 'bigger map', { about: { direction: 'f0-02-map' } });
  hear([E('n1', 'never use tables', { intent: 'rule', route: 'rule', reach: 'everywhere', target: null }), E('n2', 'bigger map', { target: null })], { rules: [{ entry: 0, text: 'No tables', why: null, check: null }] }, 'gate-1');
  ok(entry('e2', 'gate-1').target === 'f0-02-map', 'a note on one idea is about that idea');
  does('open', 'gate-1', '--entries', 'e2');
  ok(state('gate-1').open_round.targets.join() === 'f0-02-map', 'and changes only that one');
  build('Bigger map', { gate: 'gate-1', screens: ['f0-02-map-desktop'] }); does('commit', 'gate-1');
  does('open', 'gate-1');
  ok(state('gate-1').open_round.targets.length === 4, 'a rule goes to all of them');
  build('No tables', { gate: 'gate-1', screens: ['f0-01-list-desktop'], ids: ['f0-01-list', 'f0-03-day'] }); does('commit', 'gate-1');
  ok(lastRound('gate-1').targets.join() === 'f0-01-list,f0-03-day' && !has('stages/live/gate-1/rounds/r02/f0-02-map') && text('stages/F0/f0-02-map/frames/f0-02-map-desktop.html').includes('Bigger map') && has('stages/live/gate-1/rounds/r02/f0-01-list/styles.css'), 'only what changed is copied');
  does('undo', 'gate-1', 'r01');
  ok(!text('stages/F0/f0-02-map/frames/f0-02-map-desktop.html').includes('Bigger map') && text('stages/F0/f0-01-list/frames/f0-01-list-desktop.html').includes('No tables'), "undo on one idea is instant and leaves the others' later rounds alone");
  does('undo', 'gate-1', 'r02'); does('restore', 'gate-1', 'r02');
  const more = await (await post({ type: 'more_ideas' }, 'gate-1')).json();
  const ms1 = steps('gate-1').find((s) => s.do === 'more-ideas');
  ok(more.type === 'more_ideas' && ms1?.run.some((r) => r.includes('jobs.mjs next-four gate-1')) && ms1.run.at(-1) === 'node tools/live.mjs start gate-1 --mode ideas --dir stages/F0' && (await post({ type: 'approve_flow' }, 'gate-1')).status === 400, 'four more');
  does('doing', 'gate-1', 'more-ideas');
  does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0'); ok(!state('gate-1').more_ideas.done_at, 'starting again before they are drawn changes nothing');
  concept('f0-05-both', 'Both at once'); { const g = R('board/gates/gate-1/gate.json'); W('board/gates/gate-1/gate.json', { ...g, items: [...g.items, { kind: 'direction', id: 'f0-05-both', images: [], frames: [] }] }); } // as gate.mjs add does
  does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0');
  ok(state('gate-1').more_ideas.done_at && lastRound('gate-1').kind === 'ideas' && has('stages/live/gate-1/rounds/' + lastRound('gate-1').id + '/f0-05-both/thesis.md') && !kinds('gate-1').includes('more-ideas') && state('gate-1').actions.at(-1).status === 'done', 'the new ones join, and it is done');
  const d2 = feedback('gate-1'); W(FB('gate-1'), { ...d2, submitted: true, submitted_at: new Date().toISOString(), picks: [{ pair: 'direction', pick: 'f0-01-list' }] });
  ok(steps('gate-1')[0].do === 'record-gate', 'a pick: record the gate');

  // ---------------------------------------------------------------- 18
  section('18. Real pictures and checks');
  const pwWorks = spawnSync(process.execPath, ['-e', `require('module').createRequire(${JSON.stringify(env.PLAYWRIGHT_FROM)})('playwright').chromium.launch().then((b) => b.close())`], { encoding: 'utf8' }).status === 0;
  if (!pwWorks) console.log('  skip no browser for Playwright here (set PLAYWRIGHT_FROM)');
  else {
    W('stages/gates/gate-1.json', { submitted: true });
    for (const d of ['sculpt/f0-02-inbox', 'harden']) rmSync(p('stages', d), { recursive: true, force: true });
    W(FB(G), { format: 1, gate: G, submitted: false, notes: [], picks: [] });
    prototype(`stages/sculpt/${T}`, T, 'Inbox first'); W('board/gates/gate-1/gate.json', { gate_id: 'gate-1', status: 'closed', items: [] });
    does('start', G, '--mode', 'rounds', '--dir', 'stages/sculpt');
    core.updateRules(LAB, (d) => { d.rules = []; core.addRule(d, { text: 'Never say asap', check: { never_text: '\\basap\\b' }, said: 'not asap' }); });
    note(G, 'n1', 'say when it is needed'); hear([E('n1', 'say when it is needed')]); does('open', G);
    build('Needed asap', { screens: ['s01-start'] });
    const real = (...a) => run(['tools/live.mjs', ...a], { env }), f1 = real('check', G);
    ok(f1.status === 0 && /Send this to the builder/.test(f1.stdout) && /owner_rule/.test(f1.stdout) && kinds().join() === 'wait', "the owner's rule is checked on the changed screen, and sent back once", f1.stdout + f1.stderr);
    ok(statSync(p(`${LIVE}/work/${T}/captures/s01-start.png`)).size > 1000 && statSync(p(`${LIVE}/work/${T}/captures/s01-done.png`)).size < 100, 'only the changed screen was photographed');
    await sleep(5); build('Needed asap too'); const f2 = real('check', G);
    ok(/commit anyway/.test(f2.stdout) && kinds()[0] === 'commit', 'the second time it says to go on', f2.stdout);
    const cm = real('commit', G);
    ok(cm.status === 0 && says('Needed asap') && statSync(p(`stages/sculpt/${T}/captures/s01-start.png`)).size > 1000 && state().leftovers.some((f) => f.check === 'owner_rule'), 'and what is left waits for the next brief', cm.stdout + cm.stderr);
  }

  // ---------------------------------------------------------------- 19
  section('19. Found in review: heard once, nothing stuck, nothing lost on the way to the next gate');
  const clear = () => { for (const d of ['live', 'gates', 'rules.json', 'sculpt', 'F0', 'harden', 'F3']) rmSync(p('stages', d), { recursive: true, force: true }); rmSync(p('board/gates'), { recursive: true, force: true }); };
  const newRounds = ({ ds = false } = {}) => { clear(); prototype(`stages/sculpt/${T}`, T, 'Inbox first'); if (ds) W('stages/F3/ds/tokens.css', ':root{}'); W(`board/gates/${G}/gate.json`, { gate_id: G, status: 'live', stage: 'sculpt', revision: 1, live: { mode: 'rounds' }, scenarios: [], items: [{ kind: 'direction', id: T, name: 'Inbox first', dir: `stages/sculpt/${T}`, images: [], frames: [] }] }); does('start', G, '--mode', 'rounds', '--dir', 'stages/sculpt'); };
  const newIdeas = () => { clear(); concept('f0-01-list', 'List first'); concept(T, 'Inbox first'); does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0'); };
  const toRounds = () => { prototype(`stages/sculpt/${T}`, T, 'Inbox first'); does('start', G, '--mode', 'rounds', '--dir', 'stages/sculpt'); };
  const toFinal = () => { prototype(`stages/harden/${T}`, T, 'Inbox first'); does('start', 'gate-final', '--mode', 'final', '--dir', 'stages/harden'); return state('gate-final').entries; };
  const press = (type, more = {}, gate = G) => core.act(LAB, gate, { type, ...more }), rulesNow = () => R('stages/rules.json').rules, roundOut = (id) => state().rounds.find((r) => r.id === id).undone;
  const lookOn = (line = 'Look') => { press('approve_flow'); does('open', G, '--kind', 'look'); build(line); does('commit', G); };
  const RULE = (id, said, more = {}) => E(id, said, { intent: 'rule', route: 'rule', reach: 'everywhere', target: null, ...more }), DOUBT = (id, said) => E(id, said, { intent: 'doubt', sure: false, route: 'options', question: 'Which one?' });
  const ago = (hours) => new Date(Date.now() - hours * 36e5), step_ = (name, gate) => steps(gate).find((s) => s.do === name);

  newRounds(); note(G, 'n1', 'bigger names. dates right'); listen();
  W(`${LIVE}/heard/1.json`, { batch: 7, entries: [E('n1', 'bigger names'), E('n1', 'dates right')] }); does('heard', G, `${LIVE}/heard/1.json`);
  ok(state().entries.length === 2 && !kinds().includes('apply-heard'), 'a wrong number inside the listener file does not keep waking the loop', kinds().join());
  does('not-that', G, 'e1', '--words', 'larger names'); const nb = listen(); does('not-that', G, 'e2', '--words', 'dates to the right');
  answer(G, nb.batch, [E('n1', 'larger names')]); const nc = listen();
  ok(nc?.notes[0].was_heard.words === 'dates to the right', "a second \"that's not what I meant\", while the first is being read, is read afterwards", JSON.stringify(nc?.notes));
  answer(G, nc.batch, [E('n1', 'dates to the right')]);
  for (const e of state().entries.filter((x) => x.status === 'queued')) does('not-that', G, e.id, '--words', `not ${e.said}`);
  const nd = listen(); ok(nd.notes[0].was_heard.words === 'not larger names / not dates to the right', 'two at once: the listener gets both', JSON.stringify(nd.notes[0].was_heard));
  note(G, 'n2', 'two'); const ne = listen(); for (const b of [nd.batch, ne.batch]) answer(G, b, []);
  ok(!kinds().includes('apply-heard'), 'two files sent back at the same time do not take turns waking it');

  newRounds(); core.updateRules(LAB, (d) => { core.addRule(d, { text: 'No tables' }); });
  note(G, 'n1', 'no red ever'); hear([RULE('n1', 'no red ever', { replaces: 'rule-1' })], { rules: [{ entry: 0, text: 'Never red' }] });
  note(G, 'n1', 'really no red ever'); hear([RULE('n1', 'no red ever')], { rules: [{ entry: 0, text: 'Never red' }] });
  ok(rulesNow().length === 2 && rulesNow()[1].on && rulesNow()[0].on && rulesNow()[1].from.entry === lastEntry().id, 'an edited note that still says the rule keeps that rule; what only the old words replaced is back', JSON.stringify(rulesNow()));
  unnote(G, 'n1'); steps(); ok(!rulesNow()[1].on && !state().entries.length, 'a note deleted before it was built takes its rule with it');
  note(G, 'n2', 'wider'); hear([E('n2', 'wider')]); note(G, 'n2', ''); ok(!kinds().includes('build'), 'so does one that was emptied');
  core.updateRules(LAB, (d) => { d.rules[0].at = ago(1).toISOString(); }); press('rule_off', { rule: 'rule-1' });
  ok(step_('build') && /first made with this rule on/.test(lastEntry().task), 'a rule the prototype was made with: turning it off puts back what it left out');

  newRounds({ ds: true }); press('approve_flow'); does('doing', G, 'design-system'); does('open', G, '--kind', 'look'); does('abandon', G, '--why', 'died');
  ok(step_('design-system') && !step_('design-system').in_progress, 'a look round that was dropped is offered again at once');
  does('open', G, '--kind', 'look'); core.update(LAB, G, (d) => { d.open_round.sent_at = ago(3).toISOString(); });
  const age = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) age(f); utimesSync(f, ago(3), ago(3)); } }; age(p(`${LIVE}/work/${T}`));
  ok(/open gate-live --kind look$/.test(step_('build')?.run[1]), 'its builder gone: opened again as a look round');
  build('Look'); does('commit', G); press('finish'); does('doing', G, 'one-check'); does('undo', G, lastRound().id);
  ok(state().status.doing === 'idle', 'the look taken off during the check: the board no longer says checking'); lookOn('Look 2'); press('finish');
  ok(step_('one-check') && !step_('one-check').in_progress, 'and finishing again starts the check again');
  does('doing', G, 'one-check'); core.update(LAB, G, (d) => { d.started['one-check'] = d.began['one-check'] = ago(2).toISOString(); });
  ok(step_('one-check').run.length === 1 && /not finished/.test(step_('one-check').why) && /Don't start it again/.test(step_('one-check').why), 'a check that takes over an hour is not started from the beginning');

  newRounds(); press('approve_flow'); const looksOnce = () => { does('options', G, 'look'); const s = state().options.at(-1); for (const o of s.options) riff(s.id, o.key, `Look ${o.key}`); does('options-ready', G, s.id); return s.id; };
  does('options', G, 'look'); does('options', G, lastEntry().id, '--again');
  ok(state().options.at(-1).look && state().options.at(-1).options.length === 3 && state().entries.length === 1, 'looks that never came are made again as looks');
  does('not-that', G, lastEntry().id); does('choose', G, looksOnce(), 'a'); does('undo', G, lastRound().id); press('approve_flow'); does('choose', G, looksOnce(), 'now');
  ok(state().phase === 'look' && state().flow_approved_at, 'a look taken off, looks shown again, and kept plain: that settles it');
  note(G, 'n1', 'dunno'); hear([DOUBT('n1', 'dunno')]); does('options', G, lastEntry().id); const bs = state().options.at(-1).id;
  for (const k of ['a', 'b']) W(`${LIVE}/options/${bs}/${k}/option.json`, '{ broken'); live('options-ready', G, bs); core.update(LAB, G, (d) => { d.options.at(-1).at = ago(1).toISOString(); });
  ok(/--again/.test(step_('options')?.run[0]), 'versions that never became right are made again');
  W(`${LIVE}/options/${bs}/a/option.json`, { key: 'a', name: 'Fine', gives_up: 'x', changed_screens: [] }); live('options-ready', G, bs);
  ok(/--partial/.test(step_('options-ready')?.run[0]), 'or the ones that are right are shown');

  newRounds(); W('stages/gates/gate-1.json', { submitted: true, kept: [{ id: T }] }); const next_ = () => JSON.parse(run(['tools/check.mjs', '--json']).stdout).next;
  press('approve_flow'); press('finish'); ok(kinds()[0] === 'design-system' && next_().step === 'live rounds', 'finish while the look is still to go on: the look first, and check.mjs agrees', next_().step);
  newRounds(); W('stages/gates/gate-1.json', { submitted: true, kept: [{ id: T }] }); press('finish');
  ok(kinds()[0] === 'one-check' && !kinds().includes('design-system') && next_().step === 'subtract' && /wait gate-live/.test(next_().detail), '"Finish without the look": straight to the check, and check.mjs says to keep listening', JSON.stringify(next_()));
  toFinal(); ok(state('gate-final').phase === 'look', 'and nothing at the sign-off waits for a look that never comes');

  newRounds({ ds: true }); lookOn(); makeRound('n1', 'cards', 'Cards'); note(G, 'n2', 'dunno'); hear([DOUBT('n2', 'dunno')]); does('options', G, lastEntry().id, '--count', '1'); riff('o1', 'a', 'Swipe'); does('options-ready', G, 'o1');
  press('finish'); does('doing', G, 'one-check'); does('undo', G, 'r02'); does('choose', G, 'o1', 'now'); makeRound('n3', 'wider', 'Wider'); note(G, 'n4', 'dunno yet'); hear([DOUBT('n4', 'dunno yet')]); does('options', G, lastEntry().id, '--count', '1'); riff('o2', 'a', 'Hold'); does('options-ready', G, 'o2'); does('choose', G, 'o2', 'a'); does('doing', G, 'one-check');
  const fe = toFinal();
  ok(fe.some((e) => e.heard === 'Take out “Cards” here too') && fe.some((e) => e.said === 'wider') && fe.some((e) => /chose “Hold”/.test(e.task) && e.route === 'build') && fe.length === 3, 'undone, built and chosen after the full prototype was begun: all three go into it', JSON.stringify(fe.map((e) => e.heard)));
  // The full prototype takes its copy when its build is handed out, which can be long after Finish.
  newRounds({ ds: true }); lookOn(); makeRound('n1', 'cards', 'Cards'); makeRound('n2', 'rows', 'Rows'); press('finish'); does('doing', G, 'one-check');
  does('undo', G, lastRound().id); makeRound('n3', 'wider', 'Wider'); await sleep(20);
  const handedOut = (id, made) => W('stages/runs/build-harden.claude-1.json', { run: 'build-harden 1', made, tasks: [{ values: { DIRECTION_ID: id } }] }); handedOut(T, new Date().toISOString()); await sleep(20);
  const none = toFinal(); ok(!none.length, 'taken out and built after Finish, but before the full prototype took its copy: it has them already', JSON.stringify(none.map((e) => e.heard)));
  rmSync(p('stages/live/gate-final'), { recursive: true }); core.update(LAB, G, (d) => { d.closed_at = null; }); makeRound('n4', 'taller', 'Taller'); does('undo', G, lastRound().id); makeRound('n5', 'darker', 'Darker'); does('undo', G, 'r02'); does('open', G); build('No cards'); does('commit', G);
  const some = toFinal(); ok(some.length === 2 && some.some((e) => e.said === 'darker') && some.some((e) => e.heard === 'Take out “Cards” here too'), 'what came after that copy goes in, and only that', JSON.stringify(some.map((e) => e.heard)));
  rmSync(p('stages/live/gate-final'), { recursive: true }); core.update(LAB, G, (d) => { d.closed_at = null; }); handedOut('another-one', new Date().toISOString());
  ok(toFinal().some((e) => e.said === 'wider'), 'no build of this one on file: counted from the start of the check'); rmSync(p('stages/runs/build-harden.claude-1.json'));

  newIdeas(); for (const [id, w] of [['n1', 'dunno'], ['n2', 'or this']]) { note('gate-1', id, w); hear([DOUBT(id, w)], {}, 'gate-1'); }
  does('options', 'gate-1', 'e1', '--count', '1'); W('stages/live/gate-1/options/o1/a/option.json', { key: 'a', name: 'Swipe', gives_up: 'x', changed_screens: [] }); does('options-ready', 'gate-1', 'o1'); does('choose', 'gate-1', 'o1', 'a', '--words', 'but blue');
  note('gate-1', 'n3', 'never read'); toRounds();
  ok(state().entries.some((e) => /but blue/.test(e.task) && e.route === 'build') && state().entries.some((e) => e.said === 'or this' && e.route === 'options' && e.question), 'picked before a choice was built and a doubt was shown: both come along', JSON.stringify(state().entries));
  rmSync(p(FB(G))); core.update(LAB, G, (d) => { d.chat = {}; }); for (let i = 0; i < 2; i++) { core.update(LAB, 'gate-1', (d) => { d.closed_at = null; }); toRounds(); }
  ok(feedback(G).notes.map((n) => n.text).join() === 'never read', 'killed before the unread notes were carried over: starting again carries them, once');

  newIdeas(); press('more_ideas', {}, 'gate-1'); note('gate-1', 'n1', 'no tables'); hear([RULE('n1', 'no tables')], { rules: [{ entry: 0, text: 'No tables' }] }, 'gate-1');
  does('open', 'gate-1'); build('No tables', { gate: 'gate-1' }); does('commit', 'gate-1'); concept('f0-05-both', 'Both at once'); does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0');
  ok(step_('build', 'gate-1') && /Both at once/.test(lastEntry('gate-1').task) && lastEntry('gate-1').rule === 'rule-1', 'a rule built while the next four were being drawn reaches them too');
  newIdeas(); press('more_ideas', {}, 'gate-1'); note('gate-1', 'n1', 'no tables'); hear([RULE('n1', 'no tables')], { rules: [{ entry: 0, text: 'No tables' }] }, 'gate-1');
  does('open', 'gate-1'); concept('f0-05-both', 'Both at once'); does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0'); W(`stages/live/gate-1/briefs/${state('gate-1').open_round.id}.json`, R('stages/live/gate-1/briefs/r01.json')); build('No tables', { gate: 'gate-1' }); does('commit', 'gate-1');
  ok(step_('build', 'gate-1') && lastEntry('gate-1').status === 'queued', 'also when they join in the middle of that round');

  clear(); W('board/gates/gate-1/gate.json', { gate_id: 'gate-1', status: 'live', stage: 'F0', items: ['a1', 'b1', T].map((id) => ({ kind: 'direction', id, parts: [{ id: 'p1', name: `Part ${id}` }] })), live: { mode: 'ideas' } });
  const pickOne = (pick, at = new Date()) => { W(FB('gate-1'), { format: 1, gate: 'gate-1', submitted: true, submitted_at: at.toISOString(), notes: ['a1', 'b1'].map((d) => ({ id: `n${d}`, kind: 'keep', text: 'keep', about: { direction: d, part: 'p1' } })), picks: [{ pair: 'direction', pick }] }); run(['tools/gate.mjs', 'record', 'gate-1']); };
  pickOne('a1'); pickOne('b1'); ok(R('stages/gates/gate-1.grafts.json').b1?.[0]?.from === 'a1', 'a different pick after all: its kept parts come along too');
  concept(T, 'Inbox first'); does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0'); pickOne('a1', ago(-0.1));
  ok(JSON.parse(does('next', 'gate-1')).closed, 'a phone whose clock is ahead does not keep a recorded gate open');

  // Undo means all of a round, its rules too.
  newRounds(); core.updateRules(LAB, (d) => { core.addRule(d, { text: 'No tables' }); }); note(G, 'n1', 'wider'); note(G, 'n2', 'no legends');
  hear([E('n1', 'wider'), RULE('n2', 'no legends', { replaces: 'rule-1' })], { rules: [{ entry: 1, text: 'No legends' }] }); does('open', G); build('Wider, no legends'); does('commit', G);
  const onNow = () => rulesNow().map((r) => (r.on ? 'on' : 'off')).join(), was19 = onNow();
  does('undo', G, 'r01'); ok(was19 === 'off,on' && onNow() === 'on,off' && now() === text(page(`${LIVE}/rounds/r00/${T}`)), 'a round undone: the rule that came with it is off, and the one it replaced holds again', `${was19} / ${onNow()}`);
  does('restore', G, 'r01'); ok(onNow() === 'off,on' && says('Wider, no legends'), 'the round brought back: so are its rules', onNow());
  makeRound('n3', 'cards', 'Cards'); press('undo', { round: 'r01' });
  ok(lastEntry().undoes === 'r01' && onNow() === 'on,off', 'the builder has to take it out: the rule is off before it starts', onNow());
  does('open', G); ok(!R(`${LIVE}/briefs/${state().open_round.id}.json`).rules?.some((r) => r.text === 'No legends'), 'and is not in its brief'); build('Cards only'); does('commit', G);
  ok(roundOut('r01') && onNow() === 'on,off', 'and stays off after');
  note(G, 'n4', 'no legends after all'); hear([RULE('n4', 'no legends after all', { repeat_of: 'rule-2' })]); steps();
  ok(onNow() === 'on,on' && lastEntry().status === 'queued', 'said again after the undo: it holds from now on', onNow());
  press('rule_off', { rule: 'rule-2' }); does('restore', G, 'r01'); ok(rulesNow()[1].on === false, 'a rule they turned off themselves does not come back with a round', onNow());
  newRounds(); note(G, 'n1', 'no legends'); hear([RULE('n1', 'no legends')], { rules: [{ entry: 0, text: 'No legends' }] }); does('open', G); build('No legends'); does('commit', G); makeRound('n2', 'cards', 'Cards');
  does('restore', G, 'r00'); const back0 = onNow(); does('undo', G, lastRound().id); ok(back0 === 'off' && onNow() === 'on', 'the same when they go back to an older version, and undo that', `${back0} / ${onNow()}`);

  // Bringing back a round that was taken out: only that one.
  const shown = () => core.publicLive(LAB, G), fromRound = () => shown().targets[0].round;
  newRounds(); note(G, 'n1', 'no legends'); hear([RULE('n1', 'no legends')], { rules: [{ entry: 0, text: 'No legends' }] }); does('open', G); build('No legends'); does('commit', G); makeRound('n2', 'cards', 'Cards'); makeRound('n3', 'blue', 'Blue');
  does('undo', G, 'r03'); const at2 = fromRound(); does('restore', G, 'r03');
  ok(at2 === 'r02' && fromRound() === 'r03' && says('Blue') && lastRound().kind === 'restore' && lastRound().restored === 'r03' && lastRound().brought_back === 'r03' && lastRound().title === 'Brought back “Blue”' && shown().rounds.at(-1).same[T] === 'r03', 'the last one undone comes back at once, and the board knows which round it shows', JSON.stringify([at2, fromRound(), lastRound()]));
  does('undo', G, 'r01'); does('open', G); const outBrief = R(`${LIVE}/briefs/${state().open_round.id}.json`); build('Took it out'); does('commit', G);
  ok(lastRound().kind === 'undo' && lastRound().undid === 'r01' && outBrief.entries[0].snapshots[T].after.endsWith(`rounds/r01/${T}`) && fromRound() === lastRound().id && onNow() === 'off', 'a round from the middle, taken out by the builder: it says which', JSON.stringify(lastRound()));
  const stood = now(); press('restore', { round: 'r01' }); const be = lastEntry();
  ok(be.brings_back === 'r01' && be.source === 'undo' && be.status === 'queued' && now() === stood && live('restore', G, 'r01').status === 1, 'brought back when others were built since: nothing is lost, the builder puts it on top, asked once', JSON.stringify(be));
  does('open', G); const inBrief = R(`${LIVE}/briefs/${state().open_round.id}.json`), snap = inBrief.entries[0].snapshots[T];
  ok(snap.before.endsWith(`rounds/r00/${T}`) && snap.after.endsWith(`rounds/r01/${T}`) && has(page(`${LIVE}/rounds/r01/${T}`)) && inBrief.rules.some((r) => r.text === 'No legends') && onNow() === 'on', 'with how it was before and after that round, and its rule on again', JSON.stringify(inBrief.entries));
  build('Back on top'); does('commit', G);
  ok(lastRound().kind === 'restore' && lastRound().restored === 'r01' && lastRound().brought_back === 'r01' && !lastRound().same && !roundOut('r01') && !roundOut('r02') && !roundOut('r03') && says('Cards') && says('Blue') && onNow() === 'on' && fromRound() === lastRound().id && entry('e1').status === 'done', 'and every round since still stands', JSON.stringify(lastRound()));
  const bid = lastRound().id; does('undo', G, bid); ok(roundOut('r01') && roundOut(bid) && !roundOut('r02') && onNow() === 'off', 'undone again: that one only'); does('restore', G, bid); ok(!roundOut('r01') && !roundOut(bid) && onNow() === 'on', 'and back once more');
  makeRound('n4', 'rows', 'Rows'); does('undo', G, 'r01'); does('open', G); build('Out again'); does('commit', G);
  ok(roundOut('r01') && roundOut(bid) && !roundOut(state().rounds.findLast((r) => r.title === 'Rows').id) && onNow() === 'off', 'taking it out for good takes both out, not what came after');
  does('restore', G, 'r02'); ok(lastRound().same[T] === 'r02' && !lastRound().brought_back && roundOut('r03') && !says('Rows') && lastRound().title === 'Back to Round 2', 'a round that stands: still going back to it');

  newRounds(); for (const [n, w] of [['n1', 'One'], ['n2', 'Two']]) makeRound(n, w, w); does('undo', G, 'r01'); does('open', G); build('Without one'); does('commit', G); does('undo', G, 'r02'); does('open', G); build('Without two'); does('commit', G); does('restore', G, 'r02');
  ok(lastEntry().brings_back === 'r02' && lastEntry().status === 'queued', 'its own version holds something they had taken out before it: the builder brings back only this'); const n0 = state().rounds.length; does('open', G); build('Two again'); does('commit', G);
  ok(roundOut('r01') && !roundOut('r02') && state().rounds.length === n0 + 1, 'so only the one they asked for is back');
  newRounds(); makeRound('n1', 'one', 'One'); does('undo', G, 'r01'); note(G, 'n2', 'two'); hear([E('n2', 'two')]); does('open', G); does('restore', G, 'r01');
  ok(lastEntry().brings_back === 'r01' && !state().open_round.stale, 'while a round is open it waits'); build('Two'); does('commit', G);
  ok(says('Two') && lastEntry().status === 'queued' && step_('build'), 'and goes on top of what was built'); does('undo', G, lastRound().id); does('open', G);
  ok(says('One') && !says('Two') && !roundOut('r01') && lastEntry().status === 'done' && !state().open_round, 'or back at once, when that is gone again');
  newRounds(); makeRound('n1', 'one', 'One'); does('restore', G, 'r00'); const wayBack = lastRound().id; makeRound('n2', 'two', 'Two'); does('undo', G, wayBack); does('open', G); build('One'); does('commit', G);
  ok(!roundOut('r01') && roundOut(wayBack) && !roundOut(state().rounds.findLast((r) => r.title === 'Two').id), 'undoing "back to the start" from the middle: what it took out counts again');

  // What a rule changed, and a rule about the look.
  newRounds({ ds: true }); note(G, 'n1', 'never purple'); hear([RULE('n1', 'never purple', { route: 'record', answer: 'It waits for the look.' })], { rules: [{ entry: 0, text: 'Never purple' }] });
  const before5 = rulesNow()[0].applied.length; lookOn(); const lookId = lastRound().id, appliedIn = () => JSON.stringify(rulesNow()[0].applied);
  ok(before5 === 0 && appliedIn() === JSON.stringify([{ gate: G, round: lookId, places: null }]), 'a rule about the look is applied in the round that puts the look on', appliedIn());
  makeRound('n2', 'wider', 'Wider'); ok(rulesNow()[0].applied.length === 1, 'once');
  press('rule_off', { rule: 'rule-1' }); const pb = lastEntry();
  ok(pb.rule === 'rule-1' && pb.source === 'undo' && pb.status === 'queued' && /first made with this rule on/.test(pb.task), 'turned off: the entry that puts it back says which rule', JSON.stringify(pb));
  does('open', G); ok(R(`${LIVE}/briefs/${state().open_round.id}.json`).entries[0].rule === null, 'the builder is not told to follow it'); build('Purple is fine'); does('commit', G);
  ok(!rulesNow()[0].on && rulesNow()[0].applied.length === 1 && entry(pb.id).status === 'done', 'nor does putting it back count as applying it', appliedIn());
  note(G, 'n3', 'never purple after all'); hear([RULE('n3', 'never purple after all', { repeat_of: 'rule-1' })]); does('open', G); build('No purple'); does('commit', G); press('rule_off', { rule: 'rule-1' });
  ok(!lastEntry().task.includes(`${entry(pb.id).round} (`) && lastEntry().task.includes(`${lastRound().id} (`), 'off a second time: what is put back is what the rule did, not the putting back', lastEntry().task);

  // The next four, half drawn.
  newIdeas(); W('board/gates/gate-1/gate.json', { gate_id: 'gate-1', status: 'live', stage: 'F0', revision: 1, live: { mode: 'ideas' }, items: ['f0-01-list', T].map((id) => ({ kind: 'direction', id, images: [], frames: [] })) });
  press('more_ideas', {}, 'gate-1'); concept('f0-05-both', 'Both at once'); concept('f0-06-half', 'Half'); rmSync(p('stages/F0/f0-06-half/captures'), { recursive: true });
  const again1 = () => does('start', 'gate-1', '--mode', 'ideas', '--dir', 'stages/F0'), taken = () => state('gate-1').targets.map((t) => t.id).join(), early1 = again1();
  ok(taken() === `f0-01-list,${T}` && !state('gate-1').more_ideas.done_at && /f0-05-both, f0-06-half/.test(early1), 'started again while the next four are being drawn: none is taken in, and they are still to come', early1);
  const boardHas = (...ids) => W('board/gates/gate-1/gate.json', { ...R('board/gates/gate-1/gate.json'), items: ['f0-01-list', T, ...ids].map((id) => ({ kind: 'direction', id, images: [], frames: [] })) });
  boardHas('f0-05-both', 'f0-06-half'); again1(); ok(taken() === `f0-01-list,${T},f0-05-both` && !state('gate-1').more_ideas.done_at, 'one on the board without its pictures waits', taken());
  concept('f0-06-half', 'Half'); again1(); ok(taken().endsWith('f0-06-half') && state('gate-1').more_ideas.done_at, 'and comes in once it has them', taken());

  section('20. Killed at any moment');
  newRounds(); makeRound('n1', 'wider', 'Wider'); W(`${LIVE}/.journal.json`, { live: { ...state(), revision: state().revision + 1 }, puts: [{ from: `${LIVE}/rounds/r01/${T}`, to: `stages/sculpt/${T}` }] }); rmSync(p(`stages/sculpt/${T}/app`), { recursive: true });
  const gatePage = `board/gates/${G}/gate.json`, rev0 = R(gatePage).revision; utimesSync(p(gatePage), ago(1), ago(1));
  const waits1 = () => spawned(['tools/live.mjs', 'wait', G, '--settle', '0', '--max', '1']).done; await waits1();
  ok(has(page(`stages/sculpt/${T}`)) && says('Wider') && R(gatePage).revision === rev0 + 1, "listening again finishes what was half done, and tells the board");
  await waits1(); ok(R(gatePage).revision === rev0 + 1, 'once');
  note(G, 'n2', 'cards'); hear([E('n2', 'cards')]); does('open', G); build('Cards'); core.update(LAB, G, (d, put) => { core.addRound(d, put, { kind: 'restore', title: 'Back', from: { [T]: `${LIVE}/rounds/r00/${T}` } }); }); does('open', G, '--rebase');
  const mineStill = () => { const f = page(`${LIVE}/work/${T}/scratch/before`); return has(f) && text(f).includes('Cards'); }, redo = () => { W(`${LIVE}/.journal.json`, { live: state(), puts: [{ from: `stages/sculpt/${T}`, to: `${LIVE}/work/${T}`, whole: true, keep_old: true }] }); core.recover(LAB, G); };
  redo(); ok(mineStill(), "after the builder's copy was moved aside: it is still there");
  renameSync(p(`${LIVE}/work/${T}/scratch/before`), p(`${LIVE}/aside`)); rmSync(p(`${LIVE}/work/${T}`), { recursive: true }); mkdirSync(p(`${LIVE}/.swap`)); renameSync(p(`${LIVE}/aside`), p(`${LIVE}/.swap/0-old`)); redo();
  ok(mineStill() && !text(page(`${LIVE}/work/${T}`)).includes('Cards'), 'and in the middle of moving it');
  does('abandon', G);
  const wrongs = []; let kills = 0;
  const kill = async (...args) => { const c = spawned(['tools/live.mjs', ...args]); const t = setTimeout(() => c.child.kill('SIGKILL'), 45 + Math.random() * 60); if ((await c.done).status == null) kills++; clearTimeout(t); steps(); const v = core.versionRound(state(), T); if (now() !== text(page(`${LIVE}/rounds/${v.id}/${T}`)) || readdirSync(p(LIVE)).some((f) => /^\.(journal|swap)/.test(f))) wrongs.push(args[0]); };
  for (let i = 0; i < 12; i++) { await kill('open', G); if (!state().open_round) { note(G, `k${i}`, `kill ${i}`); hear([E(`k${i}`, `kill ${i}`)]); does('open', G); } build(`Kill ${i}`); await kill('commit', G); if (state().open_round) does('commit', G); if (!says(`Kill ${i}`)) wrongs.push(`lost ${i}`); if (i % 4 === 3) { await kill('restore', G, 'r01'); if (lastRound().kind === 'restore') does('undo', G, lastRound().id); } }
  ok(!wrongs.length && kills > 3, `killed ${kills} times: always one whole version, and nothing lost`, wrongs.join());
  W(`${LIVE}/live.json`, '{"format": 1, "gate": "gate-l'); const half = [await fetch(`${api}/live`), await post({ type: 'finish' })].map((x) => x.status); W(`${LIVE}/live.json`, { format: 1, gate: G }); half.push((await fetch(`${api}/live`)).status, (await fetch(api)).status);
  ok(half.join() === '500,500,500,200', 'the server says a broken live.json cannot be read, and goes on', half.join());
} catch (e) {
  failures++;
  console.log(`\nFAIL stopped: ${e.stack}`);
} finally {
  board?.child.kill();
  if (process.argv.includes('--keep')) console.log(`\nKept: ${LAB}`); else rmSync(ROOT, { recursive: true, force: true });
}
console.log(`\n${passes} passed, ${failures} failed in ${Math.round(process.uptime())} s`);
process.exit(failures ? 1 : 0);
