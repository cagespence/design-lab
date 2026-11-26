// Pick rival products for F3 and lay each one out as a "direction" that pack.mjs can put in a blind
// council beside the lab's own screens. Judges score both without knowing which is which, so the
// lab's polish is measured against real products, not against itself.
//
//   node tools/rivals.mjs [--count N] [--products a,b] [--max-images 6]
//
// Default pick: the products whose screens the owner chose most often at calibration, then the
// products with the most references. --products names them instead (the <product> part of
// references/<area>/<product>-<nn>.<ext>).
//
// Output: stages/F3/rivals/rival-<product>/{meta.json, captures/*.png|jpg|webp, captures/manifest.json}
import { copyFileSync, existsSync, openSync, readFileSync, readSync, closeSync, readdirSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { CONFIG, DEFAULT_VIEWPORT, LAB, REFS, VIEWPORTS, ensureDir, readJson, rel, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const count = Number(flag('--count', String(CONFIG.stages?.F3?.rivals ?? 3)));
const named = flag('--products');
const maxImages = Number(flag('--max-images', '6'));
const OUT = join(LAB, 'stages/F3/rivals');

// Width and height from the file header, enough to tell a phone screen from a desktop one.
function sizeOf(file) {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(64 * 1024);
  const n = readSync(fd, buf, 0, buf.length, 0);
  closeSync(fd);
  const b = buf.subarray(0, n);
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
  }
  return null;
}

// The narrowest viewport for tall, narrow screens; the default viewport for the rest.
const narrowest = Object.entries(VIEWPORTS).sort(([, a], [, b]) => a.width - b.width)[0][0];
const viewportFor = (size) => (size && size.width < size.height * 0.75 && size.width < 1200 ? narrowest : DEFAULT_VIEWPORT);

const areas = existsSync(join(REFS, 'areas.json')) ? readJson(join(REFS, 'areas.json')).areas : [];
const refs = [];
for (const area of areas) {
  const dir = join(REFS, area.id);
  if (!existsSync(dir)) continue;
  const index = existsSync(join(dir, 'INDEX.md')) ? readFileSync(join(dir, 'INDEX.md'), 'utf8') : '';
  for (const f of readdirSync(dir).filter((f) => /\.(png|webp|jpe?g)$/i.test(f)).sort()) {
    const line = index.split('\n').find((l) => l.includes(f)) ?? '';
    const caption = line.replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/`[^`]*`/g, '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    refs.push({ area: area.id, file: join(dir, f), name: f, product: f.split('-')[0], caption: caption || `${f.split('-')[0]}: ${area.id}` });
  }
}
if (!refs.length) { console.error('No references found under references/. Run the scout first.'); process.exit(1); }

let products;
if (named) products = named.split(',').map((s) => s.trim()).filter(Boolean);
else {
  const wins = {};
  const calPath = join(LAB, 'stages/gates/calibration.json');
  const pairsPath = join(LAB, 'calibration/pairs.json');
  if (existsSync(calPath) && existsSync(pairsPath)) {
    const pairs = Object.fromEntries(readJson(pairsPath).map((p) => [p.id, p]));
    for (const pick of readJson(calPath).picks ?? []) {
      const p = pairs[pick.id];
      const file = p?.[pick.pick]?.file;
      if (file) { const product = file.split('/').pop().split('-')[0]; wins[product] = (wins[product] ?? 0) + 1; }
    }
  }
  const counts = {};
  for (const r of refs) counts[r.product] = (counts[r.product] ?? 0) + 1;
  products = Object.keys(counts).sort((a, b) => (wins[b] ?? 0) - (wins[a] ?? 0) || counts[b] - counts[a] || a.localeCompare(b)).slice(0, count);
}

rmSync(OUT, { recursive: true, force: true });
for (const product of products) {
  const mine = refs.filter((r) => r.product === product).slice(0, maxImages);
  if (!mine.length) { console.warn(`no references for "${product}"`); continue; }
  const id = `rival-${product.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const dir = ensureDir(join(OUT, id, 'captures'));
  const manifest = mine.map((r, i) => {
    const out = join(dir, `${id}-${String(i + 1).padStart(2, '0')}${extname(r.name).toLowerCase()}`);
    copyFileSync(r.file, out);
    return { id: `${id}-${String(i + 1).padStart(2, '0')}`, file: rel(out), viewport: viewportFor(sizeOf(r.file)), caption: r.caption, theme: 'light' };
  });
  writeJson(join(dir, 'manifest.json'), manifest);
  writeJson(join(OUT, id, 'meta.json'), { id, name: product, one_liner: `Rival product: ${product} (${[...new Set(mine.map((r) => r.area))].join(', ')})`, family: null, rival: true, key_states: [] });
  console.log(`${id}: ${manifest.length} screens`);
}
console.log(`\nRivals in ${rel(OUT)}. Pack them beside each F3 round: node tools/pack.mjs F3 <councilDir> stages/F3/<id>/r<N> stages/F3/rivals/*`);
