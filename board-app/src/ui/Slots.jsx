import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu';
import { pendingVariationNotes } from '../model/notes.js';
import { activeSlotMap, applySlot, applySlotMap, attachSlotObserver, readSlots } from '../pick/slots.js';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';

// Shared hook for managing variation slots inside a same-origin iframe (both F1 HTML frames and F2/F3 prototypes).
export function useIframeSlots({ iframeRef, dirId, viewSlots, onSetSlot, onFlip, slotNavRef, rev = 1 }) {
  const [slots, setSlots] = useState([]);
  const [iframeHover, setIframeHover] = useState(null);
  const [pillHover, setPillHover] = useState(null);
  const [last, setLast] = useState(null); // the one flipped last, which [ and ] keep flipping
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
      return true;
    };
    return () => { if (slotNavRef) slotNavRef.current = null; };
  }, [slotNavRef, mounted, last, pillHover, iframeHover, stepSlot]);

  return { slots, mounted, activeMap, near: iframeHover, pointed: pillHover, point: setPillHover, setSlot, stepSlot, syncLoad, refresh };
}

const pct = (r) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

// The variations on this screen, in the bar under the design, so nothing sits on top of it: what
// varies, which option shows, and a note on that option or on all of them. Pointing at one outlines
// the area it changes; the area itself is never tinted.
export function SlotDock({ state, notes = [], onNote, readOnly, justReady }) {
  const { mounted, near, point, setSlot, stepSlot } = state;
  // When there isn't room for every control, names go first, then the way back, then long options are cut short.
  const ref = useRef(null);
  const names = mounted.map((s) => `${s.id}${s.options.length}`).join();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = () => { for (const n of ['0', '1', '2', '3']) { el.dataset.tight = n; if (el.scrollWidth <= el.clientWidth + 1) break; } };
    const ro = new ResizeObserver(fit); ro.observe(el.parentElement); fit();
    return () => ro.disconnect();
  }, [names]);
  if (!mounted.length) return null;
  return (
    <div ref={ref} className="isl vdock" role="group" aria-label="Variations on this screen" data-testid="slots-dock" data-ready={justReady ? '' : undefined}>
      {mounted.map((s) => {
        const cur = s.options[s.index] ?? s.options[0];
        const mine = notes.filter((n) => n.about?.slot === s.id);
        return (
          <div key={s.id} className="vd" role="group" aria-label={`${s.label}: ${cur.label}, ${s.index + 1} of ${s.options.length}`} data-testid="slot" data-slot-id={s.id} data-variant={s.active}
            data-near={near === s.id ? '' : undefined} onPointerEnter={() => point(s.id)} onPointerLeave={() => point(null)} onFocus={() => point(s.id)}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) point(null); }}>
            <IconButton icon="left" label="Previous option ([)" onClick={() => stepSlot(s.id, -1)} data-testid="slot-prev" />
            <Menu onAction={(id) => setSlot(s.id, id)}>
              <MenuTrigger className="vd-o" data-testid="slot-label" title={`${s.label}: ${cur.label}`}>
                <span className="vd-l">{s.label}</span>
                <span className="vd-v"><b>{s.index + 1}/{s.options.length}</b> {cur.label}</span>
                {/* Room for the longest option, so nothing beside it moves on a flip. */}
                <span className="vd-w" aria-hidden="true" data-w={`${s.options.length}/${s.options.length} ${s.options.reduce((a, o) => (o.label.length > a.length ? o.label : a), '')}`} />
              </MenuTrigger>
              <MenuContent>
                {s.options.map((o, i) => {
                  const n = mine.filter((x) => x.about.variant === o.id).length;
                  return <MenuItem key={o.id} value={o.id}><span className="vd-i"><span className="muted">{i + 1}</span><span>{o.label}</span>{n > 0 && <span className="muted">{n} {n === 1 ? 'note' : 'notes'}</span>}</span></MenuItem>;
                })}
              </MenuContent>
            </Menu>
            <IconButton icon="right" label="Next option (])" onClick={() => stepSlot(s.id, 1)} data-testid="slot-next" />
            {!readOnly && <IconButton icon="addcomment" label={`Note on ${cur.label}`} onClick={() => onNote(s)} data-testid="slot-note" />}
          </div>
        );
      })}
    </div>
  );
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
