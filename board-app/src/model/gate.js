// The gate's data (data-contract.md, section 1) shaped for getting around: directions, their
// scenarios, each scenario's prototype start and captured frames, and the order next steps in.
// Pure; no DOM.
import { stageOf, stageWords } from '../data/words.js';

const hasProto = (stage) => stage === 'F2' || stage === 'F3' || stage === 'Combine';
// F1+ gates are scenario grids; F0 is one sketch per direction; calibration is pairs.
export const gateKind = (stage) => (stage === 'Calibration' ? 'pairs' : stage === 'F0' ? 'sketches' : 'scenarios');

// A start's scenario: its own `scenario`, or the scenario id its hash begins with (#s02-monday → s02).
export function startScenario(start) {
  if (start.scenario) return start.scenario;
  const m = /^#?(s\d+)\b/.exec(start.hash ?? '');
  return m ? m[1] : null;
}

// Real gate data today names a frame's scenario only by its `group` title; give each title an id.
function scenarioIndex(gate) {
  const names = new Map();
  for (const s of gate.scenarios ?? []) names.set(s.id, s);
  const byGroup = new Map();
  for (const it of gate.items ?? []) {
    for (const f of it.frames ?? []) {
      if (f.scenario || !f.group) continue;
      if (!byGroup.has(f.group)) {
        const m = /^Scenario (\d+)/i.exec(f.group);
        const id = m ? `s${m[1].padStart(2, '0')}` : `g${byGroup.size + 1}`;
        byGroup.set(f.group, id);
        if (!names.has(id)) names.set(id, { id, name: f.group.replace(/^Scenario \d+:\s*/i, '').replace(/^"|"$/g, '') });
      }
    }
  }
  return { names, byGroup };
}

// What the owner reads for a scenario: "Dario · Clear Monday's queue…" (spec 2.7).
function scenarioLabel(s) {
  if (!s) return null;
  if (s.name || s.title) return s.name ?? s.title;
  if (s.person && s.goal) { const m = /\(([^)]+)\)/.exec(s.person); return `${m ? m[1] : s.person} · ${s.goal}`; }
  return s.goal ?? null;
}

export function buildGate(gate) {
  const stage = stageOf(gate);
  const kind = gateKind(stage);
  const hero = gate.hero_scenarios ?? [];
  const { names, byGroup } = scenarioIndex(gate);
  const num = (sid) => { const m = /(\d+)/.exec(String(sid)); return m ? Number(m[1]) : 999; };
  const order = (sid) => { const h = hero.indexOf(sid); return h >= 0 ? h : 100 + num(sid); };

  const items = gate.items ?? [];
  // The judges' pick is the top-ranked recommended direction. Real gate records (gate.mjs) list the
  // directions in ranking order and carry no `rank`, so the order stands in for it.
  const rankOf = new Map(items.filter((i) => i.kind === 'direction').map((i, k) => [i, i.rank ?? k + 1]));
  const recs = items.filter((i) => i.kind === 'direction' && i.recommended);
  const topRank = recs.length ? Math.min(...recs.map((i) => rankOf.get(i))) : null;

  const dirs = items.filter((i) => i.kind === 'direction').map((it) => {
    let frames;
    if (kind === 'sketches') {
      const sk = it.sketch ?? {};
      const img0 = it.images?.[0] ?? it.frames?.[0] ?? {};
      const src = sk.src ?? img0.src ?? null;
      const html = sk.html ?? img0.html ?? null;
      const width = sk.width ?? img0.width ?? null;
      const height = sk.height ?? img0.height ?? null;
      frames = [{ id: `${it.id}@sketch`, kind: 'sketch', caption: 'Sketch', shows: sk.shows ?? it.one_liner ?? '', src, ...(html ? { html, width, height } : {}), viewport: sk.viewport ?? img0.viewport ?? 'desktop', scenario: null, step: 1, key: true }];
    } else {
      frames = (it.frames ?? []).map((f, i) => ({
        ...f,
        kind: 'frame',
        scenario: f.scenario ?? byGroup.get(f.group) ?? null,
        step: f.step ?? i + 1,
      })).sort((a, b) => order(a.scenario) - order(b.scenario) || a.step - b.step);
    }
    const starts = (it.prototype_starts ?? []).map((s) => ({ ...s, scenario: startScenario(s) }));
    return {
      id: it.id, name: it.name, pitch: it.one_liner ?? '', thesis: it.thesis ?? '', assumes: it.assumes ?? null,
      pick: !!it.recommended && rankOf.get(it) === topRank,
      prototype: hasProto(stage) ? it.prototype ?? null : null,
      starts: hasProto(stage) && it.prototype ? starts : [],
      frames, parts: it.parts ?? [], slots: it.slots ?? [],
      // A combine round's mix names the prototype it builds on and the side it takes (RUNBOOK, Combine round).
      base: it.base ? { id: it.base, name: it.base_name ?? it.base } : null, stance: it.stance && it.stance !== 'none' ? it.stance : '',
    };
  });

  // A scenario is on the grid when any direction has frames in it or a prototype start for it.
  const scenarios = kind !== 'scenarios' ? [] : [...new Set(dirs.flatMap((d) => [
    ...d.frames.map((f) => f.scenario).filter(Boolean),
    ...d.starts.map((s) => s.scenario).filter(Boolean),
  ]))].sort((a, b) => order(a) - order(b));

  for (const d of dirs) {
    d.groups = scenarios.map((scn) => {
      const frames = d.frames.filter((f) => f.scenario === scn);
      const start = d.starts.find((s) => s.scenario === scn) ?? null;
      return frames.length || start ? { scn, start, frames } : null;
    }).filter(Boolean);
  }

  const pairs = items.filter((i) => i.kind === 'pair');
  return {
    id: gate.gate_id, stage, kind, lab: gate.lab_name ?? 'Lab', words: stageWords(stage), proto: hasProto(stage),
    revision: gate.revision ?? 1, fulfilledNotes: gate.fulfilled_notes ?? [],
    title: gate.title, ask: gate.ask ?? '', intro: gate.intro ?? '', hero, questions: gate.questions ?? [],
    dirs, scenarios, pairs,
    scenarioName: (sid) => scenarioLabel(names.get(sid)) ?? (sid ? `Scenario ${num(sid)}` : ''),
  };
}

export const dirById = (g, id) => g.dirs.find((d) => d.id === id) ?? null;
export const groupOf = (g, dirId, scn) => dirById(g, dirId)?.groups.find((x) => x.scn === scn) ?? null;
export function frameById(g, id) {
  for (const d of g.dirs) { const f = d.frames.find((x) => x.id === id); if (f) return { d, f }; }
  return null;
}

// The grid's items in the order previous and next step through them: one direction at a time (D14).
// `filter` narrows to some directions and scenarios (spec 3.4).
export function gridItems(g, filter) {
  const dirOk = (d) => !filter?.dirs || filter.dirs.includes(d.id);
  const scnOk = (s) => !filter?.scns || filter.scns.includes(s);
  if (g.kind === 'pairs') return g.pairs.map((p) => ({ t: 'pair', pair: p.id }));
  if (g.kind === 'sketches') return g.dirs.filter(dirOk).map((d) => ({ t: 'sketch', dir: d.id }));
  const out = [];
  for (const d of g.dirs.filter(dirOk)) for (const gr of d.groups) if (scnOk(gr.scn)) out.push({ t: 'item', dir: d.id, scn: gr.scn });
  return out;
}
export const acrossItems = (g, filter) => g.scenarios.filter((s) => !filter?.scns || filter.scns.includes(s)).map((scn) => ({ t: 'across', scn }));

export function keyOf(c) {
  if (!c) return null;
  if (c.t === 'pair') return `pair:${c.pair}`;
  if (c.t === 'sketch') return c.dir;
  if (c.t === 'across') return `scn:${c.scn}`;
  return `${c.dir}|${c.scn}`;
}
