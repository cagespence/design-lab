// Where a saved mark sits right now on a live document. A region is a snapshot of the moment the note
// was made; once the owner scrolls or the screen changes, only the element it was made on knows
// where it went. Returns a region, or null when what it's on isn't in sight.
import { canReach, labelFor, regionOf, selectorFor } from './picker.js';

const query = (doc, sel) => { try { return doc.querySelector(sel); } catch { return null; } };
const inter = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });

// In sight: some of it is inside the window and every scrolling box around it.
function inSight(el) {
  const win = el.ownerDocument.defaultView;
  const q = el.getBoundingClientRect();
  if (!q.width || !q.height) return false;
  let c = inter({ l: q.left, t: q.top, r: q.right, b: q.bottom }, { l: 0, t: 0, r: win.innerWidth, b: win.innerHeight });
  for (let p = el.parentElement; p && p !== el.ownerDocument.body; p = p.parentElement) {
    if (c.r - c.l < 2 || c.b - c.t < 2) return false;
    if (/visible/.test(win.getComputedStyle(p).overflow)) continue;
    const r = p.getBoundingClientRect();
    c = inter(c, { l: r.left, t: r.top, r: r.right, b: r.bottom });
  }
  return c.r - c.l >= 2 && c.b - c.t >= 2;
}

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const r4 = (v) => Math.round(v * 10000) / 10000;

// A box is drawn over whatever is there: remember the smallest element that holds it, so the box
// moves with that element.
export function holdOn(iframe, region) {
  if (!canReach(iframe)) return null;
  const doc = iframe.contentDocument, win = iframe.contentWindow;
  const W = win.innerWidth, H = win.innerHeight;
  let el = doc.elementFromPoint((region.x + region.w / 2) * W, (region.y + region.h / 2) * H);
  const holds = (e) => { const r = e.getBoundingClientRect(); return r.left <= region.x * W + 2 && r.top <= region.y * H + 2 && r.right >= (region.x + region.w) * W - 2 && r.bottom >= (region.y + region.h) * H - 2; };
  while (el && el.parentElement && !holds(el)) el = el.parentElement;
  if (!el || /^(HTML|BODY)$/.test(el.tagName)) return null;
  const r = el.getBoundingClientRect();
  return { selector: selectorFor(el), dx: r4(region.x - r.left / W), dy: r4(region.y - r.top / H) };
}

// The element a mark was made on. A selector says where it was ("the first main button"), so when the
// design changes under it, what it said decides: the one that still says it, or none. A control that
// reads a little differently now (Confirm, Confirmed) is still the same one.
const NAMED = 'a, button, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=option]';
const name = (label) => norm(/“(.*?)…?”$/.exec(label ?? '')?.[1]);
export function sameElement(doc, element) {
  const el = query(doc, element.selector);
  const was = name(element.label);
  if (!was || (el && labelFor(el) === element.label)) return el;
  const tag = /^[a-z][a-z0-9]*/i.exec(element.selector.split('>').at(-1).trim())?.[0] ?? el?.tagName ?? NAMED;
  const same = [...doc.querySelectorAll(tag)].filter((x) => labelFor(x) === element.label && x.getClientRects().length);
  if (same.length === 1) return same[0];
  if (!el || !el.matches(NAMED)) return el;
  const is = name(labelFor(el));
  return is && (is.startsWith(was.slice(0, 5)) || is.includes(was) || was.includes(is)) ? el : null;
}

// `strict`: the screen isn't quite the one the note was made on, so it shows only if what it's on is
// there, and still says the same.
export function placeNow(iframe, about, strict = false) {
  const saved = about?.region ?? null;
  if (!saved || about.moved || !iframe || !canReach(iframe)) return saved;
  const doc = iframe.contentDocument, win = iframe.contentWindow;
  if (about.hold) {
    const el = query(doc, about.hold.selector);
    if (!el) return strict ? null : saved;
    if (!inSight(el)) return null;
    const r = el.getBoundingClientRect();
    const x = r.left / win.innerWidth + about.hold.dx, y = r.top / win.innerHeight + about.hold.dy;
    if (x + saved.w < 0 || y + saved.h < 0 || x > 1 || y > 1) return null;
    return { ...saved, x: r4(x), y: r4(y) };
  }
  const el = about.element?.selector ? sameElement(doc, about.element)
    : about.slot_area ? [...doc.querySelectorAll('[data-var-slot]')].find((e) => e.getAttribute('data-var-slot') === about.slot) : null;
  if (!el) return about.element?.selector && !query(doc, about.element.selector) && !strict ? saved : about.element || (strict && about.slot_area) ? null : saved;
  if (strict && about.element?.text && !norm(el.textContent).startsWith(norm(about.element.text).slice(0, 24))) return null;
  return inSight(el) ? regionOf(el) : null;
}
