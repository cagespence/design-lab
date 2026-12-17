// Summarize persona-walker logs for one direction: <dir>/walks/*.json → <dir>/walks/summary.json
//
//   node tools/walks-summary.mjs <directionDir>
//
// Dead clicks: actions that changed nothing on screen. Read from the walker's session log
// (stages/tmp/walker/<direction>-s<NN>-<viewport>.log.jsonl, "changed": false), else from the
// walk's own steps.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, parseLooseJson, writeJson } from './lib.mjs';

const directionDir = resolve(process.argv[2] ?? '');
const direction = basename(directionDir);
const dir = join(directionDir, 'walks');

function deadClicks(file, w) {
  // walks/s01-desktop.json ↔ the session "<direction>-s01-desktop" jobs.mjs gives the walker.
  const m = file.match(/^(s\d+)-(.+)\.json$/);
  const nn = m?.[1] ?? `s${String(w.scenario ?? '').padStart(2, '0')}`;
  const vp = m?.[2] ?? w.viewport;
  const log = join(LAB, 'stages/tmp/walker', `${direction}-${nn}-${vp}.log.jsonl`);
  if (existsSync(log)) {
    return readFileSync(log, 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((e) => e && e.changed === false).length;
  }
  return (Array.isArray(w.steps) ? w.steps : []).filter((s) => s?.changed === false).length;
}

const walks = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'summary.json')
  .map((f) => { const w = parseLooseJson(readFileSync(join(dir, f), 'utf8')); return { ...w, dead_clicks: deadClicks(f, w) }; })
  .sort((a, b) => a.scenario - b.scenario || String(a.viewport).localeCompare(b.viewport));

const done = walks.filter((w) => w.met_success_condition).length;
const dead = walks.reduce((n, w) => n + w.dead_clicks, 0);
const lines = [
  `# Persona walks`,
  '',
  `${done} of ${walks.length} walks met the scenario's success condition. ${dead} dead click(s): actions that changed nothing on screen.`,
  '',
  '| Scenario | Viewport | Met success | Actions | Dead clicks | Dead ends | Confusions |',
  '|---|---|---|---|---|---|---|',
  ...walks.map((w) => `| ${w.scenario} | ${w.viewport} | ${w.met_success_condition ? 'yes' : 'no'} | ${w.actions} | ${w.dead_clicks} | ${(w.dead_ends ?? []).join('; ') || '–'} | ${(w.confusions ?? []).join('; ') || '–'} |`),
  '',
];
writeJson(join(dir, 'summary.json'), { total: walks.length, met: done, dead_clicks: dead, walks, markdown: lines.join('\n') });
console.log(lines.join('\n'));
