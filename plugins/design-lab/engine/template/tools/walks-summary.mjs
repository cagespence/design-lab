// Summarize persona-walker logs for one direction: <dir>/walks/*.json → <dir>/walks/summary.json
//
//   node tools/walks-summary.mjs <directionDir>
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseLooseJson, writeJson } from './lib.mjs';

const dir = join(resolve(process.argv[2] ?? ''), 'walks');
const walks = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'summary.json')
  .map((f) => parseLooseJson(readFileSync(join(dir, f), 'utf8')))
  .sort((a, b) => a.scenario - b.scenario || String(a.viewport).localeCompare(b.viewport));

const done = walks.filter((w) => w.met_success_condition).length;
const lines = [
  `# Persona walks`,
  '',
  `${done} of ${walks.length} walks met the scenario's success condition.`,
  '',
  '| Scenario | Viewport | Met success | Actions | Dead ends | Confusions |',
  '|---|---|---|---|---|---|',
  ...walks.map((w) => `| ${w.scenario} | ${w.viewport} | ${w.met_success_condition ? 'yes' : 'no'} | ${w.actions} | ${(w.dead_ends ?? []).join('; ') || '–'} | ${(w.confusions ?? []).join('; ') || '–'} |`),
  '',
];
writeJson(join(dir, 'summary.json'), { total: walks.length, met: done, walks, markdown: lines.join('\n') });
console.log(lines.join('\n'));
