// What the owner is talking about when they haven't placed a note: the view they're in.
import { dirById } from '../model/gate.js';
import { compTitle, targetOf } from '../model/marks.js';
import { flipAbout, flipKey } from '../model/live.js';
import { currentFrame, effMode } from '../model/view.js';

export function viewAnchor(g, view) {
  const a = here(g, view);
  return view.flip && view.card?.dir ? { ...a, key: a.key + flipKey(view.flip), about: { ...a.about, ...flipAbout(view.flip) } } : a;
}
function here(g, view) {
  const c = view.card;
  if (!c && view.cf) {
    const t = targetOf(g, view);
    if (t) return { kind: 'view', key: `item:${t.about.direction}|${t.about.scenario ?? ''}`, label: t.about.scenario ? g.scenarioShort(t.about.scenario) : t.dir.name, title: t.dir.name, about: { direction: t.about.direction, ...(t.about.scenario ? { scenario: t.about.scenario } : {}) } };
  }
  if (!c) { const l = g.live ? 'All of it' : 'The whole gate'; return { kind: 'view', key: 'gate', label: l, title: l, about: {} }; }
  if (c.t === 'pair') return pairAnchor(g, c.pair, null);
  if (c.t === 'across') {
    const n = g.scenarioName(c.scn);
    return { kind: 'view', key: `across:${c.scn}`, label: 'Every direction', title: `${n}, in every direction`, about: { scenario: c.scn } };
  }
  const d = dirById(g, c.dir);
  if (c.t === 'sketch') return { kind: 'view', key: `dir:${c.dir}`, label: d?.name ?? c.dir, title: d?.name ?? c.dir, about: { direction: c.dir } };
  return { kind: 'view', key: `item:${c.dir}|${c.scn}`, label: 'This scenario', title: `${d?.name ?? c.dir} · ${g.scenarioName(c.scn)}`, about: { direction: c.dir, scenario: c.scn } };
}

export function pairAnchor(g, pair, side) {
  const i = g.pairs.findIndex((x) => x.id === pair);
  return { kind: 'view', key: `pair:${pair}`, pair, side, label: `Pair ${i + 1}`, title: g.pairs[i]?.question ?? `Pair ${i + 1}`, about: { pair, side, reason: true } };
}

export function pinAnchor(g, view) {
  const c = view.comp;
  const d = c.about?.direction ? dirById(g, c.about.direction) : null;
  const part = c.part ? d?.parts.find((p) => p.id === c.part)?.name : null;
  const label = c.element?.label ?? part ?? (c.noteId ? 'This note' : compTitle(c, null, part));
  return { kind: 'pin', key: `pin:${c.cid}`, cid: c.cid, label, title: label };
}

// What was on screen while something was said: enough for a reader to know what "this" was, without
// claiming the note is about it.
export function contextNow(g, view) {
  const c = view.card;
  if (!c && view.cf) return { frame: view.cf };
  if (!c || c.t === 'pair' || c.t === 'across') return {};
  const out = {};
  const f = c.t === 'sketch' || effMode(g, view) === 'frames' ? currentFrame(g, view) : null;
  if (f) out.frame = f.id;
  else {
    const el = document.querySelector('[data-testid="proto"]');
    try { const w = el?.contentWindow; const s = w?.gateScreen?.() ?? w?.location.hash; if (s) out.screen = String(s); } catch { /* not ours to read */ }
  }
  const el = document.querySelector('[data-testid="slots-dock"]');
  const showing = {};
  for (const s of el?.querySelectorAll('[data-slot-id]') ?? []) showing[s.dataset.slotId] = s.dataset.variant;
  if (Object.keys(showing).length) out.showing = showing;
  return out;
}
