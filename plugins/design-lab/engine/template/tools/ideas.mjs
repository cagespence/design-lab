// Gather the written ideas, and check the choice of the ones to draw.
//
//   node tools/ideas.mjs collect             merge stages/ideas/<writer>.json into pool.json, with ids (i01, i02, …)
//   node tools/ideas.mjs chosen [--count 4]  check chosen.json: known ideas, the right number, all from different groups
//
// Safe to run again: an idea already in the pool keeps its id. Exits 1 when a writer's file can't be used or the
// choice doesn't fit, with every problem listed, so it can be handed back word for word.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CHOSEN, CONFIG, LAB, POOL, TRACK, alike, lensOf, parseLooseJson, readJson, rel, writeJson } from './lib.mjs';

const argv = process.argv.slice(2);
const at = argv.indexOf('--count');
const countFlag = at < 0 ? null : argv.splice(at, 2)[1];
const [cmd] = argv;
const DIR = join(LAB, 'stages/ideas');
const words = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean).length;
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const NEEDS = ['name', 'thesis', 'mental_model', 'first_screen'];
const SAME = 0.6; // how alike two mental models are before they read as one idea told twice

if (cmd === 'collect') {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json') && !f.startsWith('.') && !['pool.json', 'chosen.json'].includes(f)).sort() : [];
  if (!files.length) { console.error('No ideas in stages/ideas/. Run node tools/jobs.mjs ideas first.'); process.exit(1); }
  const old = existsSync(POOL) ? readJson(POOL).ideas ?? [] : [];
  const key = (i) => `${i.by}|${i.name.toLowerCase()}`;
  const known = new Map(old.map((i) => [key(i), i.id]));
  let last = Math.max(0, ...old.map((i) => Number(i.id.slice(1)) || 0));
  const ideas = [];
  const broken = [];
  const notes = [];
  for (const f of files) {
    const by = basename(f, '.json');
    let list;
    try {
      const raw = parseLooseJson(readFileSync(join(DIR, f), 'utf8'));
      list = Array.isArray(raw) ? raw : raw.ideas;
      if (!Array.isArray(list) || !list.length) throw new Error('it has no "ideas" list');
    } catch (e) { broken.push({ by, why: e.message }); continue; }
    for (const [n, raw] of list.entries()) {
      const missing = NEEDS.filter((k) => !text(raw?.[k]));
      if (missing.length) { notes.push(`${by}, idea ${n + 1}${text(raw?.name) ? ` ("${text(raw.name)}")` : ''}: left out, it has no ${missing.join(', ')}`); continue; }
      const idea = { by, ...Object.fromEntries(NEEDS.map((k) => [k, text(raw[k])])), gives_up: text(raw.gives_up) || null, lens: lensOf(raw)?.id ?? (text(raw.lens) || null) };
      if (words(idea.mental_model) > 12) notes.push(`${by}, "${idea.name}": the mental model is ${words(idea.mental_model)} words (at most 12)`);
      if (ideas.some((i) => key(i) === key(idea))) { notes.push(`${by}, "${idea.name}": left out, the same writer has it twice`); continue; }
      ideas.push({ id: known.get(key(idea)) ?? `i${String(++last).padStart(2, '0')}`, ...idea });
    }
    if (!ideas.some((i) => i.by === by)) broken.push({ by, why: 'none of its ideas can be used' });
  }
  const twins = ideas.flatMap((a, i) => ideas.slice(i + 1).filter((b) => alike(a.mental_model, b.mental_model) >= SAME).map((b) => [a, b]));
  writeJson(POOL, { ideas });
  console.log(`${ideas.length} idea(s) from ${files.length - broken.length} of ${files.length} writer(s) in ${rel(POOL)}.`);
  if (notes.length) console.log(`Worth knowing:\n  ${notes.join('\n  ')}`);
  if (twins.length) console.log(`Nearly the same way of thinking (the picker should put each pair in one group):\n  ${twins.map(([a, b]) => `${a.id} "${a.mental_model}" and ${b.id} "${b.mental_model}"`).join('\n  ')}`);
  if (broken.length) {
    console.log(`Couldn't use ${broken.length} file(s):\n  ${broken.map((b) => `${b.by}: ${b.why}`).join('\n  ')}\nRun those again: node tools/jobs.mjs ideas --only ${broken.map((b) => b.by).join(',')}`);
    process.exitCode = 1;
  } else console.log('Next: node tools/jobs.mjs pick-different');
} else if (cmd === 'chosen') {
  const want = Number(countFlag ?? CONFIG.stages?.F0?.first ?? TRACK.first);
  const problems = [];
  let doc = {};
  if (!existsSync(POOL)) { console.error('No stages/ideas/pool.json. Run node tools/ideas.mjs collect first.'); process.exit(1); }
  if (!existsSync(CHOSEN)) { console.error('No stages/ideas/chosen.json. Run node tools/jobs.mjs pick-different first.'); process.exit(1); }
  try { doc = parseLooseJson(readFileSync(CHOSEN, 'utf8')); } catch (e) { problems.push(`chosen.json is not JSON: ${e.message}`); }
  const pool = new Map((readJson(POOL).ideas ?? []).map((i) => [i.id, i]));
  const groups = Array.isArray(doc.groups) ? doc.groups : [];
  const chosen = Array.isArray(doc.chosen) ? doc.chosen : [];
  if (!problems.length) {
    if (!groups.length) problems.push('"groups" is missing or empty');
    if (chosen.length !== want) problems.push(`"chosen" has ${chosen.length} idea(s), not ${want}`);
    const home = new Map();
    for (const [n, g] of groups.entries()) for (const id of Array.isArray(g?.ideas) ? g.ideas : []) {
      const name = g.name ?? `group ${n + 1}`;
      if (!pool.has(id)) problems.push(`group "${name}" lists ${id}, which is not in the pool`);
      if (home.has(id)) problems.push(`${id} is in two groups: "${groups[home.get(id)].name}" and "${name}"`);
      else home.set(id, n);
    }
    const seen = { ids: new Set(), slugs: new Set(), groups: new Map() };
    for (const c of chosen) {
      const id = c?.id;
      if (!pool.has(id)) { problems.push(`chosen idea ${id ?? '(no id)'} is not in the pool`); continue; }
      if (seen.ids.has(id)) problems.push(`${id} is chosen twice`);
      seen.ids.add(id);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug ?? '')) problems.push(`${id}: slug "${c.slug ?? ''}" is not lowercase words joined by hyphens`);
      else if (seen.slugs.has(c.slug)) problems.push(`${id}: slug "${c.slug}" is used twice`);
      seen.slugs.add(c.slug);
      if (!text(c.name)) problems.push(`${id}: no name`);
      if (!home.has(id)) { problems.push(`${id} is chosen but is in no group`); continue; }
      const g = home.get(id);
      if (seen.groups.has(g)) problems.push(`${seen.groups.get(g)} and ${id} are both from "${groups[g].name}": choose from different groups`);
      else seen.groups.set(g, id);
    }
    const loose = [...pool.keys()].filter((id) => !home.has(id));
    if (loose.length) problems.push(`in no group: ${loose.join(', ')}`);
  }
  if (problems.length) {
    console.log(`The choice doesn't fit:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  writeJson(CHOSEN, doc);
  console.log(`${chosen.length} ideas from ${groups.length} groups:\n  ${chosen.map((c) => `${c.name}: ${pool.get(c.id).mental_model}`).join('\n  ')}\nNext: node tools/jobs.mjs draw-ideas`);
} else {
  console.error('usage: ideas.mjs collect | chosen [--count N]');
  process.exit(2);
}
