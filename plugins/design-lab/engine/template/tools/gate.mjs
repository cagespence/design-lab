// Build a gate's data for the board, refresh an open gate in place, and record feedback afterwards.
// Works directly from a Gate Synthesizer folder (synthesis.json) OR a raw stage directory (probes,
// visual directions, F3 takes) — zero numeric scoring councils, calibration or taste files required.
//
//   node tools/gate.mjs build   <gateId> <reviewOrStageDir> [--stage <stage>] [--keep N] [--title "…"] [--intro "…"] [--ask "…"] [--only id,id]
//   node tools/gate.mjs refresh <gateId>
//   node tools/gate.mjs record  <gateId> [<feedback.json>]
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { CONFIG, LAB, ensureDir, heroScenarios, parseLooseJson, readJson, scenarios, writeJson } from './lib.mjs';
import { wordsReport } from './words.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const keep = Number(flag('--keep', '0')) || null;
const stageFlag = flag('--stage');
const title = flag('--title');
const intro = flag('--intro');
const askFlag = flag('--ask');
const onlyFlag = flag('--only');
const [cmd, gateId, input] = args;
const GATES = join(LAB, 'board/gates');
const LAB_NAME = CONFIG.name ?? 'Design lab';
const CONFIG_LEVELS = CONFIG.feedback_levels ?? {};

const rel = (abs) => relative(LAB, abs).split('\\').join('/');

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, path);
}

function validRegion(r) {
  if (!r || typeof r !== 'object') return null;
  const n = ['x', 'y', 'w', 'h'].map((k) => Number(r[k]));
  return n.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) && n[2] > 0 && n[3] > 0 ? { x: n[0], y: n[1], w: n[2], h: n[3] } : null;
}

const prototypePath = (dir) => (existsSync(join(dir, 'app/index.html')) ? rel(join(dir, 'app/index.html')) : null);

function prototypeStarts(dir) {
  if (!existsSync(join(dir, 'states.json'))) return [];
  const seen = new Set();
  return readJson(join(dir, 'states.json')).filter((s) => s.hash && !seen.has(s.hash) && seen.add(s.hash))
    .map((s) => ({
      hash: s.hash,
      caption: s.caption ?? '',
      ...(/^#?edge(?:-|$)/i.test(s.hash) ? { scenario: 'edge' } : {}),
    }));
}

function readSlots(dir) {
  const p = join(dir, 'captures/slots.json');
  if (!existsSync(p)) return [];
  try { const raw = readJson(p); return Array.isArray(raw) ? raw : []; } catch { return []; }
}

function readProfiles(dir) {
  const p = join(dir, 'captures/profiles.json');
  if (!existsSync(p)) return [];
  try { const raw = readJson(p); return Array.isArray(raw) ? raw : []; } catch { return []; }
}

function itemDir(it) {
  if (it.dir && existsSync(join(LAB, it.dir))) return join(LAB, it.dir);
  if (it.prototype) { const p = dirname(dirname(join(LAB, it.prototype))); if (existsSync(p)) return p; }
  const src = it.frames?.[0]?.src ?? it.images?.[0]?.src ?? it.sketch?.src;
  if (src) { const p = dirname(dirname(join(LAB, src))); if (existsSync(p)) return p; }
  return null;
}

const isSketchStage = (st) => ['Probes', 'probes', 'F0', 'visual', 'Visual'].includes(st);

function sketchRank(c) {
  const isDark = c.theme === 'dark' ? 1 : 0;
  const idStr = String(c.id ?? '');
  const vpStr = String(c.viewport ?? '');
  const isPhone = /phone|mobile/i.test(vpStr) || /(?:^|[-_])(phone|mobile)(?:$|[-_])/i.test(idStr);
  const isHero2 = /(?:^|[-_])hero[2-9]\d*(?:$|[-_])/i.test(idStr);
  const vpRank = isPhone ? 2 : isHero2 ? 1 : 0;
  return [isDark, vpRank];
}

function buildCaptures({ stage, dir, meta, scenarioFilter = 'all', scenarioTitles, heroIds, heroLimited }) {
  const manifestPath = join(dir, 'captures/manifest.json');
  if (!existsSync(manifestPath)) return null;
  const manifest = readJson(manifestPath);
  const images = [];
  if (isSketchStage(stage)) {
    const sketchList = manifest
      .filter((x) => !x.profile)
      .sort((a, b) => {
        const [ad, av] = sketchRank(a);
        const [bd, bv] = sketchRank(b);
        return ad - bd || av - bv || String(a.id ?? '').localeCompare(String(b.id ?? ''));
      });
    for (const c of sketchList) {
      const theme = c.theme ?? 'light';
      const label = c.caption
        ? `${c.caption}${theme === 'dark' && !/\bdark\b/i.test(c.caption) ? ' (dark)' : ''}`
        : `${c.viewport ?? 'desktop'}${theme === 'dark' ? ' (dark)' : ''}`;
      const baseCaption = `${c.viewport}: ${c.caption ?? ''}`.replace(/:\s*$/, '');
      const caption = theme === 'dark' && !/\bdark\b/i.test(baseCaption) ? `${baseCaption} (dark)` : baseCaption;
      images.push({
        id: c.id,
        src: rel(join(LAB, c.file)),
        label,
        caption,
        viewport: c.viewport,
        theme,
        ...(c.shows ? { shows: c.shows } : {}),
        ...(c.width != null ? { width: c.width } : {}),
        ...(c.height != null ? { height: c.height } : {}),
        ...(c.standalone && c.source ? { html: rel(join(LAB, c.source)) } : {}),
      });
    }
    const sketch = images[0] ?? null;
    return { images, frames: null, sketch };
  }

  const allowed = new Set(String(scenarioFilter ?? 'all') === 'all'
    ? scenarios().map((s) => s.id)
    : String(scenarioFilter).split(',').filter(Boolean).map((n) => `s${n.trim().replace(/^s/i, '').padStart(2, '0')}`));
  const scenarioOf = (c) => (c.id ?? basename(c.file)).match(/(?:^|-)(s\d\d)(?:-|$)/)?.[1];
  const keys = meta.key_frames ?? meta.key_states ?? [];
  const isEdge = (c) => /(?:^|-)edge(?:-|$)/.test(c.id ?? '');
  const groupOf = (c) => {
    if (c.theme === 'dark') return 'Dark mode';
    const s = scenarioOf(c);
    return s ? `Scenario ${Number(s.slice(1))}: ${scenarioTitles[s] ?? ''}`.replace(/: $/, '') : isEdge(c) ? 'Edge cases' : 'Other screens';
  };
  const matchesFilter = (c) => {
    const sc = scenarioOf(c);
    const baseId = String(c.id ?? '').replace(/-dark$/, '');
    return allowed.has(sc) || keys.includes(c.id) || keys.includes(baseId) || isEdge(c) || !sc;
  };
  const shown = manifest.filter((c) => !c.profile && matchesFilter(c));
  const order = (c) => (c.theme === 'dark' ? 101 : scenarioOf(c) ? Number(scenarioOf(c).slice(1)) : isEdge(c) ? 99 : 100);
  const frames = [];
  const groupSteps = new Map();
  for (const c of shown.map((c, k) => [c, k]).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([c]) => c)) {
    const grp = groupOf(c);
    const sc = c.theme === 'dark' ? 'dark' : (scenarioOf(c) ?? (isEdge(c) ? 'edge' : null));
    const step = (groupSteps.get(grp) ?? 0) + 1;
    groupSteps.set(grp, step);
    frames.push({
      id: c.id,
      src: rel(join(LAB, c.file)),
      viewport: c.viewport,
      theme: c.theme ?? 'light',
      caption: c.caption ?? '',
      shows: c.shows ?? '',
      group: grp,
      scenario: sc,
      step,
      key: c.theme !== 'dark' && keys.includes(c.id),
      ...(c.standalone && c.source ? { html: rel(join(LAB, c.source)), width: c.width, height: c.height } : {}),
    });
  }
  for (const kf of keys) {
    const i = frames.findIndex((f) => f.id === kf);
    if (i >= 0) images.push({ src: frames[i].src, caption: `Key frame · ${frames[i].group}`, start: i });
  }
  for (const g of [...new Set(frames.map((f) => f.group))]) {
    const i = frames.findIndex((f) => f.group === g);
    const sc = frames[i].scenario;
    images.push({ src: frames[i].src, caption: `${g} · ${frames.filter((f) => f.group === g).length} frames`, start: i, hero: !heroLimited || !sc || !/^s\d\d$/.test(sc) || heroIds.has(sc) });
  }
  return { images, frames, sketch: null };
}

function collectFulfilledNotes(items) {
  return [...new Set((items ?? []).flatMap((it) => (it.slots ?? []).flatMap((s) => {
    if (!s?.from_note) return [];
    const list = Array.isArray(s.from_note) ? s.from_note : String(s.from_note).split(',');
    return list.map((x) => String(x ?? '').trim()).filter(Boolean);
  })))];
}

function sanitizeQuestions(rawQuestions) {
  const used = new Set();
  return (rawQuestions ?? []).map((q, i) => {
    const obj = typeof q === 'string' ? { question: q } : (q && typeof q === 'object' ? q : {});
    const rawId = obj.id ?? `q${i + 1}`;
    let slug = String(rawId).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!/^[a-z0-9]/.test(slug)) slug = `q-${slug || i + 1}`.replace(/-+$/, '');
    let finalId = slug;
    let n = 2;
    while (used.has(finalId)) finalId = `${slug}-${n++}`;
    used.add(finalId);
    return { ...obj, id: finalId };
  });
}

function withSyntheticScenarios(baseScenarios, items) {
  const list = [...(baseScenarios ?? [])];
  const ids = new Set(list.map((s) => s.id));
  const hasEdge = (items ?? []).some((it) =>
    (it.frames ?? []).some((f) => f.scenario === 'edge') ||
    (it.prototype_starts ?? []).some((s) => s.scenario === 'edge'));
  const hasDark = (items ?? []).some((it) => (it.frames ?? []).some((f) => f.scenario === 'dark'));
  if (hasEdge && !ids.has('edge')) list.push({ id: 'edge', name: 'Edge cases' });
  if (hasDark && !ids.has('dark')) list.push({ id: 'dark', name: 'Dark mode' });
  return list;
}

const artifactUrl = (dir) => (existsSync(join(dir, 'artifact.json')) ? readJson(join(dir, 'artifact.json')).url ?? null : null);

function publish(gate) {
  const now = new Date().toISOString();
  for (const id of existsSync(GATES) ? readdirSync(GATES) : []) {
    const p = join(GATES, id, 'gate.json');
    if (id === gate.gate_id || !existsSync(p)) continue;
    const g = readJson(p);
    if (g.status === 'live') writeJsonAtomic(p, { ...g, status: 'closed' });
  }
  writeJsonAtomic(join(ensureDir(join(GATES, gate.gate_id)), 'gate.json'), { ...gate, revision: gate.revision ?? 1, status: 'live', published_at: now });
  console.log(`\nboard/gates/${gate.gate_id}/gate.json is the live gate. Open the board: preview_start "board", or node tools/board.mjs`);
}

function loadCriticNotes(reviewDir) {
  const out = {};
  const cd = join(reviewDir, 'critics');
  if (!existsSync(cd)) return out;
  let mapping = {};
  const mapPath = join(reviewDir, 'mapping.json');
  if (existsSync(mapPath)) {
    try { mapping = readJson(mapPath); } catch { mapping = {}; }
  }
  for (const f of readdirSync(cd).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const c = parseLooseJson(readFileSync(join(cd, f), 'utf8'));
      const lens = c.critic ?? f.replace(/\.json$/, '');
      for (const [dirId, entry] of Object.entries(c.directions ?? {})) {
        if (!entry || typeof entry !== 'object') continue;
        const realId = mapping[dirId] ?? dirId;
        (out[realId] ??= []).push({ critic: lens, points: entry?.challenges ?? entry?.points ?? [] });
      }
    } catch { /* skip broken */ }
  }
  return out;
}

function loadAuditNotes(reviewDir) {
  const out = {};
  const ad = join(reviewDir, 'audits');
  if (!existsSync(ad)) return out;
  for (const f of readdirSync(ad).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const a = parseLooseJson(readFileSync(join(ad, f), 'utf8'));
      const id = a.direction ?? f.replace(/\.json$/, '');
      out[id] = { pass: a.pass ?? !(a.gaps ?? []).some((g) => g.severity === 'high'), gaps: a.gaps ?? [] };
    } catch { /* skip */ }
  }
  return out;
}

if (cmd === 'build') {
  if (!gateId || !input) { console.error('usage: gate.mjs build <gateId> <reviewOrStageDir> [--stage <stage>] [--keep N] [--title "…"] [--intro "…"] [--ask "…"] [--only id,id]'); process.exit(2); }
  const srcDir = resolve(LAB, input);
  const isReview = existsSync(join(srcDir, 'review.json')) || existsSync(join(srcDir, 'synthesis.json'));
  const review = existsSync(join(srcDir, 'review.json')) ? readJson(join(srcDir, 'review.json')) : null;
  const synthesis = existsSync(join(srcDir, 'synthesis.json')) ? readJson(join(srcDir, 'synthesis.json')) : {};
  const synthesisMd = existsSync(join(srcDir, 'synthesis.md')) ? readFileSync(join(srcDir, 'synthesis.md'), 'utf8') : '';
  const criticsByDir = isReview ? loadCriticNotes(srcDir) : {};
  const auditsByDir = isReview ? loadAuditNotes(srcDir) : {};

  let stage = stageFlag ?? synthesis.stage ?? review?.stage ?? null;
  if (!stage) {
    const r = rel(srcDir);
    const m = r.match(/(?:^|\/)stages\/(probes|F0|sculpt|harden|visual|F3)(?:\/|$)/);
    stage = m ? (m[1] === 'probes' ? 'Probes' : m[1]) : 'F0';
  }

  let dirEntries = [];
  if (review?.directions?.length) {
    dirEntries = review.directions.filter((d) => !d.rival);
  } else if (Array.isArray(synthesis.order) && synthesis.order.length) {
    dirEntries = synthesis.order.map((id) => {
      const d = synthesis.per_direction?.[id]?.dir ?? join('stages', stage, id);
      return { id, dir: d };
    });
  } else {
    // Raw stage directory (probes, visual directions, F3 takes)
    dirEntries = readdirSync(srcDir)
      .filter((d) => !['review', 'ds', 'rivals', 'final'].includes(d) && statSync(join(srcDir, d)).isDirectory() && (existsSync(join(srcDir, d, 'meta.json')) || existsSync(join(srcDir, d, 'captures/manifest.json'))))
      .sort()
      .map((d) => ({ id: d, dir: rel(join(srcDir, d)) }));
  }

  // Honor synthesis display ordering (clustered by mental model) when available.
  if (Array.isArray(synthesis.order) && synthesis.order.length) {
    const pos = new Map(synthesis.order.map((id, i) => [id, i]));
    dirEntries = [...dirEntries].sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999));
  }

  const only = onlyFlag ? new Set(onlyFlag.split(',').map((s) => s.trim()).filter(Boolean)) : null;
  const scenarioTitles = Object.fromEntries(scenarios().map((s) => [s.id, s.goal]));
  const heroIds = new Set(heroScenarios().map((s) => s.id));
  const heroLimited = heroIds.size < scenarios().length;
  const viewer = {};

  const items = dirEntries.filter((d) => !only || only.has(d.id)).map((entry) => {
    const id = entry.id;
    const dir = join(LAB, entry.dir);
    const meta = existsSync(join(dir, 'meta.json')) ? readJson(join(dir, 'meta.json')) : { id, name: id };
    const cap = buildCaptures({ stage, dir, meta, scenarioFilter: review?.scenarios ?? 'all', scenarioTitles, heroIds, heroLimited });
    const images = cap?.images ?? [];
    if (cap?.frames) viewer[id] = cap.frames;
    const sketch = cap?.sketch ?? null;

    const syn = synthesis.per_direction?.[id] ?? {};
    const frameList = viewer[id] ?? [];
    const parts = (syn.parts ?? []).map((pt, k) => {
      if (isSketchStage(stage) || !frameList.length) {
        const matched = (pt.where && images.find((img) => img.id === pt.where || img.id?.startsWith(pt.where))) || images[0] || null;
        const frame = isSketchStage(stage)
          ? (images.length > 1 && matched?.id ? `${id}@${matched.id}` : `${id}@sketch`)
          : null;
        return { id: pt.id ?? `p${k + 1}`, name: pt.name ?? '', what: pt.what ?? '', where: pt.where ?? null, frame, region: validRegion(pt.region), src: matched?.src ?? images[0]?.src ?? null };
      }
      const at = frameList.findIndex((f) => f.id === pt.where || (pt.where && f.id?.startsWith(pt.where)));
      const frame = at >= 0 ? frameList[at].id : null;
      return { id: pt.id ?? `p${k + 1}`, name: pt.name ?? '', what: pt.what ?? '', where: pt.where ?? null, frame, region: validRegion(pt.region), src: at >= 0 ? frameList[at].src : images[0]?.src ?? null };
    });

    const slots = readSlots(dir);
    const profiles = readProfiles(dir);
    const critics = syn.critics ?? criticsByDir[id] ?? [];
    const audit = syn.audit ?? auditsByDir[id] ?? null;

    return {
      kind: 'direction',
      id,
      dir: rel(dir),
      name: meta.name ?? id,
      one_liner: meta.one_liner ?? '',
      family: entry.family ?? meta.family ?? null,
      cluster: syn.cluster ?? null,
      bet: syn.bet ?? meta.bet ?? null,
      tradeoff: syn.tradeoff ?? null,
      recommended: (synthesis.standouts ?? synthesis.recommended_keep ?? []).includes(id),
      summary: syn.summary ?? '',
      strengths: syn.strengths ?? [],
      top_problems: syn.top_problems ?? [],
      defects: syn.defects ?? [],
      critics,
      audit,
      parts,
      slots,
      profiles,
      assumes: meta.assumes ?? [],
      ...(sketch ? { sketch } : {}),
      images,
      frames: viewer[id] ?? null,
      prototype: prototypePath(dir),
      prototype_starts: prototypeStarts(dir),
      artifact_url: artifactUrl(dir),
      thesis: isSketchStage(stage) && existsSync(join(dir, 'thesis.md')) ? readFileSync(join(dir, 'thesis.md'), 'utf8') : null,
      ...(meta.base ? { base: meta.base, base_name: meta.base_name ?? meta.base, stance: meta.stance ?? '' } : {}),
    };
  });

  // Disambiguate colliding meta.name values (e.g. F3 r0 and take-1..3 sharing the same base name).
  const baseNames = items.map((it) => it.name);
  const nameCounts = new Map();
  for (const n of baseNames) nameCounts.set(n, (nameCounts.get(n) ?? 0) + 1);
  for (let i = 0; i < items.length; i++) {
    if ((nameCounts.get(baseNames[i]) ?? 0) > 1) {
      const suffix = items[i].stance && items[i].stance !== 'none' ? items[i].stance : items[i].id;
      items[i].name = `${baseNames[i]} · ${suffix}`;
    }
  }
  const afterCounts = new Map();
  for (const it of items) afterCounts.set(it.name, (afterCounts.get(it.name) ?? 0) + 1);
  for (const it of items) {
    if ((afterCounts.get(it.name) ?? 0) > 1) it.name = `${it.name} (${it.id})`;
  }

  const levelKey = CONFIG_LEVELS[stage] ? stage : Object.keys(CONFIG_LEVELS).find((k) => k.toLowerCase() === stage.toLowerCase());
  const gateScenarios = withSyntheticScenarios(
    scenarios().map((sc) => ({ id: sc.id, person: sc.person, goal: sc.goal, ...(sc.title ? { title: sc.title } : {}) })),
    items,
  );
  publish({
    gate_id: gateId,
    lab_name: LAB_NAME,
    stage,
    review_scenarios: review?.scenarios ?? 'all',
    title: title ?? `Gate: review ${stage}`,
    ask: askFlag ?? (levelKey ? CONFIG_LEVELS[levelKey].ask : null),
    intro: intro ?? `Review ${items.length} direction(s) and say what you think in your own words, on a direction, a part, or anything on screen.`,
    keep_target: keep,
    clusters: synthesis.clusters ?? [],
    open_axes: synthesis.open_axes ?? [],
    synthesis_md: synthesisMd,
    hero_scenarios: heroLimited ? [...heroIds] : null,
    fulfilled_notes: collectFulfilledNotes(items),
    questions: sanitizeQuestions(synthesis.questions),
    scenarios: gateScenarios,
    items,
  });
  console.log(`gate ${gateId} (${stage}): ${items.length} direction(s), ${items.reduce((n, i) => n + i.images.length, 0)} image(s), ${items.reduce((n, i) => n + (i.slots?.length ?? 0), 0)} variation slot(s)`);
  const words = wordsReport(readJson(join(GATES, gateId, 'gate.json')));
  if (words) console.log(words);
} else if (cmd === 'refresh') {
  if (!gateId) { console.error('usage: gate.mjs refresh <gateId>'); process.exit(2); }
  const gatePath = join(GATES, gateId, 'gate.json');
  if (!existsSync(gatePath)) { console.error(`No gate at ${rel(gatePath)}.`); process.exit(1); }
  const gate = readJson(gatePath);
  const scenarioTitles = Object.fromEntries(scenarios().map((s) => [s.id, s.goal]));
  const heroIds = new Set(gate.hero_scenarios ?? heroScenarios().map((s) => s.id));
  const heroLimited = Array.isArray(gate.hero_scenarios) && heroIds.size < scenarios().length;
  let totalSlots = 0;
  let dirsWithSlots = 0;
  const items = (gate.items ?? []).map((it) => {
    if (it.kind !== 'direction') return it;
    const dir = itemDir(it);
    if (!dir) return it;
    const meta = existsSync(join(dir, 'meta.json')) ? readJson(join(dir, 'meta.json')) : {};
    const slots = readSlots(dir);
    const profiles = readProfiles(dir);
    if (slots.length) { totalSlots += slots.length; dirsWithSlots++; }
    const cap = buildCaptures({ stage: gate.stage, dir, meta, scenarioFilter: gate.review_scenarios ?? 'all', scenarioTitles, heroIds, heroLimited });
    const next = {
      ...it,
      dir: rel(dir),
      slots,
      profiles,
      prototype: prototypePath(dir) ?? it.prototype ?? null,
      prototype_starts: prototypeStarts(dir).length ? prototypeStarts(dir) : (it.prototype_starts ?? []),
    };
    if (cap) {
      next.images = cap.images;
      if (cap.frames) next.frames = cap.frames;
      if (cap.sketch) next.sketch = cap.sketch;
    }
    return next;
  });
  const now = new Date().toISOString();
  const fulfilled = collectFulfilledNotes(items);
  const nextGate = {
    ...gate,
    revision: (gate.revision ?? 1) + 1,
    updated_at: now,
    fulfilled_notes: fulfilled,
    scenarios: withSyntheticScenarios(gate.scenarios?.map((s) => { const now = scenarios().find((x) => x.id === s.id)?.title; return now ? { ...s, title: now } : s; }), items),
    items,
  };
  writeJsonAtomic(gatePath, nextGate);
  const varPath = join(LAB, 'stages/gates', `${gateId}.variations.json`);
  if (existsSync(varPath)) {
    const req = readJson(varPath);
    const fulfilledSet = new Set(fulfilled);
    const requests = (req.requests ?? []).map((r) => ({ ...r, fulfilled: fulfilledSet.has(r.id) }));
    const allDone = !requests.length || requests.every((r) => r.fulfilled);
    writeJsonAtomic(varPath, { ...req, status: allDone ? 'ready' : (req.status === 'building' ? 'ready' : req.status), ready_at: now, revision: nextGate.revision, requests });
  }
  console.log(`gate ${gateId} refreshed (rev ${nextGate.revision}): ${totalSlots} slot(s) across ${dirsWithSlots} direction(s)${fulfilled.length ? `, fulfilled ${fulfilled.join(', ')}` : ''}`);
} else if (cmd === 'record') {
  if (!gateId) { console.error('usage: gate.mjs record <gateId> [<feedback.json>]'); process.exit(2); }
  const fbPath = resolve(input ?? join(LAB, 'stages/gates', `${gateId}.feedback.json`));
  if (!existsSync(fbPath)) { console.error(`No feedback at ${rel(fbPath)}.`); process.exit(1); }
  const fb = readJson(fbPath);
  const gatePath = join(GATES, gateId, 'gate.json');
  const gate = existsSync(gatePath) ? readJson(gatePath) : null;
  const inferredPath = join(LAB, 'stages/gates', `${gateId}.verdicts.json`);
  const inferred = existsSync(inferredPath) ? readJson(inferredPath) : {};

  const notes = fb.notes ?? [];
  const words = (n) => (n?.text ?? '').trim();
  const isBox = (r) => !!r && (r.w > 0.005 || r.h > 0.005);
  const says = (n) => !!words(n) || !!n.about?.agent_note?.response || (isBox(n.about?.region) && !!n.kind && n.kind !== 'note');
  const slotPrefix = (n) => {
    const a = n.about ?? {};
    if (a.agent_note) {
      const r = a.agent_note.response;
      return `[${r === 'agree' ? 'agrees with' : r === 'disagree' ? 'disagrees with' : 'answering'} ${a.agent_note.by}: "${a.agent_note.issue}"${r === 'agree' && a.agent_note.suggestion ? ` Fix: "${a.agent_note.suggestion}"` : ''}]`;
    }
    if (!a.slot) return '';
    if (a.slot_scope === 'all') return `[slot:${a.slot}, all options]`;
    const v = a.variant_label ? `${a.variant} "${a.variant_label}"` : (a.variant ?? '');
    return `[slot:${a.slot}${v ? `=${v}` : ''}]`;
  };
  const line = (n) => [slotPrefix(n), isBox(n.about?.region) && n.kind && n.kind !== 'note' ? `[${n.kind}]` : '', words(n)].filter(Boolean).join(' ');
  const itemOf = (n) => (n.about?.direction ? (n.about.part ? `${n.about.direction}::${n.about.part}` : n.about.direction) : null);
  const isAnswer = (n) => !!n.about?.question;
  const isReason = (n) => !!n.about?.reason;
  const gateNote = notes.find((n) => n.id === 'gate');
  const marks = notes.filter((n) => !isAnswer(n) && !isReason(n) && n.id !== 'gate');

  const dirIds = gate ? gate.items.filter((i) => i.kind === 'direction').map((i) => i.id) : [...new Set(marks.map((n) => n.about?.direction).filter(Boolean))];
  const recommended = new Set(gate ? gate.items.filter((i) => i.recommended).map((i) => i.id) : []);
  const fulfilledNotes = new Set(gate?.fulfilled_notes ?? collectFulfilledNotes(gate?.items ?? []));
  const saidOn = (item) => marks.filter((n) => says(n) && (item.includes('::') ? itemOf(n) === item : n.about?.direction === item));
  const noteFor = (item) => saidOn(item).map(line).join('\n');
  const noWords = dirIds.filter((d) => !marks.some((n) => n.about?.direction === d && says(n)));
  const verdictOf = (d) => inferred[d] ?? (noWords.includes(d) ? (recommended.has(d) ? 'keep' : 'scrap') : null);
  const withVerdict = (v) => dirIds.filter((d) => v.includes(verdictOf(d)))
    .map((d) => ({ id: d, note: noteFor(d), ...(inferred[d] ? {} : { by_default: true }) }));
  const isPartKey = (k) => k?.includes('::') && !k.includes('::slot:');
  const partKeys = [...new Set([...Object.keys(inferred).filter(isPartKey), ...marks.map(itemOf).filter(isPartKey)])];

  const variationRequests = marks
    .filter((n) => n.kind === 'variations' && says(n))
    .map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), direction: n.about?.direction ?? null, scenario: n.about?.scenario ?? null,
      ...(n.about?.frame ? { frame: n.about.frame } : {}), ...(n.about?.state ? { state: n.about.state } : {}),
      ...(n.about?.screen ? { screen: n.about.screen } : {}), ...(n.about?.part ? { part: n.about.part } : {}),
      ...(n.about?.element ? { element: n.about.element } : {}), ...(n.about?.slot ? { slot: n.about.slot, variant: n.about.variant ?? null } : {}),
      ...(n.about?.region ? { region: n.about.region } : {}), ...(n.crop ? { crop: n.crop } : {}),
      text: words(n), fulfilled: fulfilledNotes.has(n.id),
    }));

  const slotNotes = marks
    .filter((n) => says(n) && n.about?.slot)
    .map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), direction: n.about?.direction ?? null,
      slot: n.about.slot, ...(n.about.slot_label ? { slot_label: n.about.slot_label } : {}),
      variant: n.about.variant ?? null, ...(n.about.variant_label ? { variant_label: n.about.variant_label } : {}),
      ...(n.kind ? { kind: n.kind } : {}), text: words(n), ...(n.crop ? { crop: n.crop } : {}), about: n.about,
    }));

  const slotVerdicts = [];
  for (const [k, v] of Object.entries(inferred)) {
    const m = /^(.+?)::slot:(.+)$/.exec(k);
    if (m) slotVerdicts.push({ direction: m[1], slot: m[2], verdict: v });
  }

  const record = {
    gate: gateId,
    stage: gate?.stage ?? null,
    submitted: !!fb.submitted,
    submitted_at: fb.submitted_at ?? null,
    note: words(gateNote),
    ...(gateNote?.after_submit || gateNote?.text_at_submit != null ? { note_after_submit: true, note_at_submit: gateNote.text_at_submit ?? null } : {}),
    kept: withVerdict(['keep']),
    nudged: withVerdict(['nudge']),
    scrapped: withVerdict(['scrap', 'drop']),
    parts: partKeys.filter((k) => inferred[k]).map((k) => { const [direction, part] = k.split('::'); return { direction, part, verdict: inferred[k], note: noteFor(k) }; }),
    ...(variationRequests.length ? { variation_requests: variationRequests } : {}),
    ...(slotNotes.length ? { slot_notes: slotNotes } : {}),
    ...(slotVerdicts.length ? { slot_verdicts: slotVerdicts } : {}),
    ...(fb.variants && Object.keys(fb.variants).length ? { active_variants: fb.variants } : {}),
    answers: notes.filter(isAnswer).filter((n) => words(n) || n.choice)
      .sort((a, b) => String(a.about.question).localeCompare(String(b.about.question), undefined, { numeric: true }))
      .map((n) => ({ id: n.about.question, question: n.question ?? gate?.questions?.find((q) => q.id === n.about.question)?.question ?? '', choice: n.choice ?? null, answer: words(n), ...(n.after_submit ? { after_submit: true } : {}) })),
    no_words_on: noWords.map((d) => ({ id: d, recommended: recommended.has(d) })),
    unsorted: [...dirIds.filter((d) => !verdictOf(d)), ...partKeys.filter((k) => !inferred[k] && saidOn(k).length)]
      .map((id) => ({ id, note: noteFor(id) })).filter((u) => u.note),
    verdicts_inferred: Object.keys(inferred).length > 0,
    notes: marks.filter(says).map((n) => ({
      id: n.id, ...(n.number ? { number: n.number } : {}), item: itemOf(n), about: n.about ?? {}, ...(n.kind ? { kind: n.kind } : {}),
      text: words(n), ...(n.crop ? { crop: n.crop } : {}), ...(n.voice?.trail?.length ? { trail: n.voice.trail } : {}),
      ...(n.after_submit ? { after_submit: true } : {}), ...(n.text_at_submit != null ? { text_at_submit: n.text_at_submit } : {}),
    })),
  };
  writeJson(join(LAB, 'stages/gates', `${gateId}.json`), record);
  console.log(JSON.stringify(record, null, 2));
  if (!record.submitted) console.warn('\nThe owner has not pressed Submit yet. Treat this record as a draft.');
  if (record.unsorted.length) console.warn(`\n${record.unsorted.length} item(s) have words but no verdict. Write stages/gates/${gateId}.verdicts.json and run record again.`);
} else {
  console.error('usage: gate.mjs build <gateId> <reviewOrStageDir> [--stage S] | refresh <gateId> | record <gateId> [<feedback.json>]');
  process.exit(2);
}
