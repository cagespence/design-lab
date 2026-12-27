import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { fileUrl, isMissing, preload, shapeOf } from '../data/api.js';
import { agentNotes, frameKey, screenKey } from '../model/agentNotes.js';
import { dirById } from '../model/gate.js';
import { marksOn, targetOf } from '../model/marks.js';
import { says } from '../model/notes.js';
import { isPhone } from '../model/phone.js';
import { goNote } from '../model/view.js';
import { Counts } from './Counts.jsx';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';
import { InDock } from './Dock.jsx';
import { MarkLayer } from './Marks.jsx';
import { FrameImage, FullImage } from './Thumb.jsx';

// Every flow at this gate on one canvas: a row per direction and scenario, its frames left to right.
// Rows group by scenario, so the same moment in two directions sits one above the other, or by
// direction. Clicking a frame moves in on it, right there; Esc moves back out; Run starts the
// prototype at that moment.
const W = 1440, GAP = 96;
const MIN = 0.04, MAX = 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function canvasRows(g, filter, group) {
  const rows = [];
  for (const d of g.dirs) {
    if (filter.dirs && !filter.dirs.includes(d.id)) continue;
    if (g.kind === 'sketches') { rows.push({ id: d.id, d, scn: null, frames: d.frames }); continue; }
    for (const gr of d.groups) {
      if (filter.scns && !filter.scns.includes(gr.scn)) continue;
      const frames = gr.frames.length ? gr.frames : [{ id: `${d.id}|${gr.scn}`, scenario: gr.scn, caption: gr.start?.caption, live: true }];
      rows.push({ id: `${d.id}|${gr.scn}`, d, scn: gr.scn, frames, start: gr.start });
    }
  }
  if (g.kind === 'sketches') {
    if (!rows.some((r) => r.d.set === 2)) return [{ id: 'all', name: null, rows }];
    return [{ id: 'first', name: 'First four', rows: rows.filter((r) => r.d.set !== 2) }, { id: 'next', name: 'Next four', rows: rows.filter((r) => r.d.set === 2) }].filter((x) => x.rows.length);
  }
  const by = group === 'dir' ? (r) => r.d.id : (r) => r.scn;
  const ids = group === 'dir' ? g.dirs.map((d) => d.id) : g.scenarios.map((s) => s.id ?? s);
  const seen = [...new Set([...ids, ...rows.map(by)])];
  return seen.map((id) => ({ id, name: group === 'dir' ? dirById(g, id)?.name : g.scenarioShort(id), rows: rows.filter((r) => by(r) === id) })).filter((x) => x.rows.length);
}

// Label room is set in screen pixels at the size the canvas opens at, so names never touch frames.
function place(groups, ratios, z0, tight) {
  const px = (n) => n / z0;
  const nodes = new Map(), labels = [];
  let y = 0, right = 0;
  for (const grp of groups) {
    if (grp.name) { labels.push({ id: `g:${grp.id}`, grp, x: 0, y }); y += px(tight ? 26 : 34); }
    for (const r of grp.rows) {
      labels.push({ id: `r:${r.id}`, row: r, grp, x: 0, y }); y += px(tight ? 21 : 26);
      let h = 0;
      r.frames.forEach((f, i) => {
        const fh = W * (ratios[f.id] ?? 0.625);
        nodes.set(f.id, { f, row: r, i, x: i * (W + GAP), y, w: W, h: fh });
        h = Math.max(h, fh);
      });
      right = Math.max(right, r.frames.length * (W + GAP) - GAP);
      y += h + px(tight ? 10 : 44);
    }
    y += px(tight ? 8 : 20);
  }
  return { nodes, labels, w: right, h: y };
}

// The zoom, said by itself so a new number doesn't draw the canvas again.
function Percent({ say, from, title, ...rest }) {
  const [pc, set] = useState(from);
  useLayoutEffect(() => { say.current = set; return () => { say.current = null; }; }, []);
  return <Button className="cv-pc" title={title()} data-testid="cv-zoom" {...rest}>{pc}%</Button>;
}

export function Canvas({ g, view, set, doc, act, draft, readOnly }) {
  const port = useRef(null), inner = useRef(null), world = useRef(null), over = useRef(null);
  const cam = useRef(view.cam ?? null);
  const fly = useRef(0), drawn = useRef('');
  const fingers = useRef(new Map());
  const before = useRef(null);
  const [size, setSize] = useState(null);
  const [measured, setRatios] = useState({}); // shapes the server couldn't tell
  const ratios = useMemo(() => ({ ...Object.fromEntries(g.dirs.flatMap((d) => d.frames).map((f) => [f.id, shapeOf(f.src)]).filter((x) => x[1])), ...measured }), [g, measured]);
  // All of them fetched once the board is up, so moving never waits for one. A phone gets them as they come near.
  useEffect(() => (isPhone() ? undefined : preload(g.dirs.flatMap((d) => d.frames).filter((f) => f.src && !isMissing(f.src)).map((f) => fileUrl(f.src, 960)))), [g]);
  const [box, setBox] = useState(null);
  const [sharp, setSharp] = useState(''); // at rest: the frames shown bigger than the small copies hold
  const percent = useRef(null), rest = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [all, setAll] = useState(false);
  const group = view.group ?? 'scn';
  const groups = useMemo(() => canvasRows(g, view.filter, group), [g, view.filter, group]);
  // The size it opens at: everything when that's still readable, otherwise a readable size to pan from.
  const z0 = useMemo(() => {
    if (!size) return 0.12;
    const cols = Math.max(1, ...groups.flatMap((x) => x.rows.map((r) => r.frames.length)));
    const rows = groups.reduce((n, x) => n + x.rows.length, 0);
    const fit = Math.min((size.w - 64) / (cols * (W + GAP)), (size.h - 60) / rows / 900 * 0.62);
    return clamp(fit, 0.19, 0.3);
  }, [size, groups]);
  // Everything at once: captions go and the rows close up, so the names still have their own room.
  const zf = useMemo(() => {
    if (!size) return 0.06;
    const rows = groups.flatMap((x) => x.rows);
    const labels = rows.length * 31 + groups.length * (groups[0]?.name ? 34 : 8);
    const tall = rows.reduce((n, r) => n + Math.max(...r.frames.map((f) => W * (ratios[f.id] ?? 0.625))), 0);
    const cols = Math.max(1, ...rows.map((r) => r.frames.length));
    return clamp(Math.min((size.h - 96 - labels) / tall, (size.w - 64) / (cols * (W + GAP))), MIN, z0);
  }, [size, groups, ratios, z0]);
  const zl = all ? zf : z0;
  const map = useMemo(() => place(groups, ratios, zl, all), [groups, ratios, zl, all]);
  const cur = view.cf ? map.nodes.get(view.cf) ?? null : null;
  const live = useRef(null);
  live.current = { map, cur, size, zl };

  const apply = () => {
    const c = cam.current, el = world.current;
    if (!c || !el) return;
    el.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.z})`;
    clearTimeout(rest.current); rest.current = setTimeout(settle, 140);
    if (fingers.current.size < 2) sizes();
    const n = live.current.cur;
    if (n) {
      const b = { x: c.x + n.x * c.z, y: c.y + n.y * c.z, w: n.w * c.z, h: n.h * c.z };
      if (over.current) Object.assign(over.current.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      setBox((o) => (o && Math.abs(o.x - b.x) + Math.abs(o.y - b.y) + Math.abs(o.w - b.w) < 0.5 ? o : b));
    } else setBox(null);
  };
  // What keeps its size on screen whatever the zoom. Under two fingers it waits until they let go:
  // resizing every name at each step is what makes a pinch stutter.
  const sizes = () => {
    const c = cam.current, el = world.current;
    if (!el || drawn.current === `${c.z}|${live.current.zl}`) return;
    drawn.current = `${c.z}|${live.current.zl}`;
    el.style.setProperty('--z', c.z);
    // Names keep their size on screen, until the frames get too small to leave them room.
    el.style.setProperty('--l', Math.max(c.z, live.current.zl));
    percent.current?.(Math.round(c.z * 100));
  };
  const settle = () => {
    if (!world.current) return;
    if (fingers.current.size > 1) { rest.current = setTimeout(settle, 140); return; }
    sizes();
    const c = cam.current, { map: m, size: s, cur: n } = live.current;
    if (c.z * W * devicePixelRatio <= 1200 || !s) { setSharp(''); return; }
    const seen = (k) => c.x + k.x * c.z < s.w && c.x + (k.x + k.w) * c.z > 0 && c.y + k.y * c.z < s.h && c.y + (k.y + k.h) * c.z > 0;
    setSharp((n ? [n] : [...m.nodes.values()].filter(seen).slice(0, 8)).map((k) => k.f.id).join('\n'));
  };
  useEffect(() => () => clearTimeout(rest.current), []);
  const go = (to, ms = 280) => {
    cancelAnimationFrame(fly.current);
    const from = cam.current;
    if (!from || calm() || document.hidden || ms === 0) { cam.current = to; apply(); return; }
    const t0 = performance.now();
    // Zoom around a steady point: the size changes at an even rate, not the scale number.
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
      const z = from.z * (to.z / from.z) ** e;
      const m = Math.abs(to.z - from.z) < 1e-6 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z);
      cam.current = { z, x: z * (from.x / from.z + (to.x / to.z - from.x / from.z) * m), y: z * (from.y / from.z + (to.y / to.z - from.y / from.z) * m) };
      apply();
      if (k < 1) fly.current = requestAnimationFrame(tick);
    };
    fly.current = requestAnimationFrame(tick);
  };
  const home = () => ({ z: live.current.zl, x: 32, y: 24 });
  const away = () => all || (cam.current && Math.abs(cam.current.z - z0) > 0.001); // zoomed from the size it opened at
  const show = (every) => { if (every === all) go(home()); else { setAll(every); cam.current = { ...cam.current, x: 32, y: 24, z: every ? zf : z0 }; } };
  const onto = (n) => {
    const { size: s } = live.current;
    const z = Math.min((s.w - 48) / n.w, (s.h - 48) / Math.min(n.h, n.w * 0.7), 1);
    const h = n.h * z;
    return { z, x: (s.w - n.w * z) / 2 - n.x * z, y: (h <= s.h - 32 ? (s.h - h) / 2 : 16) - n.y * z };
  };
  const zoomAt = (z, px, py) => {
    const c = cam.current, n = clamp(z, MIN, MAX);
    return { z: n, x: px - ((px - c.x) * n) / c.z, y: py - ((py - c.y) * n) / c.z };
  };

  useLayoutEffect(() => {
    const el = inner.current;
    const f = () => setSize((o) => (o?.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }));
    const ro = new ResizeObserver(f); ro.observe(el); f();
    return () => { ro.disconnect(); cancelAnimationFrame(fly.current); };
  }, []);
  useLayoutEffect(() => {
    if (!size) return;
    if (!cam.current) cam.current = home();
    if (cur) go(onto(cur), 0); else apply();
  }, [size, map]);
  // Moving in on a frame, along to the next, and back out to where you were.
  const was = useRef(view.cf);
  useEffect(() => {
    if (!size || was.current === view.cf) return;
    if (cur) { if (!was.current) before.current = cam.current; go(onto(cur)); }
    else { go(before.current ?? home()); before.current = null; }
    was.current = view.cf;
  }, [view.cf, size]);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } set((v) => ({ ...v, cf: null })); before.current = null; was.current = null; go(home()); }, [group]);
  // Coming back from the prototype: the moment it was on is the one marked here, and in sight.
  useEffect(() => {
    if (view.card || !view.last || !size) return;
    const n = [...map.nodes.values()].find((x) => x.f.id === lastFrame(g, view));
    const c = cam.current;
    if (!n || !c || view.cf) return;
    const x = c.x + n.x * c.z, y = c.y + n.y * c.z;
    if (x < 0 || y < 40 || x + n.w * c.z > size.w || y + n.h * c.z > size.h) go({ ...c, x: size.w / 3 - n.x * c.z, y: size.h / 3 - n.y * c.z });
  }, [view.card]);

  // Wheel pans; pinch (or ⌘/ctrl + wheel) zooms at the pointer.
  useEffect(() => {
    const el = port.current;
    const onWheel = (e) => {
      if (e.target.closest('.notecard')) return;
      e.preventDefault();
      cancelAnimationFrame(fly.current);
      const c = cam.current;
      if (e.ctrlKey || e.metaKey) {
        const r = inner.current.getBoundingClientRect();
        cam.current = zoomAt(c.z * Math.exp(-clamp(e.deltaY, -60, 60) * 0.01), e.clientX - r.left, e.clientY - r.top);
      } else {
        const { map: m, size: s } = live.current;
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        cam.current = { ...c, x: clamp(c.x - dx, Math.min(32, s.w * 0.6 - m.w * c.z), s.w * 0.4), y: clamp(c.y - dy, Math.min(24, s.h * 0.6 - m.h * c.z), s.h * 0.4) };
      }
      apply();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const moved = useRef(false);
  // Two fingers: zoom about the point between them, and move with it.
  const pinch = () => {
    const at = () => { const [a, b] = [...fingers.current.values()], r = inner.current.getBoundingClientRect(); return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }; };
    const from = at(), c = { ...cam.current };
    return () => { const to = at(), z = clamp(c.z * (to.d / from.d), MIN, MAX); cam.current = { z, x: to.x - ((from.x - c.x) * z) / c.z, y: to.y - ((from.y - c.y) * z) / c.z }; apply(); };
  };
  const down = (e) => {
    if (e.pointerType === 'touch') {
      const f = fingers.current; f.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (f.size === 2) {
        moved.current = true; cancelAnimationFrame(fly.current); setDragging(true);
        const zoom = pinch();
        const move = (ev) => { if (f.has(ev.pointerId)) { f.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); if (f.size === 2) zoom(); } };
        const end = () => { for (const [k, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) removeEventListener(k, fn); setDragging(false); setTimeout(() => { moved.current = false; }, 60); };
        addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
      }
      const gone = (ev) => { if (ev.pointerId !== e.pointerId) return; f.delete(e.pointerId); removeEventListener('pointerup', gone); removeEventListener('pointercancel', gone); };
      addEventListener('pointerup', gone); addEventListener('pointercancel', gone);
      if (f.size > 1) return;
    }
    if (e.button !== 0 || e.target.closest('button.ui, .notecard, .pin, [data-h], .kinds')) return;
    if ((view.marking || view.alt) && view.cf && e.target.closest('.marks')) return;
    moved.current = false;
    const c0 = { ...cam.current }, y0 = e.clientY;
    let x0 = e.clientX;
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId || fingers.current.size > 1) { x0 = null; return; } // a second finger takes over
      if (x0 == null) return;
      if (!moved.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      if (!moved.current) { moved.current = true; cancelAnimationFrame(fly.current); setDragging(true); }
      cam.current = { ...c0, x: c0.x + ev.clientX - x0, y: c0.y + ev.clientY - y0 };
      apply();
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); setDragging(false); setTimeout(() => { moved.current = false; }); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };

  // Tabbing to a frame out of sight brings it in.
  const reveal = (n) => {
    const c = cam.current, { size: s } = live.current;
    const x = c.x + n.x * c.z, y = c.y + n.y * c.z, w = n.w * c.z, h = n.h * c.z;
    const dx = x < 24 ? 24 - x : Math.min(0, s.w - 24 - x - w), dy = y < 56 ? 56 - y : Math.min(0, s.h - 32 - y - h);
    if (dx || dy) go({ ...c, x: c.x + dx, y: c.y + dy }, 160);
  };
  const focus = (id) => set((v) => (v.cf === id ? v : { ...v, cf: id, marking: v.marking }));
  const run = (n) => set((v) => ({ ...goNote({ ...v, last: null }, runCard(g, n)), panelCard: v.panelCard }));
  const step = (dx, dy) => {
    if (!cur) return;
    const rows = groups.flatMap((x) => x.rows);
    if (dx) { const f = cur.row.frames[cur.i + dx]; if (f) focus(f.id); return; }
    const r = rows[rows.indexOf(cur.row) + dy];
    // Up and down compare: the same moment when that row has it, else the one as far along.
    if (r) focus((r.frames.find((f) => r.scn === cur.row.scn && frameKey(r.d, f) === frameKey(cur.row.d, cur.f)) ?? r.frames[Math.min(cur.i, r.frames.length - 1)]).id);
  };
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (view.card || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('[role="menu"], [data-slot="slider"], [data-slot="popover-content"], [role="dialog"]'))) return;
      const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
      if (d && cur) { e.preventDefault(); step(...d); }
      else if (e.key === 'Enter' && cur && !(t instanceof HTMLElement && t.closest('button:not(.cv-f)'))) { e.preventDefault(); run(cur); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const counts = useMemo(() => tally(g, doc), [g, doc]);
  const t = cur ? targetOf(g, view) : null;
  const last = !view.card && view.last ? lastFrame(g, view) : null;
  const marking = (view.marking || view.alt) && !!cur;

  // Drawn again when something about a frame changes, never because the canvas moved.
  const frames = useMemo(() => { const big = new Set(sharp.split('\n')); return [...map.nodes.values()].map((n) => {
        const k = `${n.row.d.id}|${frameKey(n.row.d, n.f)}`;
        const mine = counts.mine.get(k) ?? 0, agents = counts.agents.get(k) ?? 0;
        return (
          <div key={n.f.id} className="cv-n" style={{ left: n.x, top: n.y, width: n.w, height: n.h }} data-on={view.cf === n.f.id ? '' : undefined} data-last={last === n.f.id ? '' : undefined}>
            <button className="cv-f" data-testid="cv-frame" data-frame={n.f.id} aria-label={`${n.row.d.name}, ${n.f.caption ?? n.f.label ?? 'frame'}`}
              onFocus={(e) => { if (!live.current.cur && e.currentTarget.matches(':focus-visible')) reveal(n); }}
              onClick={() => { if (!moved.current) focus(n.f.id); }} onDoubleClick={() => run(n)}>
              <FrameImage frame={n.f} fit="cover" named under still onSize={(r) => { if (r && Math.abs(r - (ratios[n.f.id] ?? 0.625)) > 0.004) setRatios((o) => ({ ...o, [n.f.id]: r })); }} />
              {big.has(n.f.id) && <FullImage frame={n.f} />}
            </button>
            <Counts mine={mine} agents={agents} />
            <span className="cv-cap">{n.f.caption ?? n.f.label}</span>
          </div>
        );
      }); }, [map, counts, view.cf, last, sharp, ratios]);

  return (
    <main className="canvas" ref={port} onPointerDown={down} aria-label="Everything at this gate" data-testid="canvas" data-all={all ? '' : undefined} data-drag={dragging ? '' : undefined} data-in={cur ? '' : undefined} data-comment={view.marking && !cur ? '' : undefined}>
      <div className="cv-in" ref={inner}>
      <div className="cv-w" ref={world}>
        {map.labels.map((l) => (
          <div key={l.id} className={l.row ? 'cv-l' : 'cv-l cv-g'} style={{ left: l.x, top: l.y }}>
            {l.row ? <RowLabel g={g} row={l.row} group={group} run={run} node={map.nodes.get(l.row.frames[0].id)} /> : <h2>{l.grp.name}</h2>}
          </div>
        ))}
        {frames}
      </div>
      {cur && t && (
        <div className="cv-over" ref={over} data-comment={marking && !readOnly ? '' : undefined}>
          {box && !view.card && <MarkLayer t={t} box={{ x: 0, y: 0, w: box.w, h: box.h }} canvas={{ w: box.w, h: box.h }} view={view} act={act} draft={draft}
            notes={marksOn(doc, t)} onPoint={(r) => act.open(newMark(t, r))} onBox={(r) => act.open(newMark(t, r))} />}
        </div>
      )}
      </div>
      <InDock to="right" when={!cur && !view.card}>
        <div className="isl" data-testid="cv-tools" role="group" aria-label="Size">
          <IconButton icon="zoomout" label="Zoom out" onClick={() => go(zoomAt(cam.current.z / 1.5, size.w / 2, size.h / 2), 160)} />
          <Percent say={percent} from={Math.round((cam.current?.z ?? z0) * 100)} title={() => (away() ? 'Back to the opening size' : 'Fit everything')} aria-pressed={all} onClick={() => show(!away())} />
          <IconButton icon="zoomin" label="Zoom in" onClick={() => go(zoomAt(cam.current.z * 1.5, size.w / 2, size.h / 2), 160)} />
        </div>
      </InDock>
      {cur && (
        <InDock to="place" when={!view.card}>
          <div className="isl isl-t">
            <IconButton icon="back" label="Back out" keys="Esc" data-testid="cv-out" onClick={() => { act.settle(); set((v) => ({ ...v, cf: null, marking: false })); }} />
            <span className="ctitle" data-testid="cv-bar"><b className="t-main cv-dir">{cur.row.d.name}</b><span className="t-sub cv-cur" title={cur.f.caption}>{cur.f.caption ?? cur.f.label}</span></span>
          </div>
          {cur.row.frames.length > 1 && (
            <span className="isl stepper">
              <IconButton icon="left" label="Previous frame" keys="←" disabled={cur.i === 0} onClick={() => step(-1, 0)} />
              <span className="pos">{cur.i + 1} of {cur.row.frames.length}</span>
              <IconButton icon="right" label="Next frame" keys="→" disabled={cur.i === cur.row.frames.length - 1} onClick={() => step(1, 0)} />
            </span>
          )}
        </InDock>
      )}
      {cur && (
        <InDock to="right" when={!view.card}>
          <span className="isl"><Button data-variant="solid" data-testid="cv-run" onClick={() => run(cur)} title="Enter">
            {startFor(cur) || cur.row.start ? <><Icon name="play" /><span>{startFor(cur) ? 'Run from here' : 'Run prototype'}</span></> : <span>Open</span>}
          </Button></span>
        </InDock>
      )}
    </main>
  );
}

const newMark = (t, region) => ({ tkey: t.key, region, noteId: null, part: null, element: null, about: { ...t.about }, kind: 'note', text: '', src: t.frame?.src ?? null });

function RowLabel({ g, row, group, run, node }) {
  const name = row.scn == null || group === 'scn' ? row.d.name : g.scenarioShort(row.scn);
  return (
    <span className="cv-r">
      <button className="ui cv-rn" onClick={() => run({ ...node, whole: true })} title={row.start ? `Run ${name}` : `Open ${name}`} data-testid="cv-row">{name}{row.start && <Icon name="play" />}</button>
    </span>
  );
}

const startFor = (n) => n.row.d.starts.find((s) => screenKey(s.hash) === frameKey(n.row.d, n.f)) ?? null;
function runCard(g, n) {
  const { d, scn, start } = n.row;
  if (scn == null) return { card: { t: 'sketch', dir: d.id }, frame: n.f.id };
  const card = { t: 'item', dir: d.id, scn };
  const s = (!n.whole && startFor(n)) || start;
  return s ? { card, mode: 'proto', start: s.hash } : { card, mode: 'frames', frame: n.f.id };
}

// The frame that matches what the card last showed.
function lastFrame(g, view) {
  const m = /^(?:item:)?(.+)\|(.+)$/.exec(view.last ?? '');
  const d = dirById(g, m ? m[1] : view.last);
  if (!d) return null;
  const at = view.at?.dir === d.id ? d.frames.find((f) => frameKey(d, f) === view.at.key) : null;
  return at?.id ?? d.frames.find((f) => !m || f.scenario === m[2])?.id ?? null;
}

// How many of the owner's notes, and of the agents', are about each frame or its screen.
function tally(g, doc) {
  const mine = new Map(), agents = new Map();
  const add = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const n of doc.notes) {
    const a = n.about ?? {};
    if (!a.direction || a.question || !says(n)) continue;
    const d = dirById(g, a.direction);
    if (!d) continue;
    const f = a.frame ? d.frames.find((x) => x.id === a.frame) : null;
    const key = f ? frameKey(d, f) : screenKey(a.screen ?? n.voice?.trail?.[0]?.screen ?? a.state);
    if (key) add(mine, `${d.id}|${key}`);
  }
  for (const d of g.dirs) for (const a of agentNotes(g, d)) for (const p of a.places) if (p.key) add(agents, `${d.id}|${p.key}`);
  return { mine, agents };
}
