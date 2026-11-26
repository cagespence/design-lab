// Build rubrics/stages.json from rubrics/base.json, lab.json and the calibration results.
//
//   node tools/rubrics.mjs [--print]
//
// Run it after intake, after calibration, and whenever lab.json changes (first_class, edge_cases,
// constraints, generic_baseline, councils). Judges and tools read only rubrics/stages.json.
//
// Councils: lab.json "councils" lists the seats per stage (default: every seat in seats/, except
// accessibility at F0). Each seat sits on the family it agreed with the owner on most
// (calibration/seat-families.json). Without calibration, seats take turns across the families that
// are on. Every council keeps a minimum number of seats per family, so splits and own-family
// preference stay measurable: two each when the council has at least two seats per family, else
// one each. The seats whose families agree with the owner most nearly alike move first.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, FAMILIES, FAMILY_NAMES, LAB, readJson, writeJson } from './lib.mjs';

const print = process.argv.includes('--print');
const base = readJson(join(LAB, 'rubrics/base.json'));
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const firstClass = CONFIG.first_class ?? [];
const edgeCases = CONFIG.edge_cases ?? [];
const constraints = CONFIG.constraints ?? [];
const tokens = {
  first_class: firstClass.length ? list(firstClass.map((f) => f.name.toLowerCase())) : 'the first-class surfaces in brief/people-and-scenarios.md',
  baseline: CONFIG.generic_baseline && !/^TODO/.test(CONFIG.generic_baseline) ? CONFIG.generic_baseline : 'the generic, obvious version of this product',
  edge_cases: edgeCases.length ? edgeCases.join('; ') : 'the edge cases in brief/spec.md',
  constraints_clause: constraints.length ? `, and the constraints (${constraints.join('; ')})` : '',
};
const fill = (text) => text.replace(/\{(\w+)\}/g, (m, k) => tokens[k] ?? m);

const seatFiles = existsSync(join(LAB, 'seats')) ? readdirSync(join(LAB, 'seats')).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => f.replace('.md', '')) : [];
const calib = existsSync(join(LAB, 'calibration/seat-families.json')) ? readJson(join(LAB, 'calibration/seat-families.json')) : {};
const agreement = existsSync(join(LAB, 'calibration/agreement.json')) ? readJson(join(LAB, 'calibration/agreement.json')) : [];
const rateOf = (seat, family) => agreement.find((r) => r.seat === seat && r.family === family)?.rate ?? null;
const problems = [];

function councilFor(stage, stageIndex) {
  const wanted = CONFIG.councils?.[stage] ?? seatFiles.filter((s) => !(stage === 'F0' && s === 'accessibility')).slice(0, 6);
  const seats = wanted.filter((s) => {
    if (seatFiles.includes(s)) return true;
    problems.push(`${stage}: seat "${s}" is listed in lab.json councils but seats/${s}.md doesn't exist`);
    return false;
  });
  const n = FAMILY_NAMES.length;
  const council = seats.map((seat, i) => ({ seat, family: FAMILIES[calib[seat]?.family] ? calib[seat].family : FAMILY_NAMES[(i + stageIndex) % n] }));
  if (n === 1) return council;
  const min = Math.min(2, Math.floor(council.length / n));
  if (min < 1) { problems.push(`${stage}: ${council.length} seats can't give each of the ${n} families a seat; add seats to lab.json councils.${stage}`); return council; }
  const count = (fam) => council.filter((c) => c.family === fam).length;
  for (const fam of FAMILY_NAMES) {
    while (count(fam) < min) {
      // Take a seat from a family that has more than the minimum: the seat whose two families agree
      // with the owner most nearly alike.
      const movable = council.filter((c) => c.family !== fam && count(c.family) > min)
        .map((c) => ({ c, gap: (rateOf(c.seat, c.family) ?? 0.5) - (rateOf(c.seat, fam) ?? 0.5) }))
        .sort((a, b) => a.gap - b.gap);
      if (!movable.length) break;
      movable[0].c.family = fam;
      movable[0].c.moved = `to keep ${min} ${fam} seat${min > 1 ? 's' : ''}`;
    }
  }
  return council;
}

const stages = {};
Object.entries(base.stages).forEach(([stage, def], stageIndex) => {
  const categories = [];
  for (const c of def.categories) {
    if (c.expand === 'first_class') {
      for (const f of firstClass) categories.push({ id: f.id, name: f.name, definition: f.definition });
    } else {
      categories.push({ ...c, definition: fill(c.definition) });
    }
  }
  const ids = categories.map((c) => c.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) problems.push(`${stage}: category id "${dup}" appears twice (a first_class id clashes with a base category)`);
  stages[stage] = { artifact: def.artifact, categories, council: councilFor(stage, stageIndex) };
});

const out = {
  note: base.note.replace(/^The engine's rubric\..*?stages\.json\. /, 'Built by tools/rubrics.mjs from rubrics/base.json and lab.json. Edit those, not this file. '),
  built_from: { lab: CONFIG.name ?? null, calibration: Object.keys(calib).length ? 'calibration/seat-families.json' : null },
  judge_output: base.judge_output,
  stages,
};
writeJson(join(LAB, 'rubrics/stages.json'), out);
for (const [stage, s] of Object.entries(stages)) {
  console.log(`${stage}: ${s.categories.length} categories; council ${s.council.map((c) => `${c.seat} (${c.family}${c.moved ? `, ${c.moved}` : ''})`).join(', ') || 'EMPTY'}`);
}
if (print) console.log(JSON.stringify(out, null, 2));
if (problems.length) { console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`); process.exitCode = 1; }
