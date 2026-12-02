// Build blind judge packs for one council.
//
//   node tools/pack.mjs <stage> <councilDir> <directionDir>... [--scenarios 1,2,3] [--seats a,b]
//
// Each seat gets its own shuffled A/B/C labels. The label→direction mapping is written to
// <councilDir>/mapping.json, outside every pack. Judges only ever see <councilDir>/packs/<seat>/.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, LABELS, STAGES, VIEWPORTS, ensureDir, groupOf, playwright, readJson, rel, shuffle, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const scenarioFlag = flag('--scenarios');
const seatFlag = flag('--seats');
const [stage, councilArg, ...dirArgs] = args;
if (!STAGES[stage] || !councilArg || dirArgs.length < 2) {
  console.error('usage: pack.mjs <F0|F1|F2|F3> <councilDir> <directionDir> <directionDir>... [--scenarios 1,2] [--seats a,b]');
  process.exit(2);
}
const councilDir = ensureDir(resolve(councilArg));
const seats = STAGES[stage].council.filter((s) => !seatFlag || seatFlag.split(',').includes(s.seat));
const scenarios = scenarioFlag ? new Set(scenarioFlag.split(',').map((n) => `s${n.padStart(2, '0')}`)) : null;

const directions = dirArgs.map((d) => {
  const dir = resolve(d);
  const meta = readJson(join(dir, 'meta.json'));
  const manifestPath = join(dir, 'captures/manifest.json');
  const captures = existsSync(manifestPath) ? readJson(manifestPath) : [];
  if (!captures.length && stage !== 'F0') throw new Error(`${meta.id}: no captures. Run tools/capture.mjs first.`);
  return { id: meta.id, dir, meta, captures };
});

const { chromium } = playwright();
const browser = await chromium.launch();

// One contact sheet per group (scenario, edge cases, or other screens): one row per viewport in
// lab.json order. Wide viewports show two-up at half size, narrow ones in a row at 60%. Captions
// sit above each frame.
const isScenario = (g) => /^s\d\d$/.test(g);
const groupTitle = (g) => (g === 'edges' ? 'Edge cases' : isScenario(g) ? `Scenario ${Number(g.slice(1))}` : 'Other screens');
const frameWidth = (vp) => { const w = VIEWPORTS[vp]?.width ?? 1440; return w >= 800 ? 720 : Math.round(w * 0.6); };
async function contactSheet(direction, group, items, out) {
  // Inline the images: a page made with setContent may not load file:// URLs.
  const mime = (f) => ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[f.slice(f.lastIndexOf('.')).toLowerCase()] ?? 'image/png');
  const src = (c) => `data:${mime(c.file)};base64,${readFileSync(join(LAB, c.file)).toString('base64')}`;
  const img = (c, w) => `<figure><figcaption>${c.caption.replace(/</g, '&lt;')}${c.theme === 'dark' ? ' (dark)' : ''}</figcaption><img src="${src(c)}" style="width:${w}px"></figure>`;
  const vps = [...Object.keys(VIEWPORTS), ...new Set(items.map((c) => c.viewport).filter((v) => !VIEWPORTS[v]))];
  const rows = vps.map((vp) => items.filter((c) => c.viewport === vp).map((c) => img(c, frameWidth(vp))).join('')).filter(Boolean);
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:16px;background:#fff;font:13px system-ui;width:1460px}
    h1{font-size:16px;margin:0 0 8px} .grid{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:16px}
    figure{margin:0} figcaption{max-width:720px;margin-bottom:4px;color:#333} img{display:block;border:1px solid #bbb}
  </style><h1>${groupTitle(group)}</h1>${rows.map((r) => `<div class="grid">${r}</div>`).join('')}`;
  const page = await browser.newPage({ viewport: { width: 1492, height: 800 } });
  await page.setContent(html, { waitUntil: 'load' });
  const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length);
  if (broken) throw new Error(`${direction.id} ${group}: ${broken} image(s) failed to load in the contact sheet`);
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}

const mapping = {};
for (const { seat } of seats) {
  const order = shuffle(directions, `${councilDir}:${seat}`);
  const packDir = ensureDir(join(councilDir, 'packs', seat));
  const captions = {};
  const readme = [`# Judge pack (${stage})`, '', `${order.length} directions, labeled ${LABELS.slice(0, order.length).join(', ')} in random order. Each label is a different direction for the same brief.`, ''];
  mapping[seat] = {};
  for (const [i, d] of order.entries()) {
    const label = LABELS[i];
    mapping[seat][label] = d.id;
    const labelDir = ensureDir(join(packDir, label));
    const files = [];
    // What the direction leans on (meta.json assumes), so judges don't score a stated answer as
    // missing. Only the parts and needs: never the id or family, which would unblind the pack.
    const assumes = d.meta.assumes ?? [];
    if (assumes.length) {
      const lines = assumes.map((a) => (typeof a === 'string' ? `- ${a}` : `- **${a.part ?? ''}**: ${a.needs ?? ''}`));
      writeFileSync(join(labelDir, 'assumes.md'), ['# What this direction assumes', '', 'Parts that depend on technology or data the brief does not promise. A stated assumption is an answer, not a gap.', '', ...lines, ''].join('\n'));
      files.push('assumes.md');
    }
    if (stage === 'F0') {
      copyFileSync(join(d.dir, 'thesis.md'), join(labelDir, 'thesis.md'));
      files.push('thesis.md');
      for (const c of d.captures) {
        const name = `sketch-${c.viewport}.png`;
        copyFileSync(join(LAB, c.file), join(labelDir, name));
        captions[`${label}/${name}`] = c.caption;
        files.push(name);
      }
    } else {
      const groups = new Map();
      for (const c of d.captures) {
        const g = groupOf(c.id);
        const key = g.startsWith('edge-') ? 'edges' : isScenario(g) ? g : 'screens';
        if (scenarios && isScenario(key) && !scenarios.has(key)) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
      }
      for (const [g, items] of [...groups].sort()) {
        const name = `${g}.png`;
        await contactSheet(d, g, items, join(labelDir, name));
        captions[`${label}/${name}`] = `${groupTitle(g)}: ${items.length} frames, one row per viewport (${Object.keys(VIEWPORTS).join(', ')})`;
        files.push(name);
      }
      const keys = d.meta.key_frames ?? d.meta.key_states ?? [];
      for (const k of keys) {
        const c = d.captures.find((x) => x.id === k);
        if (!c) continue;
        const name = `key-${basename(c.file)}`.replace(d.id, 'dir');
        copyFileSync(join(LAB, c.file), join(labelDir, name));
        captions[`${label}/${name}`] = `Key frame at full size: ${c.caption}`;
        files.push(name);
      }
      const walks = join(d.dir, 'walks');
      if (stage === 'F2' && existsSync(walks)) {
        const summary = readJson(join(walks, 'summary.json'));
        writeFileSync(join(labelDir, 'walks.md'), summary.markdown.replaceAll(d.id, 'this direction'));
        files.push('walks.md');
      }
    }
    readme.push(`## ${label}`, '', ...files.map((f) => `- ${f}`), '');
  }
  writeFileSync(join(packDir, 'README.md'), readme.join('\n'));
  writeJson(join(packDir, 'captions.json'), captions);
}

await browser.close();
writeJson(join(councilDir, 'mapping.json'), mapping);
writeJson(join(councilDir, 'council.json'), {
  stage,
  seats,
  scenarios: scenarioFlag ?? 'all',
  directions: directions.map((d) => {
    const builder = existsSync(join(d.dir, 'builder.json')) ? readJson(join(d.dir, 'builder.json')) : {};
    return { id: d.id, dir: rel(d.dir), family: builder.family ?? d.meta.family ?? null };
  }),
});
console.log(`packed ${directions.length} directions for ${seats.length} seats in ${rel(councilDir)}`);
