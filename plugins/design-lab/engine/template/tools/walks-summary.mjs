// Summarize persona-walker logs for one direction: <dir>/walks/*.json → <dir>/walks/summary.json
// Supports BOTH grouped per-persona walks ({ person, viewport, runs: [...] }) AND single-scenario walks.
//
//   node tools/walks-summary.mjs <directionDir>
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, parseLooseJson, writeJson } from './lib.mjs';

const dirArg = process.argv[2];
if (!dirArg) {
  console.error('usage: walks-summary.mjs <directionDir>');
  process.exit(2);
}
const directionDir = resolve(dirArg);
const direction = basename(directionDir);
const dir = join(directionDir, 'walks');
if (!existsSync(dir)) {
  console.error(`No walks directory at ${dir}`);
  process.exit(1);
}

function logDeadClicks(sessionName, scenarioId = null, { includeNull = true } = {}) {
  const log = join(LAB, 'stages/tmp/walker', `${sessionName}.log.jsonl`);
  if (!existsSync(log)) return null;
  return readFileSync(log, 'utf8').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((e) => e && e.changed === false && (!scenarioId || e.scenario === scenarioId || (includeNull && !e.scenario))).length;
}

const scenarioKey = (v) => {
  const m = String(v ?? '').trim().match(/^s?(\d+)$/i);
  return m ? `s${m[1].padStart(2, '0')}` : String(v ?? '').trim() || null;
};
const scenarioNum = (v) => {
  const m = String(v ?? '').trim().match(/^s?(\d+)$/i);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
};

const walks = [];
const attributedNullSessions = new Set();
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'summary.json').sort()) {
  let raw;
  try {
    raw = parseLooseJson(readFileSync(join(dir, f), 'utf8'));
  } catch (err) {
    console.warn(`warning: skipping malformed walk file ${f}: ${err.message}`);
    continue;
  }
  const baseSession = `${direction}-${f.replace(/\.json$/, '')}`;
  if (Array.isArray(raw.runs)) {
    const sess = raw.session ?? baseSession;
    for (const [idx, r] of raw.runs.entries()) {
      const nn = scenarioKey(r.scenario);
      const includeNull = idx === 0 && !attributedNullSessions.has(sess);
      const fromLog = logDeadClicks(sess, nn, { includeNull });
      if (includeNull) attributedNullSessions.add(sess);
      const fromSteps = (Array.isArray(r.steps) ? r.steps : []).filter((s) => s?.changed === false).length;
      walks.push({
        direction: raw.direction ?? direction,
        person: raw.person ?? null,
        viewport: r.viewport ?? raw.viewport,
        ...r,
        dead_clicks: fromLog ?? fromSteps,
      });
    }
  } else {
    const m = f.match(/^(s\d+)-(.+)\.json$/);
    const sessionName = raw.session ?? (m ? `${direction}-${m[1]}-${m[2]}` : baseSession);
    const fromLog = logDeadClicks(sessionName);
    const fromSteps = (Array.isArray(raw.steps) ? raw.steps : []).filter((s) => s?.changed === false).length;
    walks.push({ ...raw, dead_clicks: fromLog ?? fromSteps });
  }
}
walks.sort((a, b) => scenarioNum(a.scenario) - scenarioNum(b.scenario) || String(a.viewport).localeCompare(String(b.viewport)));

const done = walks.filter((w) => w.met_success_condition).length;
const dead = walks.reduce((n, w) => n + (w.dead_clicks ?? 0), 0);
const lines = [
  '# Persona walks',
  '',
  `${done} of ${walks.length} walks met the scenario's success condition. ${dead} dead click(s): actions that changed nothing on screen.`,
  '',
  '| Scenario | Person | Viewport | Met success | Actions | Dead clicks | Dead ends | Confusions |',
  '|---|---|---|---|---:|---:|---|---|',
  ...walks.map((w) => `| ${w.scenario} | ${w.person ?? '–'} | ${w.viewport} | ${w.met_success_condition ? 'yes' : 'no'} | ${w.actions ?? 0} | ${w.dead_clicks ?? 0} | ${(w.dead_ends ?? []).join('; ') || '–'} | ${(w.confusions ?? []).join('; ') || '–'} |`),
  '',
];
writeJson(join(dir, 'summary.json'), { total: walks.length, met: done, dead_clicks: dead, walks, markdown: lines.join('\n') });
console.log(lines.join('\n'));
