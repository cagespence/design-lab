// The gate's data (data-contract.md, section 1) shaped for getting around: directions, their
// scenarios, each scenario's prototype start and captured frames, and the order next steps in.
// Pure; no DOM.
import { stageOf, stageWords } from '../data/words.js';

const hasProto = (stage, items = []) => ['sculpt', 'Sculpt', 'harden', 'Harden', 'F2', 'F3', 'Combine'].includes(stage) || items.some((i) => !!i?.prototype);
// Probes, F0, and Visual are sketch grids; Calibration is pairs; interactive stages are scenario grids.
export const gateKind = (stage) => (stage === 'Calibration' ? 'pairs' : ['Probes', 'probes', 'F0', 'visual', 'Visual'].includes(stage) ? 'sketches' : 'scenarios');

// A start's scenario: its own `scenario`, or the scenario id its hash begins with (#s02-monday → s02, #edge-empty → edge).
export function startScenario(start) {
  if (start.scenario) return start.scenario;
  const h = start.hash ?? '';
  if (/^#?edge(?:\b|[-_]|$)/i.test(h)) return 'edge';
  const m = /^#?(s\d+)(?:[^0-9]|$)/i.exec(h);
  return m ? m[1].toLowerCase() : null;
}

// Real gate data today names a frame's scenario only by its `group` title; give each title an id.
function scenarioIndex(gate) {
  const names = new Map();
  for (const s of gate.scenarios ?? []) names.set(s.id, s);
  if (!names.has('edge')) names.set('edge', { id: 'edge', name: 'Edge cases' });
  if (!names.has('dark')) names.set('dark', { id: 'dark', name: 'Dark mode' });
  const byGroup = new Map();
  for (const it of gate.items ?? []) {
    for (const f of it.frames ?? []) {
      if (f.scenario || !f.group) continue;
      if (!byGroup.has(f.group)) {
        const m = /^Scenario (\d+)/i.exec(f.group);
        let id;
        if (m) id = `s${m[1].padStart(2, '0')}`;
        else if (/^edge\s*cases?$/i.test(f.group.trim())) id = 'edge';
        else if (/^dark\s*mode$/i.test(f.group.trim())) id = 'dark';
        else id = `g${byGroup.size + 1}`;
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
  const num = (sid) => {
    if (sid === 'edge') return 990;
    if (sid === 'dark') return 995;
    const m = /(\d+)/.exec(String(sid));
    return m ? Number(m[1]) : 999;
  };
  const order = (sid) => { const h = hero.indexOf(sid); return h >= 0 ? h : 100 + num(sid); };

  const items = gate.items ?? [];
  const dirItems = items.filter((i) => i.kind === 'direction');
  // When explicit numeric `rank` fields exist (legacy fixtures), restrict Standout to the top rank;
  // in v2 synthesis.standouts (unranked), every recommended standout keeps its badge.
  const hasRanks = dirItems.some((i) => i.rank != null);
  const rankOf = new Map(dirItems.map((i, k) => [i, i.rank ?? k + 1]));
  const recs = dirItems.filter((i) => i.recommended);
  const topRank = recs.length ? Math.min(...recs.map((i) => rankOf.get(i))) : null;

  const protoStage = hasProto(stage, items);
  const dirs = dirItems.map((it) => {
    let frames;
    if (kind === 'sketches') {
      const imgs = Array.isArray(it.images) ? it.images : [];
      if (imgs.length > 1) {
        frames = imgs.map((im, k) => {
          const rawId = im.id ?? null;
          const fid = rawId && String(rawId).startsWith(`${it.id}@`) ? rawId : `${it.id}@${rawId ?? (k === 0 ? 'sketch' : `img-${k}`)}`;
          const label = im.label ?? im.caption ?? (im.theme === 'dark' ? 'Dark' : `Frame ${k + 1}`);
          const html = im.html ?? null;
          const width = im.width ?? null;
          const height = im.height ?? null;
          return {
            id: fid,
            ...(rawId ? { rawId } : {}),
            kind: 'sketch',
            label,
            caption: im.caption ?? label,
            shows: im.shows ?? (k === 0 ? (it.sketch?.shows ?? it.one_liner ?? '') : ''),
            src: im.src ?? null,
            ...(html ? { html, width, height } : {}),
            ...(width != null ? { width } : {}),
            ...(height != null ? { height } : {}),
            theme: im.theme ?? 'light',
            viewport: im.viewport ?? 'desktop',
            scenario: null,
            step: k + 1,
            group: null,
            key: k === 0,
          };
        });
      } else {
        const sk = it.sketch ?? {};
        const img0 = imgs[0] ?? it.frames?.[0] ?? {};
        const src = sk.src ?? img0.src ?? null;
        const html = sk.html ?? img0.html ?? null;
        const width = sk.width ?? img0.width ?? null;
        const height = sk.height ?? img0.height ?? null;
        const label = sk.label ?? img0.label ?? sk.caption ?? img0.caption ?? 'Sketch';
        frames = [{
          id: `${it.id}@sketch`,
          ...(img0.id ? { rawId: img0.id } : {}),
          kind: 'sketch',
          label,
          caption: sk.caption ?? img0.caption ?? 'Sketch',
          shows: sk.shows ?? img0.shows ?? it.one_liner ?? '',
          src,
          ...(html ? { html, width, height } : {}),
          ...(width != null ? { width } : {}),
          ...(height != null ? { height } : {}),
          theme: sk.theme ?? img0.theme ?? 'light',
          viewport: sk.viewport ?? img0.viewport ?? 'desktop',
          scenario: null,
          step: 1,
          group: null,
          key: true,
        }];
      }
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
      cluster: it.cluster ?? null, bet: it.bet ?? null, tradeoff: it.tradeoff ?? null,
      summary: it.summary ?? null,
      strengths: Array.isArray(it.strengths) ? it.strengths : [],
      topProblems: Array.isArray(it.top_problems) ? it.top_problems : [],
      critics: Array.isArray(it.critics) ? it.critics : [], audit: it.audit ?? null,
      profiles: Array.isArray(it.profiles) ? it.profiles : [],
      pick: !!it.recommended && (!hasRanks || rankOf.get(it) === topRank),
      prototype: protoStage ? it.prototype ?? null : null,
      starts: protoStage && it.prototype ? starts : [],
      frames, parts: it.parts ?? [], slots: it.slots ?? [],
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
    id: gate.gate_id, stage, kind, lab: gate.lab_name ?? 'Lab', words: stageWords(stage), proto: protoStage,
    revision: gate.revision ?? 1, fulfilledNotes: gate.fulfilled_notes ?? [],
    title: gate.title, ask: gate.ask ?? '', intro: gate.intro ?? '', hero, questions: gate.questions ?? [],
    clusters: Array.isArray(gate.clusters) ? gate.clusters : [],
    openAxes: Array.isArray(gate.open_axes) ? gate.open_axes : [],
    dirs, scenarios, pairs,
    // The name where room is short: the person and what they said, without the background.
    scenarioShort: (sid) => {
      const full = scenarioLabel(names.get(sid)) ?? (sid ? `Scenario ${num(sid)}` : '');
      const m = /^(.*?)["“]([^"”]+)["”]/.exec(full);
      return m && m[2].length > 8 ? `${m[1]}“${m[2].replace(/[.;,]$/, '')}”` : full.replace(/^(.{24,}?[.])\s.*$/s, '$1').replace(/\.$/, '');
    },
    // The same in parts: its title, who it is, what they said or want, and the background to it.
    scenarioText: (sid) => {
      const s = names.get(sid), full = scenarioLabel(s) ?? (sid ? `Scenario ${num(sid)}` : '');
      const person = s?.person ? /\(([^)]+)\)/.exec(s.person)?.[1] ?? s.person : null;
      const cut = /^([^·“"]{2,24}?) · (.+)$/s.exec(full);
      const title = s?.title && s.goal ? s.title : null;
      const who = person ?? cut?.[1] ?? (sid ? `Scenario ${num(sid)}` : '');
      const text = s?.goal ?? cut?.[2] ?? full;
      const m = /^\s*(["“][^"”]+["”])\s*(.*)$/s.exec(text);
      return m ? { title, who, lead: `“${m[1].slice(1, -1)}”`, rest: m[2].replace(/^\((.*)\)$/s, '$1') } : { title, who, lead: text, rest: '' };
    },
    scenarioName: (sid) => scenarioLabel(names.get(sid)) ?? (sid ? `Scenario ${num(sid)}` : ''),
  };
}

export const dirById = (g, id) => g.dirs.find((d) => d.id === id) ?? null;
export const groupOf = (g, dirId, scn) => dirById(g, dirId)?.groups.find((x) => x.scn === scn) ?? null;
export function frameById(g, id) {
  if (!id) return null;
  for (const d of g.dirs) { const f = d.frames.find((x) => x.id === id || (x.rawId && x.rawId === id)); if (f) return { d, f }; }
  return null;
}

// Sketch directions grouped by synthesis clusters (with any unclustered directions trailing under
// "Other directions"), shared by Grid rendering and gridItems() stepping order.
export function orderedSketchGroups(g, filter) {
  const dirOk = (d) => !filter?.dirs || filter.dirs.includes(d.id);
  const visibleDirs = g.dirs.filter(dirOk);
  if (!g.clusters?.length) {
    return visibleDirs.length ? [{ name: null, tradeoff: '', dirs: visibleDirs }] : [];
  }
  const byId = new Map(visibleDirs.map((d) => [d.id, d]));
  const placed = new Set();
  const sections = [];
  for (const cl of g.clusters) {
    const members = [];
    if (Array.isArray(cl.directions) && cl.directions.length) {
      for (const id of cl.directions) {
        const d = byId.get(id);
        if (d && !placed.has(d.id)) { placed.add(d.id); members.push(d); }
      }
    } else {
      for (const d of visibleDirs) {
        if (d.cluster === cl.name && !placed.has(d.id)) { placed.add(d.id); members.push(d); }
      }
    }
    if (members.length) sections.push({ name: cl.name, tradeoff: cl.tradeoff ?? '', dirs: members });
  }
  const rest = visibleDirs.filter((d) => !placed.has(d.id));
  if (rest.length) sections.push({ name: sections.length ? 'Other directions' : null, tradeoff: '', dirs: rest });
  return sections;
}

// The grid's items in the order previous and next step through them: one direction at a time (D14).
// `filter` narrows to some directions and scenarios (spec 3.4).
export function gridItems(g, filter) {
  const dirOk = (d) => !filter?.dirs || filter.dirs.includes(d.id);
  const scnOk = (s) => !filter?.scns || filter.scns.includes(s);
  if (g.kind === 'pairs') return g.pairs.map((p) => ({ t: 'pair', pair: p.id }));
  if (g.kind === 'sketches') {
    return orderedSketchGroups(g, filter).flatMap((sec) => sec.dirs.map((d) => ({ t: 'sketch', dir: d.id })));
  }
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
