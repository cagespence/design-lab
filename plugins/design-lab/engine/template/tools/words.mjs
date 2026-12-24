// Is the text the owner reads short enough to take in at a glance? Checks a gate's titles, captions
// and descriptions against the limits in AGENTS.md ("Words the owner reads"). It only reports: the
// orchestrator rewrites what it names at the source and builds the gate again.
export const LIMITS = {
  ask: 25, 'round intro': 60, 'direction name': 4, 'one-liner': 20, bet: 25, tradeoff: 20,
  'scenario title': 5, 'scenario description': 35, caption: 7, 'variation label': 4, 'part name': 5, question: 25,
};
const count = (s) => String(s ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
// Ids that mean something inside the lab only: f0-10, D22, A3, s01-draft.
const CODE = /\b(?:f\d-\d+[\w-]*|[DA]\d{1,3}|s\d\d(?:-[a-z][\w-]*)?)\b/;

export function ownerWords(gate) {
  const found = new Map();
  const add = (kind, why, text) => { const k = `${kind}|${why}`; if (!found.has(k)) found.set(k, { kind, why, n: 0, eg: text }); found.get(k).n += 1; };
  const check = (kind, text) => {
    if (typeof text !== 'string' || !text.trim()) return;
    if (count(text) > LIMITS[kind]) add(kind, `over ${LIMITS[kind]} words`, text);
    const code = CODE.exec(text); if (code) add(kind, 'uses a lab id', text);
  };
  check('ask', gate.ask); check('round intro', gate.intro);
  for (const q of gate.questions ?? []) check('question', q.question ?? q);
  const titles = new Set();
  const told = (gate.scenarios ?? []).filter((s) => s.goal);
  for (const s of told) {
    check('scenario title', s.title); check('scenario description', s.goal);
    if (!s.title) { add('scenario title', 'missing', s.goal); continue; }
    const who = String(s.person ?? '').replace(/\s*\([^)]*\)/g, '').trim();
    if (who && s.title.toLowerCase().includes(who.toLowerCase())) add('scenario title', 'names the person, who is shown beside it', s.title);
    if (titles.has(s.title.toLowerCase())) add('scenario title', 'used twice', s.title);
    titles.add(s.title.toLowerCase());
  }
  for (const it of gate.items ?? []) {
    check('direction name', it.name); check('one-liner', it.one_liner); check('bet', it.bet); check('tradeoff', it.tradeoff);
    for (const c of new Set([...(it.frames ?? []), ...(it.prototype_starts ?? [])].map((f) => f.caption).filter(Boolean))) check('caption', c);
    const starts = new Set(); // one scenario's starts are a menu: two alike can't be told apart
    for (const x of it.prototype_starts ?? []) {
      const k = `${x.scenario}|${String(x.caption ?? '').toLowerCase()}`;
      if (x.caption && starts.has(k)) add('caption', 'used twice in one scenario', x.caption);
      starts.add(k);
    }
    for (const p of it.parts ?? []) check('part name', p.name);
    for (const s of it.slots ?? []) { check('variation label', s.label); for (const o of s.options ?? []) check('variation label', o.label); }
  }
  return [...found.values()];
}

export function wordsReport(gate) {
  const list = ownerWords(gate);
  if (!list.length) return '';
  const eg = (s) => { const t = String(s).replace(/\s+/g, ' '); return t.length > 90 ? `${t.slice(0, 88)}…` : t; };
  return ['\nWords to tighten before the owner sees this (AGENTS.md, "Words the owner reads"):',
    ...list.map((x) => `  ${x.kind}: ${x.why}${x.n > 1 ? ` (${x.n})` : ''}: "${eg(x.eg)}"`)].join('\n');
}
