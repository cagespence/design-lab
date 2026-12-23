import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { pendingVariationNotes } from '../model/notes.js';
import { onBridge } from '../pick/bridge.js';
import { activeSlotMap, applySlot, applySlotMap, attachSlotObserver, readSlots } from '../pick/slots.js';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';

// Shared hook for managing variation slots inside a same-origin iframe (both F1 HTML frames and F2/F3 prototypes).
export function useIframeSlots({ iframeRef, dirId, viewSlots, onSetSlot, onFlip, slotNavRef, rev = 1 }) {
  const [slots, setSlots] = useState([]);
  const [iframeHover, setIframeHover] = useState(null);
  const [pillHover, setPillHover] = useState(null);
  const [last, setLast] = useState(null); // the one flipped last, which [ and ] keep flipping
  const [flips, setFlips] = useState(0); // by keyboard, so the board can say what it landed on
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

  const setSlot = useCallback((slotId, optId) => {
    const f = iframeRef.current;
    if (!f) return null;
    const s = readSlots(f).find((x) => x.id === slotId);
    if (!s || !s.options.some((o) => o.id === optId)) return null;
    const updated = applySlot(f, slotId, optId);
    setSlots(updated);
    setLast(slotId);
    onSetSlot?.(dirId, slotId, optId, s.scope);
    const next = updated.find((x) => x.id === slotId) ?? null;
    if (next) onFlip?.(next);
    return next;
  }, [iframeRef, dirId, onSetSlot, onFlip]);

  const stepSlot = useCallback((slotId, delta) => {
    const s = readSlots(iframeRef.current).find((x) => x.id === slotId);
    return s && s.options.length > 1 ? setSlot(slotId, s.options[(s.index + delta + s.options.length) % s.options.length].id) : null;
  }, [iframeRef, setSlot]);

  const mounted = useMemo(() => slots.filter((s) => s.mounted && s.region), [slots]);
  const activeMap = useMemo(() => activeSlotMap(slots), [slots]);

  // Register keyboard [ / ] flipper for the active stage.
  useEffect(() => {
    if (!slotNavRef) return undefined;
    slotNavRef.current = (delta) => {
      if (!mounted.length) return false;
      const targetId = pillHover ?? iframeHover ?? (mounted.some((m) => m.id === last) ? last : mounted[0].id);
      if (!targetId || !mounted.some((m) => m.id === targetId)) return false;
      stepSlot(targetId, delta);
      setFlips((n) => n + 1);
      return true;
    };
    return () => { if (slotNavRef) slotNavRef.current = null; };
  }, [slotNavRef, mounted, last, pillHover, iframeHover, stepSlot]);

  return { slots, mounted, activeMap, near: iframeHover, pointed: pillHover, point: setPillHover, last, flips, choose: setLast, setSlot, stepSlot, syncLoad, refresh };
}

const pct = (r) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

// The variations on this screen, in one list: everything that varies here, with every option a press
// away. It stays open while you flip through them; [ and ] flip without it, and say what now shows.
// Pointing at one outlines the area it changes; the area itself is never tinted.
export function SlotDock({ state, notes = [], onNote, readOnly, justReady }) {
  const { mounted, last, flips, point, setSlot, choose } = state;
  const [open, setOpen] = useState(false);
  useEffect(() => onBridge((e) => { if (e.type === 'click') setOpen(false); }), []);
  const s = mounted.find((x) => x.id === last) ?? mounted[0];
  if (!s) return null;
  const over = (id) => ({ onPointerEnter: () => point(id), onPointerLeave: () => point(null) });
  return (
    <div className="isl vdock" data-testid="slots-dock" data-ready={justReady ? '' : undefined}>
      <span className="vd" data-testid="slot" data-slot-id={s.id} data-variant={s.active}>
        <Popover open={open} onOpenChange={(o) => { setOpen(o); point(null); }}>
          <PopoverTrigger className="dk vd-o" data-testid="slot-label" aria-label={`Variations on this screen: ${mounted.map((x) => `${x.label}, ${(x.options[x.index] ?? x.options[0]).label}`).join('; ')}`}>
            <Icon name="variations" on={open} /><span>Variations</span><Icon name="down" />
          </PopoverTrigger>
          <PopoverContent className="pop slot-pop" align="center" sideOffset={10} data-testid="slot-list">
            <PopoverTitle className="sr">Variations on this screen</PopoverTitle>
            {mounted.map((x) => {
              const now = x.options[x.index] ?? x.options[0];
              return (
                <section key={x.id} data-slot-row={x.id} {...over(x.id)}>
                  <div className="sl-h"><span id={`sl-${x.id}`}>{x.label}</span>
                    {!readOnly && <IconButton icon="addcomment" className="ib sm" label={`Note on ${now.label}`} onClick={() => { setOpen(false); choose(x.id); onNote(x); }} data-testid="slot-row-note" />}
                  </div>
                  <div className="ways" role="radiogroup" aria-labelledby={`sl-${x.id}`}>
                    {x.options.map((o) => {
                      const n = notes.filter((y) => y.about?.slot === x.id && y.about.variant === o.id).length;
                      return (
                        <button key={o.id} role="radio" aria-checked={o.id === now.id} data-opt={o.id} onClick={() => setSlot(x.id, o.id)}>
                          <span className="way-c">{o.id === now.id && <Icon name="check" />}</span><span>{o.label}</span>{n > 0 && <span className="muted">{n} {n === 1 ? 'note' : 'notes'}</span>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </PopoverContent>
        </Popover>
        {!open && flips > 0 && <Flipped key={flips} s={s} />}
      </span>
    </div>
  );
}

// What a flip from the keyboard landed on, for a moment.
function Flipped({ s }) {
  const [on, setOn] = useState(true);
  useEffect(() => { const id = setTimeout(() => setOn(false), 1800); return () => clearTimeout(id); }, []);
  return on ? <span className="flipped" role="status" data-testid="flipped"><b>{s.index + 1}/{s.options.length}</b> {(s.options[s.index] ?? s.options[0]).label}</span> : null;
}

// The area a variation changes: a thin outline, only while the owner points at its control.
export function SlotOutline({ state, justReady }) {
  return state.mounted.filter((s) => justReady || state.pointed === s.id).map((s) => (
    <div key={s.id} className="slot-box" data-testid="slot-outline" data-ready={justReady ? '' : undefined} style={pct(s.region)} aria-hidden="true" />
  ));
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
      <span className="isl var-status" data-status={status} data-testid={tid('variations-status')} role="status"
        title="Your variations are being generated right inside this gate. Keep reviewing — they will appear automatically when ready.">
        <span className="var-dot" aria-hidden="true" />
        <span>{status === 'building' ? 'Building variations…' : `Variations requested${n ? ` (${n})` : ''}…`}</span>
      </span>
    );
  }
  if (!pending.length) return null;
  return (
    <span className="isl"><Button
      className="varb"
      data-testid={tid('request-variations')}
      disabled={requesting}
      onClick={onRequest}
      title="Generate 3 variations + Original right inside this gate without adding a stage"
    >
      <Icon name="k-variations" />
      <span>{requesting ? 'Requesting…' : 'Request variations'}</span>
      <span className="var-n">{pending.length}</span>
    </Button></span>
  );
}
