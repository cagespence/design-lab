// Cross-lab reference library cache: reuse pattern syntheses and measured screenshots across labs
// instead of re-scouting common decisions from scratch.
//
//   node tools/refs-cache.mjs list
//   node tools/refs-cache.mjs search <query>
//   node tools/refs-cache.mjs export [<areaId>]        export scouted areas from references/ to the shared library
//   node tools/refs-cache.mjs import <slug> [--as <areaId>]   import a cached area into references/<areaId>/
//
// Library location: $DESIGN_LAB_REFS, else lab.json references.library, else ~/.design-lab/references
// (or ~/.design-lab-v2/references, where v2 kept it as a plugin of its own, while that's the only one there).
// Orchestrator-only (guard.mjs blocks lab agents from running it).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { CONFIG, LAB, REFS, ensureDir, readJson, writeJson } from './lib.mjs';

const rawLibrary = process.env.DESIGN_LAB_REFS
  ?? CONFIG.references?.library?.replace(/^~(?=$|\/)/, homedir())
  ?? [join(homedir(), '.design-lab/references'), join(homedir(), '.design-lab-v2/references')].find((p) => existsSync(p))
  ?? join(homedir(), '.design-lab/references');
const LIBRARY = resolve(LAB, rawLibrary);
const INDEX = join(LIBRARY, 'index.json');
const LAB_SLUG = String(CONFIG.name ?? 'lab').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lab';

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const asArea = flag('--as');
const [cmd, arg] = argv;

const loadIndex = () => (existsSync(INDEX) ? readJson(INDEX) : { entries: {} });
const safeSlug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'area';
function assertAreaId(val, label) {
  const s = String(val ?? '').trim();
  if (!s || s === '.' || s === '..' || /[\/\\]/.test(s) || s.includes('..')) {
    console.error(`Invalid ${label} "${val}": must be a single folder name without "/" or "..".`);
    process.exit(2);
  }
  return s;
}

function areaMeta(areaId) {
  const areasPath = join(REFS, 'areas.json');
  const areas = existsSync(areasPath) ? (readJson(areasPath).areas ?? []) : [];
  return areas.find((a) => a.id === areaId) ?? { id: areaId, question: areaId };
}

function summarizeArea(dir) {
  const files = readdirSync(dir);
  const images = files.filter((f) => /\.(png|webp|jpe?g)$/i.test(f));
  const measures = files.filter((f) => f.endsWith('.measure.json'));
  const indexMd = existsSync(join(dir, 'INDEX.md')) ? readFileSync(join(dir, 'INDEX.md'), 'utf8') : '';
  const synth = indexMd.match(/##\s+Synthesis([\s\S]*)$/)?.[1]?.trim() ?? '';
  return { images: images.length, measures: measures.length, has_index: !!indexMd, synthesis_excerpt: synth.slice(0, 400) };
}

if (cmd === 'export') {
  ensureDir(LIBRARY);
  const idx = loadIndex();
  const areas = arg
    ? [assertAreaId(arg, 'areaId')]
    : (existsSync(REFS) ? readdirSync(REFS).filter((d) => statSync(join(REFS, d)).isDirectory() && existsSync(join(REFS, d, 'INDEX.md'))) : []);
  if (!areas.length) { console.log('No scouted reference areas with INDEX.md to export.'); process.exit(0); }
  let count = 0;
  for (const id of areas) {
    const src = join(REFS, id);
    if (!existsSync(join(src, 'INDEX.md'))) { console.warn(`skipped ${id}: missing INDEX.md`); continue; }
    const slug = safeSlug(id);
    const dst = join(LIBRARY, slug);
    mkdirSync(dst, { recursive: true });
    cpSync(src, dst, { recursive: true, force: true });
    const meta = areaMeta(id);
    const info = summarizeArea(dst);
    idx.entries[slug] = {
      slug,
      area_id: id,
      question: meta.question ?? id,
      source_lab: LAB_SLUG,
      updated_at: new Date().toISOString(),
      ...info,
    };
    count++;
    console.log(`exported ${id} → ${dst} (${info.images} images, ${info.measures} measured)`);
  }
  writeJson(INDEX, idx);
  console.log(`refs-cache: ${count} area(s) exported to ${LIBRARY}`);
} else if (cmd === 'list' || cmd === 'search') {
  const idx = loadIndex();
  const q = (arg ?? '').toLowerCase();
  const entries = Object.values(idx.entries ?? {}).filter((e) => !q || `${e.slug} ${e.question} ${e.synthesis_excerpt}`.toLowerCase().includes(q));
  if (!entries.length) {
    console.log(q ? `No cached references matching "${arg}" in ${LIBRARY}.` : `Reference library is empty (${LIBRARY}).`);
    process.exit(0);
  }
  for (const e of entries) {
    console.log(`- ${e.slug}: ${e.question} (${e.images} imgs, ${e.measures} measured, from ${e.source_lab})`);
  }
} else if (cmd === 'import') {
  if (!arg) { console.error('usage: refs-cache.mjs import <slug> [--as <areaId>]'); process.exit(2); }
  const slug = safeSlug(assertAreaId(arg, 'slug'));
  const src = join(LIBRARY, slug);
  if (!existsSync(src)) { console.error(`No cached reference "${slug}" in ${LIBRARY}. Run list to see available areas.`); process.exit(1); }
  const targetId = asArea != null ? assertAreaId(asArea, '--as') : slug;
  const dst = join(REFS, targetId);
  mkdirSync(dst, { recursive: true });
  cpSync(src, dst, { recursive: true, force: true });
  const info = summarizeArea(dst);
  console.log(`imported ${slug} → references/${targetId}/ (${info.images} images, ${info.measures} measured)`);
} else {
  console.error('usage: refs-cache.mjs list | search <query> | export [<areaId>] | import <slug> [--as <areaId>]');
  process.exit(2);
}
