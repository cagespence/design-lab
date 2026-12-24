// A prototype or HTML frame is its own document, so once the owner clicks into it the board stops
// hearing the keyboard. This passes on the few things the board needs from inside it and nothing
// else; the prototype still gets every event first-hand.
//
// events: { type: 'alt', on } | { type: 'key', key, own } | { type: 'click', label } | { type: 'move', x, y }
// own: the prototype has a use for this Escape itself (something open over it, or a field)
import { canReach, labelFor, meaningful } from './picker.js';

const subs = new Set();
const send = (e) => { for (const f of [...subs]) f(e); };
export const onBridge = (fn) => { subs.add(fn); return () => subs.delete(fn); };

const OVER = 'dialog[open], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]';
const typing = (t) => !!t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

export function attachBridge(iframe) {
  if (!canReach(iframe)) return;
  const doc = iframe.contentDocument;
  if (doc.__gateBridge) return;
  doc.__gateBridge = true;
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') { send({ type: 'alt', on: true }); return; }
    if (e.key === 'Escape' && !e.repeat) {
      send({ type: 'key', key: 'Escape', own: typing(e.target) || [...doc.querySelectorAll(OVER)].some((x) => x.getClientRects().length > 0) });
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    if (/^[[\]ctnv]$/.test(e.key) && !e.repeat && !e.defaultPrevented) send({ type: 'key', key: e.key });
  }, true);
  doc.addEventListener('keyup', (e) => { if (e.key === 'Alt') send({ type: 'alt', on: false }); }, true);
  doc.addEventListener('pointermove', (e) => {
    send({ type: 'alt', on: e.altKey });
    const r = iframe.getBoundingClientRect(), k = r.width / (iframe.contentWindow?.innerWidth || r.width);
    send({ type: 'move', x: r.left + e.clientX * k, y: r.top + e.clientY * k });
  }, { capture: true, passive: true });
  doc.addEventListener('pointerdown', (e) => {
    const el = e.target?.nodeType === 1 ? meaningful(e.target) : null;
    send({ type: 'click', label: el && !/^(HTML|BODY)$/.test(el.tagName) ? labelFor(el) : null });
  }, true);
}
