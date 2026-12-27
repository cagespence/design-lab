// Two copies of the same screen, one after the other in the same place: carrying the owner's place on
// it over from one to the next, and telling what differs, so it can be pointed out for a moment.
import { canReach, regionOf, screenOf, selectorFor } from './picker.js';

const later = (f) => requestAnimationFrame(() => requestAnimationFrame(f));

// Where the owner is in a prototype: its screen, its data and how far everything is scrolled.
export function placeIn(iframe) {
  if (!canReach(iframe)) return null;
  const win = iframe.contentWindow, doc = iframe.contentDocument;
  let profile = null; try { profile = win.gateDataProfile?.() ?? null; } catch { /* the prototype's own bug */ }
  const scrolled = [...doc.querySelectorAll('body *')].filter((e) => e.scrollTop || e.scrollLeft).slice(0, 12).map((e) => [selectorFor(e), e.scrollLeft, e.scrollTop]);
  return { screen: screenOf(iframe), hash: win.location.hash, profile, x: win.scrollX, y: win.scrollY, scrolled };
}
// …and the same place in the copy that takes over. Its screen is put back first: scrolling waits for it.
export function putPlace(iframe, place) {
  if (!place || !canReach(iframe)) return;
  const win = iframe.contentWindow, doc = iframe.contentDocument;
  try {
    if (place.screen && typeof win.gateApplyScreen === 'function') win.gateApplyScreen(place.screen);
    else if (place.hash && win.location.hash !== place.hash) win.location.hash = place.hash;
    if (place.profile && typeof win.gateSetDataProfile === 'function' && win.gateDataProfile?.() !== place.profile) win.gateSetDataProfile(place.profile);
  } catch { /* it starts where it starts */ }
  const scroll = () => {
    try {
      win.scrollTo({ left: place.x, top: place.y, behavior: 'instant' });
      for (const [sel, x, y] of place.scrolled) { const e = doc.querySelector(sel); if (e) { e.scrollLeft = x; e.scrollTop = y; } }
    } catch { /* gone */ }
  };
  scroll(); later(scroll);
}

const CONTROL = 'button, a, input, select, textarea, img, svg, [role=button], [role=checkbox], [role=switch]';
const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' ').replace(/\s+/g, ' ').trim();
// What each thing on the screen looks like, without where it is: moving isn't changing.
function looks(iframe) {
  const win = iframe.contentWindow, out = [];
  for (const el of iframe.contentDocument.body?.querySelectorAll('*') ?? []) {
    if (/^(SCRIPT|STYLE|TEMPLATE|LINK|META|BR)$/.test(el.tagName) || (el.closest('svg') && el.tagName !== 'svg')) continue;
    const words = own(el), control = el.matches(CONTROL);
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > win.innerHeight || r.left > win.innerWidth) continue;
    const s = win.getComputedStyle(el);
    if (s.visibility === 'hidden' || s.opacity === '0') continue;
    const drawn = s.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(s.borderTopWidth) > 0;
    if (!words && !control && !drawn) continue;
    out.push({ el, look: [el.tagName, words, el.value ?? '', s.color, s.backgroundColor, s.borderTopWidth, s.borderRadius, s.fontSize, s.fontWeight, ...(control ? [Math.round(r.width / 3), Math.round(r.height / 3)] : [])].join('|') });
  }
  return out;
}
// The areas of `after` that look like nothing in `before`: each of a few, or one around many. None when nearly all of it
// changed: then there is nothing to point at.
export function changedAreas(before, after, most = 4) {
  if (!canReach(before) || !canReach(after)) return [];
  const had = new Map();
  for (const x of looks(before)) had.set(x.look, (had.get(x.look) ?? 0) + 1);
  const now = looks(after);
  const fresh = now.filter((x) => { const n = had.get(x.look) ?? 0; if (n) had.set(x.look, n - 1); return !n; }).map((x) => x.el);
  if (!fresh.length || (now.length > 8 && fresh.length > now.length * 0.6)) return [];
  const outer = fresh.filter((el) => !fresh.some((o) => o !== el && o.contains(el)));
  const at = outer.map(regionOf);
  if (at.length <= most) return at.filter((r) => r.w * r.h < 0.7);
  // The same change all down a list is one area, not the first few of many.
  const x = Math.min(...at.map((r) => r.x)), y = Math.min(...at.map((r) => r.y));
  const all = { x, y, w: Math.max(...at.map((r) => r.x + r.w)) - x, h: Math.max(...at.map((r) => r.y + r.h)) - y };
  return all.w * all.h < 0.5 ? [all] : [];
}
