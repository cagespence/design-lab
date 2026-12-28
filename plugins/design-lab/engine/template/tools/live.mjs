#!/usr/bin/env node
// The live loop, for the orchestrator (docs/LIVE.md). Every command reads and writes stages/live/<gate>/ through
// live-core.mjs, and most print what to do next.
//
//   node tools/live.mjs start <gate> --mode ideas|rounds|final --dir <stageDir> [--only id,id]
//   node tools/live.mjs wait <gate> [--settle 4] [--max 1700]     blocks until there is something to do (run in the background)
//   node tools/live.mjs next <gate>                               what to do now, as JSON
//   node tools/live.mjs listen <gate>                             hand the unread notes to the listener
//   node tools/live.mjs heard <gate> <file>                       take in what the listener wrote
//   node tools/live.mjs open <gate> [--entries e7,e8] [--kind change|look]
//   node tools/live.mjs check <gate>                              pictures and craft checks of what changed
//   node tools/live.mjs commit <gate>                             show the round to the owner
//   node tools/live.mjs abandon <gate> [--why "…"]
//   node tools/live.mjs options <gate> <entry>|look [--count 2] [--angles "one|two"]
//   node tools/live.mjs options-ready <gate> <option> [--partial]
//   node tools/live.mjs undo|restore <gate> <round>  ·  choose <gate> <option> now|a|b|c [--words "…"]
//   node tools/live.mjs rule-off <gate> <rule>       ·  not-that <gate> <entry> [--words "…"]
//   node tools/live.mjs fresh <gate> [<file>]
//   node tools/live.mjs baton <gate> --out <folder>  ·  submit <gate> --from <folder> --by <tool> [--as option|round]
//   node tools/live.mjs say <gate> "<their exact words>"          the owner said it in the chat: it becomes a note
//   node tools/live.mjs rule "<text>" [--said "…"] [--why "…"] [--check '<json>']      a rule without a live gate
//   node tools/live.mjs doing <gate> more-ideas|design-system|one-check               started: don't wake me for it again
//   node tools/live.mjs record|status <gate>
//
// Exits 0 when it worked, 1 when something has to be put right first (it says what), 2 for a wrong command, and
// 3 from `commit` when the round is stale: the owner undid, restored or chose a version while the builder was
// working, so its copy is built on a version that is gone. Nothing is lost and nobody has to work out a merge:
// `commit` has then already moved the round onto the version the owner sees now (the same as `open --rebase`).
// work/<target>/ is a clean copy of that version, the builder's own copy is in work/<target>/scratch/before/, and
// the round has a new brief. Send the message it prints to the builder, and check and commit again when it's done.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { AGENT_PREFIX, CONFIG, LAB, roleFor } from './lib.mjs';
import {
  LiveError, NAME, alive, act, activeRules, actIn, addEntry, addRound, addRule, badCheck, checkedRule, contentOf, dropOrphans, entryOf, feedbackNow, feedbackPath,
  hasDesign, heldEntries, holdsOf, holdsWith, holdsWithout, lastBefore, listeningPath, liveDir, newLive, nextId, nowIso, orphans, plain, publicLive, putsBack, readLive, readRules, recover, refreshGate, roundDir, roundOf, replaceWith, rulesBack, rulesGone, sameDesign,
  screensOf, setOf, snapshotOf, statOf, targetOf, turnedDown, uniq, unreadNotes, update, updateRules, versionRound, withLock, workDir, writeJson, writeRecord,
} from './live-core.mjs';

const argv = process.argv.slice(2);
const flag = (n, dflt = null) => { const i = argv.indexOf(n); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v ?? dflt; };
const has = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
const ids = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : null);
const fail = (text, code = 1) => { throw new LiveError(text, { code }); };
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const tryJson = (p, dflt = null) => { try { return readJson(p); } catch { return dflt; } };
const L = (p) => join(LAB, p);
const rel = (p) => relative(LAB, p).split('\\').join('/');
const ms = (iso) => Date.parse(iso ?? '') || 0;
const wordsIn = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length;
const short = (s, n = 90) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cmd = (...a) => `node tools/live.mjs ${a.join(' ')}`;
const stamp = (p) => { const s = statOf(p); return s ? `${s.mtimeMs}:${s.size}` : null; };
const must = (gate) => { if (!gate) fail('Which gate? For example: node tools/live.mjs next gate-live', 2); return readLive(LAB, gate) ?? fail(`${gate} has no live rounds yet. Start them with: ${startCommand(gate)}`); };
const gateData = (gate) => tryJson(L(`board/gates/${gate}/gate.json`));

const NIGHT = 45 * 60e3;       // an agent that has written nothing for this long is taken for gone
const AGAIN = 60 * 60e3;       // a long step that was started is mentioned again after this
const STEP_OF = { 'gate-1': ['ideas', 'stages/F0'], 'gate-live': ['rounds', 'stages/sculpt'], 'gate-final': ['final', 'stages/harden'] };
const EARLIER = { 'gate-live': 'gate-1', 'gate-final': 'gate-live' };
const startCommand = (gate) => { const [mode, dir] = STEP_OF[gate] ?? ['rounds', 'stages/sculpt']; return cmd('start', gate, '--mode', mode, '--dir', dir); };

/* ---- the agents, and what they are told ---- */

// The same words start an agent and wake it for its next piece of work, so nobody has to remember which it is.
function agentFor(prompt) { const role = roleFor(prompt) ?? { 'live-listen.md': 'listener', 'live-fresh.md': 'walker' }[prompt] ?? 'builder'; return AGENT_PREFIX ? `${AGENT_PREFIX}:${role}` : null; }
function brief_(prompt, who, values, tail) {
  return `${who} in the design lab at ${LAB}. If you haven't yet, read ${LAB}/AGENTS.md and then ${LAB}/prompts/${prompt}, and follow it exactly. LAB=${LAB} PROMPT=${LAB}/prompts/${prompt} ${Object.entries(values).map(([k, v]) => `${k}=${v}`).join(' ')}. ${tail}`;
}
const listenerMessage = (gate, batch) => brief_('live-listen.md', 'You are the listener', { BRIEF: L(`${rel(liveDir(LAB, gate))}/briefs/listen-${batch}.json`), OUT_FILE: L(`${rel(liveDir(LAB, gate))}/heard/${batch}.json`) }, 'The owner is waiting, so a minute or two. You stay open: the next notes come as another message like this one.');
const builderMessage = (gate, round, targets, more = '') => brief_('live-build.md', 'You are the builder', { BRIEF: L(`${rel(liveDir(LAB, gate))}/briefs/${round}.json`), OUT: targets.map((t) => L(workDir(gate, t))).join(',') }, `${more}Write only there. Write round.json last, in ${targets.length > 1 ? 'every one of those folders, also where you changed nothing' : 'that folder'}: it tells the lab you're done. You stay open: the next round comes as another message like this one.`);
const freshMessage = (gate, id) => brief_('live-fresh.md', "You are a fresh pair of eyes, and haven't seen how this prototype got here,", { BRIEF: L(`${rel(liveDir(LAB, gate))}/briefs/${id}.json`), OUT_FILE: L(`${rel(liveDir(LAB, gate))}/fresh/${id}.json`) }, 'Read only what the prompt names.');
const toListener = (gate, batch) => ({ agent: agentFor('live-listen.md'), name: 'listener', prompt: 'prompts/live-listen.md', brief: `${rel(liveDir(LAB, gate))}/briefs/listen-${batch}.json`, out: `${rel(liveDir(LAB, gate))}/heard/${batch}.json`, message: listenerMessage(gate, batch) });
const toBuilder = (gate, round, targets, more) => ({ agent: agentFor('live-build.md'), name: 'builder', prompt: 'prompts/live-build.md', brief: `${rel(liveDir(LAB, gate))}/briefs/${round}.json`, out: targets.map((t) => `${workDir(gate, t)}/round.json`), message: builderMessage(gate, round, targets, more) });
const SEND = 'Send the message it prints (the same as `message`) to that agent with SendMessage. If it isn\'t running, start it with the Agent tool, in the background, under that name and with that message.';

/* ---- how far things are ---- */

const roundFile = (gate, t) => L(`${workDir(gate, t)}/round.json`);
function newestIn(dir, depth = 0) {
  let at = 0;
  for (const n of existsSync(dir) ? readdirSync(dir) : []) { const s = statOf(join(dir, n)); if (!s) continue; at = Math.max(at, s.mtimeMs, s.isDirectory() && depth < 5 && n !== 'node_modules' ? newestIn(join(dir, n), depth + 1) : 0); }
  return at;
}
// The builder writes round.json last. After something was sent back, only where it has to write it again.
function builderDone(live) {
  const o = live.open_round, gate = live.gate, at = o.targets.map((t) => ({ t, s: stamp(roundFile(gate, t)) }));
  const missing = at.filter(({ t, s }) => !s || s === o.seen?.[t]);
  if (missing.length === at.length) return false;
  for (const { t, s } of at) if (s && !tryJson(roundFile(gate, t)) && Date.now() - statOf(roundFile(gate, t)).mtimeMs < 10e3) return false; // being written
  // It forgot one of its targets: done all the same once nothing has moved for a while.
  return !missing.length || o.targets.every((t) => Date.now() - newestIn(L(workDir(gate, t))) > 5 * 60e3);
}
const stampsOf = (live) => Object.fromEntries(live.open_round.targets.map((t) => [t, stamp(roundFile(live.gate, t))]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const queuedBuild = (live, held = new Set()) => live.entries.filter((e) => e.status === 'queued' && e.route !== 'options' && !held.has(e.id));
const listened = (gate) => rel(liveDir(LAB, gate));
const optionFile = (o) => L(`${o.dir}/option.json`);
// The time they sent it is their own device's, which may be ahead of ours: compare it with itself.
const recorded = (gate, fb) => { const p = L(`stages/gates/${gate}.json`), r = tryJson(p); return !!r?.submitted && (r.submitted_at ? r.submitted_at === fb.submitted_at : statOf(p).mtimeMs >= ms(fb.submitted_at)); };
const dsDir = L('stages/F3/ds');
const hasDs = () => existsSync(dsDir) && readdirSync(dsDir).some((f) => !f.startsWith('.'));
const LOOK_KINDS = ['change', 'options', 'look'];

/* ---- what to do now ---- */

function nextFor(gate, { settle = 4 } = {}) {
  liveDir(LAB, gate);
  const live = readLive(LAB, gate), out = { gate, steps: [] }, add = (s) => out.steps.push(s);
  const waitStep = { do: 'wait', why: 'Nothing else to do. Run it in the background (timeout 1800000) and end your turn: it ends when there is something.', run: [cmd('wait', gate)] };
  if (!live) {
    const n = unreadNotes(LAB, gate, settle, null).length;
    if (n) add({ do: 'start', why: `${plural(n, 'note')} on ${gate}, and its live rounds were never started`, run: [startCommand(gate)] });
    add(waitStep);
    return out;
  }
  const o = live.open_round, dir = listened(gate), fb = feedbackNow(LAB, gate, live), submitted = fb.submitted;
  if (live.closed_at) return { ...out, closed: true, note: `${gate} is over: the loop has moved on to the next gate. Run node tools/check.mjs.` };
  const unread = unreadNotes(LAB, gate, settle, live), held = heldEntries(LAB, gate, live), reading = Object.values(live.reading);
  const picked = live.mode === 'ideas' && submitted; // they have picked: what is left goes with the pick, not into the ideas

  if (unread.length) { const b = live.counters.batch + 1; add({ do: 'listen', why: `${plural(unread.length, 'note')} to read`, run: [cmd('listen', gate)], then: SEND, ...toListener(gate, b), notes: unread.map((n) => n.id) }); }
  for (const batch of uniq(reading.map((r) => r.batch))) {
    const f = `${dir}/heard/${batch}.json`, s = stamp(L(f));
    if (s && s !== live.refused?.[batch] && (tryJson(L(f)) || Date.now() - statOf(L(f)).mtimeMs > 10e3)) add({ do: 'apply-heard', why: 'The listener has answered', run: [cmd('heard', gate, f)], then: 'If it lists problems, send them to the listener word for word. If it worked, run next again: there may be something to build.', name: 'listener' });
  }

  const build = picked ? [] : queuedBuild(live, held);
  if (!o && build.length) {
    const n = `r${String(live.counters.round + 1).padStart(2, '0')}`, targets = targetsOf(live, build);
    add({ do: 'build', why: `${plural(build.length, 'change')} to build`, run: [cmd('open', gate)], then: `${SEND} If it says there is nothing to send, it has done it by itself.`, ...toBuilder(gate, n, targets), entries: build.map((e) => e.id) });
  }
  if (o) {
    if (builderDone(live)) {
      if (o.stale) add({ do: 'commit', why: 'The builder has finished, but the owner went to another version meanwhile. This moves the round onto that version and exits 3 with a message', run: [cmd('commit', gate)], then: 'Send the message it prints to the builder.', name: 'builder', entries: o.entries });
      else if (o.checked && same(o.checked.at, stampsOf(live))) add({ do: 'commit', why: o.checked.result === 'clean' ? 'Built and checked' : 'Built and checked; what is left waits for the next round', run: [cmd('commit', gate)], then: 'If it lists problems, send them to the builder word for word.', name: 'builder', entries: o.entries });
      else add({ do: 'check', why: 'The builder has finished', run: [cmd('check', gate)], then: `Clean, or told to commit anyway: run ${cmd('commit', gate)} straight away. Findings: send the message it prints to the builder.`, name: 'builder', entries: o.entries });
    } else if (Date.now() - ms(o.sent_at) > NIGHT && o.targets.every((t) => Date.now() - newestIn(L(workDir(gate, t))) > NIGHT / 2)) {
      add({ do: 'build', why: `The builder hasn't written anything for a long time. Ask it once if it is still running; otherwise give the work to a new one`, run: [cmd('abandon', gate, '--why "the builder stopped"'), ...(picked ? [] : [cmd('open', gate, ...(o.kind === 'look' ? ['--kind look'] : []))])], then: picked ? 'They have picked, so it is not built again here. Run next again.' : 'Start a new builder with the message `open` prints.', entries: o.entries });
    }
  }

  for (const e of picked ? [] : live.entries.filter((x) => x.status === 'queued' && x.route === 'options' && !held.has(x.id))) {
    const oid = `o${live.counters.option + 1}`;
    add({ do: 'options', why: 'The owner sounded unsure, so they get versions to flip between', run: [cmd('options', gate, e.id), `node tools/jobs.mjs riffs ${gate} ${oid}`], then: `Run the files it writes (RUNBOOK, "How every step runs"). If the first command names another option than ${oid}, use that one. Then: ${cmd('options-ready', gate, oid)}`, brief: `${dir}/briefs/${oid}.json`, prompt: 'prompts/live-riff.md', agent: agentFor('live-riff.md'), entries: [e.id] });
    break; // one at a time, so the ids above are right
  }
  for (const s of live.options.filter((x) => x.status === 'building')) {
    const there = s.options.filter((x) => existsSync(optionFile(x))), fine = there.filter((x) => String(tryJson(optionFile(x))?.name ?? '').trim() && hasDesign(L(x.dir))), stamps = s.options.map((x) => stamp(optionFile(x)));
    if (there.length === s.options.length && !same(stamps, s.seen)) add({ do: 'options-ready', why: 'The versions to compare are built', run: [cmd('options-ready', gate, s.id)], then: 'If it lists problems, run that riffer again with them.', entries: [s.entry] });
    else if (Date.now() - ms(s.at) > NIGHT) add(fine.length
      ? { do: 'options-ready', why: 'One of the versions never came, or never became right. Show the rest', run: [cmd('options-ready', gate, s.id, '--partial')], entries: [s.entry] }
      : { do: 'options', why: 'The versions to compare never came. Make them again', run: [cmd('options', gate, s.entry, '--again'), `node tools/jobs.mjs riffs ${gate} o${live.counters.option + 1}`], then: `Run the files, then ${cmd('options-ready', gate, `o${live.counters.option + 1}`)}`, entries: [s.entry] });
  }

  const long = (step) => {
    const at = live.started?.[step.do];
    if (!at) return step;
    if (Date.now() - ms(at) < AGAIN) return { ...step, in_progress: true, why: `Started at ${at}. Don't start it twice: carry on where it is` };
    return { ...step, why: `Started, and not finished an hour later. Don't start it again from the beginning`, run: step.run.slice(0, 1), then: `Still going: that command is all, so this isn't mentioned again for an hour. Stopped: run it too, then carry on from where it stopped (${step.run.slice(1).join(' · ')}${step.do === 'one-check' ? '; node tools/check.mjs says how far the check is' : ''}).` };
  };
  if (live.more_ideas && !live.more_ideas.done_at && !submitted) add(long({
    do: 'more-ideas', why: 'The owner asked for four more', brief: null, prompt: 'prompts/draw-idea.md', agent: agentFor('draw-idea.md'),
    run: [cmd('doing', gate, 'more-ideas'), `node tools/jobs.mjs next-four ${gate}`, 'node tools/pipeline.mjs post-build F0 --only <the four ids>', `node tools/gate.mjs add ${gate} --only <the four ids> --set 2`, cmd('start', gate, '--mode ideas --dir stages/F0')],
    then: 'Run the files jobs.mjs writes before the pipeline command, and keep listening while they are drawn. Start `wait` again right after the first command. See runbook/1-ideas.md, 1d.',
  }));

  const quiet = !unread.length && !reading.length && !o && !live.entries.some((e) => e.status === 'queued') && !live.options.some((s) => ['building', 'merging'].includes(s.status));
  const finishing = live.mode === 'rounds' && (live.finish_asked_at || submitted);
  if (live.mode === 'rounds' && (live.flow_approved_at || finishing) && live.phase === 'flow' && !live.skip_look && quiet && !live.options.some((s) => s.look && s.status === 'ready')) add(long(designStep(live)));
  const since = live.rounds.filter((r) => LOOK_KINDS.includes(r.kind) && !r.undone && r.n > (live.fresh.last_round ?? 0)), run = live.fresh.runs.find((r) => !r.verdict && Date.now() - ms(r.at) < NIGHT);
  if (run) { const f = `${dir}/fresh/${run.id}.json`, s = stamp(L(f)); if (s && s !== run.refused && tryJson(L(f))) add({ do: 'fresh-eyes', why: 'The fresh look is back', run: [cmd('fresh', gate, f)] }); }
  else if (live.mode === 'rounds' && !finishing && since.length >= 3) {
    const f = `f${live.counters.fresh + 1}`;
    add({ do: 'fresh-eyes', why: `${since.length} rounds since anyone compared it with the brief`, run: [cmd('fresh', gate)], then: `Start a new agent with the message it prints, in the background. Never the listener or the builder. When it has finished: ${cmd('fresh', gate, `${dir}/fresh/${f}.json`)}`, agent: agentFor('live-fresh.md'), prompt: 'prompts/live-fresh.md', brief: `${dir}/briefs/${f}.json`, out: `${dir}/fresh/${f}.json`, message: freshMessage(gate, f) });
  }
  if (finishing && (live.phase === 'look' || live.skip_look) && (quiet || live.started?.['one-check'])) add(long({
    do: 'one-check', why: 'The owner pressed Finish', brief: null, run: [cmd('doing', gate, 'one-check'), `node tools/jobs.mjs subtract sculpt ${gate}`], read: 'runbook/4-check.md',
    then: 'Follow runbook/4-check.md from step 1. Start `wait` again right after the first command: they can still leave notes.',
  }));
  if (submitted && !recorded(gate, fb) && !unread.length && !reading.length && !o && (live.mode !== 'final' || quiet)) add({
    do: 'record-gate', why: live.mode === 'ideas' ? 'The owner has picked' : live.mode === 'final' ? 'The owner has signed off' : 'The owner pressed Submit', run: [`node tools/gate.mjs record ${gate}`],
    then: live.mode === 'ideas' ? 'Then runbook/1-ideas.md, 1e.' : live.mode === 'final' ? 'Then runbook/5-handoff.md.' : 'Then go on with the other steps.',
  });
  else if (submitted && live.mode !== 'rounds' && recorded(gate, fb)) return { ...out, closed: true, note: `${gate} is recorded and over. Run node tools/check.mjs for what comes next.` };
  add(out.steps.some((s) => !s.in_progress) ? { ...waitStep, why: 'Start it again now, in the background (timeout 1800000), also while the agents above are working: the owner sees whether anyone is listening.' } : waitStep);
  return out;
}

function designStep(live) {
  const gate = live.gate, src = CONFIG.design_system?.source, base = { do: 'design-system', brief: null, why: 'The owner approved the flow, and everything asked for is built' };
  if (hasDs() || src) {
    return {
      ...base, run: [cmd('doing', gate, 'design-system'), cmd('open', gate, '--kind look')],
      then: `${hasDs() ? 'The design system is in stages/F3/ds/ already.' : `Before the second command, copy only the tokens (light and dark), type, spacing and primitive components from ${src} into stages/F3/ds/, with a README.md. No screens or feature code.`} ${SEND}`,
      ...toBuilder(gate, `r${String(live.counters.round + 1).padStart(2, '0')}`, live.targets.map((t) => t.id)),
    };
  }
  const oid = `o${live.counters.option + 1}`;
  return {
    ...base, why: `${base.why}. There is no design system, so they choose from three looks on their own prototype`, run: [cmd('options', gate, 'look --count 3'), `node tools/jobs.mjs riffs ${gate} ${oid}`],
    then: `Run the files it writes, then: ${cmd('options-ready', gate, oid)} The look they choose goes on by itself.`, brief: `${listened(gate)}/briefs/${oid}.json`, prompt: 'prompts/live-riff.md', agent: agentFor('live-riff.md'),
  };
}
const targetsOf = (live, entries) => (entries.some((e) => !e.target) ? live.targets.map((t) => t.id) : live.targets.map((t) => t.id).filter((id) => entries.some((e) => e.target === id)));

/* ---- wait ---- */

function beat(gate, more = {}) { try { writeJson(listeningPath(LAB, gate), { ...tryJson(listeningPath(LAB, gate), {}), at: nowIso(), ...more }); } catch { /* the next one */ } }

// It is started beside the commands that do the steps it just gave (open, commit, a file for the listener), so for
// the first seconds a step has to outlast them: one that was there at the start is in hand, and one that shows up
// may be on its way to the next command. A new note always gets through at once.
async function wait(gate, settle, max, calm = settle * 2.5) {
  const calmed = Date.now() + calm * 1000, since = new Map();
  let inHand = null;
  const wakes = (steps) => {
    const now = Date.now(), open = steps.filter((s) => s.do !== 'wait' && !s.in_progress), names = open.map((s) => JSON.stringify([s.do, s.run, s.why]));
    inHand ??= new Set(names);
    for (const k of since.keys()) if (!names.includes(k)) since.delete(k);
    for (const k of names) if (!since.has(k)) since.set(k, now);
    if (now >= calmed) return open.length > 0;
    return open.some((s, i) => !inHand.has(names[i]) && (s.do === 'listen' || now - since.get(names[i]) >= calm * 400));
  };
  const end = Date.now() + max * 1000, me = { pid: process.pid, until: new Date(end).toISOString() }, file = listeningPath(LAB, gate);
  const stop = () => { if (tryJson(file)?.pid === process.pid) rmSync(file, { force: true }); process.exit(143); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop); process.on('SIGHUP', stop);
  beat(gate, me);
  // Killed after a round was made and before the board was told: tell it now.
  try { recover(LAB, gate); const r = readLive(LAB, gate)?.rounds.at(-1), page = statOf(L(`board/gates/${gate}/gate.json`)); if (page && r && r.kind !== 'start' && ms(r.at) > page.mtimeMs) refreshGate(LAB, gate, { wait: true }); } catch { /* the loop below says what is wrong */ }
  const names = [feedbackPath(LAB, gate), join(liveDir(LAB, gate), 'live.json'), L(`stages/gates/${gate}.json`)];
  let beaten = Date.now(), looked = 0, last = null, broken = 0, error = null;
  while (Date.now() < end) {
    // Two of these would hand the same note out twice. The newer one takes over.
    const pid = tryJson(file)?.pid;
    if (pid !== process.pid && !(pid && alive(pid))) beat(gate, me);
    else if (pid !== process.pid) return { gate, steps: [], replaced: true, note: 'Another wait has taken over. Nothing to do.' };
    if (Date.now() - beaten >= 5000) { beat(gate, me); beaten = Date.now(); }
    const sign = names.map(stamp).join('|');
    if (sign !== last || Date.now() - looked >= 1000) {
      last = sign; looked = Date.now();
      try {
        recover(LAB, gate);
        const live = readLive(LAB, gate);
        if (live && orphans(LAB, gate, live).length) update(LAB, gate, (doc) => dropOrphans(LAB, gate, doc));
        const now = nextFor(gate, { settle });
        if (now.closed || wakes(now.steps)) { beat(gate, me); return now; }
        broken = 0;
      } catch (e) { error = e; if (++broken > 30) throw e; } // a file half written by hand, a full disk for a moment
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (broken) throw error;
  beat(gate, me);
  return { gate, steps: [{ do: 'wait', why: 'Nothing happened. Start it again, in the background.', run: [cmd('wait', gate)] }] };
}

/* ---- start ---- */

function start(gate, mode, dirArg, only) {
  if (!mode || !dirArg) fail(`usage: ${cmd('start', gate ?? '<gate>', '--mode ideas|rounds|final --dir <stageDir> [--only id,id]')}`, 2);
  const base = existsSync(resolve(LAB, dirArg)) ? resolve(LAB, dirArg) : fail(`There's no ${dirArg}.`);
  const skip = new Set(['review', 'ds', 'rivals', 'final', 'captures']);
  const dirs = hasDesign(base) && (existsSync(join(base, 'meta.json')) || existsSync(join(base, 'states.json'))) ? [base] : readdirSync(base).filter((n) => NAME.test(n) && !skip.has(n) && statSync(join(base, n)).isDirectory() && hasDesign(join(base, n))).sort().map((n) => join(base, n));
  const found = dirs.map((d) => ({ id: basename(d), name: tryJson(join(d, 'meta.json'))?.name ?? basename(d), dir: rel(d) })).filter((t) => !only || only.includes(t.id));
  if (!found.length) fail(`No designs in ${dirArg}${only ? ` called ${only.join(', ')}` : ''}. A design has app/index.html, or frames.`);
  const bad = found.find((t) => t.dir.startsWith('..') || !NAME.test(t.id));
  if (bad) fail(`${bad.dir} can't be used: a design's folder is inside the lab, named with small letters, digits and dashes.`);
  const said = [];
  let more_to_come = false;
  // Ideas are drawn while the gate is open: one counts from when it has its pictures and is on the open board.
  if (mode === 'ideas') {
    const known = readLive(LAB, gate), onBoard = tryJson(L(`board/gates/${gate}/gate.json`))?.items;
    const early = found.filter((t) => !(known && targetOf(known, t.id)) && !(existsSync(L(`${t.dir}/captures/manifest.json`)) && (!onBoard || onBoard.some((i) => i.id === t.id))));
    if (early.length) {
      more_to_come = true;
      const ids = early.map((t) => t.id).join(',');
      said.push(`Left out for now, not on the board yet: ${early.map((t) => t.id).join(', ')}. When they are drawn: node tools/pipeline.mjs post-build F0 --only ${ids}, then node tools/gate.mjs ${onBoard ? `add ${gate} --only ${ids}` : `build ${gate} …`}, then this again.`);
      found.splice(0, found.length, ...found.filter((t) => !early.includes(t)));
      if (!found.length) fail(said[0]);
    }
  }
  update(LAB, gate, (live, put) => {
    live.mode = mode;
    const fresh = found.filter((t) => !targetOf(live, t.id));
    for (const t of found) { const old = targetOf(live, t.id); if (old) Object.assign(old, { name: t.name, dir: t.dir }); }
    if (!live.earlier && !live.rounds.length) carryOver(live, gate, fresh, said);
    live.targets.push(...fresh);
    if (!live.rounds.length) addRound(live, put, { kind: 'start', title: 'Where it started', from: Object.fromEntries(fresh.map((t) => [t.id, t.dir])) });
    else if (fresh.length && live.more_ideas && !live.more_ideas.done_at) {
      addRound(live, put, { kind: 'ideas', title: 'Four more ideas', changed: fresh.map((t) => t.name), from: Object.fromEntries(fresh.map((t) => [t.id, t.dir])) });
      const since = ms(live.began?.['more-ideas'] ?? live.more_ideas.asked_at);
      for (const e of live.entries.filter((x) => x.status === 'done' && !x.target && x.reach === 'everywhere' && ms(roundOf(live, x.round)?.at) > since)) alsoIn(live, e, fresh);
    } else for (const t of fresh) { const r = live.rounds[0]; r.targets.push(t.id); r.holds[t.id] = []; put(t.dir, roundDir(gate, r.id, t.id)); }
    if (live.more_ideas && !live.more_ideas.done_at && !more_to_come && (fresh.length || live.rounds.some((r) => r.kind === 'ideas'))) {
      live.more_ideas.done_at = nowIso();
      delete live.started['more-ideas'];
      for (const a of live.actions) if (a.type === 'more_ideas') a.status = 'done';
    }
    // Nothing has been built on it yet, so what is in the folder now is where it starts (it may have been captured again since).
    if (!live.open_round) for (const t of found) if (!fresh.includes(t) && live.rounds.filter((r) => r.targets.includes(t.id)).length === 1) put(t.dir, roundDir(gate, versionRound(live, t.id).id, t.id));
    for (const t of fresh) put(t.dir, workDir(gate, t.id), { whole: true });
    said.push(`${gate} (${mode}): ${plural(live.targets.length, 'design')}${fresh.length && fresh.length < live.targets.length ? `, ${fresh.length} new` : ''}, version ${live.rounds.at(-1).id}`);
  }, { create: () => newLive(gate, mode) });
  // The gate before this one is over, so nobody waits on it any more.
  const before = EARLIER[gate];
  const past = before && readLive(LAB, before);
  if (past && !past.closed_at) { // what they wrote there and nobody has read yet is read here
    const asked = new Set(Object.keys(past.reading)), here = feedbackNow(LAB, gate).notes, left = feedbackNow(LAB, before, past).notes.filter((n) => !here.some((h) => h.from === before && h.was === n.id)).filter((n) => asked.has(n.id) || unreadNotes(LAB, before, 0, past).some((u) => u.id === n.id)).filter((n) => !targetOf(past, n.about?.direction) || found.some((t) => t.id === n.about.direction));
    for (const n of left) addNote(gate, { from: before, was: n.id, about: n.about ?? {}, kind: n.kind ?? 'note', text: n.text ?? '', ...(n.crop ? { crop: n.crop } : {}), ...(n.choice ? { choice: n.choice } : {}) });
    if (left.length) said.push(`${plural(left.length, 'note')} from ${before} nobody had read: read here`);
  }
  if (past) update(LAB, before, (live) => { live.closed_at ??= nowIso(); live.started = {}; for (const a of live.actions) if (a.status === 'pending') a.status = 'done'; });
  console.log(said.join('\n'));
  console.log(`Now keep this running in the background: ${cmd('wait', gate)}`);
}
// Asked of every design, and built before these were there.
function alsoIn(live, e, targets) {
  const names = targets.map((t) => t.name).join(', ');
  addEntry(live, { notes: e.notes, said: e.said, heard: `The same in ${targets.length > 1 ? 'the new ones' : `“${names}”`}: ${e.heard}`, intent: e.intent, reach: e.reach, route: e.route, rule: e.rule, source: e.source, task: `This is done in the other designs already. ${names} came later: see whether it is so there too, and do it if not. ${e.task}` });
}
// When the full prototypes were started from the live ones: the run files of the build say so. 0 when there are none.
function tookCopy(targets) {
  const dir = L('stages/runs'), files = existsSync(dir) ? readdirSync(dir).filter((n) => /^build-harden\..*json$/.test(n)).map((n) => ({ text: readFileSync(join(dir, n), 'utf8'), at: ms(tryJson(join(dir, n))?.made) || statSync(join(dir, n)).mtimeMs })) : [];
  const newest = targets.map((t) => Math.max(0, ...files.filter((f) => f.text.includes(t.id)).map((f) => f.at))).filter(Boolean);
  return newest.length ? Math.min(...newest) : 0;
}
// What the owner said at the gate before counts here too. They shouldn't have to say it again.
function carryOver(live, gate, fresh, said) {
  const from = EARLIER[gate], old = from && readLive(LAB, from);
  if (!old) return;
  const mine = (target) => !target || fresh.some((t) => t.id === target), name = (id) => (id.includes(':') ? id : `${from}:${id}`);
  live.earlier = { gate: from, turned_down: turnedDown(old).slice(-40), entries: [...(old.earlier?.entries ?? []), ...old.entries.filter((e) => !e.misheard).map((e) => ({ id: name(e.id), said: e.said, heard: e.heard, status: e.status, rule: e.rule, target: e.target }))] };
  live.stop_asking = old.stop_asking.map((s) => ({ ...s, entry: s.entry ? name(s.entry) : null }));
  for (const d of old.dont_undo) { const e = entryOf(old, d.entry); if (mine(e?.target)) live.dont_undo.push({ id: nextId(live, 'dont', 'd'), text: d.text, entry: d.entry ? name(d.entry) : null, round: null }); }
  if (from === 'gate-live') { live.phase = old.skip_look ? 'look' : old.phase; live.flow_approved_at = old.flow_approved_at; }
  // Built on the prototype after the full one was started from it: that may have missed it.
  const since = tookCopy(fresh) || ms(old.began?.['one-check'] ?? old.started?.['one-check']), late = (e) => e.status === 'done' && e.round && since && ms(e.done_at) > since;
  const left = old.entries.filter((e) => (['queued', 'building'].includes(e.status) || (late(e) && !e.undoes && !e.brings_back)) && mine(e.target) && !e.dropped && !e.goes_to && !setOf(old, e.option)?.look)
    .sort((a, b) => late(a) - late(b)); // still waiting before built already
  for (const e of left) {
    const set = setOf(old, e.option), opt = set?.options.find((o) => o.key === set.choice), doubt = e.route === 'options' && !opt; // versions nobody has chosen from yet are made again, from what is here now
    const task = late(e) && opt ? `The owner chose “${opt.name}”: ${e.changed.join('; ')}. It is in full in ${opt.dir}` : e.task;
    addEntry(live, { said: e.said, heard: e.heard, intent: e.intent, sure: e.sure, reach: e.reach, route: e.route === 'options' && !doubt ? 'build' : e.route, ...(doubt ? { question: e.question, ...(e.angles ? { angles: e.angles } : {}) } : {}), rule: e.rule, target: e.target, source: e.source, from: name(e.id), task: doubt ? task : `Asked for before this gate. See whether it is there already, and finish it if not: ${task}` });
  }
  // Undone, or brought back, on the prototype after the full one was started from it.
  if (since) for (const t of fresh.filter((x) => targetOf(old, x.id))) {
    const then = old.rounds.findLast((r) => r.targets.includes(t.id) && ms(r.at) <= since), was = holdsOf(then, t.id), is = holdsOf(versionRound(old, t.id), t.id), full = snapshotOf(old, versionRound(old, t.id), t.id);
    const round = (id) => roundOf(old, id), what = (r) => r.changed.join('; ') || r.title;
    for (const r of was.filter((id) => !is.includes(id)).map(round).filter((r) => r && r.kind !== 'restore')) { left.push(r); addEntry(live, { source: 'undo', intent: 'undo', target: t.id, heard: `Take out “${r.title}” here too`, task: `The owner took this out of the prototype after this one was started from it: ${what(r)}. Take it out here too, on every screen, and keep the rest. The prototype without it is in ${full}` }); }
    for (const r of is.filter((id) => !was.includes(id)).map(round).filter((r) => r && r.kind !== 'restore' && (ms(r.at) <= since || !r.entries.length))) { left.push(r); addEntry(live, { source: 'undo', intent: 'undo', target: t.id, heard: `Bring in “${r.title}” here too`, task: `This came into the prototype, or came back, after this one was started from it: ${what(r)}. Bring it in here too. The prototype with it is in ${full}` }); }
  }
  if (left.length) said.push(`${plural(left.length, 'thing')} asked for at ${from} still to do: they come first`);
}

/* ---- listening ---- */

function listen(gate, settle) {
  must(gate);
  let batch = null, brief = null;
  update(LAB, gate, (live) => {
    dropOrphans(LAB, gate, live);
    const notes = unreadNotes(LAB, gate, settle, live);
    if (!notes.length) return;
    batch = ++live.counters.batch;
    for (const n of notes) live.reading[n.id] = { batch, updated_at: n.updated_at ?? null, hash: n.hash, at: nowIso() };
    const rules = readRules(LAB).rules, about = (e) => ({ id: e.id, said: e.said, heard: e.heard, status: e.status });
    brief = {
      batch, gate, mode: live.mode, phase: live.phase, out_file: L(`${listened(gate)}/heard/${batch}.json`),
      notes: notes.map((n) => ({
        id: n.id, text: n.text ?? '', kind: n.kind ?? 'note', about: n.about ?? {}, crop: n.crop ? L(n.crop) : null, ...(n.choice ? { choice: n.choice } : {}), ...(n.question ? { question: n.question } : {}), ...(n.voice?.trail?.length ? { trail: n.voice.trail } : {}),
        ...(n.was_heard ? { was_heard: { heard: n.was_heard.heard, words: n.was_heard.words, ...(n.was_heard.others?.length ? { others_heard_right: n.was_heard.others } : {}) } } : {}),
        ...(n.edited ? { edited: true, heard_before: live.entries.filter((e) => e.notes.includes(n.id) && !e.dropped).map((e) => ({ ...about(e), replaces: [...live.entries.filter((x) => x.replaced_by === e.id).map((x) => x.id), ...(live.replaced ?? []).filter((d) => d.by === e.id).map((d) => d.id)] })) } : {}),
      })),
      targets: live.targets, screens: live.targets.flatMap((t) => screensOf(LAB, t.dir).map((s) => ({ target: t.id, ...s }))),
      rules: rules.filter((r) => r.on !== false).map(checkedRule), rules_off: rules.filter((r) => r.on === false).map((r) => ({ id: r.id, text: r.text })),
      record: [...(live.earlier?.entries ?? []).map(({ id, said, heard, status }) => ({ id, said, heard, status })), ...live.entries.filter((e) => !e.misheard).map(about)].slice(-40),
      dont_undo: live.dont_undo, stop_asking: live.stop_asking, rounds: live.rounds.filter((r) => r.kind !== 'start').map((r) => ({ id: r.id, title: r.title, changed: r.changed, undone: r.undone })).slice(-20),
      options: live.options.filter((s) => s.status === 'ready').map((s) => ({ id: s.id, question: s.question, target: s.target, options: s.options.map(({ key, name, gives_up }) => ({ key, name, gives_up })) })),
    };
    mkdirSync(join(liveDir(LAB, gate), 'heard'), { recursive: true });
    writeJson(join(liveDir(LAB, gate), 'briefs', `listen-${batch}.json`), brief);
  });
  if (!batch) return console.log('Nothing new to read.');
  console.log(`${listened(gate)}/briefs/listen-${batch}.json\n\nSend this to the listener:\n\n${listenerMessage(gate, batch)}`);
}

const INTENTS = ['change', 'doubt', 'rule', 'keep', 'question', 'answer', 'fact', 'approve', 'undo', 'stop_asking', 'other'];
const ROUTES = ['build', 'options', 'rule', 'answer', 'record'];
const letters = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Everything that doesn't fit, so the listener can put it right in one go.
function heardProblems(live, doc, brief) {
  const out = [], bad = (t) => out.push(t), entries = Array.isArray(doc?.entries) ? doc.entries : null;
  if (!entries) return ['It needs "entries": a list.'];
  const known = new Set(brief.notes.map((n) => n.id)), words = Object.fromEntries(brief.notes.map((n) => [n.id, n])), screens = new Set(brief.screens.map((s) => s.id));
  const rules = new Set([...brief.rules, ...(brief.rules_off ?? [])].map((r) => r.id)), past = new Set([...(live.earlier?.entries ?? []).map((e) => e.id), ...live.entries.map((e) => e.id)]);
  const rows = (k) => (doc[k] == null ? [] : Array.isArray(doc[k]) ? doc[k] : (bad(`"${k}" has to be a list.`), []));
  const pointed = (k) => rows(k).forEach((r, i) => { if (!Number.isInteger(r?.entry) || !entries[r.entry]) bad(`${k}[${i}].entry has to be the position of one of the entries, from 0.`); });
  const withRule = new Set(rows('rules').map((r) => r?.entry));
  entries.forEach((e, i) => {
    const at = `entries[${i}]`;
    if (!e || typeof e !== 'object') return bad(`${at} isn't an object.`);
    const notes = Array.isArray(e.notes) ? e.notes : [];
    if (!notes.length) bad(`${at}.notes names no note. Every entry comes from at least one.`);
    for (const n of notes) if (!known.has(n)) bad(`${at}.notes: there is no note ${JSON.stringify(n)} in this brief.`);
    if (typeof e.said !== 'string' || (!e.said.trim() && notes.some((n) => words[n]?.text.trim()))) bad(`${at}.said is empty. It holds the owner's own words.`);
    else {
      const all = letters(notes.map((n) => `${words[n]?.text ?? ''} ${words[n]?.was_heard?.words ?? ''}`).join(' '));
      if (all) for (const piece of e.said.split(/…|\.\.\.|\(marked: [^)]*\)|\n|\s\/\s/)) if (letters(piece) && !all.includes(letters(piece))) { bad(`${at}.said isn't what the owner wrote: “${short(piece, 60)}”. Copy their words exactly.`); break; }
    }
    if (!String(e.heard ?? '').trim()) bad(`${at}.heard is empty. The owner reads it.`);
    else if (wordsIn(e.heard) > 30) bad(`${at}.heard has ${wordsIn(e.heard)} words; at most 25.`);
    if (!INTENTS.includes(e.intent)) bad(`${at}.intent is one of ${INTENTS.join(', ')}.`);
    if (!['here', 'everywhere'].includes(e.reach)) bad(`${at}.reach is "here" or "everywhere".`);
    if (e.sure != null && typeof e.sure !== 'boolean') bad(`${at}.sure is true or false.`);
    if (!ROUTES.includes(e.route)) bad(`${at}.route is one of ${ROUTES.join(', ')}.`);
    if (['build', 'options', 'rule'].includes(e.route) && !String(e.task ?? '').trim()) bad(`${at}.task is empty. "${e.route}" needs one: what must be true afterwards.`);
    if (['answer', 'record'].includes(e.route) && !String(e.answer ?? '').trim()) bad(`${at}.answer is empty. "${e.route}" needs one: the owner reads it under their note.`);
    if (wordsIn(e.answer) > 50) bad(`${at}.answer has ${wordsIn(e.answer)} words; at most 40.`);
    if (e.route === 'options' && !String(e.question ?? '').trim()) bad(`${at}.question is empty. "options" needs one: what is being compared, up to 12 words.`);
    if (wordsIn(e.question) > 15) bad(`${at}.question has ${wordsIn(e.question)} words; at most 12.`);
    if (e.target != null && !targetOf(live, e.target)) bad(`${at}.target: there is no ${JSON.stringify(e.target)}. It is one of ${live.targets.map((t) => t.id).join(', ')}, or null for all.`);
    if (e.screens != null && !Array.isArray(e.screens)) bad(`${at}.screens has to be a list.`);
    else for (const s of e.screens ?? []) if (!screens.has(s)) bad(`${at}.screens: there is no screen ${JSON.stringify(s)}. Leave it out if you aren't sure.`);
    if (e.repeat_of != null && !rules.has(e.repeat_of) && !past.has(e.repeat_of)) bad(`${at}.repeat_of: there is no entry or rule ${JSON.stringify(e.repeat_of)}.`);
    for (const r of [].concat(e.replaces ?? [])) {
      if (![...brief.dont_undo, ...live.dont_undo].some((d) => d.id === r) && !past.has(r) && !rules.has(r)) bad(`${at}.replaces: there is no don't-undo line, entry or rule ${JSON.stringify(r)}.`);
      else if (r === e.repeat_of) bad(`${at} can't both repeat ${r} and replace it.`);
    }
    if ((e.route === 'rule' || e.intent === 'rule') && !withRule.has(i) && !rules.has(e.repeat_of) && !entryOf(live, e.repeat_of)?.rule) bad(`${at} is a rule, so "rules" needs an item with "entry": ${i} (or repeat_of names the rule).`);
  });
  for (const k of ['rules', 'keep', 'stop_asking']) pointed(k);
  rows('rules').forEach((r, i) => {
    if (!String(r?.text ?? '').trim()) bad(`rules[${i}].text is empty.`); else if (wordsIn(r.text) > 15) bad(`rules[${i}].text has ${wordsIn(r.text)} words; at most 12.`);
    const c = badCheck(r?.check); if (c) bad(`rules[${i}].check ${c}.`);
    if (r?.replaces != null && !rules.has(r.replaces)) bad(`rules[${i}].replaces: there is no rule ${JSON.stringify(r.replaces)}.`);
  });
  rows('keep').forEach((k, i) => { if (!String(k?.text ?? '').trim()) bad(`keep[${i}].text is empty.`); });
  rows('stop_asking').forEach((k, i) => { if (!String(k?.kind ?? '').trim()) bad(`stop_asking[${i}].kind is empty.`); });
  rows('choose').forEach((c, i) => { const s = brief.options.find((x) => x.id === c?.option); if (!s) bad(`choose[${i}].option: there is nothing to choose between called ${JSON.stringify(c?.option)}.`); else if (c.choice !== 'now' && !s.options.some((x) => x.key === c.choice)) bad(`choose[${i}].choice is now, ${s.options.map((x) => x.key).join(' or ')}.`); });
  rows('undo').forEach((u, i) => { if (!roundOf(live, u?.round)) bad(`undo[${i}].round: there is no round ${JSON.stringify(u?.round)}.`); });
  const covered = new Set(entries.flatMap((e) => (Array.isArray(e?.notes) ? e.notes : [])));
  for (const n of known) if (!covered.has(n)) bad(`Note ${n} (“${short(words[n].text, 50)}”) isn't in any entry. Every note gets one, even when there is nothing to do.`);
  return out;
}

function heard(gate, file) {
  const live0 = must(gate);
  if (!file) fail(`usage: ${cmd('heard', gate, `${listened(gate)}/heard/<n>.json`)}`, 2);
  const path = [resolve(LAB, file), resolve(file)].find((p) => existsSync(p)) ?? fail(`There's no ${file}.`);
  let doc = null, broken = null;
  try { doc = readJson(path); } catch (e) { broken = `It isn't JSON: ${e.message}`; }
  // The file's name is the one `next` goes by; the number inside is the listener's own.
  const waits = (n) => Object.values(live0.reading).some((r) => r.batch === n), named = Number(/(\d+)\.json$/.exec(path)?.[1]), batch = waits(named) ? named : Number(doc?.batch ?? named), mineNow = waits(batch);
  if (!mineNow) return console.log(`Nobody is waiting for ${file}: it was taken in already, or the notes went to the listener again. Nothing to do.`);
  const brief = readJson(join(liveDir(LAB, gate), 'briefs', `listen-${batch}.json`));
  const problems = broken ? [broken] : heardProblems(live0, doc, brief);
  if (problems.length) {
    update(LAB, gate, (live) => { (live.refused ??= {})[batch] = stamp(path); });
    fail(`${rel(path)} doesn't fit yet. Send this to the listener, word for word:\n\nPut these right and write ${path} again:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  }
  const log = [], facts = []; let moved = false;
  update(LAB, gate, (live, put) => {
    const P = (t) => plain(LAB, live, t), done = [], batchNotes = new Set(brief.notes.map((n) => n.id)), edited = new Set(brief.notes.filter((n) => n.edited).map((n) => n.id));
    const there = new Set(feedbackNow(LAB, gate, live).notes.map((n) => n.id)), noteOf = Object.fromEntries(brief.notes.map((n) => [n.id, n]));
    // An edited note is a new reading of it: what was still waiting to be built from the old words goes.
    const old = live.entries.filter((e) => e.status === 'queued' && e.source === 'owner' && !e.undoes && !e.goes_to && !e.brings_back && !e.merge && e.notes.length && e.notes.every((n) => edited.has(n)));
    live.entries = live.entries.filter((e) => !old.includes(e));
    if (old.length) rulesBack(LAB, live, old);
    doc.entries.forEach((e, i) => {
      const synthetic = e.notes.every((n) => /^words-/.test(n));
      const here = e.reach === 'here' && !e.target ? targetOf(live, noteOf[e.notes[0]]?.about?.direction)?.id : null;
      const everywhere = e.route === 'rule' || e.reach === 'everywhere';
      const repeat = e.repeat_of ?? null, past = entryOf(live, repeat) ?? live.earlier?.entries.find((x) => x.id === repeat) ?? null;
      const doneNow = ['answer', 'record'].includes(e.route);
      const x = addEntry(live, {
        notes: synthetic ? [] : e.notes, said: e.said, heard: P(e.heard), intent: e.intent, reach: everywhere ? 'everywhere' : e.reach, sure: e.sure ?? true, route: e.route, task: e.task ?? '',
        target: e.route === 'rule' ? null : e.target ?? here ?? (live.targets.length === 1 ? live.targets[0].id : null), screens: e.screens ?? [], answer: P(e.answer ?? null), assumed: P(e.assumed ?? null), repeat_of: repeat,
        ...(e.question ? { question: P(e.question) } : {}), status: doneNow ? 'answered' : 'queued', done_at: doneNow ? nowIso() : null,
      });
      done[i] = x;
      if (past) past.repeats = (past.repeats ?? 0) + 1;
      const ruleId = /^rule-/.test(repeat ?? '') ? repeat : past && !putsBack(past) ? past.rule : null;
      if (ruleId) { x.rule = ruleId; updateRules(LAB, (d) => { const r = d.rules.find((y) => y.id === ruleId); if (r) { r.repeats = (r.repeats ?? 0) + 1; r.on = true; r.off_at = null; } }); }
      for (const r of [].concat(e.replaces ?? [])) { replaceWith(LAB, live, r, x); log.push(`${x.id} takes the place of ${r}`); }
      if (e.intent === 'fact') facts.push(x.heard);
      // About colour or type before the design system is on: the look round answers it.
      if (e.intent === 'change' && e.route === 'record' && live.mode === 'rounds' && live.phase === 'flow') x.for_look = true;
      if (e.intent === 'approve' && x.sure && live.mode === 'rounds' && !live.flow_approved_at) { actIn(LAB, live, put, { type: 'approve_flow' }); log.push('The owner approved the flow'); }
      log.push(`${x.id} ${x.status === 'answered' ? 'answered' : x.route}: ${x.heard}${repeat ? `  (said before: ${repeat})` : ''}`);
    });
    for (const r of doc.rules ?? []) {
      const e = done[r.entry];
      if (e.rule && e.repeat_of) continue; // said before, so it is that rule
      const rule = updateRules(LAB, (d) => {
        const made = addRule(d, { text: P(r.text), why: r.why ?? null, said: e.said, from: { gate, note: e.notes[0] ?? null, entry: e.id }, check: r.check ?? null, replaces: r.replaces ?? null });
        if (made.from?.gate === gate && old.some((x) => x.id === made.from.entry)) made.from.entry = e.id; // the same rule, from the same note in its new words
        return structuredClone(made);
      });
      if (r.replaces && r.replaces !== rule.id) replaceWith(LAB, live, r.replaces, e);
      e.rule = rule.id; log.push(`${rule.id}: ${rule.text}`);
    }
    if (old.length) rulesGone(LAB, live, old); // unless the new words ask for it again
    for (const k of doc.keep ?? []) live.dont_undo.push({ id: nextId(live, 'dont', 'd'), text: P(k.text), entry: done[k.entry].id, round: null });
    for (const s of doc.stop_asking ?? []) live.stop_asking.push({ kind: s.kind, since: nowIso(), entry: done[s.entry].id });
    // The rest is what a button would have done. The owner may have pressed it meanwhile, so a "no" here is fine.
    const press = (action, from) => { try { const a = actIn(LAB, live, put, action, from); moved ||= !!a.made; log.push(`${action.type}: ${a.made ?? a.queued ?? 'done'}`); } catch (e) { if (!(e instanceof LiveError)) throw e; log.push(`${action.type}: ${e.message}`); } };
    const about = (intent) => { const e = done.find((x) => x.intent === intent); return e ? { notes: e.notes, said: e.said } : {}; };
    for (const c of doc.choose ?? []) press({ type: 'choose', option: c.option, choice: c.choice, words: c.words ?? null });
    for (const u of doc.undo ?? []) press({ type: 'undo', round: u.round }, about('undo'));
    for (const n of batchNotes) {
      const r = live.reading[n];
      if (r?.batch !== batch) continue;
      if (!/^words-/.test(n)) live.heard[n] = { updated_at: r.updated_at, hash: r.hash, batch };
      delete live.reading[n];
      if (!(live.again[n]?.at > r.at)) delete live.again[n]; // "that's not what I meant" about something else in it, while it was being read
      if (there.has(n)) delete live.chat[n];
    }
    delete live.refused?.[batch];
  });
  if (moved) refreshGate(LAB, gate, { wait: true });
  console.log(log.join('\n'));
  if (facts.length) console.log(`\nFacts the brief should hold from now on (RUNBOOK.md, "What the owner says, and where it goes"):\n${facts.map((f) => `- ${f}`).join('\n')}`);
}

/* ---- a round ---- */

const leftFor = (live, targets) => (live.leftovers ?? []).filter((f) => targets.includes(f.target));
const lab_ = (text) => String(text ?? '').replace(/(^|[\s(:])stages\//g, `$1${LAB}/stages/`); // agents get whole paths

// A round's designs before and after it, in full.
const beside = (live, r) => Object.fromEntries(r.targets.map((t) => [t, { before: L(snapshotOf(live, lastBefore(live, r, t), t)), after: L(snapshotOf(live, r, t)) }]));
function writeRoundBrief(live, extra = {}) {
  const o = live.open_round, gate = live.gate, set = o.option ? setOf(live, o.option) : null, chosen = set?.options.find((x) => x.key === set.choice), rules = activeRules(LAB);
  const notes = Object.fromEntries(feedbackNow(LAB, gate, live).notes.map((n) => [n.id, n]));
  const first = (id) => entryOf(live, id) ?? live.earlier?.entries.find((e) => e.id === id) ?? rules.find((r) => r.id === id);
  const brief = {
    round: o.id, kind: o.kind, gate, mode: live.mode, phase: live.phase, base: o.base,
    targets: o.targets.map((t) => ({ id: t, name: targetOf(live, t).name, work_dir: L(workDir(gate, t)) })),
    entries: o.entries.map((id) => entryOf(live, id)).filter((e) => !e.dropped).map((e) => ({
      id: e.id, said: e.said, heard: e.heard, task: lab_(e.task) || (e.for_look ? 'They said this about the look before the design system was on. This round answers it.' : ''), target: e.target, screens: e.screens, reach: e.reach, rule: putsBack(e) ? null : e.rule, repeat_of: e.repeat_of,
      ...(e.undoes || e.brings_back ? { snapshots: beside(live, roundOf(live, e.undoes ?? e.brings_back)) } : {}),
      ...(e.repeat_of ? {
        said_twice: `The owner had to say this twice. That is the lab's mistake, not theirs. The first time: “${first(e.repeat_of)?.said || first(e.repeat_of)?.text || first(e.repeat_of)?.heard || ''}”. Fix every place it applies to, not only the one they point at now, and give why_missed in round.json: one honest line for the owner. The round isn't taken without it.`,
      } : {}),
      ...(e.assumed ? { assumed: e.assumed } : {}),
      ...(e.notes.length ? { notes: e.notes.map((n) => notes[n]).filter(Boolean).map((n) => ({ text: n.text ?? '', kind: n.kind ?? 'note', about: n.about ?? {}, crop: n.crop ? L(n.crop) : null })) } : {}),
    })),
    rules: rules.map(checkedRule), dont_undo: live.dont_undo.map(({ id, text }) => ({ id, text })), turned_down: turnedDown(live), leftovers: leftFor(live, o.targets),
    ...(chosen ? { option: { dir: L(chosen.dir), name: chosen.name, words: set.words, ...(o.from_option ? { already_in_work_dir: true } : {}) } } : {}),
    ...(o.kind === 'look' && hasDs() ? { ds_dir: dsDir } : {}),
    ...extra,
  };
  const p = join(liveDir(LAB, gate), 'briefs', `${o.id}.json`);
  writeJson(p, brief);
  return p;
}

// An undo or a restore pressed while a round was open: nothing is open now, so the exact old version goes back
// without a builder, whenever nothing has been built on it since.
function catchUp(gate) {
  const live = readLive(LAB, gate), said = [];
  if (live.open_round) return said;
  for (const e of live.entries.filter((x) => x.status === 'queued' && (x.goes_to || x.undoes || x.brings_back))) {
    try {
      update(LAB, gate, (doc, put) => {
        const x = entryOf(doc, e.id);
        if (doc.open_round || x.status !== 'queued') return;
        const { goes_to, undoes } = x, back = goes_to ?? x.brings_back;
        Object.assign(x, { goes_to: null, undoes: null, brings_back: null });
        let a;
        try { a = actIn(LAB, doc, put, back ? { type: 'restore', round: back, target: x.target } : { type: 'undo', round: undoes }); } catch (err) {
          if (!(err instanceof LiveError)) throw err;
          return void Object.assign(x, { status: 'done', done_at: nowIso(), changed: ['It was like that already'] });
        }
        if (!a.made) throw new LiveError('for the builder'); // something was built on it: nothing here is kept
        doc.actions.pop();
        Object.assign(x, { status: 'done', done_at: nowIso(), round: a.made, changed: roundOf(doc, a.made).changed });
        said.push(roundOf(doc, a.made).title);
      });
    } catch (err) { if (!(err instanceof LiveError)) throw err; }
  }
  if (said.length) refreshGate(LAB, gate, { wait: true });
  return said;
}

function open(gate, wanted, kind) {
  const live0 = must(gate);
  if (live0.open_round) fail(`${live0.open_round.id} is still open. Finish it (${cmd('next', gate)}), or drop it (${cmd('abandon', gate)}).`);
  if (!['change', 'look'].includes(kind)) fail('--kind is change or look', 2);
  const said = catchUp(gate);
  let path = null, id = null, targets = null;
  update(LAB, gate, (live, put) => {
    if (live.open_round) fail(`${live.open_round.id} was opened meanwhile.`);
    dropOrphans(LAB, gate, live);
    let list = queuedBuild(live, wanted ? new Set() : heldEntries(LAB, gate, live));
    if (wanted) { const wrong = wanted.filter((w) => !list.some((e) => e.id === w)); if (wrong.length) fail(`Not waiting to be built: ${wrong.join(', ')}. Waiting: ${list.map((e) => e.id).join(', ') || 'nothing'}.`); list = list.filter((e) => wanted.includes(e.id)); }
    const merge = list.find((e) => e.merge), set = merge && setOf(live, merge.merge);
    list = list.filter((e) => !e.merge || e === merge); // one chosen version a round: bringing in two at once is how things get lost
    if (set?.look) kind = 'look';
    if (kind === 'look') list = uniq([...list, ...live.entries.filter((e) => e.for_look && e.status === 'answered')]);
    if (!list.length && kind !== 'look') return;
    if (kind === 'look' && !hasDs() && !set) fail('There is no design system in stages/F3/ds/ yet. Copy it there first, or let the owner choose a look: ' + cmd('options', gate, 'look --count 3'));
    id = `r${String(++live.counters.round).padStart(2, '0')}`;
    targets = kind === 'look' ? live.targets.map((t) => t.id) : targetsOf(live, list);
    if (kind === 'look') delete live.started['design-system']; // from here the round says how far it is
    const base = live.rounds.at(-1).id, fromOption = set && versionRound(live, set.target).id === set.base ? set.options.find((o) => o.key === set.choice) : null;
    live.open_round = {
      id, base, kind: kind === 'look' ? 'look' : set ? 'options' : 'change', entries: list.map((e) => e.id), targets, fixes: 0, started_at: nowIso(), stale: false,
      sent_at: nowIso(), bases: Object.fromEntries(targets.map((t) => [t, versionRound(live, t).id])), ...(set ? { option: set.id, from_option: !!fromOption } : {}),
    };
    for (const e of list) Object.assign(e, { was: e.status, status: 'building', round: id });
    for (const t of targets) put(fromOption && set.target === t ? fromOption.dir : targetOf(live, t).dir, workDir(gate, t), { whole: true });
    path = writeRoundBrief(live);
  });
  if (said.length) console.log(`Done without the builder: ${said.join('; ')}`);
  if (!path) return console.log('Nothing to send: there is nothing waiting to be built.');
  console.log(`${rel(path)}\n\nSend this to the builder:\n\n${builderMessage(gate, id, targets)}`);
}

// Move the open round onto the version the owner has now. The builder's own copy stays beside it.
function rebaseRound(gate) {
  let message = null;
  update(LAB, gate, (live, put) => {
    const o = live.open_round ?? fail('No round is open.');
    const moved = o.targets.filter((t) => versionRound(live, t).id !== o.bases[t]), why = moved.map((t) => { const r = versionRound(live, t); return `${targetOf(live, t).name}: “${r.title}”`; }).join('; ');
    for (const t of moved) put(targetOf(live, t).dir, workDir(gate, t), { whole: true, keep_old: true });
    Object.assign(o, { base: live.rounds.at(-1).id, bases: Object.fromEntries(o.targets.map((t) => [t, versionRound(live, t).id])), stale: false, from_option: false, sent_at: nowIso(), checked: null, checking: false, fixes: 0,
      seen: Object.fromEntries(o.targets.filter((t) => !moved.includes(t)).map((t) => [t, null])) });
    writeRoundBrief(live, { rebased: { why: `While you were working, the owner went to another version (${why}).`, your_copy: Object.fromEntries(moved.map((t) => [t, L(`${workDir(gate, t)}/scratch/before`)])) } });
    message = builderMessage(gate, o.id, o.targets, `While you were working, the owner went to another version (${why || 'see the brief'}). Your round is now ${o.id}, on top of that version: work_dir holds a clean copy of it, and what you had built is in scratch/before inside work_dir. Read the files again, bring your changes for each entry over from there, and leave everything else as it is now. `);
  });
  return message;
}

const runTool = (script, args, minutes = 5) => new Promise((done) => {
  const p = spawn(process.execPath, [L(`tools/${script}`), ...args], { cwd: LAB, timeout: minutes * 60e3 });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('error', (e) => done({ code: 1, out: e.message })); p.on('exit', (code) => done({ code: code ?? 1, out }));
});
const isStates = (dir) => existsSync(join(dir, 'states.json'));
const pictures = (dir) => tryJson(join(dir, 'captures/manifest.json'), []);
// New pictures of some screens. false when this computer can't take them: the design itself is still fine to show.
async function capture(dir, screens, { dark, all = false } = {}) {
  if (!all && !screens.length) return { ok: true, out: '' };
  if (process.env.LIVE_NO_CAPTURE === '1') return { ok: false, out: 'turned off' };
  const list = Array.isArray(pictures(dir)) ? pictures(dir) : [];
  const args = [isStates(dir) ? 'states' : 'frames', dir, ...(all ? [] : ['--only', screens.join(',')]), ...(isStates(dir) && (dark ?? list.some((c) => c.theme === 'dark')) ? ['--dark'] : []), ...(isStates(dir) && list.some((c) => c.profile) ? ['--profiles'] : [])];
  const r = await runTool('capture.mjs', args);
  return { ok: r.code === 0, out: r.out, errors: /capture error\(s\):\n([\s\S]*)/.exec(r.out)?.[1]?.trim().split('\n').map((l) => l.replace(/^\s*-\s*/, '')) ?? [] };
}
const reports = (live) => Object.fromEntries(live.open_round.targets.map((t) => { const p = roundFile(live.gate, t); try { return [t, existsSync(p) ? readJson(p) : null]; } catch (e) { return [t, { broken: e.message }]; } }));
const changedIn = (r) => (Array.isArray(r?.changed_screens) ? uniq(r.changed_screens.filter((s) => typeof s === 'string')) : []);
const plainId = (id) => String(id ?? '').replace(/--.*$/, '').replace(/-dark$/, '');

async function check(gate) {
  const live = must(gate), o = live.open_round ?? fail('No round is open, so there is nothing to check.');
  const stamps = stampsOf(live), rep = reports(live);
  if (!Object.values(stamps).some(Boolean)) fail(`The builder hasn't written round.json yet. Wait for it: ${cmd('wait', gate)}`);
  update(LAB, gate, (d) => { if (d.open_round?.id === o.id) d.open_round.checking = true; });
  const look = o.kind === 'look', allowed = look ? 2 : 1, findings = [], notes = [];
  await Promise.all(o.targets.map(async (t) => {
    const dir = L(workDir(gate, t)), known = new Set(screensOf(LAB, workDir(gate, t)).map((s) => s.id)), changed = changedIn(rep[t]).map(plainId), screens = look ? [...known] : uniq(changed);
    const at = { target: t };
    for (const s of screens) if (isStates(dir) && !known.has(s)) findings.push({ ...at, screen: s, check: 'round', detail: `changed_screens names "${s}", which isn't in states.json` });
    const real = isStates(dir) ? screens.filter((s) => known.has(s)) : screens;
    if (!real.length) return;
    const shot = await capture(dir, real, { all: look, ...(look || live.phase === 'look' ? { dark: true } : {}) });
    const unknown = /has no (?:state|frame) (.+?)\. It has/.exec(shot.out)?.[1];
    if (unknown) { findings.push({ ...at, screen: null, check: 'round', detail: `changed_screens names ${unknown}, which isn't there` }); return; }
    if (!shot.ok && !shot.errors?.length) { notes.push(`No new pictures of ${targetOf(live, t).name}: ${short(shot.out.trim().split('\n').pop(), 160)}`); return; }
    for (const e of shot.errors ?? []) findings.push({ ...at, screen: real.find((s) => e.startsWith(s)) ?? null, check: 'capture', detail: e });
    const mineNow = (f) => look || real.includes(plainId(f));
    for (const q of tryJson(join(dir, 'captures/qa.json'), [])) if (mineNow(q.id)) findings.push({ ...at, screen: q.id, check: q.kind, detail: q.kind === 'no-label' ? `a control with no label: ${q.html}` : q.kind === 'unreadable' ? `"${q.text}" can't be read, contrast ${q.contrast}:1` : q.axis === 'page' ? `the page is ${q.by_px}px wider than the screen` : `"${q.text}" runs ${q.by_px}px out of its box` });
    rmSync(join(dir, 'craft-check.json'), { force: true });
    const craft = await runTool('craft.mjs', ['check', dir, '--screens', real.join(','), '--no-jev', '--round', '0', ...(look || live.phase === 'look' ? ['--dark'] : [])]);
    const res = tryJson(join(dir, 'craft-check.json'));
    if (!res) { notes.push(`The checks didn't run on ${targetOf(live, t).name}: ${short(craft.out.trim().split('\n').pop(), 160)}`); return; }
    for (const f of res.to_fix ?? []) if (mineNow(f.frame)) findings.push({ ...at, screen: f.frame, check: f.check, detail: f.detail ?? '', ...(f.text ? { text: short(f.text, 120) } : {}), ...(f.sel ? { sel: f.sel } : {}), ...(f.rule ? { rule: f.rule } : {}) });
  }));
  // Checking takes a while: if the builder wrote again meanwhile, this was about something else.
  const sendBack = findings.length && o.fixes < allowed;
  const held = update(LAB, gate, (d) => {
    const x = d.open_round;
    if (x?.id !== o.id) return false;
    x.checking = false;
    if (!same(stampsOf(d), stamps)) return false;
    if (sendBack) Object.assign(x, { fixes: x.fixes + 1, checked: null, sent_at: nowIso(), seen: Object.fromEntries(uniq(findings.map((f) => f.target)).map((t) => [t, stamps[t]])) });
    else Object.assign(x, { checked: { at: stamps, result: findings.length ? 'left' : 'clean' }, left: findings.slice(0, 30) });
    return true;
  });
  if (!held) return console.log(`Something changed while checking. Run ${cmd('next', gate)}.`);
  for (const n of notes) console.log(n);
  if (!findings.length) return console.log(`clean\nShow it: ${cmd('commit', gate)}`);
  const lines = findings.slice(0, 30).map((f) => `- ${o.targets.length > 1 ? `${f.target}, ` : ''}${f.screen ?? 'app'} [${f.check}]${f.rule ? ` (${f.rule})` : ''}: ${f.detail}${f.text && !String(f.detail).includes(f.text) ? ` “${f.text}”` : ''}`);
  if (sendBack) console.log(`${plural(findings.length, 'finding')}. Send this to the builder:\n\nFindings on the screens you just changed in round ${o.id}. Fix each with the smallest change, then write round.json again, last (${uniq(findings.map((f) => f.target)).map((t) => L(`${workDir(gate, t)}/round.json`)).join(', ')}).\n${lines.join('\n')}`);
  else console.log(`${plural(findings.length, 'finding')} left. It has been fixed once already, so commit anyway; the next round gets them.\n${lines.join('\n')}\nShow it: ${cmd('commit', gate)}`);
}

function roundProblems(live, rep) {
  const o = live.open_round, out = [], many = o.targets.length > 1, where = (t) => (many ? ` (${t})` : '');
  for (const [t, r] of Object.entries(rep)) {
    if (!r) continue;
    if (r.broken) { out.push(`round.json${where(t)} isn't JSON: ${r.broken}`); continue; }
    if (r.round && r.round !== o.id && !(o.aliases ?? []).includes(r.round)) out.push(`round.json${where(t)} is for ${r.round}, and this is ${o.id}. Is it the work in briefs/${o.id}.json? Then write "${o.id}".`);
    if (existsSync(L(`${roundDir(live.gate, versionRound(live, t).id, t)}/app/index.html`)) && !existsSync(L(`${workDir(live.gate, t)}/app/index.html`))) out.push(`app/index.html is gone${where(t)}.`);
    if (!hasDesign(L(workDir(live.gate, t)))) out.push(`There is no design left in the folder${where(t)}.`);
  }
  const there = Object.entries(rep).filter(([, r]) => r && !r.broken);
  if (!there.length && !out.length) out.push('There is no round.json.');
  if (there.length && !there.some(([, r]) => String(r.title ?? '').trim())) out.push('round.json has no title: 2 to 6 words, what is different.');
  for (const id of o.entries) {
    const e = entryOf(live, id), items = there.flatMap(([, r]) => (Array.isArray(r.entries) ? r.entries : []).filter((x) => x?.id === id)), done = items.filter((x) => x.done === true);
    if (e.dropped || !there.length) continue;
    if (!items.length) { out.push(`${id} (“${short(e.heard, 60)}”) isn't in round.json. Say for every entry whether it is done.`); continue; }
    if (!done.length) { if (!items.some((x) => String(x.why_not ?? '').trim())) out.push(`${id} isn't done and has no why_not: one plain line for the owner.`); continue; }
    if (!done.some((x) => (Array.isArray(x.changed) ? x.changed : [x.changed]).some((c) => String(c ?? '').trim()))) out.push(`${id} is done but "changed" is empty: 1 to 3 lines, what the owner will notice.`);
    if (e.repeat_of && !done.some((x) => String(x.why_missed ?? '').trim())) out.push(`${id} is something the owner had to say twice. It needs why_missed: one honest line on what the first fix missed. Make sure every place is fixed, not only this one.`);
  }
  return out;
}

async function commit(gate) {
  const live0 = must(gate), o0 = live0.open_round ?? fail(`No round is open. ${cmd('next', gate)}`);
  const staleExit = () => { const message = rebaseRound(gate); fail(`Not shown: the owner went to another version while this was being built. The round now starts from that version, and nothing the builder made is lost. Send this to the builder, then check and commit again when it has finished:\n\n${message}`, 3); };
  if (o0.stale) staleExit();
  if (o0.entries.every((id) => entryOf(live0, id).dropped) && o0.kind !== 'look') return abandon(gate, null); // all of it was called off
  const stamps = stampsOf(live0), rep = reports(live0), problems = roundProblems(live0, rep);
  if (problems.length) {
    update(LAB, gate, (d) => { if (d.open_round?.id === o0.id) Object.assign(d.open_round, { sent_at: nowIso(), checked: null, seen: stamps }); });
    fail(`Not shown yet. Send this to the builder, word for word:\n\nRound ${o0.id} can't be shown yet. Put this right, then write round.json again in ${o0.targets.map((t) => L(workDir(gate, t))).join(', ')}:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  }
  // Never show a new version beside old pictures of it.
  if (!(o0.checked && same(o0.checked.at, stamps))) await Promise.all(o0.targets.map((t) => { const known = new Set(screensOf(LAB, workDir(gate, t)).map((s) => s.id)); return capture(L(workDir(gate, t)), changedIn(rep[t]).map(plainId).filter((s) => known.has(s) || !known.size)); }));

  // What really differs, whatever the builder says it touched.
  const differs = new Set(o0.targets.filter((t) => !sameDesign(L(workDir(gate, t)), L(targetOf(live0, t).dir))));
  let round = null, stale = false, said = null;
  update(LAB, gate, (live, put) => {
    const o = live.open_round;
    if (!o || o.started_at !== o0.started_at) fail('The round was closed meanwhile.');
    if (o.stale) { stale = true; return; }
    const P = (t) => plain(LAB, live, String(t ?? '').trim()), there = Object.entries(rep).filter(([, r]) => r), entries = o.entries.map((id) => entryOf(live, id)), set = o.option ? setOf(live, o.option) : null;
    const undone = new Set(), brought = new Set(); let goes = null;
    for (const e of entries) {
      const items = there.flatMap(([t, r]) => (Array.isArray(r.entries) ? r.entries : []).filter((x) => x?.id === e.id).map((x) => ({ t, ...x }))), done = items.filter((x) => x.done === true);
      delete e.was;
      if (e.dropped) { // "that's not what I meant" came while it was being built
        e.status = 'undone';
        if (done.length) addEntry(live, { source: 'undo', intent: 'undo', ...(e.rule_off ? { rule: e.rule } : {}), target: e.target, screens: e.screens, heard: `Take out: ${short(e.heard, 100)}`, task: `The lab misread a note, or its rule was turned off, while round ${o.id} was being built. Take out only this part of that round: ${done.flatMap((x) => [].concat(x.changed ?? [])).join('; ') || e.task}. How it was before: ${o.targets.map((t) => snapshotOf(live, versionRound(live, t), t)).join(', ')}` });
        continue;
      }
      if (!done.length) { Object.assign(e, { status: 'blocked', round: null, why_blocked: P(items.find((x) => x.why_not)?.why_not), done_at: nowIso() }); continue; }
      const places = done.map((x) => x.places).filter(Number.isFinite), missed = done.find((x) => String(x.why_missed ?? '').trim())?.why_missed;
      Object.assign(e, { status: 'done', round: o.id, changed: uniq(done.flatMap((x) => [].concat(x.changed ?? [])).map(P).filter(Boolean)).slice(0, 5), places: places.length ? places.reduce((a, b) => a + b, 0) : null, done_at: nowIso(), ...(missed ? { why_missed: P(missed) } : {}) });
      if (e.for_look) e.answer = null;
      if (e.undoes) undone.add(e.undoes);
      if (e.brings_back) brought.add(e.brings_back);
      if (e.goes_to) goes = e.goes_to;
      const joined = live.targets.filter((t) => !o.targets.includes(t.id));
      if (!e.target && e.reach === 'everywhere' && joined.length) alsoIn(live, e, joined);
    }
    const targets = o.targets.filter((t) => differs.has(t) || changedIn(rep[t]).length);
    const did = entries.filter((e) => e.status === 'done');
    live.open_round = null;
    live.leftovers = [...(live.leftovers ?? []).filter((f) => !(targets.includes(f.target) && changedIn(rep[f.target]).map(plainId).includes(plainId(f.screen)))), ...(o.left ?? [])].slice(-30);
    if (set && did.some((e) => e.merge === set.id)) Object.assign(set, { status: 'chosen', done_at: nowIso() });
    else if (set) Object.assign(set, { status: 'dropped', done_at: nowIso() });
    if (!targets.length) { for (const e of did) e.round = null; said = did.length ? 'It was like that already, so there is no new version. The notes are answered.' : 'Nothing was built, so there is no new version. The owner sees why under their notes.'; return; }
    const titles = there.filter(([t]) => targets.includes(t)).map(([, r]) => String(r.title ?? '').trim()).filter(Boolean);
    const onlyUndo = did.length && did.every((e) => e.undoes) ? did : null, onlyBack = did.length === 1 && goes, onlyBrought = did.length && did.every((e) => e.brings_back) ? did[0].brings_back : null;
    const lose = set ? set.options.filter((x) => x.key !== set.choice).map((x) => x.name) : [];
    round = addRound(live, put, {
      closes: o.id, kind: onlyBack || onlyBrought ? 'restore' : onlyUndo ? 'undo' : o.kind, title: P(titles[0] ?? 'The changes you asked for'), entries: did.map((e) => e.id), changed: uniq(did.flatMap((e) => e.changed)).slice(0, 8),
      screens: Object.fromEntries(targets.map((t) => [t, changedIn(rep[t]).map(plainId)])), turned_down: [...lose, ...(set?.turned_down ?? []), ...[...undone].flatMap((id) => roundOf(live, id)?.changed ?? [])], ...(onlyUndo ? { undid: did[0].undoes } : {}), ...(onlyBack ? { restored: goes } : {}), ...(onlyBrought ? { restored: onlyBrought, brought_back: onlyBrought } : {}),
      from: Object.fromEntries(targets.map((t) => [t, workDir(gate, t)])),
      holds: Object.fromEntries(targets.map((t) => [t, [...brought].reduce((h, id) => holdsWith(live, h, roundOf(live, id), t), [...undone].reduce((h, id) => holdsWithout(live, h, roundOf(live, id), t), holdsOf(versionRound(live, t, goes), t)))])),
    });
    if (!round.changed.length) round.changed = [round.title];
    // What it had to choose between and wasn't told: the owner sees both, unless they're tired of being asked.
    const choice = there.flatMap(([t, r]) => (Array.isArray(r.choices) ? r.choices : []).map((c) => ({ t, ...c }))).find((c) => c.question && Array.isArray(c.between) && c.between.length > 1);
    if (choice && !live.stop_asking.length) addEntry(live, { source: 'lab', intent: 'doubt', sure: false, route: 'options', target: choice.t, screens: choice.state ? [choice.state] : [], heard: P(choice.question), question: P(choice.question), task: `Now: ${choice.between[0]}. Build the other answer: ${choice.between.slice(1).join(', or ')}`, angles: choice.between.slice(1, 3) });
    const ruled = did.filter((e) => e.rule && !putsBack(e));
    if (ruled.length) updateRules(LAB, (d) => { for (const e of ruled) { const r = d.rules.find((x) => x.id === e.rule); if (r) (r.applied ??= []).push({ gate, round: o.id, places: e.places }); } });
  });
  if (stale) staleExit();
  refreshGate(LAB, gate, { wait: true });
  if (said) return console.log(said);
  const back = catchUp(gate);
  console.log(`Round ${round.n} is on the board: ${round.title}\n${round.changed.map((c) => `- ${c}`).join('\n')}${back.length ? `\nThen, as the owner asked meanwhile: ${back.join('; ')}` : ''}`);
}

function abandon(gate, why) {
  must(gate).open_round ?? fail('No round is open.');
  const out = [];
  update(LAB, gate, (live, put) => {
    const o = live.open_round ?? fail('No round is open.');
    for (const e of o.entries.map((id) => entryOf(live, id))) {
      if (e.dropped) { e.status = 'undone'; e.round = null; continue; }
      const back = e.was === 'answered' ? 'answered' : 'queued';
      delete e.was;
      e.round = null; e.tries = (e.tries ?? 0) + (why == null ? 0 : 1);
      if (back === 'queued' && e.tries >= 2) Object.assign(e, { status: 'blocked', why_blocked: "The lab tried this twice and couldn't get it right. Say it another way, or leave it.", done_at: nowIso() }), e.merge && Object.assign(setOf(live, e.merge), { status: 'dropped', done_at: nowIso() });
      else e.status = back;
      out.push(`${e.id}: ${e.status}`);
    }
    (live.abandoned ??= []).push({ id: o.id, at: nowIso(), why });
    for (const t of o.targets) put(targetOf(live, t).dir, workDir(gate, t), { whole: true });
    live.open_round = null;
  });
  const back = catchUp(gate);
  console.log(`Dropped. ${out.join(', ')}${back.length ? `\n${back.join('; ')}` : ''}`);
}

/* ---- versions to compare ---- */

const LOOKS = [
  'Quiet: one accent colour, lots of space, light weight type. The content does the talking.',
  'Exact: compact, strong alignment, clear lines, numbers easy to compare. A tool for every day.',
  'Warm: rounder, softer colours, larger type, friendly for someone who is here for the first time.',
];
function options(gate, which, count, angles, again) {
  const live0 = must(gate);
  if (!which) fail(`usage: ${cmd('options', gate, '<entry>|look [--count 2] [--angles "one|two"]')}`, 2);
  let id = null;
  update(LAB, gate, (live, put) => {
    let look = which === 'look', old = null;
    if (again) { old = live.options.find((s) => s.entry === which && s.status === 'building') ?? fail(`Nothing is being made for ${which}.`); look = !!old.look; Object.assign(old, { status: 'dropped', done_at: nowIso() }); Object.assign(entryOf(live, which), { status: 'queued', route: 'options' }); }
    const ready = look && live.options.find((s) => s.look && ['building', 'ready', 'merging'].includes(s.status));
    if (ready) fail(`The looks are ${ready.status === 'ready' ? 'on the board already' : 'being made already'} (${ready.id}).`);
    if (look) delete live.started['design-system'];
    const e = look && !old ? addEntry(live, { source: 'lab', heard: 'You approved the flow. Next is how it looks', question: 'Which look fits?', intent: 'doubt', sure: false, route: 'options', reach: 'everywhere', task: 'The flow is approved. Give the whole prototype this look, with its own small set of tokens for colour, type, space and radius, light and dark. Same screens, steps, words and order.' }) : entryOf(live, which);
    if (!e) fail(`There's no ${which}.`);
    if (e.status !== 'queued') fail(`${e.id} isn't waiting for versions: it is ${e.status}.`);
    const target = targetOf(live, e.target)?.id ?? live.targets[0].id;
    const given = angles ?? e.angles ?? (look ? LOOKS : null), n = Math.min(3, Math.max(1, count ?? (look ? 3 : given?.length ?? (e.source === 'fresh_eyes' ? 1 : 2))));
    id = nextId(live, 'option', 'o');
    const set = {
      id, entry: e.id, target, base: versionRound(live, target).id, question: e.question ?? 'Which one works better?', state: e.screens[0] ?? screensOf(LAB, targetOf(live, target).dir)[0]?.id ?? null, ...(look ? { look: true } : {}),
      options: ['a', 'b', 'c'].slice(0, n).map((key) => ({ key, name: '', gives_up: '', dir: `${listened(gate)}/options/${id}/${key}`, by: 'claude' })), status: 'building', choice: null, words: null, at: nowIso(), done_at: null,
    };
    for (const o of set.options) put(targetOf(live, target).dir, o.dir, { whole: true });
    live.options.push(set);
    Object.assign(e, { status: 'building', option: id });
    const notes = Object.fromEntries(feedbackNow(LAB, gate, live).notes.map((x) => [x.id, x]));
    writeJson(join(liveDir(LAB, gate), 'briefs', `${id}.json`), {
      option: id, gate, target, question: set.question, ...(look ? { look: true, note: "This time the versions differ in look only: colour, type, space, shape. The flow is approved and stays exactly as it is. Cover every screen, light and dark, and list them all in changed_screens. lab.json design_system.notes and the owner's rules bind every look.", said_about_looks: live.entries.filter((x) => x.for_look && x.status === 'answered').map((x) => ({ said: x.said, heard: x.heard })) } : {}),
      entry: { id: e.id, said: e.said, heard: e.heard, task: lab_(e.task), screens: e.screens, notes: e.notes.map((x) => notes[x]).filter(Boolean).map((x) => ({ text: x.text ?? '', kind: x.kind ?? 'note', about: x.about ?? {}, crop: x.crop ? L(x.crop) : null })) },
      state: set.state, rules: activeRules(LAB).map(checkedRule), dont_undo: live.dont_undo.map(({ id: d, text }) => ({ id: d, text })), turned_down: turnedDown(live), options: set.options.map((o, i) => ({ key: o.key, dir: L(o.dir), angle: given?.[i] ?? null })),
    });
  });
  console.log(`${listened(gate)}/briefs/${id}.json\n\nNow: node tools/jobs.mjs riffs ${gate} ${id}, run the files it writes, then ${cmd('options-ready', gate, id)}`);
}

async function optionsReady(gate, oid, partial) {
  const live0 = must(gate), set0 = setOf(live0, oid) ?? fail(`There's no ${oid}.`);
  if (set0.status !== 'building') return console.log(`${oid} is ${set0.status} already.`);
  const missing = set0.options.filter((o) => !existsSync(optionFile(o)));
  if (missing.length && !(partial && missing.length < set0.options.length)) fail(`Still being made: ${missing.map((o) => o.key).join(', ')} (no option.json).`);
  const stamps = set0.options.map((o) => stamp(optionFile(o))), problems = [], good = [];
  for (const o of set0.options.filter((x) => !missing.includes(x))) {
    const j = tryJson(optionFile(o)), at = `${o.key}/option.json`;
    if (!j) problems.push(`${at} isn't JSON`);
    else if (!String(j.name ?? '').trim()) problems.push(`${at} has no name`);
    else if (!hasDesign(L(o.dir))) problems.push(`${o.key} has no design left in its folder`);
    else good.push({ o, j });
  }
  if (problems.length && !(partial && good.length)) {
    update(LAB, gate, (live) => { const s = setOf(live, oid); if (s) s.seen = stamps; });
    fail(`${oid} isn't ready:\n${problems.map((p) => `- ${p}`).join('\n')}\nHave that riffer put it right. To show the versions that are fine: ${cmd('options-ready', gate, oid, '--partial')}`);
  }
  const shots = await Promise.all(good.map(({ o, j }) => { const known = new Set(screensOf(LAB, o.dir).map((s) => s.id)); return capture(L(o.dir), changedIn(j).map(plainId).filter((s) => known.has(s)), { all: !!set0.look, ...(set0.look ? { dark: true } : {}) }); }));
  const r = update(LAB, gate, (live) => {
    const s = setOf(live, oid);
    if (s.status !== 'building') return s.status;
    s.options = good.map(({ o, j }) => ({ ...o, by: tryJson(L(`${o.dir}/builder.json`))?.family ?? o.by, name: plain(LAB, live, j.name.trim()), gives_up: plain(LAB, live, String(j.gives_up ?? '').trim()), changed_screens: changedIn(j).map(plainId) }));
    const q = good.map(({ j }) => String(j.question ?? '').trim()).find((x) => x && wordsIn(x) <= 15);
    if (q && !s.look) s.question = plain(LAB, live, q);
    if (!s.options.some((o) => o.changed_screens.includes(s.state)) && !s.look) s.state = s.options.find((o) => o.changed_screens.length)?.changed_screens[0] ?? s.state;
    s.status = 'ready'; delete s.seen;
    const e = entryOf(live, s.entry);
    if (e) e.status = 'choose';
    return 'ready';
  });
  if (r !== 'ready') return console.log(`${oid} is ${r}: the owner changed their mind meanwhile.`);
  refreshGate(LAB, gate, { wait: true });
  shots.forEach((s, i) => { if (!s.ok) console.log(`No new pictures of ${good[i].o.key}: ${short(s.out.trim().split('\n').pop(), 160)}`); });
  console.log(`On the board: ${set0.question} Now, ${good.map(({ j }) => j.name).join(', ')}`);
}

/* ---- fresh eyes ---- */

function fresh(gate, file) {
  must(gate);
  if (!file) {
    let id;
    update(LAB, gate, (live) => {
      id = nextId(live, 'fresh', 'f');
      const r = live.rounds.at(-1);
      live.fresh.runs = [...live.fresh.runs.filter((x) => x.verdict), { id, at: nowIso(), round: r.id, n: r.n, verdict: null, text: '' }];
      mkdirSync(join(liveDir(LAB, gate), 'fresh'), { recursive: true });
      writeJson(join(liveDir(LAB, gate), 'briefs', `${id}.json`), { run: id, gate, out_file: L(`${listened(gate)}/fresh/${id}.json`), targets: live.targets.map((t) => ({ name: t.name, dir: L(t.dir), app: L(`${t.dir}/app/index.html`), states: L(`${t.dir}/states.json`), captures: L(`${t.dir}/captures`) })), rules: activeRules(LAB).map(({ id: x, text, why }) => ({ id: x, text, why })), dont_undo: live.dont_undo.map((d) => d.text) });
    });
    return console.log(`${listened(gate)}/briefs/${id}.json\n\nStart a new agent (${agentFor('live-fresh.md') ?? 'general purpose'}) with this, in the background:\n\n${freshMessage(gate, id)}`);
  }
  const path = [resolve(LAB, file), resolve(file)].find((p) => existsSync(p)) ?? fail(`There's no ${file}.`), id = basename(path, '.json'), j = tryJson(path), problems = [];
  if (!j) problems.push("It isn't JSON.");
  else {
    if (!['holds', 'drifted'].includes(j.verdict)) problems.push('verdict is "holds" or "drifted".');
    if (!String(j.text ?? '').trim()) problems.push('text is empty: up to 25 words, for the owner.'); else if (wordsIn(j.text) > 32) problems.push(`text has ${wordsIn(j.text)} words; at most 25.`);
    if (j.verdict === 'drifted' && j.task && !String(j.question ?? '').trim()) problems.push('question is empty: what is being compared, up to 12 words.');
  }
  if (problems.length) { update(LAB, gate, (live) => { const r = live.fresh.runs.find((x) => x.id === id); if (r) r.refused = stamp(path); }); fail(`${rel(path)} doesn't fit yet. Send this back:\n${problems.map((p) => `- ${p}`).join('\n')}`); }
  update(LAB, gate, (live) => {
    const r = live.fresh.runs.find((x) => x.id === id) ?? fail(`Nobody asked for ${id}.`);
    if (r.verdict) return;
    delete r.refused;
    Object.assign(r, { verdict: j.verdict, text: plain(LAB, live, j.text) });
    live.fresh.last_round = r.n ?? live.rounds.at(-1).n;
    if (j.verdict === 'drifted' && String(j.task ?? '').trim()) addEntry(live, { source: 'fresh_eyes', intent: 'doubt', sure: false, route: 'options', heard: r.text, question: plain(LAB, live, j.question), task: j.task, target: live.targets.length === 1 ? live.targets[0].id : null, screens: uniq((j.evidence ?? []).map((x) => x?.screen).filter((s) => live.targets.some((t) => screensOf(LAB, t.dir).some((k) => k.id === s)))) });
  });
  console.log(`${j.verdict}: ${j.text}`);
}

/* ---- working with other tools ---- */

function baton(gate, out, which) {
  const live = must(gate);
  if (!out) fail(`usage: ${cmd('baton', gate, '--out <folder>')}`, 2);
  const target = (which ? targetOf(live, which) : live.targets.length === 1 ? live.targets[0] : null) ?? fail(`Which design? Add --target with one of ${live.targets.map((t) => t.id).join(', ')}.`);
  if (live.open_round?.targets.includes(target.id)) fail(`${live.open_round.id} is being built. Finish it first, so the other tool gets the newest version.`);
  const to = resolve(out), src = L(target.dir);
  if (existsSync(to) && readdirSync(to).length && !tryJson(join(to, 'record.json'))?.gate) fail(`${to} has other things in it. Name an empty folder.`);
  for (const n of ['app', 'frames', 'screens', 'states.json']) rmSync(join(to, n), { recursive: true, force: true });
  mkdirSync(join(to, 'screens'), { recursive: true });
  for (const n of ['app', 'frames', 'states.json']) if (existsSync(join(src, n))) cpSync(join(src, n), join(to, n), { recursive: true });
  for (const c of pictures(src)) if (c?.file && !c.profile && existsSync(join(src, 'captures', basename(c.file)))) cpSync(join(src, 'captures', basename(c.file)), join(to, 'screens', basename(c.file)));
  cpSync(writeRecord(LAB, gate, live), join(to, 'RECORD.md'));
  const rules = activeRules(LAB);
  writeFileSync(join(to, 'RULES.md'), `# The owner's rules\n\nThese hold on every screen, also on new ones.\n\n${rules.map((r) => `- ${r.text}${r.why ? `. Why: ${r.why}` : ''}`).join('\n') || 'None yet.'}\n\n## Don't undo\n\n${live.dont_undo.map((d) => `- ${d.text}`).join('\n') || 'Nothing yet.'}\n\n## Already turned down\n\n${turnedDown(live).map((t) => `- ${t}`).join('\n') || 'Nothing yet.'}\n`);
  writeFileSync(join(to, 'HOW.md'), `# How to hand this back\n\n\`app/\` is the current version of “${target.name}”: a prototype that runs from \`app/index.html\`, with no build step. \`states.json\` lists its screens by address, and \`screens/\` has a picture of each. \`RECORD.md\` is everything the owner has said so far, and \`RULES.md\` what always holds. Read both before changing anything.\n\n1. Change \`app/\`. Keep it running from \`app/index.html\`, with relative paths and nothing loaded from the internet. Keep the addresses in \`states.json\` working, and add new screens to it.\n2. Fill in \`record.json\`:\n   - \`by\`: the tool, one word. \`title\`: 2 to 6 words, what is different.\n   - \`changed\`: what the owner will notice, one short line each.\n   - \`said\`: every decision the owner made while working with you, in their words. The lab never asks about these again.\n   - \`turned_down\`: what they said no to. \`dont_undo\`: what they want kept.\n   Leave \`gate\`, \`target\` and \`base\` as they are.\n3. Hand the folder back. In the lab: \`node tools/live.mjs submit ${gate} --from <this folder> --by <tool>\`\n`);
  writeJson(join(to, 'record.json'), { gate, target: target.id, base: versionRound(live, target.id).id, by: null, title: '', changed: [], said: [], turned_down: [], dont_undo: [] });
  console.log(`${to}\nHOW.md says how to hand it back. Don't build on ${target.name} here while it's out, unless the owner asks.`);
}

async function submit(gate, from, byArg, as, which) {
  const live0 = must(gate);
  if (!from) fail(`usage: ${cmd('submit', gate, '--from <folder> --by <tool> [--as option|round]')}`, 2);
  if (!['option', 'round'].includes(as)) fail('--as is option or round', 2);
  const src = resolve(from), rec = tryJson(join(src, 'record.json'), {}) ?? {}, by = String(byArg ?? rec.by ?? 'other').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'other';
  const lines = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === 'string' ? x : x?.said ?? x?.text ?? '')).map((x) => String(x).trim()).filter(Boolean);
  const app = existsSync(join(src, 'app/index.html')) ? join(src, 'app') : existsSync(join(src, 'index.html')) ? src : fail(`There's no app/index.html in ${src}.`);
  const target = (which ?? rec.target ? targetOf(live0, which ?? rec.target) : live0.targets.length === 1 ? live0.targets[0] : null) ?? fail(`Which design is it? Add --target with one of ${live0.targets.map((t) => t.id).join(', ')}.`);
  // Taken in beside everything else first, and photographed there: links and packages stay out.
  const inbox = `${listened(gate)}/incoming-${process.pid}`, dir = L(inbox);
  const clean = (p) => { const n = basename(p); return p === app || (n !== 'node_modules' && !n.startsWith('.') && !/^(record\.json|screens|RECORD\.md|RULES\.md|HOW\.md)$/.test(app === src ? relative(src, p) : '')); };
  try {
    mkdirSync(dir, { recursive: true });
    const inside = (p) => { try { return !lstatLink(p); } catch { return false; } };
    cpSync(app, join(dir, 'app'), { recursive: true, filter: (p) => clean(p) && inside(p) });
    for (const n of ['states.json', 'meta.json', 'captures']) if (existsSync(L(`${target.dir}/${n}`))) cpSync(L(`${target.dir}/${n}`), join(dir, n), { recursive: true });
    const theirs = join(src, 'states.json');
    if (existsSync(theirs)) { if (!Array.isArray(tryJson(theirs))) fail("states.json there isn't a list of screens."); cpSync(theirs, join(dir, 'states.json')); }
    if (!hasDesign(dir)) fail(`Couldn't take in ${app}: there is no plain app/index.html in it.`);
    const shot = await capture(dir, [], { all: true });
    const changed = screensOf(LAB, inbox).map((s) => s.id).filter((id) => { const a = join(dir, 'captures', `${id}.png`), b = L(`${target.dir}/captures/${id}.png`); return existsSync(a) && (!existsSync(b) || !readFileSync(a).equals(readFileSync(b))); });
    const title = String(rec.title ?? '').trim() || `The version from ${by}`, what = lines(rec.changed);
    let made;
    update(LAB, gate, (live, put) => {
      const P = (t) => plain(LAB, live, t), now = versionRound(live, target.id), base = roundOf(live, rec.base) ? rec.base : now.id, source = `tool:${by}`;
      const known = new Set([...live.entries, ...(live.earlier?.entries ?? [])].filter((e) => /^tool:/.test(e.source ?? '')).map((e) => letters(e.said)));
      for (const s of lines(rec.said)) if (!known.has(letters(s))) addEntry(live, { source, said: s, heard: s, intent: 'fact', route: 'record', status: 'answered', answer: 'In the record from now on.', target: target.id, done_at: nowIso() });
      for (const d of lines(rec.dont_undo)) if (!live.dont_undo.some((x) => letters(x.text) === letters(d))) live.dont_undo.push({ id: nextId(live, 'dont', 'd'), text: d, entry: null, round: null });
      if (as === 'round' && contentOf(now, target.id) === contentOf(roundOf(live, base), target.id)) {
        const r = addRound(live, put, { kind: 'outside', title: P(title), changed: what.length ? what.map(P) : [P(title)], turned_down: lines(rec.turned_down), screens: { [target.id]: changed }, by, from: { [target.id]: inbox } });
        made = { round: r.id, n: r.n };
        return;
      }
      const id = nextId(live, 'option', 'o'), e = addEntry(live, { source, intent: 'doubt', sure: false, route: 'options', target: target.id, screens: changed.slice(0, 5), heard: `There's a version from ${by} to compare with yours`, question: 'Which version should we go on with?', status: 'choose', option: id });
      const opt = { key: 'a', name: P(title), gives_up: '', dir: `${listened(gate)}/options/${id}/a`, by, changed: what.map(P), changed_screens: changed };
      put(inbox, opt.dir, { whole: true });
      live.options.push({ id, outside: true, entry: e.id, target: target.id, base, question: e.question, state: changed[0] ?? null, options: [opt], status: 'ready', choice: null, words: null, turned_down: lines(rec.turned_down), at: nowIso(), done_at: null });
      made = { option: id, moved: as === 'round' };
    });
    refreshGate(LAB, gate, { wait: true });
    if (!shot.ok) console.log(`No new pictures: ${short(shot.out.trim().split('\n').pop(), 160)}`);
    console.log(made.round ? `Round ${made.n} is on the board: ${title}` : `${made.moved ? 'The version here has changed since it was handed out, so it is shown beside it instead. ' : ''}On the board beside the current version (${made.option}): ${title}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const lstatLink = (p) => lstatSync(p).isSymbolicLink();

/* ---- the rest ---- */

// Put a note on a gate from here.
function addNote(gate, fields) {
  return withLock(join(LAB, 'stages/gates', `.${gate}.say.lock`), () => {
    const p = feedbackPath(LAB, gate), at = nowIso(), live = readLive(LAB, gate), read = () => (existsSync(p) ? readJson(p) : { format: 1, gate, submitted: false, submitted_at: null, saved_at: null, notes: [], picks: [] });
    const used = [...read().notes.map((n) => n.id), ...Object.keys({ ...live?.heard, ...live?.reading, ...live?.chat })];
    const id = `chat-${Math.max(0, ...used.map((x) => Number(/^chat-(\d+)$/.exec(x)?.[1] ?? 0))) + 1}`, note = { id, ...fields, written_at: at, updated_at: at };
    if (live) update(LAB, gate, (d) => { d.chat[id] = note; }); // first: an open board may save over the file before it has seen this
    const doc = read();
    writeJson(p, { ...doc, notes: [...doc.notes, note], saved_at: at });
    return id;
  });
}

function say(gate, words) {
  if (!gate || !words?.trim()) fail(`usage: ${cmd('say', '<gate>', '"<the owner\'s exact words>"')}`, 2);
  liveDir(LAB, gate); // a real name
  if (readLive(LAB, gate)?.closed_at) fail(`${gate} is over. Say it on the gate that is open now.`);
  const id = addNote(gate, { from: 'chat', about: {}, kind: 'note', text: words });
  console.log(`${id} is on ${gate}. It goes through the loop like any note.`);
}
function rule(text, said, why, checkText) {
  if (!text?.trim()) fail(`usage: ${cmd('rule', '"<text>" [--said "<words>"] [--why "…"] [--check \'<json>\']')}`, 2);
  let c = null;
  if (checkText) { try { c = JSON.parse(checkText); } catch (e) { fail(`--check isn't JSON: ${e.message}`); } }
  if (badCheck(c)) fail(`--check ${badCheck(c)}`);
  if (wordsIn(text) > 15) fail(`A rule is at most 12 words; this has ${wordsIn(text)}.`);
  const r = updateRules(LAB, (d) => structuredClone(addRule(d, { text, said: said ?? '', why, check: c, from: { gate: null, note: null, entry: null } })));
  console.log(`${r.id}: ${r.text}`);
}
function status(gate) {
  const live = must(gate), p = publicLive(LAB, gate), o = live.open_round, next = nextFor(gate).steps;
  const n = (s) => live.entries.filter((e) => e.status === s).length;
  console.log([
    `${gate}: ${live.mode}${live.mode === 'rounds' ? `, ${live.phase}` : ''}${p.listening ? ', listening' : ', NOT listening'}`,
    `designs   ${live.targets.map((t) => `${t.name} (${versionRound(live, t.id)?.id})`).join(', ')}`,
    `open      ${o ? `${o.id} ${o.kind}: ${o.entries.join(', ')}${o.stale ? ', stale' : ''}${builderDone(live) ? ', the builder has finished' : ''}` : 'no round'}`,
    `notes     ${unreadNotes(LAB, gate, 0, live).length} unread, ${Object.keys(live.reading).length} being read`,
    `entries   ${['queued', 'building', 'choose', 'done', 'answered', 'undone', 'blocked'].filter(n).map((s) => `${n(s)} ${s}`).join(', ') || 'none'}`,
    `options   ${live.options.map((s) => `${s.id} ${s.status}`).join(', ') || 'none'}`, `rules     ${p.rules.filter((r) => r.on !== false).length} on`,
    `rounds    ${live.rounds.slice(-6).map((r) => `${r.id} ${r.title}${r.undone ? ' (undone)' : ''}`).join(' · ')}`,
    `next      ${next.map((s) => s.do + (s.in_progress ? ' (started)' : '')).join(', ') || 'over'}`,
  ].join('\n'));
}
function button(gate, action) {
  must(gate);
  const a = act(LAB, gate, action, { wait: true }), live = readLive(LAB, gate), made = a.made && roundOf(live, a.made);
  console.log(made ? `Round ${made.n}: ${made.title}` : a.queued ? `${a.queued} is waiting for the builder: ${entryOf(live, a.queued).heard}` : 'Done.');
}

const LONG = ['more-ideas', 'design-system', 'one-check'];
const settle = Number(flag('--settle', '4')), max = Number(flag('--max', '1700')), words = flag('--words');
const opts = { mode: flag('--mode'), dir: flag('--dir'), only: ids(flag('--only')), entries: ids(flag('--entries')), kind: flag('--kind', 'change'), why: flag('--why'), count: flag('--count'), angles: flag('--angles'), from: flag('--from'), by: flag('--by'), as: flag('--as', 'option'), out: flag('--out'), target: flag('--target'), said: flag('--said'), check: flag('--check') };
const rebase = has('--rebase'), partial = has('--partial'), again = has('--again');
if (has('--no-capture')) process.env.LIVE_NO_CAPTURE = '1';
has('--json');
const [name, gate, a, b] = argv;
const print = (v) => console.log(JSON.stringify(v, null, 2));
const COMMANDS = {
  start: () => start(gate, opts.mode, opts.dir, opts.only),
  wait: async () => { if (!gate) fail(`usage: ${cmd('wait <gate>')}`, 2); print(await wait(gate, settle, max)); },
  next: () => { if (!gate) fail(`usage: ${cmd('next <gate>')}`, 2); liveDir(LAB, gate); recover(LAB, gate); const live = readLive(LAB, gate); if (live && orphans(LAB, gate, live).length) update(LAB, gate, (d) => dropOrphans(LAB, gate, d)); print(nextFor(gate, { settle })); },
  listen: () => listen(gate, settle), heard: () => heard(gate, a),
  open: () => { if (!rebase) return open(gate, opts.entries, opts.kind); must(gate); console.log(`Send this to the builder:\n\n${rebaseRound(gate)}`); },
  check: () => check(gate), commit: () => commit(gate), abandon: () => abandon(gate, opts.why ?? ''),
  options: () => options(gate, a, opts.count ? Number(opts.count) : null, opts.angles?.split('|').map((s) => s.trim()).filter(Boolean) ?? null, again),
  'options-ready': () => optionsReady(gate, a, partial),
  undo: () => button(gate, { type: 'undo', round: a }), restore: () => button(gate, { type: 'restore', round: a, target: opts.target }), choose: () => button(gate, { type: 'choose', option: a, choice: b, words }),
  'rule-off': () => button(gate, { type: 'rule_off', rule: a }), 'not-that': () => button(gate, { type: 'not_that', entry: a, words }),
  fresh: () => fresh(gate, a), baton: () => baton(gate, opts.out, opts.target), submit: () => submit(gate, opts.from, opts.by, opts.as, opts.target),
  say: () => say(gate, a), rule: () => rule(gate, opts.said, opts.why, opts.check),
  doing: () => { must(gate); if (!LONG.includes(a)) fail(`usage: ${cmd('doing', '<gate>', LONG.join('|'))}`, 2); update(LAB, gate, (d) => { d.started[a] = nowIso(); (d.began ??= {})[a] ??= nowIso(); }); console.log(`${a} has started. Start wait again now: ${cmd('wait', gate)}`); },
  record: () => { must(gate); console.log(rel(writeRecord(LAB, gate))); }, status: () => status(gate),
};
if (!COMMANDS[name]) { console.error(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 23).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(2); }
try {
  await COMMANDS[name]();
  if (gate && !['wait', 'next', 'status', 'rule', 'say'].includes(name) && existsSync(liveDir(LAB, gate))) beat(gate); // the lab is awake
} catch (e) {
  if (!(e instanceof LiveError)) throw e;
  console.error(e.message);
  process.exitCode = e.code;
}
