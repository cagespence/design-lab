// Reading what capture.mjs saved, from wherever the folder is now. captures/*.json name files by their
// path in the lab, and the live loop copies whole folders about (work, rounds, options, the target), so
// a copied manifest still points at the folder it came from. Read through here, or relocate after a copy.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LAB, listFiles, readJson, rel, writeJson } from './lib.mjs';

// Folders under stages/ and inside a stage that never hold a direction.
export const NOT_DIRECTIONS = new Set(['review', 'ds', 'rivals', 'final', 'live', 'ideas', 'gates', 'runs', 'decisions', 'tmp', 'v1-gates']);
export const inLive = (dir) => /^stages\/live(\/|$)/.test(rel(resolve(LAB, dir)));

// Which states --only or --screens means: state ids, or the id of a dark or data-profile picture of one.
export function pickStates(states, ids) {
  const known = states.map((s) => s.id);
  const out = { ids: new Set(), dark: false, unknown: [], known };
  for (const id of ids) {
    const plain = known.find((k) => k === id) ?? known.find((k) => id === `${k}-dark` || id.startsWith(`${k}--`) || id.startsWith(`${k}-dark--`));
    if (!plain) { out.unknown.push(id); continue; }
    out.ids.add(plain);
    if (plain !== id && id.startsWith(`${plain}-dark`)) out.dark = true;
  }
  return out;
}

// The frames in a folder's html files, in order: [{ id, file, sheet }]. A sheet is a page holding several.
export function frameList(dir) {
  return listFiles(resolve(dir), (p) => p.endsWith('.html')).flatMap((file) => {
    const html = readFileSync(file, 'utf8');
    const alone = html.slice(0, 65536).match(/<(?:html|body)\b[^>]*\bdata-frame\s*=\s*["']([^"']+)["'][^>]*>/i);
    if (alone) return [{ id: alone[1], file, sheet: false }];
    return [...new Set([...html.matchAll(/\bdata-frame\s*=\s*["']([^"'$`{}]+)["']/gi)].map((m) => m[1]))].map((id) => ({ id, file, sheet: true }));
  });
}

// The same for frames. A frame a script draws is only known from the last capture.
export function pickFrames(dir, ids) {
  const list = frameList(dir);
  for (const c of readManifest(dir)) if (c.source && !list.some((f) => f.id === c.id) && existsSync(join(LAB, c.source)) && !c.standalone) list.push({ id: c.id, file: join(LAB, c.source), sheet: true });
  const hit = list.filter((f) => ids.includes(f.id));
  return { ids: new Set(hit.map((f) => f.id)), files: new Set(hit.map((f) => f.file)), dark: false, unknown: ids.filter((id) => !hit.some((f) => f.id === id)), known: list.map((f) => f.id), list };
}

const rebase = (path, from, to) => (typeof path === 'string' && from != null && path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path);
const baseOf = (path) => /^(.+)\/captures\/[^/]+$/.exec(path ?? '')?.[1] ?? /^(.+)\/captures\/slots\/[^/]+$/.exec(path ?? '')?.[1] ?? null;

function readList(dir, name) {
  const p = join(resolve(dir), 'captures', name);
  if (!existsSync(p)) return [];
  try { const raw = readJson(p); return Array.isArray(raw) ? raw : []; } catch { return []; }
}

export function readManifest(dir) {
  const here = rel(resolve(dir));
  return readList(dir, 'manifest.json').map((c) => {
    const from = baseOf(c.file);
    return { ...c, file: rebase(c.file, from, here), ...(c.source ? { source: rebase(c.source, from, here) } : {}) };
  });
}

export function readSlots(dir) {
  const here = rel(resolve(dir));
  return readList(dir, 'slots.json').map((s) => ({ ...s, options: (s.options ?? []).map((o) => (o.crop ? { ...o, crop: rebase(o.crop, baseOf(o.crop), here) } : o)) }));
}

// Named parts (data-part) of the frames or states: [{ id, name, what, where, region }], one row per place a part shows.
export const readParts = (dir) => readList(dir, 'parts.json');

// After copying a folder with captures/ in it: point its manifest and slots at the folder they are in now.
// Safe to run again and again; a folder without captures is left alone.
export function relocateCaptures(dir) {
  const out = join(resolve(dir), 'captures');
  let changed = 0;
  for (const [name, next] of [['manifest.json', readManifest], ['slots.json', readSlots]]) {
    const p = join(out, name);
    if (!existsSync(p)) continue;
    const value = next(dir);
    if (!value.length || JSON.stringify(value) === JSON.stringify(readList(dir, name))) continue;
    writeJson(p, value);
    changed++;
  }
  return changed;
}
