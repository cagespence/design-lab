// What the lab's agents said about a direction (critics, the brief check, the summary), read into
// one list the owner can go through: who said it, which screens it's about, the problem and the fix.
// Agents write for each other, with file names and frame ids; none of that reaches the owner.
import { groupOf } from './gate.js';
import { dirCard } from './notes.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const person = (s) => cap(String(s ?? 'Critic').replace(/[-_]+/g, ' ').replace(/\bfirst time\b/i, 'first-time').trim());
const hash = (s) => { let h = 5381; for (const c of String(s)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const short = (s) => String(s ?? '').split(/[;:.]\s/)[0].trim();

// The short name agents use for a frame ("s01-draft") → the frame, and how to say it.
export const frameKey = (d, f) => {
  let k = String(f.rawId ?? f.id);
  if (k.startsWith(`${d.id}-`)) k = k.slice(d.id.length + 1);
  return k.replace(/-(desktop|tablet|mobile|phone)$/, '');
};
export const screenKey = (s) => (s ? String(s).replace(/^#/, '').split(/[;?&]/)[0] : null);

function reader(g, d) {
  const frames = new Map(d.frames.map((f) => [frameKey(d, f), f]));
  const starts = new Map(d.starts.map((s) => [screenKey(s.hash), s]));
  const keys = [...new Set([...frames.keys(), ...starts.keys()])].filter(Boolean).sort((a, b) => b.length - a.length);
  const nth = (scn, i) => d.frames.filter((f) => f.scenario === scn)[i - 1];
  const alt = [
    ...(keys.length ? [`(?:key-dir-|${esc(d.id)}-)?(?<key>${keys.map(esc).join('|')})(?:-(?:desktop|tablet|mobile|phone))?`] : []),
    '(?<scn>s\\d\\d)(?:\\.png)?(?:\\s+frames?\\s+(?<n>\\d+)(?:\\s*(?:[–-]|,|and)\\s*\\d+)*)?',
    '[Ss]cenario\\s+(?<num>\\d+)',
  ];
  const re = () => new RegExp(`(?<![\\w-])(?:${alt.join('|')})(?:\\.png)?(?![\\w-])`, 'g');
  const place = (m) => {
    const q = m.groups;
    let key = q.key ?? null, scn = q.scn ?? (q.num ? `s${q.num.padStart(2, '0')}` : null);
    if (!key && scn && q.n) { const f = nth(scn, Number(q.n)); if (f) key = frameKey(d, f); }
    if (key) {
      const f = frames.get(key), s = starts.get(key);
      return { key, scn: f?.scenario ?? s?.scenario ?? null, frame: f?.id ?? null, start: s?.hash ?? null, label: short(f?.caption ?? f?.label ?? s?.caption) || key };
    }
    return scn && groupOf(g, d.id, scn) ? { key: null, scn, frame: null, start: null, label: g.scenarioName(scn) } : null;
  };
  const places = (text) => {
    const out = [], seen = new Set();
    for (const m of String(text ?? '').matchAll(re())) {
      const p = place(m);
      const id = p && (p.key ?? p.scn);
      if (p && !seen.has(id)) { seen.add(id); out.push(p); }
    }
    return out;
  };
  // The same words without ids and file names: a bracket that only names files goes, a lead-in id
  // goes, and one inside a sentence is said in words.
  const plain = (text) => {
    let s = String(text ?? '').replace(/\*\*/g, '').replace(/\s*\([\w-]+\s*=\s*[\w-]+(?:\s+default)?\)/g, '');
    s = s.replace(/\s*\(([^()]*)\)/g, (all, inner) => {
      const rest = inner.replace(re(), '');
      return rest === inner ? all : /[a-z]{3,}/i.test(rest) ? ` (${rest.replace(/^[\s,;/]+|[\s,;/]+$/g, '').replace(/([,;])(\s*[,;])+/g, '$1')})` : '';
    });
    s = s.replace(new RegExp(`^\\s*(?:${re().source}[\\s,/]*)+[:]?\\s*`), '');
    s = s.replace(re(), (...a) => { const m = { groups: a.at(-1) }; const p = place(m); return p?.key ? `“${p.label}”` : p ? `scenario ${Number(p.scn.slice(1)) || p.scn}` : a[0]; });
    return cap(s.replace(/\s+([,.;:])/g, '$1').replace(/\s{2,}/g, ' ').replace(/^[\s:,;/–-]+/, '').trim());
  };
  return { places, plain };
}

// Words an agent quoted from the screen, longest first: how a note finds what it's about.
export function quotes(...texts) {
  const out = [];
  for (const t of texts) {
    for (const m of String(t ?? '').matchAll(/(?:^|[\s(\[/])(?:'([^'\n]{3,80}(?:'[a-z][^'\n]{0,40})?)'|"([^"\n]{3,80})"|“([^”\n]{3,80})”|‘([^’\n]{3,80})’)(?=$|[\s,.;:)\]/?!])/g)) {
      const q = (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/[….,]+$/, '').trim();
      if (q.length >= 3 && !out.includes(q)) out.push(q);
    }
  }
  return out.slice(0, 6);
}

const memo = new WeakMap();
export function agentNotes(g, d) {
  if (g.live) return []; // there the lab answers the owner; what it said to itself stays with it
  if (memo.has(d)) return memo.get(d);
  const { places, plain } = reader(g, d);
  const out = [];
  const add = (from, by, { where = '', issue = '', fix = '', severity = null, rule = null }) => {
    if (!issue && !fix) return;
    const at = places(where).length ? places(where) : places(issue);
    const text = plain(issue || fix);
    out.push({
      id: `${from}-${hash(`${by}|${issue || fix}`)}`, n: out.length + 1, from, by, rule, severity,
      where: plain(where), issue: text, fix: issue ? plain(fix) : '', places: at, quotes: quotes(where, issue),
    });
  };
  for (const p of d.topProblems) add('summary', 'Summary', typeof p === 'string' ? { issue: p } : { where: p.where, issue: p.issue ?? p.what, fix: p.suggestion ?? p.fix });
  for (const c of d.critics) {
    for (const p of c.points ?? []) add('critic', person(c.critic), typeof p === 'string' ? { issue: p } : { where: p.where, issue: p.issue, fix: p.suggestion });
  }
  for (const x of d.audit?.gaps ?? []) add('audit', 'Brief check', typeof x === 'string' ? { issue: x } : { where: x.where, issue: x.what, severity: x.severity, rule: x.rule });
  memo.set(d, out);
  return out;
}

// Is this note about what's on screen now? `at`: { key, scn }.
export const onScreen = (a, at) => !!at?.key && a.places.some((p) => p.key === at.key);
export const inScenario = (a, at) => !!at?.scn && a.places.some((p) => p.scn === at.scn);

export const responseTo = (doc, a, dirId) => doc.notes.find((n) => n.about?.agent_note?.id === a.id && n.about.direction === dirId) ?? null;

// Where a note about an agent's note belongs: the first screen it names.
export function aboutAgent(d, a, response = null) {
  const p = a.places[0];
  return {
    direction: d.id, ...(p?.scn ? { scenario: p.scn } : {}), ...(p?.start ? { state: p.start } : p?.frame ? { frame: p.frame } : {}),
    agent_note: { id: a.id, by: a.by, ...(a.where ? { where: a.where } : {}), issue: a.issue, ...(a.fix ? { suggestion: a.fix } : {}), response },
  };
}

// The card that shows a place: the running prototype when it can start there, else its frame.
export function placeCard(g, d, p) {
  if (g.kind === 'sketches') return { card: { t: 'sketch', dir: d.id }, ...(p?.frame ? { frame: p.frame } : {}) };
  if (!p?.scn || !groupOf(g, d.id, p.scn)) { const card = dirCard(g, d.id); return card ? { card } : null; }
  const card = { t: 'item', dir: d.id, scn: p.scn };
  if (p.start) return { card, mode: 'proto', start: p.start };
  return p.frame ? { card, mode: 'frames', frame: p.frame } : { card };
}
