// Calibration: build A/B pairs from the scouted references, then measure how often each judge seat,
// on each model family, picks the same screen as the owner.
//
//   node tools/calibration.mjs pairs [perArea=2]     → calibration/pairs.json and calibration/pack/
//   node tools/calibration.mjs score                 → calibration/agreement.md, agreement.json, seat-families.json
//
// References live in references/<area>/ as <product>-<nn>.<ext>, with references/<area>/INDEX.md.
// Judge picks live in calibration/judges*/<seat>-<family>.json (every judges* folder is pooled, so a
// second calibration round adds to the first). Owner picks are in stages/gates/calibration.json.
//
// seat-families.json names the family whose picks agree with the owner most, per seat. tools/rubrics.mjs
// uses it to decide which family sits in each council seat.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTERS, CONFIG, FAMILIES, FAMILY_NAMES, LAB, REFS, parseLooseJson, readJson, shuffle, writeJson } from './lib.mjs';

const [cmd, perAreaArg] = process.argv.slice(2);
const MIN_AGREEMENT = 0.6;

if (cmd === 'pairs') {
  const areas = readJson(join(REFS, 'areas.json')).areas;
  const perArea = Number(perAreaArg ?? 2);
  const pairs = [];
  for (const area of areas) {
    const dir = join(REFS, area.id);
    if (!existsSync(dir)) { console.warn(`no scout output for ${area.id}`); continue; }
    const index = existsSync(join(dir, 'INDEX.md')) ? readFileSync(join(dir, 'INDEX.md'), 'utf8') : '';
    const files = shuffle(readdirSync(dir).filter((f) => /\.(png|webp|jpe?g)$/i.test(f)), `pairs:${area.id}`);
    // Caption = product, what it shows, and why, from the INDEX row's cells. Never cut mid-sentence:
    // the owner reads these to judge the pair.
    const captionFor = (f) => {
      const row = index.split('\n').find((l) => l.includes(f));
      if (!row) return f;
      const cells = row.split('|').slice(1, -1).map((c) => c.trim());
      const clean = (c) => (c ?? '').replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
      // Columns: File | Product | Viewport | What it shows | Why | Source
      const [, product, , shows, why] = cells.map(clean);
      const end = (t) => (t && !/[.!?]$/.test(t) ? `${t}.` : t);
      return [product && shows ? `${product}: ${end(shows)}` : end(shows || product), end(why)].filter(Boolean).join(' ');
    };
    // Two screens of one product teach nothing about taste, so a pair always holds two products.
    const product = (f) => f.split('-')[0];
    const unused = [...files];
    while (unused.length > 1 && pairs.filter((p) => p.area === area.id).length < perArea) {
      const a = unused.shift();
      const j = unused.findIndex((f) => product(f) !== product(a));
      if (j < 0) break;
      const [b] = unused.splice(j, 1);
      pairs.push({
        id: `p${String(pairs.length + 1).padStart(2, '0')}`,
        area: area.id,
        question: area.calibration_question ?? `Which screen handles "${area.question}" better?`,
        a: { file: `references/${area.id}/${a}`, caption: captionFor(a) },
        b: { file: `references/${area.id}/${b}`, caption: captionFor(b) },
      });
    }
  }
  writeJson(join(LAB, 'calibration/pairs.json'), pairs);
  // A self-contained pack for judges: the pair images under neutral names, plus the pairs list.
  const pack = join(LAB, 'calibration/pack');
  rmSync(pack, { recursive: true, force: true });
  mkdirSync(pack, { recursive: true });
  const packPairs = pairs.map((p) => {
    const ext = (f) => f.slice(f.lastIndexOf('.'));
    copyFileSync(join(LAB, p.a.file), join(pack, `${p.id}-a${ext(p.a.file)}`));
    copyFileSync(join(LAB, p.b.file), join(pack, `${p.id}-b${ext(p.b.file)}`));
    return { id: p.id, question: p.question, a: `${p.id}-a${ext(p.a.file)}`, b: `${p.id}-b${ext(p.b.file)}` };
  });
  writeJson(join(pack, 'pairs.json'), packPairs);
  console.log(`wrote ${pairs.length} pairs to calibration/pairs.json and a judge pack in calibration/pack/`);
} else if (cmd === 'score') {
  const owner = readJson(join(LAB, 'stages/gates/calibration.json'));
  const ownerPick = Object.fromEntries(owner.picks.map((p) => [p.id, p.pick]));
  // Pool every judges* folder: calibration/judges, calibration/judges-r2, …
  const pooled = {};
  // Files are <seat>-<family>.json. Any family the lab knows of counts, on or off.
  const known = new Set(['claude', ...Object.keys(ADAPTERS), ...Object.keys(CONFIG.families ?? {})]);
  const parse = (base) => { const i = base.lastIndexOf('-'); return i > 0 && known.has(base.slice(i + 1)) ? [base.slice(0, i), base.slice(i + 1)] : [base, 'claude']; };
  for (const d of readdirSync(join(LAB, 'calibration')).filter((d) => d.startsWith('judges'))) {
    for (const f of readdirSync(join(LAB, 'calibration', d)).filter((f) => f.endsWith('.json'))) {
      const [seat, family] = parse(f.replace('.json', ''));
      let j;
      try { j = parseLooseJson(readFileSync(join(LAB, 'calibration', d, f), 'utf8')); } catch { console.warn(`unreadable: calibration/${d}/${f}`); continue; }
      const key = `${seat}|${family}`;
      pooled[key] ??= { seat, family, agree: 0, total: 0 };
      for (const p of (j.picks ?? []).filter((p) => ownerPick[p.id])) {
        pooled[key].total += 1;
        if (p.pick === ownerPick[p.id]) pooled[key].agree += 1;
      }
    }
  }
  const rows = Object.values(pooled).map((r) => ({ ...r, rate: r.total ? r.agree / r.total : 0 })).sort((a, b) => b.rate - a.rate || a.seat.localeCompare(b.seat));
  // The family to seat for each seat: the highest agreement rate among families that are on; on a
  // tie, the one listed first in lab.json (Claude first).
  const best = {};
  for (const r of rows) {
    if (!FAMILIES[r.family]) continue;
    const cur = best[r.seat];
    if (!cur || r.rate > cur.rate || (r.rate === cur.rate && FAMILY_NAMES.indexOf(r.family) < FAMILY_NAMES.indexOf(cur.family))) best[r.seat] = r;
  }
  const seatFamilies = Object.fromEntries(Object.entries(best).map(([seat, r]) => [seat, { family: r.family, rate: r.rate, keep: r.rate >= MIN_AGREEMENT }]));
  writeJson(join(LAB, 'calibration/agreement.json'), rows);
  writeJson(join(LAB, 'calibration/seat-families.json'), seatFamilies);
  const md = [
    '# Calibration agreement', '',
    `How often each seat picked the same screen as the owner, per model family. A seat below ${MIN_AGREEMENT * 100}% on every family gets rewritten or dropped before F0.`, '',
    '| Seat | Family | Agreed | Rate |', '|---|---|---|---|',
    ...rows.map((r) => `| ${r.seat} | ${r.family} | ${r.agree} of ${r.total} | ${Math.round(r.rate * 100)}% |`), '',
    '## Family per seat', '',
    '| Seat | Seat it on | Rate | Keep? |', '|---|---|---|---|',
    ...Object.entries(seatFamilies).map(([s, v]) => `| ${s} | ${v.family} | ${Math.round(v.rate * 100)}% | ${v.keep ? 'yes' : 'rewrite or drop'} |`), '',
    'Next: node tools/rubrics.mjs (it reads calibration/seat-families.json).', '',
  ];
  writeFileSync(join(LAB, 'calibration/agreement.md'), md.join('\n'));
  console.log(md.join('\n'));
} else {
  console.error('usage: calibration.mjs pairs [perArea] | score');
  process.exit(2);
}
