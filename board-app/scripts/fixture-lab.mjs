// Make a throwaway lab folder from the handoff's fixture data, for running the board against.
//
//   node scripts/fixture-lab.mjs <handoff-folder> <out-folder> [--live <gate>] [--proto <lab>/stages/F2/<id>/app]
//
// Writes board/gates/<gate>/gate.json for every fixture gate (marked "fixture": true, so the board
// answers to the reference's named #states), plus the 475-frame "extreme" gate; copies
// examples/*.feedback.json into stages/gates/; installs this repo's fixture prototypes
// (fixture/prototypes/) where the fixture's gate 3 says its prototypes are; and (with --proto)
// copies a real prototype to the same lab-relative path. The handoff folder is only read.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const PROTOS = join(dirname(fileURLToPath(import.meta.url)), '../fixture/prototypes');
// Which fixture prototype stands in for which direction.
const STAND_INS = { 'f0-02-inbox': 'inbox', 'f0-05-ledger': 'ledger' };

const [handoff, out] = process.argv.slice(2).map((p) => resolve(p));
if (!handoff || !out) { console.error('usage: fixture-lab.mjs <handoff-folder> <out-folder> [--live <gate>] [--proto <path>]'); process.exit(1); }
const flag = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };

const sandbox = { window: {} };
vm.runInNewContext(readFileSync(join(handoff, 'reference/app/data.js'), 'utf8'), sandbox);
const D = sandbox.window.DATA;

const WHERE = [
  [/summary sentence/, [0.31, 0.095, 0.665, 0.1]],
  [/waiting total|list header/, [0.005, 0.075, 0.3, 0.07]],
  [/holding it|by name/, [0.31, 0.09, 0.66, 0.2]],
  [/blockers|close list|month-close/, [0.03, 0.1, 0.94, 0.34]],
  [/undo after bulk/, [0.3, 0.915, 0.7, 0.085]],
  [/totals bar|bottom of the table|bulk actions/, [0, 0.915, 1, 0.085]],
  [/split/, [0.02, 0.18, 0.96, 0.42]],
  [/left list|employee list|oldest-first/, [0, 0.075, 0.305, 0.6]],
  [/under the amount|policy line/, [0.31, 0.09, 0.66, 0.22]],
  [/reply box|send back as a reply/, [0.33, 0.86, 0.64, 0.11]],
  [/right of amount|flag column/, [0.68, 0.08, 0.32, 0.6]],
  [/action bar above|bulk approve selected/, [0, 0.07, 1, 0.12]],
  [/pinned receipt|top of thread/, [0.33, 0.2, 0.64, 0.2]],
  [/seen/, [0.33, 0.4, 0.64, 0.2]],
  [/under the counter|undo after each/, [0.6, 0.07, 0.38, 0.1]],
  [/counter|centre card/, [0.17, 0.16, 0.66, 0.56]],
  [/centre of page|empty desk/, [0.15, 0.15, 0.7, 0.6]],
  [/right pane|always under the receipt/, [0.31, 0.09, 0.66, 0.75]],
];
function partRegion(p) {
  const t = `${p.name} ${p.where ?? ''}`.toLowerCase();
  const [, [x, y, w, h]] = WHERE.find(([re]) => re.test(t)) ?? [null, [0.1, 0.1, 0.8, 0.8]];
  return { x, y, w, h };
}

const live = flag('live');
for (const [id, gate] of Object.entries(D.gates)) {
  const g = structuredClone(gate);
  g.fixture = true;
  // Scenario names come from the lab; real gate data carries them as `scenarios` (or frame groups).
  g.scenarios = D.lab.scenarios.map((x) => ({ id: x.id, person: x.person, goal: x.goal }));
  for (const it of g.items) {
    // Part regions (data-contract.md: "when the chair gave one"). The fixture's parts say where they
    // sit only in words, so give them a region the way a chair would (D36).
    for (const p of it.parts ?? []) if (!p.region) p.region = partRegion(p);
    const kind = STAND_INS[it.id];
    if (!it.prototype || !kind) continue;
    const appDir = join(out, dirname(it.prototype));
    cpSync(join(PROTOS, kind), appDir, { recursive: true });
    cpSync(join(PROTOS, 'shared'), join(dirname(appDir), 'shared'), { recursive: true });
  }
  if (live) g.status = id === live ? 'live' : (g.status === 'live' ? 'submitted' : g.status);
  mkdirSync(join(out, 'board/gates', id), { recursive: true });
  writeFileSync(join(out, 'board/gates', id, 'gate.json'), JSON.stringify(g, null, 2) + '\n');
}
// A combine round (RUNBOOK "Combine round", gate 3b). The reference has no data for one, so make it
// from gate 3: each mix keeps its base's prototype and says what it builds on and the side it takes.
{
  const g3 = JSON.parse(readFileSync(join(out, 'board/gates/gate-3/gate.json'), 'utf8'));
  const bases = g3.items.filter((i) => i.kind === 'direction' && i.prototype).slice(0, 2);
  const stances = ['takes "You decide" on the open question', 'none'];
  const items = bases.map((b, k) => ({
    ...b, id: `mix-0${k + 7}-${b.id.split('-').slice(2).join('-')}`, name: `${b.name}, combined`, rank: k + 1,
    recommended: k === 0, base: b.id, base_name: b.name, stance: stances[k],
    one_liner: `${b.name} with the best of ${bases[1 - k].name}`,
  }));
  const g = { ...g3, gate_id: 'gate-3b', round: 'combine', title: 'Gate 3b: the combined prototypes', status: 'preview', published_at: null, submitted_at: null, items };
  mkdirSync(join(out, 'board/gates/gate-3b'), { recursive: true });
  writeFileSync(join(out, 'board/gates/gate-3b/gate.json'), JSON.stringify(g, null, 2) + '\n');
}
// The first real lab's heaviest gate, by counts only (edge-475): 6 directions × 13 scenarios.
{
  const e = D.edge_cases.extreme_gate;
  const items = e.directions.map((d) => ({
    kind: 'direction', id: d.id, name: d.name ?? d.id.split('-').slice(2).join(' ').replace(/^./, (c) => c.toUpperCase()),
    one_liner: d.one_liner ?? '', recommended: false,
    frames: d.frames_by_scenario.flatMap((n, si) => Array.from({ length: n }, (_, k) => ({
      id: `${d.id}@x${si + 1}-${k + 1}`, scenario: `x${si + 1}`, step: k + 1, viewport: 'desktop',
      caption: `${k + 1}. Scenario ${si + 1}, step ${k + 1}`, shows: '', key: k === 0, src: null,
    }))),
  }));
  const g = { gate_id: 'extreme', lab_name: 'Palette', stage: e.stage, title: 'Gate 2: the heaviest gate', status: 'preview', published_at: null,
    fixture: true, hero_scenarios: [], questions: [], scenarios: Array.from({ length: e.scenarios }, (_, i) => ({ id: `x${i + 1}`, name: `Scenario ${i + 1}` })), items };
  mkdirSync(join(out, 'board/gates/extreme'), { recursive: true });
  writeFileSync(join(out, 'board/gates/extreme/gate.json'), JSON.stringify(g, null, 2) + '\n');
}
mkdirSync(join(out, 'stages/gates'), { recursive: true });
for (const f of readdirSync(join(handoff, 'examples')).filter((f) => f.endsWith('.feedback.json'))) {
  cpSync(join(handoff, 'examples', f), join(out, 'stages/gates', f));
}
// The reference keeps gate 1's and gate 2's saved feedback in an older shape; write it as
// data-contract.md feedback files, so the "coming back to saved notes" states have something to
// come back to. They sit apart, in board/fixture/, so the gates themselves still start empty; the
// named states read them (src/data/store.js memoryIO).
const MARK_AT = {
  'f0-06-thread@s07-2': { x: 0.33, y: 0.095, w: 0.645, h: 0.09 }, 'f0-02-inbox@s10-1': { x: 0.62, y: 0.15, w: 0, h: 0 },
  'f0-05-ledger@s02-2': { x: 0.012, y: 0.215, w: 0.975, h: 0.53 }, 'f0-06-thread@s02-3': { x: 0.66, y: 0.935, w: 0, h: 0 },
  'f0-08-desk@s02-7': { x: 0.5, y: 0.73, w: 0, h: 0 },
};
function toContract(gid, fb) {
  const gate = D.gates[gid];
  const dirs = Object.fromEntries(gate.items.filter((i) => i.kind === 'direction').map((i) => [i.id, i]));
  const frameOf = (id) => { for (const d of Object.values(dirs)) { const f = (d.frames ?? []).find((x) => x.id === id); if (f) return f; } return null; };
  const sub = fb.gate_doc.submitted_at;
  const after = (t) => !!(sub && t > sub);
  const notes = [];
  let k = 0, num = 0;
  const add = (note) => {
    const t = { written_at: note.written_at, updated_at: note.updated_at ?? note.written_at };
    notes.push({ ...note, ...t, after_submit: after(t.written_at) || after(t.updated_at) });
  };
  if (fb.gate_doc.note) add({ id: 'gate', about: {}, text: fb.gate_doc.note, written_at: fb.gate_doc.updated_at });
  for (const d of [...fb.decisions].sort((a, b) => a.written_at.localeCompare(b.written_at))) {
    const t = { written_at: d.written_at, updated_at: d.updated_at };
    if (d.kind === 'question') { add({ id: `a-${d.item}`, about: { question: d.item }, question: d.question, text: d.answer ?? '', choice: d.choice ?? null, ...t }); continue; }
    if (!d.note) continue;
    let about;
    if (d.kind === 'part') {
      const p = dirs[d.direction].parts.find((x) => x.id === d.part);
      const f = frameOf(p.frame);
      about = { direction: d.direction, scenario: f?.scenario, frame: p.frame, ...(f?.step != null ? { step: f.step } : {}), part: d.part, region: partRegion(p) };
    } else if (d.kind === 'frame') {
      const f = frameOf(d.frame);
      about = { direction: d.direction, scenario: d.scenario, frame: d.frame, ...(f?.step != null ? { step: f.step } : {}), ...(MARK_AT[d.frame] ? { region: MARK_AT[d.frame] } : {}) };
    } else if (d.kind === 'note') {
      about = Object.fromEntries(Object.entries(d.about).filter(([, v]) => v != null));
    } else about = { direction: d.item };
    const note = { id: `n${++k}`, about, text: d.note, ...t };
    if (about.region) { note.number = ++num; if (about.region.w > 0) note.kind = 'note'; }
    add(note);
  }
  return { format: 1, gate: gid, submitted: !!fb.gate_doc.submitted, submitted_at: sub, saved_at: fb.gate_doc.updated_at, notes, picks: [] };
}
mkdirSync(join(out, 'board/fixture'), { recursive: true });
for (const gid of ['gate-1', 'gate-2']) {
  const file = join(out, 'board/fixture', `${gid}.feedback.json`);
  if (D.feedback?.[gid]) writeFileSync(file, JSON.stringify(toContract(gid, D.feedback[gid]), null, 2) + '\n');
}

const proto = flag('proto');
if (proto) {
  const abs = resolve(proto);
  const lab = abs.slice(0, abs.lastIndexOf('/stages/'));
  const rel = relative(lab, abs);
  cpSync(abs, join(out, rel), { recursive: true });
  console.log(`prototype: /${rel}/`);
}
writeFileSync(join(out, 'lab.json'), JSON.stringify({ name: D.lab.name, fixture: true }, null, 2) + '\n');
console.log(`fixture lab: ${out} (gates: ${Object.keys(D.gates).join(', ')}; live: ${live ?? Object.entries(D.gates).find(([, g]) => g.status === 'live')?.[0]})`);
