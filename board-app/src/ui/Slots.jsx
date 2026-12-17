import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { pendingVariationNotes } from '../model/notes.js';
import { activeSlotMap, applySlot, applySlotMap, attachSlotObserver, readSlots } from '../pick/slots.js';
import { Icon } from './icons.jsx';

// Shared hook for managing variation slots inside a same-origin iframe (both F1 HTML frames and F2/F3 prototypes).
export function useIframeSlots({ iframeRef, dirId, viewSlots, onSetSlot, slotNavRef, rev = 1 }) {
  const [slots, setSlots] = useState([]);
  const [iframeHover, setIframeHover] = useState(null);
  const [pillHover, setPillHover] = useState(null);
  const [focusedSlot, setFocusedSlot] = useState(null);
  const detachRef = useRef(null);
  const leaveTimer = useRef(null);
  const viewSlotsRef = useRef(viewSlots);
  viewSlotsRef.current = viewSlots;

  const refresh = useCallback(() => {
    const f = iframeRef.current;
    if (!f) { setSlots([]); return []; }
    const list = readSlots(f);
    setSlots(list);
    return list;
  }, [iframeRef]);

  const syncLoad = useCallback((f) => {
    detachRef.current?.();
    detachRef.current = null;
    if (!f) { setSlots([]); return []; }
    const list = viewSlotsRef.current ? applySlotMap(f, viewSlotsRef.current) : readSlots(f);
    setSlots(list);
    detachRef.current = attachSlotObserver(f, {
      onHoverSlot: (id) => {
        clearTimeout(leaveTimer.current);
        if (id) setIframeHover(id);
        else leaveTimer.current = setTimeout(() => setIframeHover(null), 180);
      },
      onLayout: () => setSlots(readSlots(f)),
    });
    return list;
  }, []);

  // Re-apply external slot updates (e.g. clicking a variant note in NotesPanel via goNote).
  useEffect(() => {
    const f = iframeRef.current;
    if (!f || !viewSlots) return;
    setSlots(applySlotMap(f, viewSlots));
  }, [iframeRef, viewSlots, rev]);

  useEffect(() => () => {
    clearTimeout(leaveTimer.current);
    detachRef.current?.();
  }, []);

  const stepSlot = useCallback((slotId, delta) => {
    const f = iframeRef.current;
    if (!f) return null;
    const curList = readSlots(f);
    const s = curList.find((x) => x.id === slotId);
    if (!s || s.options.length < 2) return null;
    const nextIdx = (s.index + delta + s.options.length) % s.options.length;
    const nextOpt = s.options[nextIdx];
    const updated = applySlot(f, slotId, nextOpt.id);
    setSlots(updated);
    onSetSlot?.(dirId, slotId, nextOpt.id, s.scope);
    return nextOpt;
  }, [iframeRef, dirId, onSetSlot]);

  const mounted = useMemo(() => slots.filter((s) => s.mounted && s.region), [slots]);
  const activeMap = useMemo(() => activeSlotMap(slots), [slots]);
  const hoveredSlot = pillHover ?? iframeHover;

  // Register keyboard [ / ] flipper for the active stage.
  useEffect(() => {
    if (!slotNavRef) return undefined;
    slotNavRef.current = (delta) => {
      if (!mounted.length) return false;
      const targetId = focusedSlot ?? pillHover ?? iframeHover ?? (mounted.length === 1 ? mounted[0].id : null);
      if (!targetId || !mounted.some((m) => m.id === targetId)) return false;
      stepSlot(targetId, delta);
      return true;
    };
    return () => { if (slotNavRef) slotNavRef.current = null; };
  }, [slotNavRef, mounted, focusedSlot, pillHover, iframeHover, stepSlot]);

  return { slots, mounted, activeMap, hoveredSlot, focusedSlot, setPillHover, setFocusedSlot, stepSlot, syncLoad, refresh };
}

const pct = (r) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

// Smart edge placement so the pill never clips off the top of a header bar and never blocks buttons
// inside the component. Right-aligned to the slot's right edge so expanding grows cleanly inward.
function pillStyle(region, box) {
  const sx = region.x * box.w;
  const sy = region.y * box.h;
  const sw = region.w * box.w;
  const sh = region.h * box.h;
  const right = Math.max(6, Math.min(box.w - 64, box.w - (sx + sw)));
  const pillH = 30;
  const gap = 6;
  if (sy >= pillH + gap) {
    return { right, top: sy - gap, transform: 'translateY(-100%)' };
  }
  if (sy + sh + pillH + gap <= box.h) {
    return { right, top: sy + sh + gap };
  }
  return { right: right + 4, top: Math.max(6, sy + 6) };
}

// Quiet corner badge at rest; expands cleanly on hover or focus to `‹ 2/4 · Label ›`.
// Strictly notes-driven (no verdict/pick button): the owner flips in place and writes or speaks notes.
export function SlotLayer({ slots = [], box, hoveredSlot, focusedSlot, onHoverPill, onFocusSlot, onStep, justReady }) {
  const mounted = slots.filter((s) => s.mounted && s.region);
  const [pillHover, setPillHover] = useState(null);
  const leaveTimer = useRef(null);

  useEffect(() => () => clearTimeout(leaveTimer.current), []);

  if (!mounted.length || !box || box.w <= 0 || box.h <= 0) return null;

  const enterPill = (id) => {
    clearTimeout(leaveTimer.current);
    setPillHover(id);
    onHoverPill?.(id);
  };
  const leavePill = () => {
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => {
      setPillHover(null);
      onHoverPill?.(null);
    }, 140);
  };

  return (
    <div className="slots" data-testid="slots-layer">
      {mounted.map((s) => {
        const expanded = hoveredSlot === s.id || pillHover === s.id || focusedSlot === s.id;
        const changed = s.index > 0;
        const cur = s.options[s.index] ?? s.options[0];
        const total = s.options.length;
        const pos = `${s.index + 1}/${total}`;
        return (
          <div key={s.id} className="slot-item">
            <div
              className={`slot-box${expanded ? ' active' : ''}${changed ? ' changed' : ''}${justReady ? ' pulse' : ''}`}
              style={pct(s.region)}
              data-slot={s.id}
              aria-hidden="true"
            />
            <div
              className={`slot-pill${expanded ? ' open' : ''}${changed ? ' changed' : ''}${justReady ? ' pulse' : ''}`}
              style={pillStyle(s.region, box)}
              role="group"
              aria-label={`${s.label} variations: ${pos} ${cur?.label ?? ''}`}
              data-testid="slot-pill"
              data-slot={s.id}
              data-variant={s.active}
              data-open={expanded ? '' : undefined}
              onPointerEnter={() => enterPill(s.id)}
              onPointerLeave={leavePill}
              onPointerDown={(e) => e.stopPropagation()}
              onFocus={() => onFocusSlot?.(s.id)}
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onFocusSlot?.(null); }}
            >
              {expanded && (
                <button
                  type="button"
                  className="sp-btn"
                  aria-label={`Previous ${s.label} variation`}
                  title="Previous variation ([)"
                  data-testid="slot-prev"
                  onClick={() => onStep(s.id, -1)}
                >
                  <Icon name="left" />
                </button>
              )}
              <button
                type="button"
                className="sp-main"
                title={expanded ? `${s.label}: ${cur?.label ?? ''} — click or press [ / ] to flip` : `${s.label}: ${pos} ${cur?.label ?? ''} (hover or click to flip)`}
                data-testid="slot-label"
                onClick={() => onStep(s.id, 1)}
              >
                <Icon name="k-variations" />
                <span className="sp-pos">{pos}</span>
                {expanded && cur?.label && <span className="sp-lbl">{cur.label}</span>}
              </button>
              {expanded && (
                <button
                  type="button"
                  className="sp-btn"
                  aria-label={`Next ${s.label} variation`}
                  title="Next variation (])"
                  data-testid="slot-next"
                  onClick={() => onStep(s.id, 1)}
                >
                  <Icon name="right" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Quiet bar control to trigger an in-gate variations micro-round once the owner has marked 1+ regions
// with "Variations". Hidden on Calibration, F0 sketches, read-only gates, and when nothing is pending.
export function VariationsAction({ g, doc, varStatus, onRequest, readOnly, requesting, prefix = '' }) {
  if (readOnly || !g || g.kind === 'pairs' || g.kind === 'sketches') return null;
  const pending = pendingVariationNotes(g, doc);
  const status = varStatus?.status ?? 'idle';
  const tid = (name) => (prefix ? `${prefix}-${name}` : name);
  if (status === 'requested' || status === 'building') {
    const n = varStatus?.requests?.length || pending.length;
    return (
      <span className="var-status" data-status={status} data-testid={tid('variations-status')} role="status"
        title="Your variations are being generated right inside this gate. Keep reviewing — they will appear automatically when ready.">
        <span className="var-dot" aria-hidden="true" />
        <span>{status === 'building' ? 'Building variations…' : `Variations requested${n ? ` (${n})` : ''}…`}</span>
      </span>
    );
  }
  if (!pending.length) return null;
  return (
    <Button
      className="varb"
      data-testid={tid('request-variations')}
      disabled={requesting}
      onClick={onRequest}
      title="Generate 3 variations + Original right inside this gate without adding a stage"
    >
      <Icon name="k-variations" />
      <span>{requesting ? 'Requesting…' : 'Request variations'}</span>
      <span className="var-n">{pending.length}</span>
    </Button>
  );
}
