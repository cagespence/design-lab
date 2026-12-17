// Capture a direction's artifacts as PNGs, with a manifest.
//
//   node tools/capture.mjs frames <dir>              every [data-frame] element in every .html under <dir>
//   node tools/capture.mjs states <dir> [--dark]     every state in <dir>/states.json, served from <dir>/app
//
// Output: <dir>/captures/<id>.png, <dir>/captures/manifest.json, and <dir>/captures/qa.json: controls
// with no label, or with a label too faint to read (a light label on a light button renders blank,
// and judges score that as a broken flow), and overflow (a page that scrolls sideways, text cut
// off without an ellipsis, a box running past the right edge).
import { existsSync } from 'node:fs';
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

if (mode === 'frames') {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  page.on('pageerror', (e) => errors.push(e.message));
  for (const file of listFiles(dir, (p) => p.endsWith('.html'))) {
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await page.waitForTimeout(150);
    for (const el of await page.locator('[data-frame]').all()) {
      const id = await el.getAttribute('data-frame');
      const viewport = (await el.getAttribute('data-viewport')) ?? DEFAULT_VIEWPORT;
      const caption = (await el.getAttribute('data-caption')) ?? '';
      const box = await el.boundingBox();
      const want = VIEWPORTS[viewport];
      if (box && want && (Math.abs(box.width - want.width) > 2 || Math.abs(box.height - want.height) > 2)) {
        errors.push(`${id}: frame is ${Math.round(box.width)}×${Math.round(box.height)}, expected ${want.width}×${want.height}`);
      }
      const png = join(outDir, `${id}.png`);
      await el.screenshot({ path: png });
      for (const f of await el.evaluate(findUnreadable)) qa.push({ id, ...f });
      manifest.push({ id, file: rel(png), viewport, caption, source: rel(file) });
    }
  }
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
console.log(`captured ${manifest.length} images into ${rel(outDir)}`);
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
  for (const q of qa.slice(0, 15)) console.log(`  - ${q.id}: ${say(q)}`);
}
if (errors.length) {
  console.log(`${errors.length} problem(s):`);
  for (const e of errors.slice(0, 40)) console.log(`  - ${e}`);
  process.exitCode = 1;
}
