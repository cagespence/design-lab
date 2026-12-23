// Find what an agent quoted, on a live document: the smallest visible element that says it.
import { canReach, meaningful, regionOf } from './picker.js';

const norm = (s) => String(s ?? '').replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase();

export function findQuotes(iframe, wanted) {
  const found = new Map();
  if (!wanted.length || !canReach(iframe)) return found;
  const doc = iframe.contentDocument, win = iframe.contentWindow;
  const H = win.innerHeight, W = win.innerWidth;
  const all = [];
  for (const el of doc.body?.querySelectorAll('*') ?? []) {
    if (/^(SCRIPT|STYLE|SVG|PATH|OPTION)$/i.test(el.tagName)) continue;
    const raw = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el.placeholder || el.value : el.textContent;
    if (!raw || raw.length > 400) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 4 || r.right < 4 || r.top > H - 4 || r.left > W - 4) continue;
    all.push({ el, t: norm(raw), r });
  }
  // What's really there to see at its middle (not under a dialog, not scrolled out of its box).
  const seen = ({ el, r }) => {
    const x = Math.min(W - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(H - 1, Math.max(0, r.top + Math.min(r.height / 2, 20)));
    const hit = doc.elementFromPoint(x, y);
    return !!hit && (el.contains(hit) || hit.contains(el));
  };
  for (const q of wanted) {
    const k = norm(q);
    let best = null;
    for (const c of all) if (c.t.includes(k) && (!best || c.t.length <= best.t.length) && c.t.length <= k.length * 4 + 40) best = c;
    if (best && seen(best)) found.set(q, regionOf(meaningful(best.el)));
  }
  return found;
}
