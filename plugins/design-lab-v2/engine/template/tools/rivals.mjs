// Pick rival products from scouted references for F3 visual benchmarking (supports light + dark captures).
// No calibration dependency: picks by --products or products with the richest multi-area coverage.
//
//   node tools/rivals.mjs [--count N] [--products a,b] [--max-images 6]
import { copyFileSync, existsSync, openSync, readFileSync, readSync, closeSync, readdirSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { CONFIG, DEFAULT_VIEWPORT, LAB, REFS, VIEWPORTS, ensureDir, readJson, rel, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const count = Number(flag('--count', String(CONFIG.stages?.F3?.rivals ?? 3)));
const named = flag('--products');
const maxImages = Number(flag('--max-images', '6'));
const OUT = join(LAB, 'stages/F3/rivals');

function sizeOf(file) {
  let fd = null;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(64 * 1024);
    const n = readSync(fd, buf, 0, buf.length, 0);
    const b = buf.subarray(0, n);
    if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) {
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    }
    if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length - 1) {
        if (b[i] !== 0xff) { i++; continue; }
        while (i < b.length && b[i] === 0xff) i++;
        if (i >= b.length) break;
        const marker = b[i++];
        // Standalone markers (TEM 0x01, RST0-RST7 0xD0-0xD7, SOI 0xD8, EOI 0xD9) have no length field.
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
          if (marker === 0xd9) break;
          continue;
        }
        if (i + 2 > b.length) break;
        const len = b.readUInt16BE(i);
        if (len < 2) break;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          if (i + 7 > b.length) break;
          return { height: b.readUInt16BE(i + 3), width: b.readUInt16BE(i + 5) };
        }
        i += len;
      }
    }
    if (b.length >= 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const kind = b.toString('ascii', 12, 16);
      if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) try { closeSync(fd); } catch { /* ignore */ }
  }
}

const narrowest = Object.entries(VIEWPORTS).sort(([, a], [, b]) => a.width - b.width)[0][0];
const viewportFor = (size) => (size && size.width < size.height * 0.75 && size.width < 1200 ? narrowest : DEFAULT_VIEWPORT);

const areas = existsSync(join(REFS, 'areas.json')) ? (readJson(join(REFS, 'areas.json')).areas ?? []) : [];
const refs = [];
for (const area of areas) {
  const dir = join(REFS, area.id);
  if (!existsSync(dir)) continue;
  const index = existsSync(join(dir, 'INDEX.md')) ? readFileSync(join(dir, 'INDEX.md'), 'utf8') : '';
  for (const f of readdirSync(dir).filter((x) => /\.(png|webp|jpe?g)$/i.test(x)).sort()) {
    const line = index.split('\n').find((l) => l.includes(f)) ?? '';
    const caption = line.replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/`[^`]*`/g, '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    const theme = /[-_]dark\./i.test(f) ? 'dark' : 'light';
    refs.push({ area: area.id, file: join(dir, f), name: f, product: f.split('-')[0], theme, caption: caption || `${f.split('-')[0]}: ${area.id}` });
  }
}
if (!refs.length) { console.error('No references found under references/. Run scouting first.'); process.exit(1); }

let products;
if (named) {
  products = named.split(',').map((s) => s.trim()).filter(Boolean);
} else {
  const stats = {};
  for (const r of refs) {
    const s = (stats[r.product] ??= { areas: new Set(), count: 0, dark: 0 });
    s.areas.add(r.area);
    s.count++;
    if (r.theme === 'dark') s.dark++;
  }
  products = Object.keys(stats)
    .sort((a, b) => stats[b].areas.size - stats[a].areas.size || stats[b].dark - stats[a].dark || stats[b].count - stats[a].count || a.localeCompare(b))
    .slice(0, count);
}

rmSync(OUT, { recursive: true, force: true });
for (const product of products) {
  const mine = refs.filter((r) => r.product === product).slice(0, maxImages);
  if (!mine.length) { console.warn(`no references for "${product}"`); continue; }
  const id = `rival-${product.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const dir = ensureDir(join(OUT, id, 'captures'));
  const manifest = mine.map((r, i) => {
    const out = join(dir, `${id}-${String(i + 1).padStart(2, '0')}${r.theme === 'dark' ? '-dark' : ''}${extname(r.name).toLowerCase()}`);
    copyFileSync(r.file, out);
    return { id: `${id}-${String(i + 1).padStart(2, '0')}${r.theme === 'dark' ? '-dark' : ''}`, file: rel(out), viewport: viewportFor(sizeOf(r.file)), caption: r.caption, theme: r.theme };
  });
  writeJson(join(dir, 'manifest.json'), manifest);
  writeJson(join(OUT, id, 'meta.json'), { id, name: product, one_liner: `Rival benchmark: ${product} (${[...new Set(mine.map((r) => r.area))].join(', ')})`, family: null, rival: true, key_states: [] });
  console.log(`${id}: ${manifest.length} screens (${manifest.filter((m) => m.theme === 'dark').length} dark)`);
}
console.log(`\nRivals ready in ${rel(OUT)}.`);
