// Prepare round 2: give each seat the other seats' round-1 reports, relabeled into that seat's own
// A/B/C labels and stripped of seat names, so a judge can compare without learning who said what.
//
//   node tools/deliberation.mjs <councilDir>
//
// Writes <councilDir>/packs/<seat>/others/other-N.json
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ensureDir, parseLooseJson, readJson, writeJson } from './lib.mjs';

const councilDir = resolve(process.argv[2] ?? '');
const council = readJson(join(councilDir, 'council.json'));
const mapping = readJson(join(councilDir, 'mapping.json'));
const round1 = {};
for (const { seat } of council.seats) {
  const p = join(councilDir, 'round1', `${seat}.json`);
  if (existsSync(p)) round1[seat] = parseLooseJson(readFileSync(p, 'utf8'));
}

for (const { seat } of council.seats) {
  const toMine = Object.fromEntries(Object.entries(mapping[seat]).map(([label, id]) => [id, label]));
  const othersDir = join(councilDir, 'packs', seat, 'others');
  rmSync(othersDir, { recursive: true, force: true });
  ensureDir(othersDir);
  let n = 0;
  for (const [other, report] of Object.entries(round1)) {
    if (other === seat) continue;
    const relabel = (label) => toMine[mapping[other][label]] ?? label;
    const remap = (obj) => Object.fromEntries(Object.entries(obj ?? {}).map(([l, v]) => [relabel(l), v]));
    n += 1;
    writeJson(join(othersDir, `other-${n}.json`), {
      spec_check: report.spec_check,
      scores: remap(report.scores),
      ranking: (report.ranking ?? []).map(relabel),
      notes: remap(report.notes),
    });
  }
  console.log(`${seat}: ${n} other reports`);
}
