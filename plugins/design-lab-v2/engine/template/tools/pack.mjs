// Build clean review packs for auditors, unscored critics, the synthesizer, or F3 visual rivals.
// No 1–10 scoring rubrics or calibration needed.
//
//   node tools/pack.mjs <stage> <reviewDir> <directionDir>... [--scenarios 1,2] [--blind]
//
// Writes:
//   <reviewDir>/review.json            stage, directions, scenarios, blind flag
//   <reviewDir>/pack/<id-or-label>/    contact sheets, key frames, thesis/assumes, walks.md
//   <reviewDir>/mapping.json           label -> direction id (when --blind, e.g. F3 rivals)
import { copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, LABELS, VIEWPORTS, ensureDir, groupOf, playwright, readJson, rel, shuffle, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const scenarioFlag = flag('--scenarios');
const blind = has('--blind');
const [stage, reviewArg, ...dirArgs] = args;
if (!stage || !reviewArg || dirArgs.length < 1) {
  console.error('usage: pack.mjs <stage> <reviewDir> <directionDir>... [--scenarios 1,2] [--blind]');
  process.exit(2);
}
const reviewDir = ensureDir(resolve(reviewArg));
const scenarios = scenarioFlag ? new Set(scenarioFlag.split(',').map((n) => `s${n.trim().padStart(2, '0')}`)) : null;
const stageLower = stage.toLowerCase();
const isSketch = ['f0', 'probes', 'visual'].includes(stageLower);
const UTILITY_DIRS = new Set(['review', 'final', 'ds', 'rivals']);

const directions = [];
for (const d of dirArgs) {
  const dir = resolve(d);
  if (dir === reviewDir) continue;
  if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
  const hasMeta = existsSync(join(dir, 'meta.json'));
  const manifestPath = join(dir, 'captures/manifest.json');
  const hasManifest = existsSync(manifestPath);
  if (UTILITY_DIRS.has(basename(dir)) && !hasMeta && !hasManifest) continue;
  const meta = hasMeta ? readJson(join(dir, 'meta.json')) : { id: basename(dir), name: basename(dir) };
  const captures = hasManifest ? readJson(manifestPath) : [];
  if (!captures.length && !['f0', 'probes'].includes(stageLower)) throw new Error(`${meta.id}: no captures. Run tools/capture.mjs first.`);
  directions.push({ id: meta.id ?? basename(dir), dir, meta, captures });
}
if (!directions.length) {
  console.error(`pack.mjs: no valid direction folders found for ${stage}.`);
  process.exit(1);
}

let browser = null;
async function getBrowser() {
  if (!browser) {
    const { chromium } = playwright();
    browser = await chromium.launch();
  }
  return browser;
}

const isScenario = (g) => /^s\d\d$/.test(g);
const groupTitle = (g) => (g === 'edges' ? 'Edge cases' : isScenario(g) ? `Scenario ${Number(g.slice(1))}` : 'Screens');
const frameWidth = (vp) => { const w = VIEWPORTS[vp]?.width ?? 1440; return w >= 800 ? 720 : Math.round(w * 0.6); };

const redactText = (text, d, label) => {
  if (!blind) return text;
  let out = String(text ?? '');
  const tokens = [...new Set([d.id, d.meta?.direction, d.meta?.name].filter((t) => typeof t === 'string' && t.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const tok of tokens) out = out.replaceAll(tok, label);
  return out;
};

const redactFilename = (name, d) => {
  let out = String(name ?? '');
  const tokens = [...new Set([d.id, ...(blind ? [d.meta?.direction] : [])].filter((t) => typeof t === 'string' && t.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const tok of tokens) out = out.replaceAll(tok, 'dir');
  return out;
};

async function contactSheet(direction, group, items, out, label) {
  const mime = (f) => ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[f.slice(f.lastIndexOf('.')).toLowerCase()] ?? 'image/png');
  const src = (c) => `data:${mime(c.file)};base64,${readFileSync(join(LAB, c.file)).toString('base64')}`;
  const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const img = (c, w) => `<figure><figcaption>${escHtml(redactText(c.caption ?? '', direction, label))}${c.theme === 'dark' ? ' (dark)' : ''}${c.profile ? ` [${escHtml(c.profile)}]` : ''}</figcaption><img src="${src(c)}" style="width:${w}px"></figure>`;
  const vps = [...Object.keys(VIEWPORTS), ...new Set(items.map((c) => c.viewport).filter((v) => !VIEWPORTS[v]))];
  const rows = vps.map((vp) => items.filter((c) => c.viewport === vp).map((c) => img(c, frameWidth(vp))).join('')).filter(Boolean);
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:16px;background:#fff;font:13px system-ui;width:1460px}
    h1{font-size:16px;margin:0 0 8px} .grid{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:16px}
    figure{margin:0} figcaption{max-width:720px;margin-bottom:4px;color:#333} img{display:block;border:1px solid #bbb}
  </style><h1>${groupTitle(group)}</h1>${rows.map((r) => `<div class="grid">${r}</div>`).join('')}`;
  const b = await getBrowser();
  const page = await b.newPage({ viewport: { width: 1492, height: 800 } });
  try {
    await page.setContent(html, { waitUntil: 'load' });
    const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length);
    if (broken) throw new Error(`${direction.id} ${group}: ${broken} image(s) failed to load in contact sheet`);
    await page.screenshot({ path: out, fullPage: true });
  } finally {
    await page.close();
  }
}

const packDir = join(reviewDir, 'pack');
rmSync(packDir, { recursive: true, force: true });
ensureDir(packDir);

const order = blind ? shuffle(directions, `${reviewDir}:blind`) : directions;
const mapping = {};
const captions = {};
const readme = [`# Review pack (${stage})`, '', `${order.length} direction(s)${blind ? `, blind-labeled ${LABELS.slice(0, order.length).join(', ')}` : ''}.`, ''];

try {
  for (const [i, d] of order.entries()) {
    const label = blind ? LABELS[i] : d.id;
    mapping[label] = d.id;
    const labelDir = ensureDir(join(packDir, label));
    const files = [];

    const assumes = d.meta.assumes ?? [];
    if (assumes.length) {
      const lines = assumes.map((a) => (typeof a === 'string' ? `- ${a}` : `- **${a.part ?? ''}**: ${a.needs ?? ''}`));
      writeFileSync(join(labelDir, 'assumes.md'), redactText(['# What this direction assumes', '', ...lines, ''].join('\n'), d, label));
      files.push('assumes.md');
    }
    if (existsSync(join(d.dir, 'thesis.md'))) {
      if (blind) writeFileSync(join(labelDir, 'thesis.md'), redactText(readFileSync(join(d.dir, 'thesis.md'), 'utf8'), d, label));
      else copyFileSync(join(d.dir, 'thesis.md'), join(labelDir, 'thesis.md'));
      files.push('thesis.md');
    }
    if (isSketch) {
      for (const c of d.captures) {
        const name = redactFilename(`frame-${c.id}.png`, d);
        copyFileSync(join(LAB, c.file), join(labelDir, name));
        captions[`${label}/${name}`] = redactText(`${c.viewport}: ${c.caption ?? ''}`, d, label);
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
        await contactSheet(d, g, items, join(labelDir, name), label);
        captions[`${label}/${name}`] = `${groupTitle(g)}: ${items.length} frames`;
        files.push(name);
      }
      const keys = d.meta.key_frames ?? d.meta.key_states ?? [];
      for (const k of keys) {
        const c = d.captures.find((x) => x.id === k);
        if (!c) continue;
        const name = redactFilename(`key-${basename(c.file)}`, d);
        copyFileSync(join(LAB, c.file), join(labelDir, name));
        captions[`${label}/${name}`] = redactText(`Key frame: ${c.caption ?? ''}`, d, label);
        files.push(name);
      }
      const walksSummary = join(d.dir, 'walks/summary.json');
      if (existsSync(walksSummary)) {
        const summary = readJson(walksSummary);
        writeFileSync(join(labelDir, 'walks.md'), redactText(String(summary.markdown ?? '').replaceAll(d.id, label), d, label));
        files.push('walks.md');
      }
      const slotsPath = join(d.dir, 'captures/slots.json');
      if (existsSync(slotsPath)) {
        if (blind) writeFileSync(join(labelDir, 'slots.json'), redactText(readFileSync(slotsPath, 'utf8'), d, label));
        else copyFileSync(slotsPath, join(labelDir, 'slots.json'));
        files.push('slots.json');
      }
    }
    readme.push(`## ${label}${blind ? '' : ` — ${d.meta.name ?? d.id}`}`, '', ...files.map((f) => `- ${f}`), '');
  }
} finally {
  await browser?.close();
}

writeFileSync(join(packDir, 'README.md'), readme.join('\n'));
writeJson(join(packDir, 'captions.json'), captions);
writeJson(join(reviewDir, 'mapping.json'), mapping);
writeJson(join(reviewDir, 'review.json'), {
  stage,
  blind,
  scenarios: scenarioFlag ?? 'all',
  directions: directions.map((d) => {
    const builder = existsSync(join(d.dir, 'builder.json')) ? readJson(join(d.dir, 'builder.json')) : {};
    return { id: d.id, name: d.meta.name ?? d.id, dir: rel(d.dir), family: builder.family ?? d.meta.family ?? null, rival: !!d.meta.rival };
  }),
});
console.log(`packed ${directions.length} direction(s) for ${stage} into ${rel(reviewDir)}${blind ? ' (blind)' : ''}`);
