// Un-blind and aggregate one council round.
//
//   node tools/score.mjs <councilDir> [--round round1|round2] [--compare <otherCouncilDir>]
//
// Reads <councilDir>/<round>/<seat>.json (judge outputs, labels A/B/C), the private mapping.json,
// and writes <councilDir>/<round>/unblinded/<seat>.json plus <councilDir>/summary.json and summary.md.
// Ranked choice is a Borda count. by_family holds the mean score from each model family's seats.
// A split is a direction that two families' seats rank 2 or more places apart.
//
// Judges favor work from their own model family. "cross" is the score a direction got from seats of
// the families that did NOT build it, and own_family_bias says how much each family's seats lift
// their own family's work over what the other families give it. When the bias is large, trust
// "cross". "balanced" averages the families' scores, so each family counts the same however many
// seats it has. summary.json also ranks the directions by cross and by balanced.
//
// --compare re-scores the same directions from a second, independent council (same packs, new seats)
// and writes the difference to stages/noise.json. Gaps smaller than that are ties, and the board says so.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FAMILY_NAMES, LAB, STAGES, familyLabel, parseLooseJson, readJson, rel, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const round = flag('--round', 'round2');
const compare = flag('--compare', null);
const councilDir = resolve(args[0] ?? '');
if (!existsSync(join(councilDir, 'council.json'))) { console.error('usage: score.mjs <councilDir> [--round r] [--compare dir]'); process.exit(2); }

function aggregate(dir, roundName) {
  const council = readJson(join(dir, 'council.json'));
  const mapping = readJson(join(dir, 'mapping.json'));
  const cats = STAGES[council.stage].categories.map((c) => c.id);
  const ids = council.directions.map((d) => d.id);
  const reports = [];
  for (const { seat, family } of council.seats) {
    const p = join(dir, roundName, `${seat}.json`);
    if (!existsSync(p)) { console.warn(`missing ${roundName}/${seat}.json`); continue; }
    const raw = parseLooseJson(readFileSync(p, 'utf8'));
    const map = mapping[seat];
    const un = (label) => map[label] ?? label;
    const scores = Object.fromEntries(Object.entries(raw.scores ?? {}).map(([l, s]) => [un(l), s]));
    const ranking = (raw.ranking ?? []).map(un);
    const notes = Object.fromEntries(Object.entries(raw.notes ?? {}).map(([l, n]) => [un(l), n]));
    const unblinded = { ...raw, scores, ranking, notes };
    writeJson(join(dir, roundName, 'unblinded', `${seat}.json`), unblinded);
    reports.push({ seat, family, ...unblinded });
  }
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const per = {};
  const builtBy = Object.fromEntries(council.directions.map((d) => [d.id, d.family]));
  // The families with seats on this council, in lab.json order (a family turned off since keeps its place at the end).
  const seated = [...new Set(reports.map((r) => r.family))].sort((a, b) => (FAMILY_NAMES.indexOf(a) + 1 || 99) - (FAMILY_NAMES.indexOf(b) + 1 || 99));
  for (const id of ids) {
    const byCat = Object.fromEntries(cats.map((c) => [c, mean(reports.map((r) => r.scores[id]?.[c]).filter((v) => typeof v === 'number'))]));
    const overallFor = (rs) => mean(rs.map((r) => mean(cats.map((c) => r.scores[id]?.[c]).filter((v) => typeof v === 'number'))).filter((v) => v != null));
    const counts = reports.map((r) => r.scores[id]?.concept_count).filter((v) => typeof v === 'number').sort((a, b) => a - b);
    const byFamily = Object.fromEntries(seated.map((f) => [f, overallFor(reports.filter((r) => r.family === f))]));
    per[id] = {
      overall: overallFor(reports),
      by_family: byFamily,
      balanced: mean(Object.values(byFamily).filter((v) => v != null)),
      cross: builtBy[id] && seated.length > 1 ? overallFor(reports.filter((r) => r.family !== builtBy[id])) : null,
      by_category: byCat,
      concept_count_median: counts.length ? counts[Math.floor(counts.length / 2)] : null,
      borda: 0,
      problems_raised: reports.reduce((n, r) => n + (r.notes[id]?.problems?.length ?? 0), 0),
    };
  }
  for (const r of reports) r.ranking.forEach((id, pos) => { if (per[id]) per[id].borda += ids.length - 1 - pos; });
  const rankBy = (key) => [...ids].filter((id) => per[id][key] != null).sort((a, b) => per[b][key] - per[a][key]);
  const order = [...ids].sort((a, b) => per[b].borda - per[a].borda || per[b].overall - per[a].overall);
  // Each family's ranking from its seats' mean scores. A split: two families 2+ places apart.
  const familyRank = Object.fromEntries(seated.map((f) => [f, [...ids].filter((id) => per[id].by_family[f] != null).sort((a, b) => per[b].by_family[f] - per[a].by_family[f])]));
  for (const id of ids) {
    const ranks = Object.fromEntries(seated.map((f) => [f, familyRank[f].indexOf(id) + 1]).filter(([, r]) => r > 0));
    const rs = Object.values(ranks);
    per[id].split = rs.length > 1 && Math.max(...rs) - Math.min(...rs) >= 2 ? { ranks } : null;
  }
  // For each family F: mean over F-built directions of (F seats' score − other families' seats' score).
  const bias = {};
  for (const fam of seated) {
    const diffs = ids.filter((id) => builtBy[id] === fam && per[id].by_family[fam] != null && per[id].cross != null).map((id) => per[id].by_family[fam] - per[id].cross);
    if (diffs.length) bias[fam] = mean(diffs);
  }
  return { council, reports, per, order, cats, bias, seated, rankBy };
}

const { council, reports, per, order, cats, bias, seated, rankBy } = aggregate(councilDir, round);
let noise = null;
if (compare) {
  const other = aggregate(resolve(compare), round);
  const diffs = order.filter((id) => other.per[id]?.overall != null && per[id].overall != null).map((id) => Math.abs(per[id].overall - other.per[id].overall));
  noise = { compared_with: rel(resolve(compare)), mean_abs_diff: diffs.reduce((a, b) => a + b, 0) / (diffs.length || 1), max_abs_diff: Math.max(0, ...diffs) };
  const noisePath = join(LAB, 'stages/noise.json');
  const all = existsSync(noisePath) ? readJson(noisePath) : {};
  all[council.stage] = { ...noise, council: rel(councilDir), round };
  writeJson(noisePath, all);
}

const summary = {
  stage: council.stage,
  round,
  seats: reports.map((r) => ({ seat: r.seat, family: r.family, spec_check: r.spec_check })),
  ranking: order,
  families: seated,
  cross_family_ranking: seated.length > 1 ? rankBy('cross') : [],
  family_balanced_ranking: seated.length > 1 ? rankBy('balanced') : [],
  own_family_bias: bias,
  directions: Object.fromEntries(order.map((id) => [id, { ...per[id], dir: council.directions.find((d) => d.id === id)?.dir, family: council.directions.find((d) => d.id === id)?.family }])),
  noise,
};
writeJson(join(councilDir, 'summary.json'), summary);

const f = (v) => (v == null ? '–' : v.toFixed(2));
const famCols = seated.map((fam) => `${familyLabel(fam)} seats`);
const md = [
  `# Council summary: ${council.stage}, ${round}`,
  '',
  `${reports.length} seats: ${reports.map((r) => `${r.seat} (${r.family})`).join(', ')}.`,
  '',
  `| Rank | Direction | Built by | Borda | Overall | Cross-family | Balanced | ${famCols.join(' | ')} | Split | Concepts | ${cats.join(' | ')} |`,
  `|${Array(9 + famCols.length + cats.length).fill('---').join('|')}|`,
  ...order.map((id, i) => {
    const p = per[id];
    const by = council.directions.find((d) => d.id === id)?.family ?? '–';
    const split = p.split ? Object.entries(p.split.ranks).map(([fam, r]) => `${familyLabel(fam)} #${r}`).join(' vs ') : '';
    return `| ${i + 1} | ${id} | ${by} | ${p.borda} | ${f(p.overall)} | ${f(p.cross)} | ${f(p.balanced)} | ${seated.map((fam) => f(p.by_family[fam])).join(' | ')} | ${split} | ${p.concept_count_median ?? '–'} | ${cats.map((c) => f(p.by_category[c])).join(' | ')} |`;
  }),
  '',
  Object.keys(bias).length ? `Own-family bias (a family's seats minus the other families' seats, on that family's own work): ${Object.entries(bias).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v.toFixed(2)}`).join(', ')}.` : 'Own-family bias: not measurable (one family only, or builders unknown).',
  seated.length > 1 ? `Cross-family ranking: ${summary.cross_family_ranking.join(', ')}. Family-balanced ranking: ${summary.family_balanced_ranking.join(', ')}.` : '',
  '',
  noise ? `Noise check against ${noise.compared_with}: mean difference ${noise.mean_abs_diff.toFixed(2)}, largest ${noise.max_abs_diff.toFixed(2)}.` : 'No noise check in this run.',
  '',
];
writeFileSync(join(councilDir, 'summary.md'), md.join('\n'));
console.log(md.join('\n'));
