// Element picking on a live prototype (D37). The server serves the prototype on the board's own
// origin, so the board can read the iframe's DOM directly: hover finds the element under the
// pointer, a click picks it. While picking, the prototype's own handlers never see the click.
//
// attachPicker(iframe, { onHover, onPick }) → detach()
//   onHover(info | null), onPick(info). info = { element, rect, about } where rect is in the board's
//   viewport coordinates (for drawing the outline) and about holds the data-contract fields:
//   { element: { label, selector, text }, region, url, screen? }.

const SKIP = new Set(['HTML', 'BODY', 'SCRIPT', 'STYLE', 'HEAD']);
const INTERACTIVE = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=checkbox],[role=menuitem],[role=option],[tabindex]';

export function canReach(iframe) {
  try { return !!iframe.contentDocument?.documentElement; } catch { return false; }
}

// What a person would call the element they pointed at: a word inside a button means the button.
export function meaningful(el) {
  const hit = el.closest?.(INTERACTIVE);
  if (hit) return hit;
  // Bare inline text wrappers (span, b, em…) stand for their block.
  let e = el;
  while (e && e.parentElement && !SKIP.has(e.parentElement.tagName) && /^(SPAN|B|STRONG|EM|I|SMALL|SUP|SUB|MARK|ABBR|CODE)$/.test(e.tagName)) e = e.parentElement;
  return e;
}

const ROLES = {
  A: 'Link', BUTTON: 'Button', INPUT: 'Field', SELECT: 'Choice', TEXTAREA: 'Field', IMG: 'Image', TABLE: 'Table',
  TR: 'Row', TD: 'Cell', TH: 'Heading cell', UL: 'List', OL: 'List', LI: 'List item', NAV: 'Navigation', HEADER: 'Header',
  FOOTER: 'Footer', MAIN: 'Main area', ASIDE: 'Side panel', FORM: 'Form', LABEL: 'Label', SECTION: 'Section', DIALOG: 'Dialog',
  H1: 'Heading', H2: 'Heading', H3: 'Heading', H4: 'Heading', H5: 'Heading', H6: 'Heading', P: 'Text', SUMMARY: 'Toggle',
};
const ROLE_WORDS = { button: 'Button', link: 'Link', tab: 'Tab', checkbox: 'Checkbox', dialog: 'Dialog', listitem: 'List item', row: 'Row', heading: 'Heading', region: 'Section', navigation: 'Navigation', menuitem: 'Menu item', option: 'Option', status: 'Status' };

const squash = (s, max) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t; };

function accessibleName(el) {
  const doc = el.ownerDocument;
  const by = el.getAttribute('aria-labelledby');
  if (by) { const t = by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' '); if (t.trim()) return t; }
  return el.getAttribute('aria-label') || el.getAttribute('alt') || (el.labels?.[0]?.textContent) || el.getAttribute('placeholder')
    || el.getAttribute('title') || el.value && el.tagName === 'INPUT' && el.value || el.innerText || el.textContent || '';
}

export function labelFor(el) {
  const role = ROLE_WORDS[el.getAttribute('role')] ?? ROLES[el.tagName] ?? 'Area';
  const name = squash(accessibleName(el), 48);
  return name ? `${role}: “${name}”` : role;
}

const cssEscape = (doc, s) => (doc.defaultView?.CSS?.escape ?? ((x) => x.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`)))(s);

// A selector that finds this element again, short where it can be. Generated class names and ids
// that look machine-made are avoided, since a rebuilt prototype changes them.
export function selectorFor(el) {
  const doc = el.ownerDocument;
  const unique = (sel) => { try { const all = doc.querySelectorAll(sel); return all.length === 1 && all[0] === el; } catch { return false; } };
  const steps = [];
  let e = el;
  while (e && e.nodeType === 1 && !SKIP.has(e.tagName)) {
    if (e.id && !/\d{3,}|^[a-f0-9-]{12,}$/i.test(e.id)) { steps.unshift(`#${cssEscape(doc, e.id)}`); break; }
    let step = e.tagName.toLowerCase();
    const cls = [...e.classList].filter((c) => !/\d{3,}|^(is-|has-|active|hover|focus|open|selected)/.test(c)).slice(0, 2);
    if (cls.length) step += cls.map((c) => '.' + cssEscape(doc, c)).join('');
    const parent = e.parentElement;
    if (parent) {
      const same = [...parent.children].filter((c) => c.tagName === e.tagName);
      if (same.length > 1) step += `:nth-of-type(${same.indexOf(e) + 1})`;
    }
    steps.unshift(step);
    const sel = steps.join(' > ');
    if (unique(sel)) return sel;
    e = parent;
  }
  return steps.join(' > ');
}

// The element's box as fractions of the prototype's viewport (data-contract.md, about.region).
export function regionOf(el) {
  const win = el.ownerDocument.defaultView;
  const r = el.getBoundingClientRect();
  const W = win.innerWidth || 1, H = win.innerHeight || 1;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const x = clamp(r.left / W), y = clamp(r.top / H);
  return { x: round(x), y: round(y), w: round(clamp(r.right / W) - x), h: round(clamp(r.bottom / H) - y) };
}
const round = (v) => Math.round(v * 10000) / 10000;

// The element's box in the board's viewport, through the iframe's position and any CSS scale on it.
function boardRect(iframe, el) {
  const f = iframe.getBoundingClientRect();
  const win = iframe.contentWindow;
  const sx = f.width / (win.innerWidth || f.width), sy = f.height / (win.innerHeight || f.height);
  const r = el.getBoundingClientRect();
  return { left: f.left + r.left * sx, top: f.top + r.top * sy, width: r.width * sx, height: r.height * sy };
}

export function describe(iframe, el) {
  const win = iframe.contentWindow;
  const about = {
    element: { label: labelFor(el), selector: selectorFor(el), text: squash(el.innerText ?? el.textContent, 160) },
    region: regionOf(el),
    url: win.location.href,
  };
  // A prototype can name the exact screen it's on, so the note can replay it (data-contract.md, "The screen string").
  try { if (typeof win.gateScreen === 'function') { const s = win.gateScreen(); if (typeof s === 'string') about.screen = s; } } catch { /* the prototype's own bug */ }
  return { element: el, rect: boardRect(iframe, el), about };
}

export function attachPicker(iframe, { onHover, onPick }) {
  let doc = null, current = null;
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  const target = (e) => { const t = e.target; return t && t.nodeType === 1 && !SKIP.has(t.tagName) ? meaningful(t) : null; };

  const onMove = (e) => {
    const el = target(e);
    if (el === current) return;
    current = el;
    onHover(el ? describe(iframe, el) : null);
  };
  const onLeave = () => { current = null; onHover(null); };
  const onClick = (e) => { stop(e); const el = target(e); if (el) onPick(describe(iframe, el)); };
  const onScroll = () => { if (current) onHover(describe(iframe, current)); };
  // Swallow the prototype's own reactions to presses while picking.
  const swallow = (e) => stop(e);
  const EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'submit', 'auxclick'];

  function bind() {
    unbind();
    if (!canReach(iframe)) return;
    doc = iframe.contentDocument;
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerleave', onLeave, true);
    doc.documentElement.addEventListener('mouseleave', onLeave, true);
    doc.addEventListener('click', onClick, true);
    doc.addEventListener('scroll', onScroll, true);
    for (const t of EVENTS) doc.addEventListener(t, swallow, true);
    doc.documentElement.style.setProperty('cursor', 'crosshair', 'important');
  }
  function unbind() {
    if (!doc) return;
    try {
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerleave', onLeave, true);
      doc.documentElement.removeEventListener('mouseleave', onLeave, true);
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('scroll', onScroll, true);
      for (const t of EVENTS) doc.removeEventListener(t, swallow, true);
      doc.documentElement.style.removeProperty('cursor');
    } catch { /* the document went away */ }
    doc = null; current = null;
  }

  // The prototype may navigate (a new document), so bind again on every load.
  iframe.addEventListener('load', bind);
  bind();
  return () => { iframe.removeEventListener('load', bind); unbind(); onHover(null); };
}

// Comment mode lays a sheet over the prototype, so the prototype never sees the owner's presses
// (D37). These find what is under the pointer through the sheet, and pass the wheel on.
function toFrame(iframe, x, y) {
  const f = iframe.getBoundingClientRect();
  const win = iframe.contentWindow;
  const s = f.width / (win.innerWidth || f.width);
  return [(x - f.left) / s, (y - f.top) / s];
}

export function elementAt(iframe, x, y) {
  if (!canReach(iframe)) return null;
  const [fx, fy] = toFrame(iframe, x, y);
  const el = iframe.contentDocument.elementFromPoint(fx, fy);
  return el && el.nodeType === 1 && !SKIP.has(el.tagName) ? meaningful(el) : null;
}

export function scrollAt(iframe, x, y, dx, dy) {
  if (!canReach(iframe)) return;
  const [fx, fy] = toFrame(iframe, x, y);
  const win = iframe.contentWindow;
  let el = iframe.contentDocument.elementFromPoint(fx, fy);
  while (el && el.nodeType === 1 && !SKIP.has(el.tagName)) {
    const st = win.getComputedStyle(el);
    const can = (dy && /(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight) || (dx && /(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth);
    if (can) { el.scrollBy(dx, dy); return; }
    el = el.parentElement;
  }
  win.scrollBy(dx, dy);
}

// The prototype's own name for the screen it's on, when it gives one (data-contract.md).
export function screenOf(iframe) {
  try { const w = iframe.contentWindow; if (typeof w.gateScreen === 'function') { const s = w.gateScreen(); return typeof s === 'string' ? s : null; } } catch { /* not reachable */ }
  return null;
}
