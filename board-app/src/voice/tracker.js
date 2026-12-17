// Passive hover + dwell-time target tracking for point-and-talk gate review.
// Mirrors scribe's HoverHistory (HOVER_LOOKBACK = 1.0s, dwell ranking), using the board's own DOM
// and same-origin prototype picker instead of macOS Accessibility.
import { dirById, groupOf } from '../model/gate.js';
import { clampRegion, targetOf } from '../model/marks.js';
import { currentFrame, effMode } from '../model/view.js';
import { canReach, describe, elementAt, screenOf } from '../pick/picker.js';
import { slotContextForElement } from '../pick/slots.js';

export const HOVER_LOOKBACK = 1.0;
const MAX_AGE = 90;
const SWEEP_MIN = 0.06;

const r4 = (v) => Math.round(v * 10000) / 10000;

function median(nums) {
  const s = nums.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export class HoverTracker {
  constructor() {
    this.samples = [];
    this.picks = []; // { t, pair, side }
  }

  clear() {
    this.samples = [];
    this.picks = [];
  }

  record(t, target) {
    if (!target) return;
    this.samples.push({ t, target });
    const cutoff = t - MAX_AGE;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) this.samples.shift();
  }

  recordPick(t, pair, side) {
    this.picks.push({ t, pair, side });
    if (this.picks.length > 30) this.picks.shift();
  }

  latest() {
    return this.samples.length ? this.samples[this.samples.length - 1].target : null;
  }

  // Pick the target the cursor rested on most across [start - HOVER_LOOKBACK, end].
  resolve(start, end, fallback = null) {
    // If the user just clicked a calibration pick around speech onset, keep anchoring to that pair
    // even though the board auto-advanced to the next pair.
    const recentPick = [...this.picks].reverse().find((p) => p.t >= start - 2.0 && p.t <= start + 1.2);
    if (recentPick) {
      return {
        kind: 'pair',
        key: `pair:${recentPick.pair}`,
        pair: recentPick.pair,
        side: recentPick.side,
        label: `Pair (${recentPick.side.toUpperCase()})`,
        about: { pair: recentPick.pair, side: recentPick.side, reason: true },
      };
    }

    const from = Math.max(0, start - HOVER_LOOKBACK);
    const to = Math.max(from + 0.05, end);
    const list = this.samples;
    if (!list.length) return fallback;

    let idx = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].t <= from) { idx = i; break; }
    }

    const dwell = new Map();
    const found = new Map();
    const framePts = new Map(); // key -> [{ x, y }]

    for (let i = idx; i < list.length; i++) {
      const cur = list[i];
      if (cur.t >= to) break;
      const nextT = i + 1 < list.length ? list[i + 1].t : to;
      const held = Math.min(to, nextT) - Math.max(from, cur.t);
      if (held <= 0) continue;
      const trg = cur.target;
      if (!trg?.key) continue;
      dwell.set(trg.key, (dwell.get(trg.key) ?? 0) + held);
      found.set(trg.key, trg);
      if (trg.kind === 'frame-point' && trg.x != null && trg.y != null) {
        if (!framePts.has(trg.key)) framePts.set(trg.key, []);
        framePts.get(trg.key).push({ x: trg.x, y: trg.y });
      }
    }

    if (!dwell.size) return fallback;
    let bestKey = null;
    let bestTime = -1;
    for (const [k, dt] of dwell) {
      if (dt > bestTime) { bestTime = dt; bestKey = k; }
    }
    const winner = found.get(bestKey);
    if (!winner) return fallback;

    if (winner.kind === 'frame-point') {
      const pts = framePts.get(bestKey) ?? [{ x: winner.x, y: winner.y }];
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      const swept = pts.length >= 4 && (maxX - minX) >= SWEEP_MIN && (maxY - minY) >= SWEEP_MIN;
      const region = swept
        ? clampRegion({ x: minX, y: minY, w: maxX - minX, h: maxY - minY })
        : clampRegion({ x: r4(median(xs)), y: r4(median(ys)), w: 0, h: 0 });
      return {
        ...winner,
        region,
        about: { ...winner.about, region },
      };
    }

    return winner;
  }
}

// Default target when the cursor hasn't moved over a specific element yet.
export function viewFallback(g, view) {
  const c = view.card;
  if (!c) return { kind: 'view', key: 'gate', label: 'The whole gate', about: {} };
  if (c.t === 'pair') {
    const i = g.pairs.findIndex((x) => x.id === c.pair);
    return { kind: 'pair', key: `pair:${c.pair}`, pair: c.pair, side: null, label: `Pair ${i + 1}`, about: { pair: c.pair, side: null, reason: true } };
  }
  if (c.t === 'across') {
    return { kind: 'view', key: `across:${c.scn}`, label: g.scenarioName(c.scn), about: { scenario: c.scn } };
  }
  const d = dirById(g, c.dir);
  if (c.t === 'sketch') {
    return { kind: 'view', key: `dir:${c.dir}`, label: d?.name ?? c.dir, about: { direction: c.dir } };
  }
  const t = targetOf(g, view);
  return {
    kind: 'view',
    key: t ? `view:${t.key}` : `dir:${c.dir}|${c.scn}`,
    label: d ? `${d.name} · ${g.scenarioName(c.scn)}` : c.dir,
    about: { direction: c.dir, scenario: c.scn },
  };
}

// Inspect what sits under board viewport coordinates (x, y).
export function hitTestBoard(x, y, g, view) {
  const el = document.elementFromPoint(x, y);
  if (!el) return viewFallback(g, view);

  // Ignore the floating voice pill itself so looking at/moving near it doesn't hijack target.
  if (el.closest?.('[data-voice-ui]')) return null;

  // 1. Hovering a chair question in the Notes Panel.
  const qEl = el.closest?.('[data-q]');
  if (qEl) {
    const qid = qEl.dataset.q;
    const q = g.questions.find((x) => x.id === qid);
    if (q) {
      return {
        kind: 'question',
        key: `q:${qid}`,
        question: qid,
        questionText: q.question,
        label: `Question: ${q.question}`,
        about: { question: qid },
      };
    }
  }

  const c = view.card;

  // 2. Calibration pair card.
  if (c?.t === 'pair') {
    const i = g.pairs.findIndex((p) => p.id === c.pair);
    const sideEl = el.closest?.('.pside[data-side]');
    const side = sideEl?.dataset.side ?? null;
    return {
      kind: 'pair',
      key: `pair:${c.pair}`,
      pair: c.pair,
      side,
      label: `Pair ${i + 1}${side ? ` · ${side.toUpperCase()}` : ''}`,
      about: { pair: c.pair, side, reason: true },
    };
  }

  // 3. Static frame or sketch card (or standalone HTML frame at F0/F1).
  if (c && (c.t === 'sketch' || (c.t === 'item' && effMode(g, view) === 'frames'))) {
    const htmlIframe = document.querySelector('[data-testid="frame-html"]');
    if (htmlIframe && canReach(htmlIframe)) {
      const fr = htmlIframe.getBoundingClientRect();
      if (x >= fr.left && x <= fr.right && y >= fr.top && y <= fr.bottom) {
        return hitTestProtoPoint(htmlIframe, x, y, g, view);
      }
    }
    const t = targetOf(g, view);
    const f = currentFrame(g, view);
    const fbox = document.querySelector('[data-testid="frame-stage"] .fbox');
    if (t && f && fbox) {
      const r = fbox.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        const fx = Math.max(0, Math.min(1, (x - r.left) / r.width));
        const fy = Math.max(0, Math.min(1, (y - r.top) / r.height));
        const part = t.dir.parts.find(
          (p) => p.frame === f.id && p.region && fx >= p.region.x && fx <= p.region.x + p.region.w && fy >= p.region.y && fy <= p.region.y + p.region.h,
        );
        if (part) {
          return {
            kind: 'part',
            key: `part:${t.dir.id}:${part.id}`,
            label: `Part: ${part.name}`,
            about: { ...t.about, part: part.id, region: part.region },
            region: part.region,
            src: f.src,
            rect: { left: r.left + part.region.x * r.width, top: r.top + part.region.y * r.height, width: part.region.w * r.width, height: part.region.h * r.height },
          };
        }
        return {
          kind: 'frame-point',
          key: `frame:${f.id}`,
          label: `${t.dir.name}${f.caption ? ` · ${f.caption}` : ''}`,
          x: fx,
          y: fy,
          about: { ...t.about },
          src: f.src,
          rect: null,
        };
      }
    }
    return viewFallback(g, view);
  }

  // 4. Live prototype card (when pointer is outside the iframe or over its overlay).
  if (c?.t === 'item' && effMode(g, view) === 'proto') {
    const iframe = document.querySelector('[data-testid="proto"]');
    if (iframe && canReach(iframe)) {
      const fr = iframe.getBoundingClientRect();
      if (x >= fr.left && x <= fr.right && y >= fr.top && y <= fr.bottom) {
        return hitTestProtoPoint(iframe, x, y, g, view);
      }
    }
    return viewFallback(g, view);
  }

  // 5. Across view: hovering a direction row.
  if (c?.t === 'across') {
    const row = el.closest?.('.arow[data-dir]');
    if (row) {
      const d = dirById(g, row.dataset.dir);
      if (d) {
        return {
          kind: 'view',
          key: `across:${d.id}:${c.scn}`,
          label: `${d.name} · ${g.scenarioName(c.scn)}`,
          about: { direction: d.id, scenario: c.scn },
        };
      }
    }
    return viewFallback(g, view);
  }

  // 6. Home grid: hovering a tile or direction section.
  if (!c) {
    const pairTile = el.closest?.('.pair-tile[data-pair]');
    if (pairTile) {
      const pid = pairTile.dataset.pair;
      const i = g.pairs.findIndex((p) => p.id === pid);
      return { kind: 'pair', key: `pair:${pid}`, pair: pid, side: null, label: `Pair ${i + 1}`, about: { pair: pid, side: null, reason: true } };
    }
    const tile = el.closest?.('.tile[data-dir]');
    if (tile) {
      const d = dirById(g, tile.dataset.dir);
      const scn = tile.dataset.scn || null;
      if (d) {
        return {
          kind: 'view',
          key: `grid:${d.id}:${scn ?? ''}`,
          label: scn ? `${d.name} · ${g.scenarioName(scn)}` : d.name,
          about: { direction: d.id, ...(scn ? { scenario: scn } : {}) },
        };
      }
    }
    const sec = el.closest?.('.dsec[data-dir]');
    if (sec) {
      const d = dirById(g, sec.dataset.dir);
      if (d) return { kind: 'view', key: `grid:${d.id}`, label: d.name, about: { direction: d.id } };
    }
  }

  return viewFallback(g, view);
}

// Inspect a live prototype or standalone HTML frame element at board viewport coordinates (bx, by).
export function hitTestProtoPoint(iframe, bx, by, g, view) {
  const t = targetOf(g, view);
  if (!t || !canReach(iframe)) return viewFallback(g, view);
  const isProto = t.kind === 'proto';
  const el = elementAt(iframe, bx, by);
  if (!el) {
    const win = iframe.contentWindow;
    const screen = isProto ? screenOf(iframe) : null;
    return {
      kind: 'view',
      key: isProto ? `proto:${t.dir.id}:${t.start.hash}:${screen ?? ''}` : `frame:${t.frame.id}`,
      label: isProto ? `${t.dir.name} (live)` : `${t.dir.name}${t.frame?.caption ? ` · ${t.frame.caption}` : ''}`,
      about: { ...t.about, ...(isProto ? { url: win?.location?.href, ...(screen != null ? { screen } : {}) } : {}) },
    };
  }
  const info = describe(iframe, el);
  const slotCtx = slotContextForElement(iframe, el);
  const about = {
    ...t.about,
    ...(isProto ? { url: info.about.url, ...(info.about.screen != null ? { screen: info.about.screen } : {}) } : {}),
    element: info.about.element,
    region: info.about.region,
    ...slotCtx,
  };
  const slotKey = slotCtx.slot ? `:slot:${slotCtx.slot}=${slotCtx.variant}` : '';
  const slotPrefix = slotCtx.slot
    ? `${slotCtx.slot_label ?? slotCtx.slot} · ${slotCtx.variant_index}/${slotCtx.variant_total} ${slotCtx.variant_label ?? slotCtx.variant} · `
    : '';
  const baseKey = isProto
    ? `el:${t.dir.id}:${t.start.hash}:${info.about.screen ?? ''}`
    : `el:${t.dir.id}:${t.frame.id}`;
  return {
    kind: 'element',
    key: `${baseKey}${slotKey}:${info.about.element.selector}`,
    label: `${slotPrefix}${info.about.element.label}`,
    about,
    region: info.about.region,
    rect: info.rect,
    iframe,
    el,
  };
}

// Attach passive pointer tracking inside the live prototype iframe (clicks still go to the prototype).
export function attachPassiveProto(iframe, getCtx, onTarget) {
  let doc = null;
  let lastMove = 0;

  const onMove = (e) => {
    const now = performance.now();
    if (now - lastMove < 80) return;
    lastMove = now;
    const ctx = getCtx();
    if (!ctx) return;
    const fr = iframe.getBoundingClientRect();
    const win = iframe.contentWindow;
    const sx = fr.width / (win?.innerWidth || fr.width);
    const sy = fr.height / (win?.innerHeight || fr.height);
    const hit = hitTestProtoPoint(iframe, fr.left + e.clientX * sx, fr.top + e.clientY * sy, ctx.g, ctx.view);
    if (hit) onTarget(hit);
  };

  function bind() {
    unbind();
    if (!canReach(iframe)) return;
    doc = iframe.contentDocument;
    doc.addEventListener('pointermove', onMove, { capture: true, passive: true });
  }
  function unbind() {
    if (!doc) return;
    try { doc.removeEventListener('pointermove', onMove, { capture: true }); } catch { /* gone */ }
    doc = null;
  }

  iframe.addEventListener('load', bind);
  bind();
  return () => { iframe.removeEventListener('load', bind); unbind(); };
}

export { groupOf };
