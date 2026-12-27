// Capture a direction's artifacts as PNGs, with a manifest, Tier 0 QA, and deterministic DOM craft lint.
//
//   node tools/capture.mjs frames <dir> [--only id,id]
//   node tools/capture.mjs states <dir> [--only id,id] [--dark] [--profiles]
//
// --only retakes just those (a live round) and keeps everything saved about the others. A dark or data-profile
// picture a state already has is retaken with it. States that are gone from states.json are dropped.
//
// Output:
//   <dir>/captures/<id>.png
//   <dir>/captures/manifest.json
//   <dir>/captures/qa.json         (unlabeled controls, contrast < 2:1, horizontal/clipped overflow)
//   <dir>/captures/craft-dom.json  (deterministic DOM craft floor: instructions, long labels, word budget, boxes in boxes, mixed heights, etc.)
//   <dir>/captures/parts.json      (named parts: data-part="Name" data-part-what="…", with where on the image they are)
//   <dir>/captures/slots.json      (variation slots + option crops, if any)
//   <dir>/captures/profiles.json   (data profiles discovered via window.gateDataProfiles(), if any)
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_VIEWPORT, LAB, VIEWPORTS, ensureDir, listFiles, playwright, readJson, rel, serve, viewportOptions, writeJson } from './lib.mjs';
import { collectInPage, domChecksFor, scriptFindings, settledIds } from './craft-dom.mjs';
import { pickFrames, pickStates, readManifest, readParts, readSlots } from './captures.mjs';

const [mode, dirArg, ...flags] = process.argv.slice(2);
if (!['frames', 'states'].includes(mode) || !dirArg) {
  console.error('usage: capture.mjs frames|states <dir> [--only id,id] [--dark] [--profiles]');
  process.exit(2);
}
const dir = resolve(dirArg);
const statesPath = join(dir, 'states.json');
let states = null;
if (mode === 'states') {
  if (!existsSync(statesPath)) {
    console.error(`No states.json in ${rel(dir)}.`);
    process.exit(1);
  }
  states = readJson(statesPath);
}
const onlyAt = flags.indexOf('--only');
let picked = null;
if (onlyAt >= 0) {
  const ids = String(flags[onlyAt + 1] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  picked = mode === 'states' ? pickStates(states, ids) : pickFrames(dir, ids);
  if (!ids.length || ids[0].startsWith('--') || picked.unknown.length) {
    console.error(`${ids.length && picked.unknown.length ? `${rel(dir)} has no ${mode === 'states' ? 'state' : 'frame'} ${picked.unknown.join(', ')}` : '--only needs ids'}. It has: ${picked.known.join(', ') || 'none'}`);
    process.exit(2);
  }
}
const outDir = ensureDir(join(dir, 'captures'));
const domPlan = domChecksFor(dir);
for (const w of domPlan.owner.warnings) console.warn(`warning: ${w}`);
// What an earlier capture saved, for the states and frames this one leaves alone.
const saved = (name, dflt) => { try { return readJson(join(outDir, name)); } catch { return dflt; } };
const before = picked ? { manifest: readManifest(dir), qa: saved('qa.json', []), dom: saved('craft-dom.json', {}), slots: readSlots(dir), parts: readParts(dir) } : null;
const wantDark = flags.includes('--dark');
const wantProfiles = flags.includes('--profiles');

const { chromium } = playwright();
const browser = await chromium.launch();
const manifest = [];
const errors = [];
const qa = [];
const craftDom = [];
const parts = [];
const failed = new Set(); // state or frame ids that couldn't be captured
const slotsMap = new Map();
const discoveredProfiles = new Map();
const ruleErrors = new Map();

const safeSlug = (s) => String(s ?? '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

function parseNoteIds(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(',');
  return [...new Set(arr.map((x) => String(x ?? '').trim()).filter(Boolean))];
}

function normalizeProfiles(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const p of raw) {
    let id = null;
    let label = null;
    if (typeof p === 'string') { id = p.trim(); label = id; }
    else if (p && typeof p === 'object' && typeof p.id === 'string' && p.id.trim()) {
      id = p.id.trim();
      label = typeof p.label === 'string' && p.label.trim() ? p.label.trim() : id;
    }
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label });
  }
  return out;
}

function recordSlotMeta(slot, whereId) {
  if (!slot?.id || !Array.isArray(slot.options) || slot.options.length < 2) return;
  let entry = slotsMap.get(slot.id);
  if (!entry) {
    entry = { id: slot.id, label: slot.label || slot.id, scope: slot.scope || 'screen', from_notes: new Set(), where: new Set(), options: new Map() };
    slotsMap.set(slot.id, entry);
  }
  if (slot.label && entry.label === entry.id) entry.label = slot.label;
  if (slot.scope === 'global') entry.scope = 'global';
  for (const nid of parseNoteIds(slot.from_note)) entry.from_notes.add(nid);
  if (whereId) entry.where.add(whereId);
  for (const opt of slot.options) {
    if (!opt?.id) continue;
    if (!entry.options.has(opt.id)) entry.options.set(opt.id, { id: opt.id, label: opt.label || opt.id, crop: null });
  }
}

function discoverSlotsInPage(root) {
  const scope = root ?? document;
  const out = [];
  const seen = new Set();
  const findEl = (id) => {
    for (const el of scope.querySelectorAll('[data-var-slot]')) {
      if (el.getAttribute('data-var-slot') === id) return el;
    }
    return null;
  };
  if (!root && typeof window.gateSlots === 'function') {
    try {
      for (const s of window.gateSlots() ?? []) {
        if (!s?.id || seen.has(s.id)) continue;
        const el = findEl(s.id);
        const options = Array.isArray(s.options) ? s.options.map((o) => ({ id: String(o.id), label: String(o.label ?? o.id) })) : [];
        if (options.length < 2) continue;
        seen.add(s.id);
        out.push({
          id: String(s.id),
          label: String(s.label ?? el?.getAttribute('data-var-slot-label') ?? s.id),
          scope: s.scope ?? el?.getAttribute('data-var-scope') ?? 'screen',
          from_note: s.from_note ?? el?.getAttribute('data-var-note') ?? null,
          active: String(s.active ?? options[0].id),
          mounted: !!el,
          viaHook: true,
          options,
        });
      }
    } catch { /* prototype hook failed */ }
  }
  for (const el of scope.querySelectorAll('[data-var-slot]')) {
    const id = el.getAttribute('data-var-slot');
    if (!id || seen.has(id)) continue;
    const opts = [...el.querySelectorAll('[data-var-opt]')].filter((o) => o.closest('[data-var-slot]') === el);
    if (opts.length < 2) continue;
    seen.add(id);
    const activeEl = opts.find((o) => !o.hidden) ?? opts[0];
    out.push({
      id,
      label: el.getAttribute('data-var-slot-label') || id,
      scope: el.getAttribute('data-var-scope') || 'screen',
      from_note: el.getAttribute('data-var-note') || null,
      active: activeEl.getAttribute('data-var-opt'),
      mounted: true,
      viaHook: false,
      options: opts.map((o) => ({ id: o.getAttribute('data-var-opt'), label: o.getAttribute('data-var-label') || o.getAttribute('data-var-opt') })),
    });
  }
  return out;
}

function setSlotOnElement(root, { slotId, optId }) {
  let target = null;
  for (const el of root.querySelectorAll('[data-var-slot]')) {
    if (el.getAttribute('data-var-slot') === slotId) { target = el; break; }
  }
  if (!target) return false;
  for (const o of target.querySelectorAll('[data-var-opt]')) {
    if (o.closest('[data-var-slot]') !== target) continue;
    o.hidden = o.getAttribute('data-var-opt') !== optId;
  }
  return true;
}

function setSlotOnDocument({ slotId, optId, viaHook }) {
  if (viaHook && typeof window.gateSetSlot === 'function') {
    window.gateSetSlot(slotId, optId);
    return true;
  }
  let target = null;
  for (const el of document.querySelectorAll('[data-var-slot]')) {
    if (el.getAttribute('data-var-slot') === slotId) { target = el; break; }
  }
  if (!target) return false;
  for (const o of target.querySelectorAll('[data-var-opt]')) {
    if (o.closest('[data-var-slot]') !== target) continue;
    o.hidden = o.getAttribute('data-var-opt') !== optId;
  }
  return true;
}

async function inspectSlots({ page, rootLocator = null, frameId, whereId = frameId, captureCrops = true, theme = 'light' }) {
  const slots = rootLocator
    ? await rootLocator.evaluate(discoverSlotsInPage)
    : await page.evaluate(discoverSlotsInPage);
  const darkOpts = { dark: theme === 'dark' };
  for (const slot of slots) {
    recordSlotMeta(slot, slot.mounted ? whereId : null);
    if (!slot.mounted) continue;
    const entry = slotsMap.get(slot.id);
    const defaultOpt = slot.active ?? slot.options[0]?.id;
    let currentOpt = defaultOpt;
    for (const opt of slot.options) {
      if (opt.id !== currentOpt) {
        if (rootLocator) await rootLocator.evaluate(setSlotOnElement, { slotId: slot.id, optId: opt.id });
        else await page.evaluate(setSlotOnDocument, { slotId: slot.id, optId: opt.id, viaHook: slot.viaHook });
        currentOpt = opt.id;
        await page.waitForTimeout(70);
      }
      const optEntry = entry?.options.get(opt.id);
      if (captureCrops && optEntry && !optEntry.crop && !optEntry.taking) {
        optEntry.taking = true; // states are captured side by side: one picture of an option is enough
        try {
          const slotLoc = (rootLocator ?? page).locator(`[data-var-slot="${String(slot.id).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`).first();
          const box = await slotLoc.boundingBox();
          if (box && box.width >= 4 && box.height >= 4) {
            const cropDir = ensureDir(join(outDir, 'slots'));
            const cropPath = join(cropDir, `${safeSlug(slot.id)}--${safeSlug(opt.id)}.png`);
            await slotLoc.screenshot({ path: cropPath });
            optEntry.crop = rel(cropPath);
          }
        } catch { /* crop is optional */ }
        optEntry.taking = false;
      }
      if (opt.id !== defaultOpt) {
        const findings = rootLocator
          ? await rootLocator.evaluate(findUnreadable, darkOpts)
          : await page.evaluate(findUnreadable, darkOpts);
        for (const f of findings) qa.push({ id: frameId, slot: slot.id, variant: opt.id, ...f });
      }
    }
    if (defaultOpt != null && currentOpt !== defaultOpt) {
      if (rootLocator) await rootLocator.evaluate(setSlotOnElement, { slotId: slot.id, optId: defaultOpt });
      else await page.evaluate(setSlotOnDocument, { slotId: slot.id, optId: defaultOpt, viaHook: slot.viaHook });
      await page.waitForTimeout(40);
    }
  }
}

function findUnreadable(rootOrOpts, maybeOpts) {
  const isEl = rootOrOpts && typeof rootOrOpts === 'object' && rootOrOpts.nodeType === 1;
  const root = isEl ? rootOrOpts : null;
  const opts = isEl ? (maybeOpts ?? {}) : (rootOrOpts ?? {});
  const isDark = !!opts.dark;
  const scope = root ?? document;
  const parse = (c) => {
    const m = String(c).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const raw = m[1].trim().split(/[ ,/]+/).filter(Boolean);
    if (raw.length < 3) return null;
    const num = (s, pctScale = 1) => (s.endsWith('%') ? (parseFloat(s) / 100) * pctScale : Number(s));
    const [r, g, b] = [num(raw[0], 255), num(raw[1], 255), num(raw[2], 255)];
    const a = raw[3] !== undefined ? num(raw[3], 1) : 1;
    if ([r, g, b, a].some((n) => !Number.isFinite(n))) return null;
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const fallbackBg = isDark ? { r: 15, g: 23, b: 42, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; } return fallbackBg; };
  const out = [];
  for (const el of scope.querySelectorAll('button, a[href], [role="button"], input[type="submit"], input[type="button"]')) {
    const box = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (box.width < 2 || box.height < 2 || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const text = (el.innerText || el.value || '').trim();
    if (!text && !el.getAttribute('aria-label') && !el.getAttribute('title') && !el.querySelector('svg, img')) { out.push({ kind: 'no-label', html: el.outerHTML.slice(0, 100) }); continue; }
    if (!text) continue;
    const fg = parse(cs.color);
    if (!fg) continue;
    const [a, b] = [lum(fg), lum(bgOf(el))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 2) out.push({ kind: 'unreadable', text: text.slice(0, 40), contrast: Math.round(ratio * 100) / 100 });
  }

  const rootEl = root ?? document.scrollingElement ?? document.documentElement;
  if (rootEl.scrollWidth > rootEl.clientWidth + 2) out.push({ kind: 'overflow', axis: 'page', by_px: Math.round(rootEl.scrollWidth - rootEl.clientWidth) });
  const rootRight = root ? root.getBoundingClientRect().right : document.documentElement.clientWidth;
  const shown = (el, cs) => { const b = el.getBoundingClientRect(); return b.width >= 2 && b.height >= 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05; };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const contained = (el) => {
    for (let e = el.parentElement; e && e !== rootEl && e !== document.documentElement; e = e.parentElement) {
      if (getComputedStyle(e).overflowX !== 'visible') return true;
    }
    return false;
  };
  const pastEdge = (el) => el.getBoundingClientRect().right > rootRight + 2;
  let flagged = 0;
  for (const el of scope.querySelectorAll('*')) {
    if (flagged >= 5) break;
    if (!(el instanceof HTMLElement) || el.closest('[aria-hidden="true"]')) continue;
    if (['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SCRIPT', 'STYLE', 'TEMPLATE'].includes(el.tagName) || el.isContentEditable) continue;
    const cs = getComputedStyle(el);
    if (!shown(el, cs)) continue;
    const text = (el.innerText || el.getAttribute('aria-label') || el.tagName.toLowerCase()).trim().replace(/\s+/g, ' ');
    if (['hidden', 'clip'].includes(cs.overflowX) && cs.textOverflow !== 'ellipsis' && (cs.webkitLineClamp ?? 'none') === 'none'
      && el.clientHeight >= 10 && el.scrollWidth > el.clientWidth + 4 && (ownText(el) || (el.children.length === 0 && el.innerText.trim()))) {
      out.push({ kind: 'overflow', axis: 'element', text: text.slice(0, 40), by_px: Math.round(el.scrollWidth - el.clientWidth) });
      flagged++;
      continue;
    }
    if (cs.position !== 'fixed' && pastEdge(el) && !contained(el)) {
      const parent = el.parentElement;
      if (parent && parent !== rootEl && scope.contains(parent) && pastEdge(parent)) continue;
      out.push({ kind: 'overflow', axis: 'element', text: text.slice(0, 40), by_px: Math.round(el.getBoundingClientRect().right - rootRight) });
      flagged++;
    }
  }
  return out;
}

// Named parts and where they sit on the captured image, from 0 to 1. `frame` is that image in page pixels.
function partsInPage(root, size) {
  const scope = root?.nodeType === 1 ? root : document;
  const frame = scope === document ? { left: 0, top: 0, right: size.width, bottom: size.height } : scope.getBoundingClientRect();
  const [w, h] = [frame.right - frame.left, frame.bottom - frame.top];
  const round = (v) => Math.round(v * 10000) / 10000;
  const out = new Map();
  for (const el of scope.querySelectorAll('[data-part]')) {
    const name = el.getAttribute('data-part').replace(/\s+/g, ' ').trim();
    const b = el.getBoundingClientRect();
    if (!name || out.has(name) || getComputedStyle(el).visibility === 'hidden') continue;
    const [l, t, r, d] = [Math.max(b.left, frame.left), Math.max(b.top, frame.top), Math.min(b.right, frame.right), Math.min(b.bottom, frame.bottom)];
    if (r - l < 2 || d - t < 2) continue;
    const [x, y] = [round((l - frame.left) / w), round((t - frame.top) / h)];
    out.set(name, { name, what: (el.getAttribute('data-part-what') ?? '').trim(), region: { x, y, w: Math.min(round((r - l) / w), round(1 - x)), h: Math.min(round((d - t) / h), round(1 - y)) } });
  }
  return [...out.values()];
}
// One id per name, the same in every frame and from one capture to the next.
const partIds = new Map((before?.parts ?? []).map((p) => [p.name, p.id]));
function partId(name) {
  if (partIds.has(name)) return partIds.get(name);
  const slug = safeSlug(name).toLowerCase();
  let id = slug;
  for (let n = 2; [...partIds.values()].includes(id); n++) id = `${slug}-${n}`;
  partIds.set(name, id);
  return id;
}
const recordParts = (found, where) => { for (const p of found) parts.push({ id: partId(p.name), name: p.name, what: p.what, where, region: p.region }); };
const partsOfPage = async (page, where) => recordParts(await page.evaluate(`(${partsInPage})(null, ${JSON.stringify(page.viewportSize())})`), where);

async function runDomCraft(page, frameId, rootSel = null, extra = {}) {
  try {
    const data = await page.evaluate(collectInPage, { rootSel, rules: domPlan.owner.checked });
    for (const e of data.rule_errors ?? []) ruleErrors.set(e.rule, e.why);
    const hits = scriptFindings({ id: frameId }, data, domPlan.checks, { actFactor: domPlan.actFactor, rules: domPlan.owner.checked });
    for (const h of hits) craftDom.push({ ...h, ...extra });
  } catch { /* non-fatal */ }
}

function peekStandalone(file) {
  const head = readFileSync(file, 'utf8').slice(0, 65536);
  const tag = head.match(/<(?:html|body)\b[^>]*\bdata-frame\s*=\s*["']([^"']+)["'][^>]*>/i);
  if (!tag) return null;
  const vp = tag[0].match(/\bdata-viewport\s*=\s*["']([^"']+)["']/i)?.[1] ?? DEFAULT_VIEWPORT;
  const isDark = /<(?:html|body)\b[^>]*\bdata-theme\s*=\s*["']dark["']/i.test(head) || /-dark\.html$/i.test(file);
  return { id: tag[1], viewport: vp, isDark };
}

let server = null;
try {
  if (mode === 'frames') {
    let multiPage = null;
    for (const file of listFiles(dir, (p) => p.endsWith('.html'))) {
      if (picked && !picked.files.has(file)) continue;
      const standalone = peekStandalone(file);
      if (standalone) {
        const vpName = VIEWPORTS[standalone.viewport] ? standalone.viewport : DEFAULT_VIEWPORT;
        const want = VIEWPORTS[vpName] ?? VIEWPORTS[DEFAULT_VIEWPORT];
        const page = await browser.newPage({ ...viewportOptions(vpName), colorScheme: standalone.isDark ? 'dark' : 'light' });
        page.on('pageerror', (e) => errors.push(`${standalone.id}: ${e.message}`));
        try {
          await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
          await page.waitForTimeout(150);
          const meta = await page.evaluate(() => {
            const root = document.documentElement.hasAttribute('data-frame') ? document.documentElement : document.body;
            const dt = document.documentElement.getAttribute('data-theme') || document.body?.getAttribute('data-theme') || '';
            return {
              id: root.getAttribute('data-frame'),
              viewport: root.getAttribute('data-viewport'),
              caption: root.getAttribute('data-caption') ?? '',
              shows: root.getAttribute('data-shows') ?? '',
              isDark: /^dark$/i.test(dt),
            };
          });
          const id = meta.id || standalone.id;
          const viewport = meta.viewport || vpName;
          const isDark = meta.isDark || standalone.isDark || /-dark\.html$/i.test(file);
          const theme = isDark ? 'dark' : 'light';
          if (isDark && !standalone.isDark) {
            await page.emulateMedia({ colorScheme: 'dark' });
            await page.waitForTimeout(80);
          }
          const actualVp = VIEWPORTS[viewport] ?? want;
          if (actualVp.width !== want.width || actualVp.height !== want.height) {
            await page.setViewportSize({ width: actualVp.width, height: actualVp.height });
            await page.waitForTimeout(80);
          }
          const png = join(outDir, `${id}.png`);
          await page.screenshot({ path: png });
          for (const f of await page.evaluate(findUnreadable, { dark: isDark })) qa.push({ id, ...f });
          await runDomCraft(page, id, null, { theme });
          await inspectSlots({ page, frameId: id, whereId: !isDark ? id : null, captureCrops: !isDark, theme });
          if (!isDark) await partsOfPage(page, id);
          manifest.push({
            id,
            file: rel(png),
            viewport,
            theme,
            caption: meta.caption,
            ...(meta.shows ? { shows: meta.shows } : {}),
            source: rel(file),
            standalone: true,
            width: actualVp.width,
            height: actualVp.height,
          });
        } catch (e) {
          errors.push(`${standalone.id}: ${e.message.split('\n')[0]}`);
          failed.add(standalone.id);
        }
        await page.close();
        continue;
      }

      if (!multiPage) {
        multiPage = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
        multiPage.on('pageerror', (e) => errors.push(e.message));
      }
      const fileHead = readFileSync(file, 'utf8').slice(0, 65536);
      const fileDark = /<(?:html|body)\b[^>]*\bdata-theme\s*=\s*["']dark["']/i.test(fileHead) || /-dark\.html$/i.test(file);
      await multiPage.emulateMedia({ colorScheme: fileDark ? 'dark' : 'light' });
      await multiPage.goto(pathToFileURL(file).href, { waitUntil: 'load' });
      await multiPage.waitForTimeout(150);
      const pageTheme = await multiPage.evaluate(() => document.documentElement.getAttribute('data-theme') || document.body?.getAttribute('data-theme') || '');
      for (const el of await multiPage.locator('[data-frame]').all()) {
        const id = await el.getAttribute('data-frame');
        if (picked && !picked.ids.has(id)) continue;
        const viewport = (await el.getAttribute('data-viewport')) ?? DEFAULT_VIEWPORT;
        const caption = (await el.getAttribute('data-caption')) ?? '';
        const shows = (await el.getAttribute('data-shows')) ?? '';
        const elTheme = (await el.getAttribute('data-theme')) ?? '';
        const isDark = /^dark$/i.test(elTheme) || /^dark$/i.test(pageTheme) || /-dark\.html$/i.test(file);
        const theme = isDark ? 'dark' : 'light';
        const box = await el.boundingBox();
        const want = VIEWPORTS[viewport];
        if (box && want && (Math.abs(box.width - want.width) > 2 || Math.abs(box.height - want.height) > 2)) {
          errors.push(`${id}: frame is ${Math.round(box.width)}×${Math.round(box.height)}, expected ${want.width}×${want.height}`);
        }
        const png = join(outDir, `${id}.png`);
        await el.screenshot({ path: png });
        for (const f of await el.evaluate(findUnreadable, { dark: isDark })) qa.push({ id, ...f });
        const sel = `[data-frame="${String(id).replace(/["\\]/g, '\\$&')}"]`;
        await runDomCraft(multiPage, id, sel, { theme });
        await inspectSlots({ page: multiPage, rootLocator: el, frameId: id, whereId: !isDark ? id : null, captureCrops: !isDark, theme });
        if (!isDark) recordParts(await el.evaluate(partsInPage), id);
        manifest.push({
          id,
          file: rel(png),
          viewport,
          theme,
          caption,
          ...(shows ? { shows } : {}),
          source: rel(file),
          ...(box ? { width: Math.round(box.width), height: Math.round(box.height) } : want ? { width: want.width, height: want.height } : {}),
        });
      }
    }
    await multiPage?.close();
  }

  if (mode === 'states') {
    const appDir = existsSync(join(dir, 'app')) ? join(dir, 'app') : dir;
    server = await serve(appDir);
    const had = (test) => !!before?.manifest.some((c) => test(String(c.id)));
    const shots = ['light', 'dark'].flatMap((theme) => states.filter((s) => !picked || picked.ids.has(s.id))
      .filter((s) => theme === 'light' || wantDark || picked?.dark || had((id) => id === `${s.id}-dark`)).map((s) => ({ theme, s })));
    const shoot = async ({ theme, s }) => {
      const page = await browser.newPage({ ...viewportOptions(s.viewport ?? DEFAULT_VIEWPORT), colorScheme: theme });
      page.on('pageerror', (e) => errors.push(`${s.id}: ${e.message}`));
      try {
        await page.goto(`${server.url}/index.html${s.hash ?? ''}`, { waitUntil: 'load' });
        await page.waitForTimeout(250);
        for (const a of s.actions ?? []) {
          if (a.click) await page.click(a.click, { timeout: 3000 });
          else if (a.fill) await page.fill(a.fill[0], a.fill[1], { timeout: 3000 });
          else if (a.press) await page.keyboard.press(a.press);
          else if (a.wait) await page.waitForTimeout(a.wait);
          await page.waitForTimeout(120);
        }
        const id = theme === 'dark' ? `${s.id}-dark` : s.id;
        const png = join(outDir, `${id}.png`);
        await page.screenshot({ path: png });
        for (const f of await page.evaluate(findUnreadable, { dark: theme === 'dark' })) qa.push({ id, ...f });
        await runDomCraft(page, id, null, { theme });
        if (theme === 'light') await partsOfPage(page, id);
        await inspectSlots({ page, frameId: id, whereId: theme === 'light' ? id : null, captureCrops: theme === 'light', theme });
        manifest.push({ id, file: rel(png), viewport: s.viewport ?? DEFAULT_VIEWPORT, caption: s.caption ?? '', theme, hash: s.hash });

        // Discover data profiles exposed by the prototype (typical / empty / stress).
        const rawProfiles = await page.evaluate(() => (typeof window.gateDataProfiles === 'function' ? window.gateDataProfiles() : null)).catch(() => null);
        const normProfiles = normalizeProfiles(rawProfiles);
        if (normProfiles.length) {
          for (const pr of normProfiles) {
            const prev = discoveredProfiles.get(pr.id);
            if (!prev || (prev.label === prev.id && pr.label !== pr.id)) discoveredProfiles.set(pr.id, pr);
          }
          if ((wantProfiles || had((x) => x.startsWith(`${s.id}--`))) && !String(s.id ?? '').includes('edge-')) {
            const extraProfiles = normProfiles.filter((p) => p.id !== 'typical' && p.id !== 'default');
            for (const prof of extraProfiles) {
              const applied = await page.evaluate((p) => {
                if (typeof window.gateSetDataProfile !== 'function') return false;
                window.gateSetDataProfile(p);
                return true;
              }, prof.id);
              if (!applied) continue;
              await page.waitForTimeout(150);
              const pid = `${id}--${safeSlug(prof.id)}`;
              const ppng = join(outDir, `${pid}.png`);
              await page.screenshot({ path: ppng });
              for (const f of await page.evaluate(findUnreadable, { dark: theme === 'dark' })) qa.push({ id: pid, profile: prof.id, ...f });
              await runDomCraft(page, pid, null, { theme, profile: prof.id });
              manifest.push({ id: pid, file: rel(ppng), viewport: s.viewport ?? DEFAULT_VIEWPORT, caption: `${s.caption ?? ''} (${prof.label} data)`.trim(), theme, hash: s.hash, profile: prof.id });
            }
            await page.evaluate(() => { if (typeof window.gateSetDataProfile === 'function') window.gateSetDataProfile('typical'); }).catch(() => {});
          }
        }
      } catch (e) {
        errors.push(`${s.id}: ${e.message.split('\n')[0]}`);
        failed.add(s.id);
      }
      await page.close();
    };
    // A few at a time; the lists are put back in order below.
    await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism(), shots.length)) }, async () => {
      while (shots.length) await shoot(shots.shift());
    }));
  }
} finally {
  server?.close();
  await browser.close();
}

// ---- Put it together with what was kept, in the order of states.json or of the files ----
const known = mode === 'states' ? states.map((x) => x.id) : picked?.list.map((f) => f.id) ?? manifest.map((c) => c.id);
const stateOf = (id) => (mode === 'frames' ? (known.includes(id) ? id : null)
  : known.find((k) => k === id) ?? known.find((k) => id === `${k}-dark` || id.startsWith(`${k}--`) || id.startsWith(`${k}-dark--`)) ?? null);
const fresh = new Set(manifest.map((c) => c.id));
const kept = (before?.manifest ?? []).filter((c) => !fresh.has(c.id) && stateOf(c.id) && (!picked.ids.has(stateOf(c.id)) || failed.has(stateOf(c.id))));
const keptIds = new Set(kept.map((c) => c.id));
for (const c of before?.manifest ?? []) if (!fresh.has(c.id) && !keptIds.has(c.id) && dirname(join(LAB, c.file)) === outDir) rmSync(join(LAB, c.file), { force: true });
if (mode === 'states') {
  // A caption can change without the picture.
  for (const c of kept) {
    const s = states.find((x) => x.id === stateOf(c.id));
    c.caption = `${s.caption ?? ''}${c.profile ? / \([^()]* data\)$/.exec(c.caption ?? '')?.[0] ?? '' : ''}`.trim();
    c.hash = s.hash;
  }
}
const inOrder = (list, idOf) => {
  const all = new Map([...kept, ...manifest].map((c) => [c.id, c]));
  const rank = (id) => { const c = all.get(id); return [mode === 'states' && c?.theme === 'dark' ? 1 : 0, known.indexOf(stateOf(id) ?? id), c?.profile ? 1 : 0]; };
  return list.map((x, i) => [x, rank(idOf(x)), i]).sort(([, a, i], [, b, j]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || i - j).map(([x]) => x);
};
const settled = settledIds(dir);
const rulesOn = new Set(domPlan.owner.checked.map((r) => r.id));
const keepFinding = (f) => keptIds.has(f.frame) && (f.check !== 'owner_rule' || rulesOn.has(f.rule));
const open = (f) => f.check === 'owner_rule' || !settled.has(f.id);
const dom = inOrder([...[...(before?.dom.act ?? []), ...(before?.dom.maybe ?? [])].filter(keepFinding), ...craftDom], (f) => f.frame);
writeJson(join(outDir, 'manifest.json'), inOrder([...kept, ...manifest], (c) => c.id));
writeJson(join(outDir, 'qa.json'), inOrder([...(before?.qa ?? []).filter((q) => keptIds.has(q.id)), ...qa], (q) => q.id));
writeJson(join(outDir, 'craft-dom.json'), {
  fidelity: domPlan.fid,
  exemptions: domPlan.exemptions,
  checked_at: new Date().toISOString(),
  act: dom.filter((f) => f.status === 'act' && open(f)),
  maybe: dom.filter((f) => f.status !== 'act' && open(f)),
});

const partsPath = join(outDir, 'parts.json');
const allParts = inOrder([...(before?.parts ?? []).filter((p) => keptIds.has(p.where)), ...parts], (p) => p.where);
if (allParts.length || existsSync(partsPath)) writeJson(partsPath, allParts);

// A slot seen again is as it is now; one that wasn't looked at stays as it was, where it still is.
const slotsPath = join(outDir, 'slots.json');
const slotsOut = [...slotsMap.values()].map((s) => {
  const notes = [...s.from_notes];
  const was = before?.slots.find((x) => x.id === s.id);
  const crops = new Map((was?.options ?? []).map((o) => [o.id, o.crop]));
  return {
    id: s.id,
    label: s.label,
    scope: s.scope,
    ...(notes.length === 0 ? {} : { from_note: notes.length === 1 ? notes[0] : notes }),
    where: [...(was?.where ?? []).filter((w) => keptIds.has(w)), ...s.where],
    options: [...s.options.values()].map(({ id, label, crop }) => ({ id, label, crop: crop ?? crops.get(id) ?? null })),
  };
});
for (const was of before?.slots ?? []) {
  if (slotsMap.has(was.id)) continue;
  const where = (was.where ?? []).filter((w) => keptIds.has(w));
  if (where.length) slotsOut.push({ ...was, where });
}
for (const s of slotsOut) s.where = inOrder(s.where, (w) => w);
if (slotsOut.length > 0) writeJson(slotsPath, slotsOut);
else if (existsSync(slotsPath)) rmSync(slotsPath, { force: true });

const profilesPath = join(outDir, 'profiles.json');
if (discoveredProfiles.size > 0) {
  const profilesOut = [...discoveredProfiles.values()].map((p) => (p.label && p.label !== p.id ? { id: p.id, label: p.label } : p.id));
  writeJson(profilesPath, profilesOut);
} else if (existsSync(profilesPath) && !(picked && !manifest.length)) {
  rmSync(profilesPath, { force: true });
}

for (const [id, why] of ruleErrors) console.warn(`warning: ${id}: ${why}`);
const domAct = craftDom.filter((f) => f.status === 'act' && open(f));
console.log(`captured ${manifest.length} images into ${rel(outDir)}${picked ? `, kept ${kept.length}` : ''}${slotsMap.size ? ` (${slotsMap.size} variation slot(s))` : ''}${discoveredProfiles.size ? ` (profiles: ${[...discoveredProfiles.keys()].join(', ')})` : ''}`);
if (qa.length) {
  const counts = qa.reduce((m, q) => ({ ...m, [q.kind]: (m[q.kind] ?? 0) + 1 }), {});
  console.log(`${qa.length} problem(s) in captures/qa.json (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}). Fix them before moving on:`);
  const say = (q) => {
    if (q.kind === 'no-label') return `control with no label: ${q.html}`;
    if (q.kind === 'unreadable') return `"${q.text}" is unreadable, contrast ${q.contrast}:1`;
    if (q.kind === 'overflow' && q.axis === 'page') return `the page is ${q.by_px}px wider than the screen (scrolls sideways)`;
    if (q.kind === 'overflow') return `"${q.text}" overflows its box by ${q.by_px}px`;
    return JSON.stringify(q);
  };
  for (const q of qa.slice(0, 15)) console.log(`  - ${q.id}${q.slot ? ` [${q.slot}=${q.variant}]` : ''}${q.profile ? ` [profile=${q.profile}]` : ''}: ${say(q)}`);
}
if (domAct.length) {
  const counts = domAct.reduce((m, f) => ({ ...m, [f.check]: (m[f.check] ?? 0) + 1 }), {});
  console.log(`${domAct.length} deterministic craft finding(s) in captures/craft-dom.json (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}). Fix clear issues inside your build turn:`);
  for (const f of domAct.slice(0, 12)) console.log(`  - ${f.frame} [${f.check}]: ${f.detail}${f.text ? ` — "${f.text.slice(0, 50)}"` : ''}`);
}
if (picked) {
  const bare = known.filter((k) => ![...kept, ...manifest].some((c) => stateOf(c.id) === k));
  if (bare.length) console.log(`No picture yet of: ${bare.join(', ')}. Add them to --only.`);
}
if (errors.length) {
  console.log(`${errors.length} capture error(s):`);
  for (const e of errors.slice(0, 40)) console.log(`  - ${e}`);
  process.exitCode = 1;
}
