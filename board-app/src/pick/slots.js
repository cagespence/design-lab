// Variation slots bridge for same-origin iframes (F1 standalone HTML frames and F2/F3 prototypes).
//
// Supports two seamless contracts:
//   1. Prototype JS hook: window.gateSlots() + window.gateSetSlot(slotId, optionId), with DOM
//      containers tagged [data-var-slot="<slotId>"] so the board can measure live bounding rects.
//   2. Pure declarative HTML (F1, zero JS):
//        <div data-var-slot="header" data-var-slot-label="Header bar" data-var-scope="global" data-var-note="n3">
//          <div data-var-opt="original" data-var-label="Original">...</div>
//          <div data-var-opt="compact" data-var-label="Compact single row" hidden>...</div>
//        </div>
import { canReach, regionOf } from './picker.js';

function findSlotEl(doc, id) {
  for (const el of doc.querySelectorAll('[data-var-slot]')) {
    if (el.getAttribute('data-var-slot') === id) return el;
  }
  return null;
}

// Read all known variation slots in the iframe, along with their live normalized bounding boxes.
export function readSlots(iframe) {
  if (!iframe || !canReach(iframe)) return [];
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  const out = [];
  const seen = new Set();

  if (typeof win.gateSlots === 'function') {
    try {
      for (const s of win.gateSlots() ?? []) {
        if (!s?.id || seen.has(s.id)) continue;
        const options = Array.isArray(s.options)
          ? s.options.map((o) => ({ id: String(o.id), label: String(o.label ?? o.id) }))
          : [];
        if (options.length < 2) continue;
        const id = String(s.id);
        seen.add(id);
        const el = findSlotEl(doc, id);
        const active = String(s.active ?? options[0].id);
        const idx = Math.max(0, options.findIndex((o) => o.id === active));
        const region = el ? regionOf(el) : null;
        const visible = !!(region && region.w > 0.002 && region.h > 0.002);
        out.push({
          id,
          label: String(s.label ?? el?.getAttribute('data-var-slot-label') ?? id),
          scope: s.scope ?? el?.getAttribute('data-var-scope') ?? 'screen',
          fromNote: s.from_note ?? s.fromNote ?? el?.getAttribute('data-var-note') ?? null,
          active: options[idx]?.id ?? options[0].id,
          index: idx,
          options,
          region: visible ? region : null,
          mounted: visible,
          viaHook: true,
        });
      }
    } catch { /* prototype hook error */ }
  }

  for (const el of doc.querySelectorAll('[data-var-slot]')) {
    const id = el.getAttribute('data-var-slot');
    if (!id || seen.has(id)) continue;
    const optEls = [...el.querySelectorAll('[data-var-opt]')].filter((o) => o.closest('[data-var-slot]') === el);
    if (optEls.length < 2) continue;
    seen.add(id);
    const options = optEls.map((o) => ({
      id: o.getAttribute('data-var-opt'),
      label: o.getAttribute('data-var-label') || o.getAttribute('data-var-opt'),
    }));
    const activeEl = optEls.find((o) => !o.hidden) ?? optEls[0];
    const active = activeEl.getAttribute('data-var-opt');
    const idx = Math.max(0, options.findIndex((o) => o.id === active));
    const region = regionOf(el);
    const visible = !!(region && region.w > 0.002 && region.h > 0.002);
    out.push({
      id,
      label: el.getAttribute('data-var-slot-label') || id,
      scope: el.getAttribute('data-var-scope') || 'screen',
      fromNote: el.getAttribute('data-var-note') || null,
      active: options[idx]?.id ?? options[0].id,
      index: idx,
      options,
      region: visible ? region : null,
      mounted: visible,
      viaHook: false,
    });
  }

  return out;
}

// Switch one variation slot in the iframe and return the refreshed slot list.
export function applySlot(iframe, slotId, optionId) {
  if (!iframe || !canReach(iframe)) return [];
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  let handled = false;
  if (typeof win.gateSetSlot === 'function') {
    try {
      const hookSlots = typeof win.gateSlots === 'function' ? (win.gateSlots() ?? []) : [];
      if (!hookSlots.length || hookSlots.some((s) => String(s?.id) === slotId)) {
        win.gateSetSlot(slotId, optionId);
        handled = true;
      }
    } catch { /* fall back to declarative */ }
  }
  if (!handled) {
    const el = findSlotEl(doc, slotId);
    if (el) {
      for (const o of el.querySelectorAll('[data-var-opt]')) {
        if (o.closest('[data-var-slot]') !== el) continue;
        o.hidden = o.getAttribute('data-var-opt') !== optionId;
      }
    }
  }
  return readSlots(iframe);
}

// Apply a map of { [slotId]: optionId } (used for global persistence across screens/scenarios and note replay).
export function applySlotMap(iframe, map) {
  if (!iframe || !canReach(iframe) || !map) return readSlots(iframe);
  const current = readSlots(iframe);
  let changed = false;
  for (const s of current) {
    const want = map[s.id];
    if (!want || want === s.active) continue;
    if (!s.options.some((o) => o.id === want)) continue;
    applySlot(iframe, s.id, want);
    changed = true;
  }
  return changed ? readSlots(iframe) : current;
}

// Map of { [slotId]: activeOptionId } for every mounted slot on screen.
export function activeSlotMap(slots) {
  const out = {};
  for (const s of slots ?? []) if (s.mounted) out[s.id] = s.active;
  return out;
}

// Map of non-default active variants (option index > 0) for passive note context.
export function changedVariantsMap(slots) {
  const out = {};
  for (const s of slots ?? []) if (s.mounted && s.index > 0) out[s.id] = s.active;
  return Object.keys(out).length ? out : null;
}

// `all`: about what varies, whichever option is showing.
export function slotAboutFields(slot, all = false) {
  if (!slot) return {};
  const opt = slot.options[slot.index];
  if (all) return { slot: slot.id, slot_label: slot.label, slot_scope: 'all', variant_total: slot.options.length };
  return {
    slot: slot.id,
    slot_label: slot.label,
    variant: slot.active,
    variant_label: opt?.label ?? slot.active,
    variant_index: slot.index + 1,
    variant_total: slot.options.length,
  };
}

// Determine if a DOM element sits inside a variation slot and return metadata for note.about.
export function slotContextForElement(iframe, el) {
  if (!iframe || !canReach(iframe)) return {};
  const slots = readSlots(iframe);
  if (!slots.length) return {};
  const slotEl = el?.closest?.('[data-var-slot]');
  const slotId = slotEl?.getAttribute?.('data-var-slot') ?? null;
  const hit = slotId ? slots.find((s) => s.id === slotId && s.mounted) : null;
  const changed = changedVariantsMap(slots);
  if (hit) return { ...slotAboutFields(hit), ...(changed ? { variants: changed } : {}) };
  return changed ? { variants: changed } : {};
}

// Determine if a drawn box or point intersects a mounted variation slot and return metadata for note.about.
export function slotContextForRegion(iframe, region) {
  if (!iframe || !canReach(iframe) || !region) return {};
  const slots = readSlots(iframe);
  const mounted = slots.filter((s) => s.mounted && s.region);
  if (!mounted.length) return {};
  const isBox = region.w > 0.005 || region.h > 0.005;
  let hit = null;
  if (!isBox) {
    hit = mounted.find((s) => region.x >= s.region.x && region.x <= s.region.x + s.region.w && region.y >= s.region.y && region.y <= s.region.y + s.region.h) ?? null;
  } else {
    const rArea = region.w * region.h;
    let best = 0;
    for (const s of mounted) {
      const ix = Math.max(0, Math.min(region.x + region.w, s.region.x + s.region.w) - Math.max(region.x, s.region.x));
      const iy = Math.max(0, Math.min(region.y + region.h, s.region.y + s.region.h) - Math.max(region.y, s.region.y));
      const inter = ix * iy;
      const ratio = rArea > 0 ? inter / rArea : 0;
      if (ratio >= 0.35 && ratio > best) { best = ratio; hit = s; }
    }
  }
  const changed = changedVariantsMap(slots);
  if (hit) return { ...slotAboutFields(hit), ...(changed ? { variants: changed } : {}) };
  return changed ? { variants: changed } : {};
}

// Attach passive hover + layout listeners inside a same-origin iframe (never blocks clicks).
export function attachSlotObserver(iframe, { onHoverSlot, onLayout }) {
  if (!iframe || !canReach(iframe)) return () => {};
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  let lastSlot = null;
  let raf = 0;

  const scheduleLayout = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; onLayout?.(); });
  };
  const onMove = (e) => {
    const el = e.target?.closest?.('[data-var-slot]');
    const id = el?.getAttribute?.('data-var-slot') ?? null;
    if (id !== lastSlot) { lastSlot = id; onHoverSlot?.(id); }
  };
  const onLeave = () => {
    if (lastSlot !== null) { lastSlot = null; onHoverSlot?.(null); }
  };

  doc.addEventListener('pointermove', onMove, { capture: true, passive: true });
  doc.documentElement.addEventListener('pointerleave', onLeave, { passive: true });
  doc.addEventListener('scroll', scheduleLayout, { capture: true, passive: true });
  win.addEventListener('resize', scheduleLayout, { passive: true });
  win.addEventListener('hashchange', scheduleLayout);
  doc.addEventListener('click', scheduleLayout, true);

  let mo = null;
  if (typeof win.MutationObserver === 'function' && doc.body) {
    mo = new win.MutationObserver(scheduleLayout);
    mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'data-var-slot'] });
  }

  return () => {
    if (raf) cancelAnimationFrame(raf);
    mo?.disconnect();
    try {
      doc.removeEventListener('pointermove', onMove, { capture: true });
      doc.documentElement.removeEventListener('pointerleave', onLeave);
      doc.removeEventListener('scroll', scheduleLayout, { capture: true });
      win.removeEventListener('resize', scheduleLayout);
      win.removeEventListener('hashchange', scheduleLayout);
      doc.removeEventListener('click', scheduleLayout, true);
    } catch { /* document unloaded */ }
  };
}
