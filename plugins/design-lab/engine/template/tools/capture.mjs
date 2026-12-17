// Capture a direction's artifacts as PNGs, with a manifest.
//
//   node tools/capture.mjs frames <dir>              every [data-frame] element in every .html under <dir>
//   node tools/capture.mjs states <dir> [--dark]     every state in <dir>/states.json, served from <dir>/app
//
// Output: <dir>/captures/<id>.png, <dir>/captures/manifest.json, and <dir>/captures/qa.json: controls
// with no label, or with a label too faint to read (a light label on a light button renders blank,
// and judges score that as a broken flow), and overflow (a page that scrolls sideways, text cut
// off without an ellipsis, a box running past the right edge).
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_VIEWPORT, VIEWPORTS, ensureDir, listFiles, playwright, readJson, rel, serve, viewportOptions, writeJson } from './lib.mjs';

const [mode, dirArg, ...flags] = process.argv.slice(2);
if (!['frames', 'states'].includes(mode) || !dirArg) {
  console.error('usage: capture.mjs frames|states <dir> [--dark]');
  process.exit(2);
}
const dir = resolve(dirArg);
const outDir = ensureDir(join(dir, 'captures'));
const { chromium } = playwright();
const browser = await chromium.launch();
const manifest = [];
const errors = [];
const qa = [];
const slotsMap = new Map(); // slotId -> { id, label, scope, from_note, where: Set, options: Map<optId, { id, label, crop }> }

const safeSlug = (s) => String(s ?? '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

function recordSlotMeta(slot, whereId) {
  if (!slot?.id || !Array.isArray(slot.options) || slot.options.length < 2) return;
  let entry = slotsMap.get(slot.id);
  if (!entry) {
    entry = { id: slot.id, label: slot.label || slot.id, scope: slot.scope || 'screen', from_note: slot.from_note || null, where: new Set(), options: new Map() };
    slotsMap.set(slot.id, entry);
  }
  if (slot.label && entry.label === entry.id) entry.label = slot.label;
  if (slot.scope === 'global') entry.scope = 'global';
  if (slot.from_note && !entry.from_note) entry.from_note = slot.from_note;
  if (whereId) entry.where.add(whereId);
  for (const opt of slot.options) {
    if (!opt?.id) continue;
    if (!entry.options.has(opt.id)) entry.options.set(opt.id, { id: opt.id, label: opt.label || opt.id, crop: null });
  }
}

// Runs in the page: discover mounted variation slots via window.gateSlots() and/or [data-var-slot].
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

// Runs in the page: switch one variation slot inside a specific root element (legacy frames).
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

// Runs in the page: switch one variation slot on the full document (hook or declarative).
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

async function inspectSlots({ page, rootLocator = null, frameId, captureCrops = true }) {
  const slots = rootLocator
    ? await rootLocator.evaluate(discoverSlotsInPage)
    : await page.evaluate(discoverSlotsInPage);
  for (const slot of slots) {
    recordSlotMeta(slot, slot.mounted ? frameId : null);
    if (!slot.mounted) continue;
    const entry = slotsMap.get(slot.id);
    const defaultOpt = slot.active ?? slot.options[0]?.id;
    for (const opt of slot.options) {
      if (opt.id !== defaultOpt) {
        if (rootLocator) await rootLocator.evaluate(setSlotOnElement, { slotId: slot.id, optId: opt.id });
        else await page.evaluate(setSlotOnDocument, { slotId: slot.id, optId: opt.id, viaHook: slot.viaHook });
        await page.waitForTimeout(70);
      }
      const optEntry = entry?.options.get(opt.id);
      if (captureCrops && optEntry && !optEntry.crop) {
        try {
          const slotLoc = (rootLocator ?? page).locator(`[data-var-slot="${slot.id.replace(/"/g, '\\"')}"]`).first();
          const box = await slotLoc.boundingBox();
          if (box && box.width >= 4 && box.height >= 4) {
            const cropDir = ensureDir(join(outDir, 'slots'));
            const cropPath = join(cropDir, `${safeSlug(slot.id)}--${safeSlug(opt.id)}.png`);
            await slotLoc.screenshot({ path: cropPath });
            optEntry.crop = rel(cropPath);
          }
        } catch { /* crop is optional */ }
      }
      if (opt.id !== defaultOpt) {
        const findings = rootLocator
          ? await rootLocator.evaluate(findUnreadable)
          : await page.evaluate(findUnreadable);
        for (const f of findings) qa.push({ id: frameId, slot: slot.id, variant: opt.id, ...f });
      }
    }
    if (defaultOpt != null) {
      if (rootLocator) await rootLocator.evaluate(setSlotOnElement, { slotId: slot.id, optId: defaultOpt });
      else await page.evaluate(setSlotOnDocument, { slotId: slot.id, optId: defaultOpt, viaHook: slot.viaHook });
      await page.waitForTimeout(40);
    }
  }
}

// Runs in the page: buttons and links whose label is missing or has contrast under 2:1.
function findUnreadable(root) {
  const scope = root ?? document;
  const parse = (c) => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(',').map(Number); return { r, g, b, a }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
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

  // Overflow. Kept in this one function: Playwright sends it to the page on its own.
  // Page: the frame (or the document) is wider than its box, so it scrolls sideways.
  const rootEl = root ?? document.scrollingElement ?? document.documentElement;
  if (rootEl.scrollWidth > rootEl.clientWidth + 2) out.push({ kind: 'overflow', axis: 'page', by_px: Math.round(rootEl.scrollWidth - rootEl.clientWidth) });
  // Element: text cut off by a box that clips without an ellipsis, or a box that runs past the
  // right edge. Intentional single-line ellipsis truncation, scroll containers (carousels, tables)
  // and anything inside a clipping ancestor are left alone. At most 5 per frame.
  const rootRight = root ? root.getBoundingClientRect().right : document.documentElement.clientWidth;
  const shown = (el, cs) => { const b = el.getBoundingClientRect(); return b.width >= 2 && b.height >= 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05; };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const contained = (el) => {
    // A scroll container or a clipping box between el and the root: what sticks out is meant to.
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
    // Clipped text: overflow hidden/clip, no ellipsis, no line clamp, really wider than its box.
    if (['hidden', 'clip'].includes(cs.overflowX) && cs.textOverflow !== 'ellipsis' && (cs.webkitLineClamp ?? 'none') === 'none'
      && el.clientHeight >= 10 && el.scrollWidth > el.clientWidth + 4 && (ownText(el) || (el.children.length === 0 && el.innerText.trim()))) {
      out.push({ kind: 'overflow', axis: 'element', text: text.slice(0, 40), by_px: Math.round(el.scrollWidth - el.clientWidth) });
      flagged++;
      continue;
    }
    // Past the right edge: report only the outermost box that sticks out, not each child of it.
    if (cs.position !== 'fixed' && pastEdge(el) && !contained(el)) {
      const parent = el.parentElement;
      if (parent && parent !== rootEl && scope.contains(parent) && pastEdge(parent)) continue;
      out.push({ kind: 'overflow', axis: 'element', text: text.slice(0, 40), by_px: Math.round(el.getBoundingClientRect().right - rootRight) });
      flagged++;
    }
  }
  return out;
}

// Detect whether an HTML file is a standalone frame page (<html data-frame=...> or <body data-frame=...>).
function peekStandalone(file) {
  const head = readFileSync(file, 'utf8').slice(0, 4096);
  const tag = head.match(/<(?:html|body)\b[^>]*\bdata-frame\s*=\s*["']([^"']+)["'][^>]*>/i);
  if (!tag) return null;
  const vp = tag[0].match(/\bdata-viewport\s*=\s*["']([^"']+)["']/i)?.[1] ?? DEFAULT_VIEWPORT;
  return { id: tag[1], viewport: vp };
}

if (mode === 'frames') {
  let multiPage = null;
  for (const file of listFiles(dir, (p) => p.endsWith('.html'))) {
    const standalone = peekStandalone(file);
    if (standalone) {
      const vpName = VIEWPORTS[standalone.viewport] ? standalone.viewport : DEFAULT_VIEWPORT;
      const want = VIEWPORTS[vpName] ?? VIEWPORTS[DEFAULT_VIEWPORT];
      const page = await browser.newPage(viewportOptions(vpName));
      page.on('pageerror', (e) => errors.push(`${standalone.id}: ${e.message}`));
      try {
        await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
        await page.waitForTimeout(150);
        const meta = await page.evaluate(() => {
          const root = document.documentElement.hasAttribute('data-frame') ? document.documentElement : document.body;
          return {
            id: root.getAttribute('data-frame'),
            viewport: root.getAttribute('data-viewport'),
            caption: root.getAttribute('data-caption') ?? '',
            shows: root.getAttribute('data-shows') ?? '',
          };
        });
        const id = meta.id || standalone.id;
        const viewport = meta.viewport || vpName;
        const actualVp = VIEWPORTS[viewport] ?? want;
        if (actualVp.width !== want.width || actualVp.height !== want.height) {
          await page.setViewportSize({ width: actualVp.width, height: actualVp.height });
          await page.waitForTimeout(80);
        }
        const png = join(outDir, `${id}.png`);
        await page.screenshot({ path: png });
        for (const f of await page.evaluate(findUnreadable)) qa.push({ id, ...f });
        await inspectSlots({ page, frameId: id, captureCrops: true });
        manifest.push({
          id,
          file: rel(png),
          viewport,
          caption: meta.caption,
          ...(meta.shows ? { shows: meta.shows } : {}),
          source: rel(file),
          standalone: true,
          width: actualVp.width,
          height: actualVp.height,
        });
      } catch (e) {
        errors.push(`${standalone.id}: ${e.message.split('\n')[0]}`);
      }
      await page.close();
      continue;
    }

    if (!multiPage) {
      multiPage = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
      multiPage.on('pageerror', (e) => errors.push(e.message));
    }
    await multiPage.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await multiPage.waitForTimeout(150);
    for (const el of await multiPage.locator('[data-frame]').all()) {
      const id = await el.getAttribute('data-frame');
      const viewport = (await el.getAttribute('data-viewport')) ?? DEFAULT_VIEWPORT;
      const caption = (await el.getAttribute('data-caption')) ?? '';
      const shows = (await el.getAttribute('data-shows')) ?? '';
      const box = await el.boundingBox();
      const want = VIEWPORTS[viewport];
      if (box && want && (Math.abs(box.width - want.width) > 2 || Math.abs(box.height - want.height) > 2)) {
        errors.push(`${id}: frame is ${Math.round(box.width)}×${Math.round(box.height)}, expected ${want.width}×${want.height}`);
      }
      const png = join(outDir, `${id}.png`);
      await el.screenshot({ path: png });
      for (const f of await el.evaluate(findUnreadable)) qa.push({ id, ...f });
      await inspectSlots({ page: multiPage, rootLocator: el, frameId: id, captureCrops: true });
      manifest.push({ id, file: rel(png), viewport, caption, ...(shows ? { shows } : {}), source: rel(file) });
    }
  }
  await multiPage?.close();
}

if (mode === 'states') {
  const states = readJson(join(dir, 'states.json'));
  const appDir = existsSync(join(dir, 'app')) ? join(dir, 'app') : dir;
  const server = await serve(appDir);
  const themes = flags.includes('--dark') ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    for (const s of states) {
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
        for (const f of await page.evaluate(findUnreadable)) qa.push({ id, ...f });
        await inspectSlots({ page, frameId: id, captureCrops: theme === 'light' });
        manifest.push({ id, file: rel(png), viewport: s.viewport ?? DEFAULT_VIEWPORT, caption: s.caption ?? '', theme, hash: s.hash });
      } catch (e) {
        errors.push(`${s.id}: ${e.message.split('\n')[0]}`);
      }
      await page.close();
    }
  }
  server.close();
}

await browser.close();
writeJson(join(outDir, 'manifest.json'), manifest);
writeJson(join(outDir, 'qa.json'), qa);
const slotsPath = join(outDir, 'slots.json');
if (slotsMap.size > 0) {
  const slotsOut = [...slotsMap.values()].map((s) => ({
    id: s.id,
    label: s.label,
    scope: s.scope,
    ...(s.from_note ? { from_note: s.from_note } : {}),
    where: [...s.where],
    options: [...s.options.values()],
  }));
  writeJson(slotsPath, slotsOut);
} else if (existsSync(slotsPath)) {
  rmSync(slotsPath, { force: true });
}
console.log(`captured ${manifest.length} images into ${rel(outDir)}${slotsMap.size ? ` (${slotsMap.size} variation slot(s))` : ''}`);
if (qa.length) {
  const counts = qa.reduce((m, q) => ({ ...m, [q.kind]: (m[q.kind] ?? 0) + 1 }), {});
  console.log(`${qa.length} problem(s) in captures/qa.json (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}). Fix them before a council sees this:`);
  const say = (q) => {
    if (q.kind === 'no-label') return `control with no label: ${q.html}`;
    if (q.kind === 'unreadable') return `"${q.text}" is unreadable, contrast ${q.contrast}:1`;
    if (q.kind === 'overflow' && q.axis === 'page') return `the page is ${q.by_px}px wider than the screen (scrolls sideways)`;
    if (q.kind === 'overflow') return `"${q.text}" overflows its box by ${q.by_px}px`;
    return JSON.stringify(q);
  };
  for (const q of qa.slice(0, 15)) console.log(`  - ${q.id}${q.slot ? ` [${q.slot}=${q.variant}]` : ''}: ${say(q)}`);
}
if (errors.length) {
  console.log(`${errors.length} problem(s):`);
  for (const e of errors.slice(0, 40)) console.log(`  - ${e}`);
  process.exitCode = 1;
}
