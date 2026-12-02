// Make a throwaway lab folder from the handoff's fixture data, for running the board against.
//
//   node scripts/fixture-lab.mjs <handoff-folder> <out-folder> [--live <gate>] [--proto <lab>/stages/F2/<id>/app]
//
// Writes board/gates/<gate>/gate.json for every fixture gate, copies examples/*.feedback.json into
// stages/gates/, and (with --proto) copies a real prototype to the same lab-relative path, so the
// board can serve it on its own origin. The handoff folder is only read.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import vm from 'node:vm';

const [handoff, out] = process.argv.slice(2).map((p) => resolve(p));
if (!handoff || !out) { console.error('usage: fixture-lab.mjs <handoff-folder> <out-folder> [--live <gate>] [--proto <path>]'); process.exit(1); }
const flag = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };

const sandbox = { window: {} };
vm.runInNewContext(readFileSync(join(handoff, 'reference/app/data.js'), 'utf8'), sandbox);
const D = sandbox.window.DATA;

const live = flag('live');
for (const [id, gate] of Object.entries(D.gates)) {
  const g = structuredClone(gate);
  if (live) g.status = id === live ? 'live' : (g.status === 'live' ? 'submitted' : g.status);
  mkdirSync(join(out, 'board/gates', id), { recursive: true });
  writeFileSync(join(out, 'board/gates', id, 'gate.json'), JSON.stringify(g, null, 2) + '\n');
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
