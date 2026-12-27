// Turn one step of the loop into run files: Claude tasks for workflows/claude-batch.js (at most 10 per
// file) and CLI family jobs for tools/family-batch.mjs.
//
// The loop:
//   node tools/jobs.mjs probes [--count 4]
//   node tools/jobs.mjs scout [--mode paradigm|deep] [--areas a,b] [--collection <id>]
//   node tools/jobs.mjs ideas [--count 36] [--only w1,w2]          many written ideas, a few per writer
//   node tools/jobs.mjs pick-different [--count 4]                 one judge groups them and chooses the most different
//   node tools/jobs.mjs draw-ideas [--only id,id]                  each chosen idea, drawn by an agent that sees no other
//   node tools/jobs.mjs next-four gate-1 [--force]                 four more, from what the owner said
//   node tools/jobs.mjs build-sculpt gate-1 [--only id,id]
//   node tools/jobs.mjs riffs <gateId> <optionSetId>               one job per version of a doubt (after live.mjs options)
//   node tools/jobs.mjs subtract sculpt gate-live [--only id,id]
//   node tools/jobs.mjs build-harden gate-live [--from sculpt] [--only id]
//   node tools/jobs.mjs one-check harden [--only id]
//   node tools/jobs.mjs fix-defects harden [--severities high,med] [--only id]
//   node tools/jobs.mjs bugs harden [--only id]                    no agents: writes bugs.json, what can wait
//   node tools/jobs.mjs handoff <id> [--from harden]
//   node tools/jobs.mjs craft-fix <stage|dir> [--round N] [--only id,id]
//   node tools/jobs.mjs verify stages/runs/<name>.claude-<n>.json
//
// Extras (runbook/extras.md):
//   node tools/jobs.mjs generate-F0
//   node tools/jobs.mjs audit <stage> <reviewDir>
//   node tools/jobs.mjs critic <reviewDir> [--critics a,b]
//   node tools/jobs.mjs synthesize <reviewDir> [--keep N]
//   node tools/jobs.mjs variations <stage> <gateId> [--only id,id] [--count 3] [--force]
//   node tools/jobs.mjs walks <stage> [--by-persona|--per-scenario] [--scenarios 1,2|all] [--viewports desktop,phone] [--force]
//   node tools/jobs.mjs interrogate <stage>
//   node tools/jobs.mjs reproduce <stage>
//   node tools/jobs.mjs reality-check <id> [--from harden]
//   node tools/jobs.mjs visual-directions <id> [--from harden] [--count 3]
//   node tools/jobs.mjs port <id> [--from harden] [--visual <gateId>]
//   node tools/jobs.mjs polish-parallel <id> [--takes 3] [--rivals]
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  AGENT_PREFIX, CHOSEN, CONFIG, EXTRAS, FAMILIES, LAB, POOL, TRACK, VIEWPORTS,
  activeCritics, activeLenses, alike, allLenses, chosenConcepts, conceptId, concepts, ensureDir, familyOr, heroScenarios,
  lensOf, nthFamily, nthOther, parseLooseJson, readJson, rel, roleFor, scenarios, scenariosByPerson, writeJson,
} from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const bool = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };

const collection = flag('--collection', CONFIG.references?.collection_id ?? null);
const modeFlag = flag('--mode', 'paradigm');
const areasFlag = flag('--areas');
const keepFlag = flag('--keep');
const familyFlag = flag('--family');
const scenarioFlag = flag('--scenarios');
const viewportFlag = flag('--viewports');
const fromFlag = flag('--from');
const visualGateFlag = flag('--visual');
const roundFlag = flag('--round');
const only = flag('--only');
const criticsFlag = flag('--critics');
const severitiesFlag = flag('--severities');
const countFlag = flag('--count');
const takesFlag = flag('--takes');
const forceFlag = bool('--force');
const perScenarioFlag = bool('--per-scenario');
const byPersonaFlag = bool('--by-persona') || !perScenarioFlag;
const rivalsFlag = bool('--rivals');

const [task, a1, a2] = argv;
const L = (p) => join(LAB, p);
const RUNS = ensureDir(L('stages/runs'));
const NAME = CONFIG.name ?? 'the product';
const NO_WRITE = 'You cannot write files in this sandbox. Return the JSON object as your final message and nothing else; the lab saves it to OUT_FILE for you.';
const NO_WRITE_MD = 'You cannot write files in this sandbox. Return the markdown as your final message and nothing else; the lab saves it to OUT_FILE for you.';
const cliPrompt = (promptFile, values, extra = '') => [
  `You are one agent in a design lab at ${LAB}, designing ${NAME}. Read ${LAB}/AGENTS.md first and follow it. Then read ${LAB}/prompts/${promptFile} and follow it exactly.`,
  '', 'Values for this task:', `LAB=${LAB}`, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), '', extra,
].join('\n');

if (familyFlag && !FAMILIES[familyFlag]) throw new Error(`The ${familyFlag} family is not on in lab.json "families" (on: ${Object.keys(FAMILIES).join(', ')}).`);
const pick = (dflt) => familyOr(familyFlag ?? dflt);

const claude = [];
const cli = [];
const after = []; // what to run once these jobs are done, when the runbook can't know the ids
const OURS = new Set(['builder.json', 'idea.json']); // written here, before an agent starts: no proof of work
let name = task;

if (task === 'verify') {
  if (!a1) throw new Error('usage: node tools/jobs.mjs verify stages/runs/<name>.claude-<n>.json');
  const runFile = resolve(a1);
  const run = readJson(runFile);
  const since = run.made ? Date.parse(run.made) : 0;
  const fresh = (p, depth = 0) => {
    if (!existsSync(p)) return false;
    const st = statSync(p);
    if (st.isFile()) return !OURS.has(basename(p)) && st.size > 0 && st.mtimeMs >= since;
    if (depth > 3) return false;
    return readdirSync(p).some((f) => !f.startsWith('.') && !OURS.has(f) && fresh(join(p, f), depth + 1));
  };
  const missing = run.tasks.filter((t) => t.expect && !fresh(t.expect));
  const unchecked = run.tasks.filter((t) => !t.expect).length;
  if (!missing.length) {
    console.log(`${basename(runFile)}: all ${run.tasks.length - unchecked} checked task(s) wrote their output${unchecked ? ` (${unchecked} with nothing to check)` : ''}.`);
    process.exit(0);
  }
  const retry = /\.claude-(\d+)\.json$/.test(runFile)
    ? runFile.replace(/\.claude-(\d+)\.json$/, '.retry-$1.claude-1.json')
    : runFile.endsWith('.json')
      ? runFile.replace(/\.json$/, '.retry-1.json')
      : `${runFile}.retry-1.json`;
  writeJson(retry, { ...run, run: `${run.run} retry`, count: missing.length, made: new Date().toISOString(), tasks: missing });
  console.log(`${basename(runFile)}: ${missing.length} task(s) left no new output:`);
  for (const t of missing) console.log(`  - ${t.label}: nothing new at ${relative(LAB, t.expect)}`);
  console.log(`Run them again: Workflow  scriptPath=${LAB}/workflows/claude-batch.js  args=<the JSON in ${relative(LAB, retry)}>`);
  process.exit(1);
}

function push({ family, label, promptFile, values, schema, effort, dir, out, images, imageNote, mode, expect }) {
  if (family !== 'claude') {
    const m = mode ?? 'judge';
    const extra = m === 'judge' ? (out.endsWith('.md') ? NO_WRITE_MD : NO_WRITE) : '';
    cli.push({ family, mode: m, dir, out, images, ...(imageNote ? { image_note: imageNote } : {}), ...(effort ? { effort } : {}), label: `${label} (${family})`, prompt: cliPrompt(promptFile, values, extra) });
  } else {
    const agent = roleFor(promptFile);
    const exp = expect ?? values.OUT_FILE ?? values.OUT_DIR ?? (values.OUT_BASE ? `${values.OUT_BASE}.md` : null) ?? (out && !basename(out).startsWith('.cli-') ? out : dir) ?? null;
    claude.push({ label, prompt_file: promptFile, values, ...(agent ? { agent } : {}), ...(schema ? { schema } : {}), ...(effort ? { effort } : {}), ...(exp ? { expect: exp } : {}) });
  }
}

function gateRecord(gateId) {
  const p = L(`stages/gates/${gateId}.json`);
  if (!existsSync(p)) throw new Error(`no ${gateId} record. Run tools/gate.mjs record first.`);
  return readJson(p);
}
const kept = (g) => [...(g.kept ?? []), ...(g.nudged ?? [])].map((d) => d.id);
const liveOf = (gateId) => { const p = L(`stages/live/${gateId}/live.json`); return existsSync(p) ? readJson(p) : null; };
// What goes on from a gate: what the record keeps. The live rounds may never be recorded, or be recorded with
// no word on the prototype itself: then it is the one they are about.
function goesOn(gateId) {
  const live = liveOf(gateId);
  const recorded = existsSync(L(`stages/gates/${gateId}.json`));
  const ids = recorded || !live || live.mode === 'ideas' ? kept(gateRecord(gateId)) : [];
  if (ids.length) return ids;
  if (live && live.mode !== 'ideas') return live.targets.map((t) => t.id);
  throw new Error(`${gateId} is recorded, but nothing in it is picked. Look at stages/gates/${gateId}.json, and record it again.`);
}
const harden3 = (dir) => { try { return !!readJson(join(dir, 'builder.json')).gate; } catch { return false; } };
const orNone = (path) => (existsSync(L(path)) ? L(path) : 'none');
const RULES_FILE = orNone('stages/rules.json');
const recordFile = (gateId) => orNone(`stages/live/${gateId}/record.md`);
const gateFile = (gateId) => orNone(`stages/gates/${gateId}.json`);
// Parts kept from other concepts: gate.mjs record writes them, the orchestrator adds what it misses.
const grafts = (gateId) => { const p = L(`stages/gates/${gateId}.grafts.json`); return existsSync(p) ? readJson(p) : {}; };
const axesFile = (gateId) => { const p = L(`stages/gates/${gateId}.axes.json`); return existsSync(p) ? p : 'none'; };
const keyImages = (dir, max = 24) => {
  const manifest = join(dir, 'captures/manifest.json');
  if (!existsSync(manifest)) return [];
  const meta = existsSync(join(dir, 'meta.json')) ? readJson(join(dir, 'meta.json')) : {};
  const keys = new Set(meta.key_states ?? meta.key_frames ?? []);
  const all = readJson(manifest).filter((c) => c.theme !== 'dark' && !c.profile);
  const picked = keys.size ? all.filter((c) => keys.has(c.id) || c.id.includes('edge-')) : all;
  return (picked.length ? picked : all).slice(0, max).map((c) => L(c.file));
};
const prototypes = (stage) => {
  const base = L(`stages/${stage}`);
  if (!existsSync(base)) return [];
  return readdirSync(base).filter((d) => existsSync(join(base, d, 'app/index.html'))).sort();
};
// The one check's answer, or null when it hasn't run. An answer that can't be read must not pass for a clean one.
const oneCheck = (dir) => {
  const p = join(dir, 'one-check.json');
  if (!existsSync(p)) return null;
  let doc;
  try { doc = parseLooseJson(readFileSync(p, 'utf8')); } catch (e) { throw new Error(`${rel(p)} is not JSON (${e.message}). Run the check again.`); }
  return { ...doc, would_change_mind: doc.would_change_mind ?? [], can_wait: doc.can_wait ?? [] };
};
const onlySet = only ? new Set(only.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const fileUrl = (dir) => pathToFileURL(join(dir, 'app/index.html')).href;
const safeSlug = (s) => String(s ?? '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

// One concept, drawn by an agent that is handed its own idea and nothing of the others. idea.json also tells
// the tools where a concept came from (its set, its role, the craft rules its lens is let off).
function drawJob({ id, set, role, idea = null, from = null, family: wanted, brief = null }) {
  const out = ensureDir(L(`stages/F0/${id}`));
  const family = pick(wanted);
  const own = idea ? (({ by, ...rest }) => rest)(idea) : {};
  const exempt = idea ? lensOf(idea)?.craft_exemptions ?? [] : [...new Set((from ?? []).flatMap((x) => concepts().find((c) => c.id === x)?.idea?.craft_exemptions ?? []))];
  writeJson(join(out, 'idea.json'), { ...own, set, role, ...(from ? { from } : {}), craft_exemptions: exempt });
  push({
    family, label: `draw ${id}`, promptFile: 'draw-idea.md', effort: 'high',
    values: {
      DIRECTION_ID: id, IDEA_FILE: idea ? join(out, 'idea.json') : 'none', SET: String(set), ROLE: role, BRIEF: brief ?? 'none',
      RULES_FILE, CRAFT_EXEMPTIONS: JSON.stringify(exempt), FAMILY: family, OUT_DIR: out,
    },
    mode: 'work', dir: out, out: join(out, '.cli-final.md'), expect: join(out, 'meta.json'),
  });
}

// What the owner made of each concept, read from the live record, the notes not in it yet, and the pick.
const LIKES = /\b(love|like|great|good|keep|nice|yes|prefer|favou?rite|works well|best|perfect)\b/i;
const NOT = /\b(don'?t|do not|not|never|no longer|isn'?t|doesn'?t|less|hate|dislike|worst|drop|scrap|lose)\b/i;
function reactions(gateId, drawn) {
  const live = liveOf(gateId) ?? {};
  const fbPath = L(`stages/gates/${gateId}.feedback.json`);
  const fb = existsSync(fbPath) ? readJson(fbPath) : {};
  const gate = existsSync(L(`board/gates/${gateId}/gate.json`)) ? readJson(L(`board/gates/${gateId}/gate.json`)) : {};
  const notes = new Map((fb.notes ?? []).map((n) => [n.id, n]));
  const partOf = (a) => {
    const p = a?.part ? gate.items?.find((i) => i.id === a.direction)?.parts?.find((x) => x.id === a.part) : null;
    return p?.name ?? a?.part ?? a?.element?.label ?? null;
  };
  const say = (note, e) => {
    const a = note?.about ?? {};
    return {
      on: e?.reach === 'everywhere' || e?.intent === 'fact' ? null : e?.target ?? a.direction ?? null, said: e?.said ?? (note?.text ?? '').trim(), ...(e?.heard ? { heard: e.heard } : {}),
      ...(e?.answer ? { answer: e.answer } : {}), ...(e?.intent ? { intent: e.intent } : {}), ...(note?.kind && note.kind !== 'note' ? { kind: note.kind } : {}),
      ...(partOf(a) ? { part: partOf(a) } : {}), ...(e?.screens?.length ? { screens: e.screens } : a.frame ? { screens: [a.frame] } : {}), ...(note?.crop ? { crop: note.crop } : {}),
    };
  };
  const entries = (live.entries ?? []).filter((e) => e.source === 'owner' && e.status !== 'undone' && !e.dropped && !e.replaced_by && !['stop_asking', 'undo'].includes(e.intent));
  const read = new Set((live.entries ?? []).flatMap((e) => e.notes ?? []));
  const all = [
    ...entries.map((e) => say(notes.get(e.notes?.[0]), e)),
    ...[...notes.values()].filter((n) => !read.has(n.id) && !n.about?.question && ((n.text ?? '').trim() || (n.kind && n.kind !== 'note'))).map((n) => say(n, null)),
  ];
  const worth = (r) => {
    if (r.intent === 'keep' || r.intent === 'approve') return 3;
    if (r.kind === 'variations') return 2;
    if (r.kind === 'remove') return -2;
    if (['change', 'doubt', 'question', 'rule'].includes(r.intent)) return 0.5; // "I like it, but…" is about the but
    if (r.kind === 'keep') return 3;
    if (LIKES.test(r.said) && !NOT.test(r.said)) return 2;
    if (NOT.test(r.said) && /\b(hate|dislike|worst|scrap|drop)\b/i.test(r.said)) return -2;
    return 0.5; // they took the trouble to say what to change
  };
  for (const r of all) r.worth = worth(r);
  const praise = (r) => r.worth >= 2 && r.kind !== 'variations';
  // What didn't work for them. Facts are true whatever is drawn, so they aren't something to avoid.
  const trouble = (r) => !praise(r) && !['fact', 'answer'].includes(r.intent);
  const picked = (fb.picks ?? []).find((p) => p.pair === 'direction')?.pick ?? null;
  // How good a start a concept is: a part they kept, praise, nothing against it, and only then one they criticised.
  const rank = (mine, pick) => (mine.some((r) => praise(r) && r.worth === 3 && r.part) ? 0 : pick || mine.some(praise) ? 1 : mine.some(trouble) ? 3 : 2);
  const by = new Map(drawn.map((c) => {
    const mine = all.filter((r) => r.on === c.id);
    return [c.id, { mine, score: mine.reduce((n, r) => n + r.worth, 0) + (picked === c.id ? 5 : 0), liked: mine.filter((r) => r.worth >= 2), trouble: mine.filter(trouble), rank: rank(mine, picked === c.id) }];
  }));
  return { by, picked, everywhere: all.filter((r) => !r.on), avoid: all.filter(trouble), keep: (live.dont_undo ?? []).map((d) => d.text) };
}

// The next four: two build on what the owner liked, one combines the parts they liked, and one ignores all of it.
function planNext(gateId, drawn) {
  const { by, picked, everywhere, avoid: against, keep } = reactions(gateId, drawn);
  const nameOf = (c) => c.meta?.name ?? c.idea?.name ?? c.id;
  const slugOf = (c) => c.id.replace(/^f0-\d+-/, '');
  const plain = (list) => list.map(({ worth, on, answer, ...r }) => r);
  // For the three that listen: what didn't work for them in any concept, and what the lab promised about it.
  const avoid = against.map(({ worth, on, ...r }) => { const c = on && drawn.find((x) => x.id === on); return { concept: c ? nameOf(c) : null, ...r }; });
  const avoid_means = 'What gave them trouble, in any concept. Solve the reason behind each one here too. An answer is what the owner was told about it: make it true.';
  const ranked = drawn.map((c, i) => ({ c, i, ...by.get(c.id) })).sort((a, b) => b.score - a.score || a.i - b.i);
  const liked = ranked.filter((r) => r.liked.length || r.c.id === picked);
  const exists = drawn.map((c) => ({ name: nameOf(c), what: c.meta?.one_liner ?? c.idea?.mental_model ?? null }));
  // With little to go on, the least disliked stand in; with one favourite, it is taken in two directions.
  const best = [...ranked].sort((a, b) => a.rank - b.rank); // the order above, within each rank
  const second = best.find((r) => r !== liked[0] && r.rank < 2) ?? liked[1] ?? liked[0];
  const bases = liked.length ? [liked[0], second] : [best[0], best[1] ?? best[0]];
  const disliked = (r) => (r.rank === 3 ? { disliked: plain(r.trouble) } : {});
  const twice = bases[0] === bases[1];
  const signal = liked.length ? 'clear' : 'thin';
  const jobs = bases.map((b, i) => ({
    role: 'builds_on', slug: `more-${slugOf(b.c)}${twice && i ? '-2' : ''}`, from: [b.c.id],
    brief: {
      signal, base: { id: b.c.id, name: nameOf(b.c), dir: rel(b.c.dir), ...disliked(b) },
      angle: twice && i ? 'Keep what they liked, and find another way around everything they did not.' : 'Take what they liked as far as it will go.',
      reactions: plain(b.mine), everywhere: plain(everywhere), avoid, avoid_means, dont_undo: keep, exists,
    },
  }));
  const pieces = (r) => r.liked.filter((x) => x.part || x.screens).length;
  const partners = best.filter((r) => r !== liked[0]).sort((a, b) => a.rank - b.rank || (a.rank < 2 ? pieces(b) - pieces(a) : 0));
  const mix = [...liked.slice(0, 1), ...partners].slice(0, Math.max(2, Math.min(3, liked.length)));
  jobs.push({
    role: 'combines', slug: 'combined', from: mix.map((r) => r.c.id),
    brief: { signal: liked.length > 1 ? 'clear' : 'thin', combine: mix.map((r) => ({ id: r.c.id, name: nameOf(r.c), dir: rel(r.c.dir), liked: plain(r.liked), ...disliked(r) })), everywhere: plain(everywhere), avoid, avoid_means, dont_undo: keep, exists },
  });
  // The one that ignores: an idea nobody drew, from a group nothing drawn came from, as unlike the rest as the pool has.
  const pool = existsSync(POOL) ? readJson(POOL).ideas ?? [] : [];
  let groups = [];
  try { groups = parseLooseJson(readFileSync(CHOSEN, 'utf8')).groups ?? []; } catch { /* a lab from before the pool */ }
  const used = new Set([...drawn.map((c) => c.idea?.id), ...chosenConcepts().map((c) => c.idea)].filter(Boolean));
  const seen = new Set(groups.filter((g) => g.ideas?.some((id) => used.has(id))).flatMap((g) => g.ideas));
  const thoughts = [...pool.filter((i) => used.has(i.id)).map((i) => i.mental_model), ...exists.map((x) => x.what)].filter(Boolean);
  const nearest = (i) => Math.max(0, ...thoughts.map((t) => alike(i.mental_model, t)));
  const free = pool.filter((i) => !used.has(i.id));
  const fresh = free.filter((i) => !seen.has(i.id));
  let idea = [...(fresh.length ? fresh : free)].sort((a, b) => nearest(a) - nearest(b))[0] ?? null;
  if (!idea) {
    // No pool (every idea was drawn from a lens): a lens nothing was drawn from.
    const lens = allLenses().find((l) => !drawn.some((c) => c.id === l.id || c.idea?.lens === l.id)) ?? allLenses()[0];
    idea = { id: null, name: lens.name, thesis: lens.force, mental_model: lens.stance, first_screen: null, gives_up: null, lens: lens.id };
  }
  const slug = String(idea.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-').filter(Boolean).slice(0, 4).join('-') || 'different';
  jobs.push({ role: 'ignores', slug, idea, brief: { exists } });
  return jobs;
}

if (task === 'probes') {
  const count = Math.max(2, Number(countFlag ?? CONFIG.stages?.probes?.count ?? 4));
  const angles = [
    { id: 'probe-01-minimal', angle: 'Smallest possible scope: solve only the single sharpest moment in P1 with almost no chrome or settings.' },
    { id: 'probe-02-workflow', angle: 'Opinionated end-to-end flow: guide the primary person step by step from trigger to done.' },
    { id: 'probe-03-power', angle: 'Dense daily workspace: everything visible at once for a power user handling high volume.' },
    { id: 'probe-04-delegated', angle: 'Automated / delegated first: the system drafts or triages up front and the person reviews and overrides.' },
  ].slice(0, count);
  angles.forEach((a, i) => {
    const out = ensureDir(L(`stages/probes/${a.id}`));
    const family = pick(nthFamily(i));
    push({ family, label: `probe ${a.id}`, promptFile: 'framing-probe.md', effort: 'low', values: { PROBE_ID: a.id, ANGLE: a.angle, FAMILY: family, OUT_DIR: out }, mode: 'work', dir: out, out: join(out, '.cli-final.md') });
  });
} else if (task === 'scout') {
  const source = CONFIG.references?.source ?? 'web';
  if (source === 'mobbin' && !collection) throw new Error('--collection <id> is required for Mobbin');
  const want = areasFlag ? new Set(areasFlag.split(',').map((s) => s.trim()).filter(Boolean)) : null;
  const areas = (readJson(L('references/areas.json')).areas ?? []).filter((a) => !want || want.has(a.id));
  name = `scout-${modeFlag}`;
  for (const area of areas) {
    const outDir = ensureDir(L(`references/${area.id}`));
    push({
      family: 'claude',
      label: `scout ${area.id} (${modeFlag})`,
      promptFile: 'scout.md',
      values: {
        AREA: area.id, QUESTION: area.question, MODE: modeFlag, SOURCE: source,
        COLLECTION_ID: collection ?? 'none', INTENT: CONFIG.references?.intent ?? `Collect reference UI for ${NAME}.`,
        OUT_DIR: outDir,
      },
      expect: join(outDir, 'INDEX.md'),
    });
  }
} else if (task === 'ideas') {
  const lenses = allLenses().filter((l) => !l.off);
  if (!lenses.length) throw new Error('lenses.json has no lenses. Copy it from the engine library.');
  const writers = Math.min(TRACK.writers, lenses.length);
  const total = Math.max(writers, Number(countFlag ?? CONFIG.stages?.F0?.ideas ?? TRACK.ideas));
  ensureDir(L('stages/ideas'));
  for (let i = 0; i < writers; i++) {
    const id = `w${i + 1}`;
    if (onlySet && !onlySet.has(id)) continue;
    // Dealt out like cards: lenses of one kind sit together in the file, so every writer gets a mix.
    const bundle = lenses.filter((_, n) => n % writers === i).map(({ id, name, stance, force }) => ({ id, name, stance, force }));
    const out = L(`stages/ideas/${id}.json`);
    rmSync(`${out}.done`, { force: true });
    push({
      family: pick(nthFamily(i)), label: `ideas ${id}`, promptFile: 'ideas.md', effort: 'high',
      values: { WRITER: id, LENSES: JSON.stringify(bundle), COUNT: String(Math.ceil((total - i) / writers)), OUT_FILE: out },
      dir: L('stages/ideas'), out, images: [],
    });
  }
  after.push('node tools/ideas.mjs collect');
} else if (task === 'pick-different') {
  if (!existsSync(POOL)) throw new Error('no stages/ideas/pool.json. Run node tools/ideas.mjs collect first.');
  const count = Number(countFlag ?? CONFIG.stages?.F0?.first ?? TRACK.first);
  rmSync(`${CHOSEN}.done`, { force: true });
  push({
    family: pick('claude'), label: 'pick the most different ideas', promptFile: 'pick-different.md', effort: 'high',
    values: { POOL, COUNT: String(count), OUT_FILE: CHOSEN }, dir: dirname(CHOSEN), out: CHOSEN, images: [],
  });
  after.push(`node tools/ideas.mjs chosen${countFlag ? ` --count ${count}` : ''}`);
} else if (task === 'draw-ideas') {
  const chosen = chosenConcepts();
  if (!chosen.length || !existsSync(POOL)) throw new Error('nothing is chosen yet. Run node tools/jobs.mjs pick-different, then node tools/ideas.mjs chosen.');
  const pool = new Map(readJson(POOL).ideas.map((i) => [i.id, i]));
  chosen.forEach((c, i) => {
    if (onlySet && !onlySet.has(c.id)) return;
    if (!pool.has(c.idea)) throw new Error(`${c.idea} is not in the pool. Run node tools/ideas.mjs chosen: it lists what is wrong.`);
    drawJob({ id: c.id, set: 1, role: 'first', idea: { ...pool.get(c.idea), name: c.name }, family: nthFamily(i) });
  });
} else if (task === 'next-four') {
  if (!a1) throw new Error('usage: jobs.mjs next-four <gateId> [--force]');
  name = `next-four-${a1}`;
  const drawn = concepts().filter((c) => c.drawn || c.meta);
  if (!drawn.length) throw new Error('no concepts are drawn yet. Run node tools/jobs.mjs draw-ideas first.');
  const second = drawn.filter((c) => c.idea?.set === 2);
  if (second.length && !forceFlag) throw new Error(`the next four are already drawn (${second.map((c) => c.id).join(', ')}). Pass --force for four more.`);
  // Left from a run that never drew anything: these four take their numbers.
  for (const c of concepts()) if (c.idea?.set === 2 && !c.drawn && !c.meta) rmSync(c.dir, { recursive: true });
  const plan = planNext(a1, drawn);
  let n = Math.max(...drawn.map((c) => Number(c.id.match(/^f0-(\d+)/)?.[1] ?? 0)));
  const ids = plan.map((job, i) => {
    const id = conceptId(++n, job.slug);
    const brief = L(`stages/live/${a1}/briefs/next-${id}.json`);
    writeJson(brief, { id, role: job.role, set: 2, ...job.brief });
    drawJob({ id, set: 2, role: job.role, idea: job.idea, from: job.from, family: nthFamily(i), brief });
    return id;
  });
  const all = ids.join(',');
  console.log(`Next four: ${ids.join(' ')}`);
  after.push(`node tools/pipeline.mjs post-build F0 --only ${all}`, `node tools/gate.mjs add ${a1} --only ${all} --set 2`, `node tools/live.mjs start ${a1} --mode ideas --dir stages/F0`);
} else if (task === 'riffs') {
  if (!a1 || !a2) throw new Error('usage: jobs.mjs riffs <gateId> <optionSetId>');
  const brief = L(`stages/live/${a1}/briefs/${a2}.json`);
  if (!existsSync(brief)) throw new Error(`no brief at ${rel(brief)}. Run node tools/live.mjs options ${a1} <entry> first.`);
  name = `riffs-${a1}-${a2}`;
  (readJson(brief).options ?? []).forEach((o, i) => {
    if (onlySet && !onlySet.has(o.key)) return;
    const out = ensureDir(resolve(LAB, o.dir));
    const family = pick(nthFamily(i));
    writeJson(join(out, 'builder.json'), { stage: 'live', family });
    push({
      family, label: `version ${o.key} of ${a2}`, promptFile: 'live-riff.md', effort: 'high',
      values: { GATE_ID: a1, BRIEF: brief, KEY: o.key, FAMILY: family, OUT_DIR: out },
      mode: 'work', dir: out, out: join(out, '.cli-final.md'), expect: join(out, 'option.json'),
    });
  });
  after.push(`node tools/live.mjs options-ready ${a1} ${a2}`);
} else if (task === 'generate-F0') {
  activeLenses().forEach((lens, i) => {
    const out = ensureDir(L(`stages/F0/${lens.id}`));
    const family = pick(FAMILIES[lens.family] ? lens.family : nthFamily(i));
    push({
      family, label: `generate ${lens.id}`, promptFile: 'generate-F0.md', effort: 'medium',
      values: { DIRECTION_ID: lens.id, FAMILY: family, CRAFT_EXEMPTIONS: JSON.stringify(lens.craft_exemptions ?? []), OUT_DIR: out },
      mode: 'work', dir: out, out: join(out, '.cli-final.md'),
    });
  });
} else if (task === 'audit') {
  const [stage, reviewArg] = [a1, a2];
  if (!stage || !reviewArg) throw new Error('usage: jobs.mjs audit <stage> <reviewDir>');
  const reviewDir = resolve(LAB, reviewArg);
  const review = readJson(join(reviewDir, 'review.json'));
  const auditsDir = ensureDir(join(reviewDir, 'audits'));
  name = `audit-${stage}`;
  review.directions.filter((d) => !d.rival && (!onlySet || onlySet.has(d.id))).forEach((d, i) => {
    const dir = L(d.dir);
    const out = join(auditsDir, `${d.id}.json`);
    push({
      family: pick(nthFamily(i)), label: `audit ${d.id}`, promptFile: 'audit.md', effort: 'medium',
      values: { STAGE: stage, DIRECTION_ID: d.id, DIR: dir, OUT_FILE: out },
      dir, out, images: keyImages(dir, 16),
    });
  });
} else if (task === 'critic') {
  if (!a1) throw new Error('usage: jobs.mjs critic <reviewDir> [--critics a,b]');
  const reviewDir = resolve(LAB, a1);
  const review = readJson(join(reviewDir, 'review.json'));
  const critics = criticsFlag ? criticsFlag.split(',').map((s) => s.trim()).filter(Boolean) : activeCritics();
  const outDir = ensureDir(join(reviewDir, 'critics'));
  name = `critic-${review.stage}`;
  critics.forEach((lens, i) => {
    const out = join(outDir, `${lens}.json`);
    push({
      family: pick(nthFamily(i)), label: `critic ${lens}`, promptFile: 'critic.md', effort: 'high',
      values: { STAGE: review.stage, CRITIC: lens, PACK_DIR: join(reviewDir, 'pack'), OUT_FILE: out },
      dir: join(reviewDir, 'pack'), out,
    });
  });
} else if (task === 'synthesize') {
  if (!a1) throw new Error('usage: jobs.mjs synthesize <reviewDir> [--keep N]');
  const reviewDir = resolve(LAB, a1);
  const review = readJson(join(reviewDir, 'review.json'));
  const keepVal = keepFlag ?? String(CONFIG.stages?.[review.stage]?.keep ?? TRACK.keep?.[review.stage] ?? (review.stage === 'F0' ? 2 : 1));
  name = `synthesize-${review.stage}`;
  push({
    family: pick('claude'), label: `synthesize ${review.stage}`, promptFile: 'synthesize.md', effort: 'medium',
    values: { STAGE: review.stage, REVIEW_DIR: reviewDir, KEEP: keepVal },
    mode: 'work', dir: reviewDir, out: join(reviewDir, '.cli-synthesis.md'), expect: join(reviewDir, 'synthesis.json'),
  });
} else if (task === 'build-sculpt') {
  const gateId = a1;
  if (!gateId) throw new Error('usage: jobs.mjs build-sculpt <gateId> [--only id,id]');
  name = 'build-sculpt';
  const g = grafts(gateId);
  const axes = axesFile(gateId);
  const ids = goesOn(gateId).filter((id) => !onlySet || onlySet.has(id));
  // Any family can build: one without a browser writes app/ and states.json, and pipeline.mjs captures it afterwards.
  ids.forEach((id, i) => {
    const out = ensureDir(L(`stages/sculpt/${id}`));
    const family = pick(nthFamily(i));
    writeJson(join(out, 'builder.json'), { stage: 'sculpt', family });
    push({
      family, label: `sculpt ${id}`, promptFile: 'build-sculpt.md', effort: 'high',
      values: {
        DIRECTION_ID: id, FAMILY: family, IN_DIR: L(`stages/F0/${id}`),
        GATE_FILE: L(`stages/gates/${gateId}.json`), GRAFTS: JSON.stringify(g[id] ?? []),
        AXES_FILE: axes, RULES_FILE, RECORD_FILE: recordFile(gateId), OUT_DIR: out,
      },
      mode: 'work', dir: out, out: join(out, '.cli-final.md'), expect: join(out, 'meta.json'),
    });
  });
} else if (task === 'variations') {
  const [stage, gateId] = [a1, a2];
  if (!stage || !gateId) throw new Error('usage: jobs.mjs variations <stage> <gateId> [--only id,id] [--count 3] [--force]');
  const fbPath = L(`stages/gates/${gateId}.feedback.json`);
  if (!existsSync(fbPath)) throw new Error(`no feedback at ${relative(LAB, fbPath)}`);
  const fb = readJson(fbPath);
  const gatePath = L(`board/gates/${gateId}/gate.json`);
  const gate = existsSync(gatePath) ? readJson(gatePath) : null;
  const fulfilled = forceFlag ? new Set() : new Set(gate?.fulfilled_notes ?? []);
  const count = Math.max(1, Number(countFlag ?? '3') || 3);
  const notes = fb.notes ?? [];
  const pending = notes.filter((n) => n?.kind === 'variations' && !fulfilled.has(n.id) && n.about?.direction && (!onlySet || onlySet.has(n.about.direction)));
  if (!pending.length) throw new Error(`no unfulfilled [variations] marks in ${gateId}`);

  const dirOf = (id) => {
    const it = gate?.items?.find((x) => x.kind === 'direction' && x.id === id);
    if (it?.dir && existsSync(L(it.dir))) return L(it.dir);
    return L(`stages/${stage}/${id}`);
  };

  name = `variations-${gateId}`;
  const byDir = new Map();
  for (const n of pending) { (byDir.has(n.about.direction) ? byDir.get(n.about.direction) : (byDir.set(n.about.direction, []), byDir.get(n.about.direction))).push(n); }
  const gateNote = notes.find((n) => n.id === 'gate')?.text?.trim() ?? '';
  let idx = 0;
  for (const [id, reqs] of byDir) {
    const dir = dirOf(id);
    if (!existsSync(dir)) throw new Error(`direction folder not found for ${id}: ${relative(LAB, dir)}`);
    const mode = existsSync(join(dir, 'app/index.html')) ? 'states' : 'frames';
    const existingSlots = existsSync(join(dir, 'captures/slots.json')) ? readJson(join(dir, 'captures/slots.json')) : [];
    const contextNotes = notes
      .filter((n) => n.id !== 'gate' && n.about?.direction === id && !reqs.includes(n) && ((n.text ?? '').trim() || (n.kind && n.kind !== 'note')))
      .map((n) => ({ id: n.id, ...(n.number ? { number: n.number } : {}), ...(n.kind ? { kind: n.kind } : {}), text: (n.text ?? '').trim(), about: n.about ?? {}, ...(n.crop ? { crop: n.crop } : {}) }));
    const briefPath = L(`stages/gates/${gateId}.variation-brief.${id}.json`);
    writeJson(briefPath, {
      gate: gateId, stage, direction: id, count, mode, gate_note: gateNote,
      requests: reqs.map((n) => ({ id: n.id, ...(n.number ? { number: n.number } : {}), text: (n.text ?? '').trim(), about: n.about ?? {}, ...(n.crop ? { crop: n.crop } : {}) })),
      context_notes: contextNotes, existing_slots: existingSlots, active_variants: fb.variants?.[id] ?? {},
    });
    const family = pick(nthFamily(idx++));
    push({
      family, label: `variations ${id} (${reqs.length})`, promptFile: 'build-variations.md', effort: 'high',
      values: { STAGE: stage, GATE_ID: gateId, DIRECTION_ID: id, DIR: dir, BRIEF_FILE: briefPath, MODE: mode, COUNT: String(count) },
      mode: 'work', dir, out: join(dir, '.cli-variations.md'),
    });
  }
  const varStatusPath = L(`stages/gates/${gateId}.variations.json`);
  if (existsSync(varStatusPath)) writeJson(varStatusPath, { ...readJson(varStatusPath), status: 'building', started_at: new Date().toISOString() });
} else if (task === 'subtract') {
  const [stage, gateId] = [a1, a2];
  if (!stage || !gateId) throw new Error('usage: jobs.mjs subtract <stage> <gateId> [--only id,id]');
  name = `subtract-${stage}`;
  for (const id of goesOn(gateId).filter((x) => !onlySet || onlySet.has(x))) {
    const dir = L(`stages/${stage}/${id}`);
    push({ family: pick('claude'), label: `subtract ${id}`, promptFile: 'subtract.md', effort: 'medium', values: { DIRECTION_ID: id, DIR: dir, GATE_FILE: gateFile(gateId), RULES_FILE, RECORD_FILE: recordFile(gateId) }, mode: 'work', dir, out: join(dir, '.cli-subtract.md'), expect: join(dir, 'cuts.md') });
  }
} else if (task === 'build-harden') {
  const gateId = a1;
  if (!gateId) throw new Error('usage: jobs.mjs build-harden <gateId> [--from sculpt] [--only id]');
  const fromStage = fromFlag ?? 'sculpt';
  const g = grafts(gateId);
  const ids = goesOn(gateId).filter((x) => !onlySet || onlySet.has(x));
  name = 'build-harden';
  const allPrev = existsSync(L(`stages/${fromStage}`)) ? readdirSync(L(`stages/${fromStage}`)).filter((d) => existsSync(L(`stages/${fromStage}/${d}/meta.json`))) : [];
  for (const id of ids) {
    // A lab from version 2 may have hardened this one before its live rounds: that build is no longer the design.
    const was = L(`stages/harden/${id}`);
    if (liveOf(gateId) && existsSync(join(was, 'app/index.html')) && !harden3(was)) {
      const aside = L(`stages/before-live/harden/${id}`);
      rmSync(aside, { recursive: true, force: true });
      ensureDir(dirname(aside));
      renameSync(was, aside);
      console.log(`${id}: the full prototype from before the live rounds is now in ${rel(aside)}.`);
    }
    const out = ensureDir(was);
    const family = pick('claude');
    writeJson(join(out, 'builder.json'), { stage: 'harden', family, base: id, gate: gateId });
    const others = allPrev.filter((x) => x !== id).map((x) => L(`stages/${fromStage}/${x}`)).join(',');
    push({
      family, label: `harden ${id}`, promptFile: 'build-harden.md', effort: 'high',
      values: {
        DIRECTION_ID: id, FAMILY: family, IN_DIR: L(`stages/${fromStage}/${id}`),
        OTHER_DIRS: others || 'none', GATE_FILE: gateFile(gateId),
        GRAFTS: JSON.stringify(g[id] ?? []), RULES_FILE, RECORD_FILE: recordFile(gateId), OUT_DIR: out,
      },
      mode: 'work', dir: out, out: join(out, '.cli-final.md'), expect: join(out, 'meta.json'),
    });
  }
} else if (task === 'walks') {
  const stage = a1;
  if (!stage) throw new Error('usage: jobs.mjs walks <stage> [--by-persona|--per-scenario] [--scenarios 1,2|all] [--viewports desktop,phone] [--force]');
  const allScns = scenarios();
  const heroes = new Set(heroScenarios().map((s) => s.n));
  const wantAll = (scenarioFlag ?? (TRACK.walks === 'hero' ? 'hero' : 'all'));
  const viewports = viewportFlag ? viewportFlag.split(',') : Object.keys(CONFIG.viewports ?? { desktop: 1, phone: 1 });
  name = `walks-${stage}-${viewports.join('+')}`;

  for (const id of prototypes(stage).filter((x) => !onlySet || onlySet.has(x))) {
    const dir = L(`stages/${stage}/${id}`);
    const qaFile = join(dir, 'captures/qa.json');
    if (!forceFlag && existsSync(qaFile)) {
      let qa = []; try { qa = readJson(qaFile); } catch { qa = []; }
      if (Array.isArray(qa) && qa.length) { console.warn(`${id}: skipped, captures/qa.json has ${qa.length} issue(s) (--force to override).`); continue; }
    }
    const craftFile = join(dir, 'craft-check.json');
    if (!forceFlag && existsSync(craftFile)) {
      let open = 0; try { open = (readJson(craftFile).to_fix ?? []).length; } catch { open = 0; }
      if (open) { console.warn(`${id}: skipped, craft-check.json has ${open} finding(s) to fix (--force to override).`); continue; }
    }
    for (const vp of viewports) {
      const list = wantAll === 'hero' ? allScns.filter((s) => heroes.has(s.n))
        : wantAll === 'all' ? allScns
        : allScns.filter((s) => String(wantAll).split(',').map(Number).includes(s.n));
      if (byPersonaFlag) {
        for (const group of scenariosByPerson(list)) {
          const nums = group.scenarios.map((s) => s.n).join(',');
          const sess = `${id}-${group.key}-${vp}`;
          push({
            family: 'claude', label: `walk ${id} ${group.name} (${nums}) ${vp}`, promptFile: 'walker.md', effort: 'medium',
            values: {
              DIRECTION_ID: id, URL: fileUrl(dir), PERSON: group.name, SCENARIOS: nums,
              VIEWPORT: vp, SESSION: sess, OUT_FILE: join(dir, `walks/${group.key}-${vp}.json`),
            },
          });
        }
      } else {
        for (const s of list) {
          push({
            family: 'claude', label: `walk ${id} ${s.id} ${vp}`, promptFile: 'walker.md', effort: 'medium',
            values: {
              DIRECTION_ID: id, URL: fileUrl(dir), PERSON: s.person, SCENARIOS: String(s.n),
              VIEWPORT: vp, SESSION: `${id}-${s.id}-${vp}`, OUT_FILE: join(dir, `walks/${s.id}-${vp}.json`),
            },
          });
        }
      }
    }
  }
} else if (task === 'one-check') {
  const stage = a1;
  if (!stage) throw new Error('usage: jobs.mjs one-check <stage> [--only id,id]');
  name = `one-check-${stage}`;
  const ids = prototypes(stage).filter((x) => !onlySet || onlySet.has(x));
  if (!ids.length) throw new Error(`no prototype in stages/${stage}/ to check.`);
  for (const id of ids) {
    const dir = L(`stages/${stage}/${id}`);
    if (!existsSync(join(dir, 'captures/manifest.json'))) console.warn(`${id}: not captured yet. Run node tools/pipeline.mjs post-build ${stage} --profiles first, or the check finds what that would have.`);
    push({
      family: 'claude', label: `one check ${id}`, promptFile: 'one-check.md', effort: 'high',
      values: { DIRECTION_ID: id, URL: fileUrl(dir), DIR: dir, VIEWPORTS: Object.keys(VIEWPORTS).join(','), SESSION: `${id}-one-check`, OUT_FILE: join(dir, 'one-check.json') },
    });
  }
} else if (task === 'interrogate') {
  const stage = a1;
  if (!stage) throw new Error('usage: jobs.mjs interrogate <stage> [--only id,id]');
  name = `interrogate-${stage}`;
  prototypes(stage).filter((x) => !onlySet || onlySet.has(x)).forEach((id, i) => {
    const dir = L(`stages/${stage}/${id}`);
    ensureDir(join(dir, 'interrogate'));
    push({ family: 'claude', label: `interrogate ${id}`, promptFile: 'interrogate.md', effort: 'high', values: { DIRECTION_ID: id, URL: fileUrl(dir), SESSION: `${id}-interrogate`, OUT_FILE: join(dir, 'interrogate/browser.json') } });
    const out = join(dir, 'interrogate/static.json');
    push({ family: pick(nthOther(i)), label: `interrogate-static ${id}`, promptFile: 'interrogate-static.md', effort: 'high', values: { DIRECTION_ID: id, DIR: dir, OUT_FILE: out }, dir, out, images: keyImages(dir) });
  });
} else if (task === 'reproduce') {
  const stage = a1;
  if (!stage) throw new Error('usage: jobs.mjs reproduce <stage> [--only id,id]');
  name = `reproduce-${stage}`;
  for (const id of prototypes(stage).filter((x) => !onlySet || onlySet.has(x))) {
    const dir = L(`stages/${stage}/${id}`);
    push({ family: 'claude', label: `reproduce ${id}`, promptFile: 'reproduce.md', effort: 'medium', values: { DIRECTION_ID: id, DIR: dir, URL: fileUrl(dir), SESSION: `${id}-reproduce`, OUT_FILE: join(dir, 'interrogate/merged.json') } });
  }
} else if (task === 'fix-defects') {
  const stage = a1;
  if (!stage) throw new Error('usage: jobs.mjs fix-defects <stage> [--severities high,med] [--only id,id]');
  name = `fix-defects-${stage}`;
  const sev = severitiesFlag ?? 'high,med';
  for (const id of prototypes(stage).filter((x) => !onlySet || onlySet.has(x))) {
    const dir = L(`stages/${stage}/${id}`);
    const merged = join(dir, 'interrogate/merged.json');
    const walks = join(dir, 'walks/summary.json');
    const check = oneCheck(dir);
    if (!check && !existsSync(merged) && !existsSync(walks)) { console.warn(`${id}: no one-check.json, interrogate/merged.json or walks/summary.json, skipped.`); continue; }
    if (check && !check.would_change_mind.length && !existsSync(merged) && !existsSync(walks)) { console.log(`${id}: the check found nothing that would change the owner's mind. Nothing to fix.`); continue; }
    push({
      family: 'claude', label: `fix-defects ${id}`, promptFile: 'fix-defects.md', effort: 'high',
      values: { DIRECTION_ID: id, DIR: dir, FINDINGS: existsSync(merged) ? merged : 'none', WALKS: existsSync(walks) ? walks : 'none', SEVERITIES: sev, ONE_CHECK: check ? join(dir, 'one-check.json') : 'none' },
      mode: 'work', dir, out: join(dir, '.cli-final.md'), expect: join(dir, 'defects-fixed.md'),
    });
  }
} else if (task === 'bugs') {
  // What can wait, in one list for the handoff: the check's own, and what the craft fixer left.
  const stage = a1;
  if (!stage) throw new Error('usage: jobs.mjs bugs <stage> [--only id,id]');
  const RANK = { high: 0, med: 1, low: 2 };
  const level = (v) => ({ high: 'high', critical: 'high', med: 'med', medium: 'med', low: 'low', minor: 'low' })[String(v ?? '').toLowerCase()] ?? 'med';
  const ids = prototypes(stage).filter((x) => !onlySet || onlySet.has(x));
  if (!ids.length) throw new Error(`no prototype in stages/${stage}/.`);
  for (const id of ids) {
    const dir = L(`stages/${stage}/${id}`);
    const check = oneCheck(dir);
    if (!check) console.warn(`${id}: the one check hasn't run, so this list only has what the tools found.`);
    const unfixed = check && !existsSync(join(dir, 'defects-fixed.md')) ? check.would_change_mind : [];
    if (unfixed.length) console.warn(`${id}: ${unfixed.length} thing(s) would change the owner's mind and are not fixed yet. Run node tools/jobs.mjs fix-defects ${stage} first; they are on the list as high until then.`);
    const craftPath = join(dir, 'craft-check.json');
    const craft = existsSync(craftPath) ? readJson(craftPath) : {};
    const line = (v) => (typeof v === 'string' ? v : [v?.what, v?.why].filter(Boolean).join(': '));
    const list = [
      ...unfixed.map((b) => ({ screen: b.screen ?? null, what: line(b), severity: 'high', from: 'one_check' })),
      ...(check?.can_wait ?? []).map((b) => ({ screen: b.screen ?? null, what: typeof b === 'string' ? b : b.what ?? '', severity: level(b.severity), from: 'one_check' })),
      ...[...(craft.to_fix ?? []), ...(craft.left_after_last_round ?? [])].map((f) => ({
        screen: f.frame ?? null, what: [f.detail ?? f.problem ?? f.check, f.text ? `"${String(f.text).slice(0, 80)}"` : null].filter(Boolean).join(' '), severity: level(f.severity ?? 'low'), from: 'craft',
      })),
    ];
    const seen = new Set();
    const bugs = list.filter((b) => b.what && !seen.has(`${b.screen}|${b.what}`) && seen.add(`${b.screen}|${b.what}`)).sort((a, b) => RANK[a.severity] - RANK[b.severity]);
    writeJson(join(dir, 'bugs.json'), bugs);
    console.log(`${id}: ${bugs.length} thing(s) that can wait, in ${rel(join(dir, 'bugs.json'))}.`);
  }
  process.exit(0);
} else if (task === 'reality-check') {
  const id = a1;
  const from = fromFlag ?? 'harden';
  if (!id) throw new Error('usage: jobs.mjs reality-check <id> [--from harden]');
  if (!CONFIG.product_repo) throw new Error('lab.json "product_repo" is null. Set product_repo and add it to guard.read_allow before running reality-check.');
  name = `reality-check-${id}`;
  const dir = L(`stages/${from}/${id}`);
  const out = join(dir, 'reality-check.md');
  push({
    family: pick('claude'), label: `reality-check ${id}`, promptFile: 'reality-check.md', effort: 'high',
    values: { DIRECTION_ID: id, DIR: dir, PRODUCT_REPO: CONFIG.product_repo, OUT_FILE: out },
    dir, out, images: [],
  });
} else if (task === 'visual-directions') {
  const id = a1;
  const from = fromFlag ?? 'harden';
  if (!id) throw new Error('usage: jobs.mjs visual-directions <id> [--from harden] [--count 3]');
  const count = Math.max(2, Number(countFlag ?? CONFIG.stages?.F3?.visual_directions ?? 3));
  const tones = [
    { slug: 'v1-calm', tone: 'Calm & airy: generous whitespace, quiet chrome, high typographic clarity, subtle surface steps, restrained accent.' },
    { slug: 'v2-crisp', tone: 'Crisp & dense: high information density, sharp 1px hairlines, compact rhythm, utilitarian precision built for daily speed.' },
    { slug: 'v3-editorial', tone: 'Warm & editorial: expressive typography scale, warm neutral palette, clear focal hierarchy, tactile contrast.' },
    { slug: 'v4-bold', tone: 'Bold & high-contrast: strong structural contrast, confident accent framing, unmistakable primary action and status hierarchy.' },
  ].slice(0, count);
  name = `visual-${id}`;
  tones.forEach((t, i) => {
    const out = ensureDir(L(`stages/visual/${t.slug}`));
    const family = pick(nthFamily(i));
    push({
      family, label: `visual ${t.slug}`, promptFile: 'visual-direction.md', effort: 'medium',
      values: { VISUAL_ID: t.slug, TONE: t.tone, DIRECTION_ID: id, IN_DIR: L(`stages/${from}/${id}`), FAMILY: family, OUT_DIR: out },
      mode: 'work', dir: out, out: join(out, '.cli-final.md'),
    });
  });
} else if (task === 'port') {
  const id = a1;
  const from = fromFlag ?? 'harden';
  if (!id) throw new Error('usage: jobs.mjs port <id> --from <stage> [--visual <gateId>]');
  name = `port-${id}`;
  const f3Root = ensureDir(L('stages/F3'));
  const out = ensureDir(join(f3Root, id, 'r0'));
  const visualGate = visualGateFlag ? L(`stages/gates/${visualGateFlag}.json`) : 'none';
  push({
    family: pick('claude'), label: `port ${id}`, promptFile: 'build-F3.md', effort: 'high',
    values: { DIRECTION_ID: id, IN_DIR: L(`stages/${from}/${id}`), DS_DIR: L('stages/F3/ds'), VISUAL_GATE: visualGate, ROUND_ID: `${id}-r0`, OUT_DIR: out },
    mode: 'work', dir: f3Root, out: join(out, '.cli-final.md'), expect: join(out, 'meta.json'),
  });
} else if (task === 'polish-parallel') {
  const id = a1;
  if (!id) throw new Error('usage: jobs.mjs polish-parallel <id> [--takes 3] [--rivals]');
  const count = Math.max(1, Number(takesFlag ?? (EXTRAS.polish_takes || CONFIG.stages?.F3?.polish_takes || TRACK.polish_takes)));
  const axes = CONFIG.stages?.F3?.take_axes ?? [
    'hierarchy and density (level 4)',
    'interaction and states (level 5)',
    'wording and visual surface (levels 6-7)',
  ];
  name = `polish-parallel-${id}`;
  const rivalsDir = (rivalsFlag || EXTRAS.rivals) && existsSync(L('stages/F3/rivals')) ? L('stages/F3/rivals') : 'none';
  for (let i = 0; i < count; i++) {
    const takeId = `take-${i + 1}`;
    const out = ensureDir(L(`stages/F3/${id}/${takeId}`));
    const family = pick(nthFamily(i));
    writeJson(join(out, 'builder.json'), { stage: 'F3', family, take: takeId });
    push({
      family, label: `polish ${id} ${takeId}`, promptFile: 'polish-F3.md', effort: 'high',
      values: {
        DIRECTION_ID: id, FAMILY: family, IN_DIR: L(`stages/F3/${id}/r0`),
        DS_DIR: L('stages/F3/ds'), TAKE_ID: `${id}-${takeId}`,
        FOCUS: axes[i % axes.length], RIVALS_DIR: rivalsDir, OUT_DIR: out,
      },
      mode: 'work', dir: out, out: join(out, '.cli-final.md'), expect: join(out, 'meta.json'),
    });
  }
} else if (task === 'craft-fix') {
  const stage = a1;
  const round = Number(roundFlag ?? 1);
  if (!stage) throw new Error('usage: jobs.mjs craft-fix <stage|dir> [--round N] [--only id,id]');
  name = `craft-fix-${stage}-r${round}`;
  const base = existsSync(L(`stages/${stage}`)) ? L(`stages/${stage}`) : resolve(LAB, stage);
  if (!existsSync(base)) throw new Error(`craft-fix: path not found: ${relative(LAB, base) || stage}`);
  const metaIdOf = (d) => {
    try { return readJson(join(d, 'meta.json')).id ?? null; } catch { return null; }
  };
  const matchesOnly = (dirPath, ...keys) => {
    if (!onlySet) return true;
    const mid = metaIdOf(dirPath);
    return keys.some((k) => onlySet.has(k)) || (mid != null && onlySet.has(mid));
  };
  let dirs = [];
  if (existsSync(join(base, 'craft-check.json'))) {
    dirs = [base];
  } else if (statSync(base).isDirectory()) {
    dirs = readdirSync(base)
      .filter((d) => existsSync(join(base, d, 'craft-check.json')) && matchesOnly(join(base, d), d))
      .sort()
      .map((d) => join(base, d));
    if (!dirs.length) {
      // Support nested F3 containers (e.g. stages/F3/<winner>/{r0,take-1,...})
      for (const entry of readdirSync(base).sort()) {
        if (['review', 'ds', 'rivals', 'final'].includes(entry)) continue;
        const p = join(base, entry);
        if (!statSync(p).isDirectory()) continue;
        for (const child of readdirSync(p).sort()) {
          const cp = join(p, child);
          if (existsSync(join(cp, 'craft-check.json')) && matchesOnly(cp, child, `${entry}/${child}`)) {
            dirs.push(cp);
          }
        }
      }
    }
  }
  for (const dir of dirs) {
    const id = basename(dir);
    const check = join(dir, 'craft-check.json');
    let c; try { c = readJson(check); } catch { continue; }
    if (!(c.to_fix ?? []).length) continue;
    if (c.round !== round - 1) { console.warn(`${id}: craft-check.json is from round ${c.round}; run craft.mjs check first. Skipped.`); continue; }
    push({ family: 'claude', label: `craft-fix ${id} r${round}`, promptFile: 'craft-fix.md', effort: 'medium', values: { STAGE: stage, DIRECTION_ID: id, DIR: dir, ROUND: String(round), CHECK_FILE: check, OUT_FILE: join(dir, 'craft', `fixed-r${round}.json`) } });
  }
} else if (task === 'handoff') {
  const id = a1;
  const isProtoDir = (p) => existsSync(p) && statSync(p).isDirectory()
    && (existsSync(join(p, 'meta.json')) || existsSync(join(p, 'app/index.html')) || existsSync(join(p, 'captures/manifest.json')));
  const from = fromFlag ?? (id && isProtoDir(L(`stages/harden/${id}`)) ? 'harden' : null);
  const directCand = id ? resolve(LAB, id) : null;
  const directDir = directCand && isProtoDir(directCand) ? directCand : null;
  if (!id || (!from && !directDir)) throw new Error('usage: jobs.mjs handoff <id> --from <stage>');

  let inDir = directDir;
  if (!inDir && from) {
    const exact = L(`stages/${from}/${id}`);
    if (isProtoDir(exact)) {
      inDir = exact;
    } else {
      const parent = L(`stages/${from}`);
      if (existsSync(parent) && statSync(parent).isDirectory()) {
        const matchMeta = (root) => {
          for (const d of readdirSync(root).sort()) {
            const p = join(root, d);
            if (!isProtoDir(p)) continue;
            try { if (readJson(join(p, 'meta.json')).id === id) return p; } catch { /* ignore */ }
          }
          return null;
        };
        inDir = matchMeta(parent);
        if (!inDir) {
          // Also check 1 level deeper (e.g. --from F3 with stages/F3/<winner>/take-1)
          for (const entry of readdirSync(parent).sort()) {
            if (['review', 'ds', 'rivals', 'final'].includes(entry)) continue;
            const sub = join(parent, entry);
            if (!existsSync(sub) || !statSync(sub).isDirectory()) continue;
            const nested = join(sub, id);
            if (isProtoDir(nested)) { inDir = nested; break; }
            inDir = matchMeta(sub);
            if (inDir) break;
          }
        }
      }
    }
  }
  if (!inDir) {
    const g3Path = L('board/gates/gate-3/gate.json');
    if (existsSync(g3Path)) {
      try {
        const g3 = readJson(g3Path);
        const item = (g3.items ?? []).find((it) => it.kind === 'direction' && it.id === id);
        if (item?.dir && isProtoDir(L(item.dir))) inDir = L(item.dir);
      } catch { /* ignore */ }
    }
  }
  if (!inDir) {
    throw new Error(`handoff: could not find direction "${id}"${from ? ` under stages/${from}` : ''}. Pass a valid take/direction id or folder path.`);
  }

  const meta = existsSync(join(inDir, 'meta.json')) ? readJson(join(inDir, 'meta.json')) : {};
  const f3Rel = relative(L('stages/F3'), inDir).split('\\').join('/');
  const f3Winner = !f3Rel.startsWith('..') && f3Rel.includes('/') ? f3Rel.split('/')[0] : null;
  const directionId = meta.direction ?? (from?.startsWith('F3/') ? from.slice(3).split('/')[0] : f3Winner ?? id);
  const slug = safeSlug(directDir ? basename(inDir) : id);
  name = `handoff-${slug}`;
  const handoffDir = ensureDir(L('stages/handoff'));
  const outFile = join(handoffDir, `${slug}-handoff.md`);
  const records = ['gate-1', 'gate-live', 'gate-final'].map(recordFile).filter((p) => p !== 'none');
  push({
    family: pick('claude'), label: `handoff ${slug}`, promptFile: 'handoff.md', effort: 'high',
    values: {
      DIRECTION_ID: directionId, IN_DIR: inDir, RECORD_FILES: records.join(',') || 'none', RULES_FILE,
      BUGS_FILE: existsSync(join(inDir, 'bugs.json')) ? join(inDir, 'bugs.json') : 'none', OUT_FILE: outFile,
    },
    mode: 'work', dir: handoffDir, out: join(handoffDir, `.cli-${slug}-handoff.md`), expect: outFile,
  });
} else {
  console.error('usage: see header of tools/jobs.mjs');
  process.exit(2);
}

name = String(name).replaceAll('/', '-');
const files = [];
for (let i = 0; i < claude.length; i += 10) {
  const tasks = claude.slice(i, i + 10);
  const f = join(RUNS, `${name}.claude-${i / 10 + 1}.json`);
  writeJson(f, { lab: LAB, run: `${name} ${i / 10 + 1}`, count: tasks.length, made: new Date().toISOString(), agent_prefix: AGENT_PREFIX, tasks });
  files.push(f);
}
if (cli.length) writeJson(join(RUNS, `${name}.families.json`), cli);
const perFamily = Object.entries(cli.reduce((m, j) => ({ ...m, [j.family]: (m[j.family] ?? 0) + 1 }), {})).map(([f, n]) => `${n} ${f}`);
console.log(`${name}: ${claude.length} Claude task(s) in ${files.length} run file(s)${cli.length ? `, ${perFamily.join(', ')} job(s)` : ''}.`);
if (cli.length) console.log(`  1. Bash, in the background:  node tools/family-batch.mjs stages/runs/${name}.families.json`);
for (const [i, f] of files.entries()) console.log(`  ${cli.length ? i + 2 : i + 1}. Workflow  scriptPath=${LAB}/workflows/claude-batch.js  args=<the JSON in ${relative(LAB, f)}>`);
if (after.length) console.log(`  Then:\n${after.map((c) => `    ${c}`).join('\n')}`);
