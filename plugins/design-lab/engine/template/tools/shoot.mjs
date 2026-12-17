// Screenshot one public web page, for the scout's "web" source.
//
//   node tools/shoot.mjs <url> <outFile.png> [--viewport <name from lab.json>] [--selector <css>] [--full] [--wait <ms>] [--measure]
//
// Renders the page in Playwright and saves a PNG. It never downloads files. Pages behind a sign-in,
// a paywall or a bot check are skipped: the scout picks another page instead. With --measure, it
// also reads live computed styles and active animations into <outFile without .png>.measure.json.
import { dirname, resolve } from 'node:path';
import { DEFAULT_VIEWPORT, ensureDir, playwright, viewportOptions, writeJson } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const hasFlag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const full = hasFlag('--full');
const measure = hasFlag('--measure');
const viewport = flag('--viewport', DEFAULT_VIEWPORT);
const selector = flag('--selector');
const wait = Number(flag('--wait', '1200'));
const [url, outArg] = args;
if (!/^https?:\/\//.test(url ?? '') || !outArg) {
  console.error('usage: shoot.mjs <https://…> <outFile.png> [--viewport name] [--selector css] [--full] [--wait ms] [--measure]');
  process.exit(2);
}

// Runs inside the live page when --measure is passed. Scoped to selector if given, else document.body.
function measurePage(sel) {
  const root = sel ? document.querySelector(sel) : document.body;
  if (!root) return { typography: [], controls: [], surfaces: [], animations: [] };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  };
  const isTransparent = (c) => {
    const s = String(c ?? '').trim();
    return !s || s === 'transparent' || /^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(s) || /\/\s*0(?:\.0+)?\s*\)$/.test(s);
  };

  const typography = [];
  const seenType = new Set();
  const typeSel = 'h1, h2, h3, h4, h5, h6, button, input, select, textarea, p, a, label';
  for (const el of [root, ...root.querySelectorAll(typeSel)]) {
    if (typography.length >= 25) break;
    const tag = el.tagName.toLowerCase();
    if (tag !== 'body' && !visible(el)) continue;
    const cs = getComputedStyle(el);
    const sample = { tag, fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, lineHeight: cs.lineHeight };
    const key = `${sample.tag}|${sample.fontFamily}|${sample.fontSize}|${sample.fontWeight}|${sample.lineHeight}`;
    if (seenType.has(key)) continue;
    seenType.add(key);
    typography.push(sample);
  }

  const controls = [];
  const ctrlSel = 'button, input, select, textarea, [role="button"], [role="combobox"], [role="textbox"], [role="switch"], [role="checkbox"], [role="tab"]';
  const ctrlEls = [...(root.matches?.(ctrlSel) ? [root] : []), ...root.querySelectorAll(ctrlSel)];
  for (const el of ctrlEls) {
    if (controls.length >= 25) break;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const role = el.getAttribute('role') || (el.tagName === 'INPUT' ? `input:${el.type || 'text'}` : el.tagName.toLowerCase());
    const text = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    controls.push({
      role,
      text,
      height: Math.round(r.height),
      width: Math.round(r.width),
      padding: cs.padding,
      borderRadius: cs.borderRadius,
      fontSize: cs.fontSize,
    });
  }

  const surfaces = [];
  const seenSurf = new Set();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (surfaces.length >= 15) break;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    if (isTransparent(cs.backgroundColor)) continue;
    const hasBorder = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].some((w) => parseFloat(w) > 0);
    const borderColor = hasBorder && !isTransparent(cs.borderColor) ? cs.borderColor : 'none';
    const surface = { backgroundColor: cs.backgroundColor, borderColor, borderRadius: cs.borderRadius, boxShadow: cs.boxShadow };
    const key = `${surface.backgroundColor}|${surface.borderColor}|${surface.borderRadius}|${surface.boxShadow}`;
    if (seenSurf.has(key)) continue;
    seenSurf.add(key);
    surfaces.push(surface);
  }

  const animations = [];
  const seenAnim = new Set();
  for (const a of (document.getAnimations?.() ?? [])) {
    if (animations.length >= 15) break;
    const target = a.effect?.target;
    if (sel && target && !root.contains(target)) continue;
    const timing = a.effect?.getTiming?.() ?? {};
    const entry = {
      name: a.animationName || a.transitionProperty || a.id || 'animation',
      duration: timing.duration ?? null,
      easing: timing.easing ?? 'linear',
      iterations: timing.iterations === Infinity ? 'infinite' : (timing.iterations ?? 1),
    };
    const key = `${entry.name}|${entry.duration}|${entry.easing}|${entry.iterations}`;
    if (seenAnim.has(key)) continue;
    seenAnim.add(key);
    animations.push(entry);
  }

  return { typography, controls, surfaces, animations };
}

const out = resolve(outArg);
ensureDir(dirname(out));
const { chromium } = playwright();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ ...viewportOptions(viewport), acceptDownloads: false });
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!res || res.status() >= 400) throw new Error(`HTTP ${res?.status() ?? 'no response'}`);
  await page.waitForTimeout(wait);
  if (selector) await page.locator(selector).first().screenshot({ path: out });
  else await page.screenshot({ path: out, fullPage: full });
  console.log(`saved ${out}`);
  if (measure) {
    const measured = await page.evaluate(measurePage, selector ?? null);
    const measureOut = `${out.replace(/\.png$/i, '')}.measure.json`;
    writeJson(measureOut, { url, viewport, selector: selector ?? null, measured_at: new Date().toISOString(), ...measured });
    console.log(`saved ${measureOut}`);
  }
} catch (err) {
  console.error(`could not shoot ${url}: ${err.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
