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

const live = flag('live');
for (const [id, gate] of Object.entries(D.gates)) {
  const g = structuredClone(gate);
  g.fixture = true;
  // Scenario names come from the lab; real gate data carries them as `scenarios` (or frame groups).
  g.scenarios = D.lab.scenarios.map((x) => ({ id: x.id, person: x.person, goal: x.goal }));
  for (const it of g.items) {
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
