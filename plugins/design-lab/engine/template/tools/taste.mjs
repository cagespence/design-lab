// The owner's taste, kept as judgements on real artifacts, not as rules.
//
//   node tools/taste.mjs record <gateId>     after `gate.mjs record`: the owner's judgements at this gate
//                                            become exemplars in taste/exemplars.json, with their images
//   node tools/taste.mjs index               rewrite taste/README.md (what builders and the taste check read)
//   node tools/taste.mjs export              copy this lab's exemplars and calibration picks to the library
//   node tools/taste.mjs import              copy every other lab's exemplars and picks from the library
//   node tools/taste.mjs calibration [--max 12]
//                                            calibrate from the owner's past picks instead of new pairs
//
// Taste lives in the things the owner judged, not in a description of it. taste.md keeps the owner's
// words; this keeps what those words were about: the screen, the part, and whether the owner kept it
// or let it go. Builders and the taste check look at the images, and read the words as captions.
//
// The library is a folder shared by every lab the owner runs: $DESIGN_LAB_TASTE, else lab.json
// "taste_library", else ~/.design-lab/taste. One subfolder per lab. Only this tool reads or writes it;
// agents read the copy in taste/library/.
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { CONFIG, LAB, ensureDir, readJson, shuffle, writeJson } from './lib.mjs';

const argv = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const max = Number(flag('--max', '12'));
const [cmd, gateId] = argv;
const L = (p) => join(LAB, p);
const TASTE = ensureDir(L('taste'));
const EX = join(TASTE, 'exemplars.json');
const LIBRARY = resolve(process.env.DESIGN_LAB_TASTE ?? CONFIG.taste_library ?? join(homedir(), '.design-lab/taste'));
const SLUG = String(CONFIG.name ?? basename(LAB)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lab';
const load = (p, dflt) => (existsSync(p) ? readJson(p) : dflt);

// Copy one image into taste/img/ and return its lab-relative path.
function keepImage(src, name) {
  if (!src || !existsSync(src)) return null;
  const out = join(ensureDir(join(TASTE, 'img')), `${name}${extname(src) || '.jpg'}`.replace(/[^\w.-]+/g, '-'));
  copyFileSync(src, out);
  return `taste/img/${basename(out)}`;
}

function index() {
  const own = load(EX, []);
  const lib = load(join(TASTE, 'library/exemplars.json'), []);
  const line = (e) => `- **${e.verdict}**${e.part ? ` · ${e.part}` : ''} (${e.gate}, ${e.direction ?? e.lab ?? ''})${e.image ? ` · \`${e.image}\`` : ''}${e.words ? `\n  > ${e.words.replace(/\s+/g, ' ').slice(0, 400)}` : ''}`;
  const group = (list, verdicts) => list.filter((e) => verdicts.includes(e.verdict));
  const body = [
    '# Taste exemplars',
    '',
    'What the owner kept and let go, as images with their words. Written by `tools/taste.mjs`; don\'t edit.',
    'Open the images. The words say what the owner noticed; the image is the judgement. Look for what the',
    'kept ones share and the dropped ones lack, and design toward the first. Judges never read this folder.',
    '',
    `## This lab: kept (${group(own, ['kept', 'picked']).length})`, '', ...group(own, ['kept', 'picked']).map(line), '',
    `## This lab: let go (${group(own, ['dropped', 'scrapped', 'passed']).length})`, '', ...group(own, ['dropped', 'scrapped', 'passed']).map(line), '',
  ];
  if (lib.length) body.push(`## Other labs (${lib.length}, from the taste library)`, '', 'Same owner, other subjects. Weigh them below this lab\'s own.', '', ...lib.slice(0, 80).map(line), '');
  writeFileSync(join(TASTE, 'README.md'), body.join('\n'));
  console.log(`taste/README.md: ${own.length} exemplars from this lab, ${lib.length} from the library`);
}

if (cmd === 'record') {
  if (!gateId) throw new Error('usage: taste.mjs record <gateId>');
  const rec = readJson(L(`stages/gates/${gateId}.json`));
  // The gate's data: board/gates/<gate>/gate.json, with lab-relative image paths. Labs built before
  // the local board kept one gate at a time in board/build/, with paths relative to it.
  const legacy = !existsSync(L(`board/gates/${gateId}/gate.json`));
  const board = load(legacy ? L('board/build/gate.json') : L(`board/gates/${gateId}/gate.json`), {});
  if (board.gate_id !== gateId) throw new Error(`No gate data for ${gateId} in board/gates/ (board/build/gate.json holds ${board.gate_id ?? 'nothing'}).`);
  const item = Object.fromEntries((board.items ?? []).map((i) => [i.id, i]));
  const fromBoard = (src) => (src ? L(legacy ? `board/build/${src}` : src) : null);
  // A note's saved crop is sharper than its part's whole frame: the exact thing the owner pointed at.
  const cropFor = (key) => (rec.notes ?? []).find((n) => n.item === key && n.crop && existsSync(L(n.crop)))?.crop ?? null;
  const out = [];
  if (board.items?.some((i) => i.kind === 'pair')) {
    for (const p of rec.picks) {
      const it = item[p.id];
      if (!it) continue;
      const other = p.pick === 'a' ? 'b' : 'a';
      out.push({ gate: gateId, stage: 'calibration', direction: it.question, verdict: 'picked', words: p.note, image: keepImage(fromBoard(it[p.pick].src), `${gateId}-${p.id}-picked`), caption: it[p.pick].caption });
      out.push({ gate: gateId, stage: 'calibration', direction: it.question, verdict: 'passed', words: p.note, image: keepImage(fromBoard(it[other].src), `${gateId}-${p.id}-passed`), caption: it[other].caption });
    }
  } else {
    // Whole directions: their key frames. The owner judged more than these, so the words matter here.
    const keyImages = (it) => {
      const all = it?.images ?? [];
      const keys = all.filter((im) => /^Key frame/.test(im.caption ?? ''));
      return keys.length ? keys.slice(0, 2) : all.slice(0, 1);
    };
    for (const [list, verdict] of [[rec.kept, 'kept'], [rec.nudged, 'kept'], [rec.scrapped, 'scrapped']]) {
      for (const d of list) {
        keyImages(item[d.id]).forEach((im, k) => out.push({ gate: gateId, stage: board.stage, direction: d.id, verdict, words: d.note, image: keepImage(fromBoard(im.src), `${gateId}-${d.id}-${k}`), caption: im.caption }));
      }
    }
    // Parts: the sharpest exemplars, because each points at one thing on one screen.
    for (const p of rec.parts ?? []) {
      const part = (item[p.direction]?.parts ?? []).find((x) => x.id === p.part);
      out.push({ gate: gateId, stage: board.stage, direction: p.direction, part: part?.name ?? p.part, verdict: p.verdict === 'drop' ? 'dropped' : 'kept', words: [part?.what, p.note].filter(Boolean).join(' — Owner: '), image: keepImage(cropFor(`${p.direction}::${p.part}`) ? L(cropFor(`${p.direction}::${p.part}`)) : fromBoard(part?.src), `${gateId}-${p.direction}-${p.part}`) });
    }
  }
  const all = load(EX, []).filter((e) => e.gate !== gateId).concat(out);
  writeJson(EX, all);
  console.log(`${gateId}: ${out.length} exemplars (${all.length} in this lab)`);
  index();
} else if (cmd === 'index') {
  index();
} else if (cmd === 'export') {
  const dest = join(LIBRARY, SLUG);
  rmSync(dest, { recursive: true, force: true });
  ensureDir(join(dest, 'img'));
  const ex = load(EX, []).map((e) => {
    if (e.image && existsSync(L(e.image))) copyFileSync(L(e.image), join(dest, 'img', basename(e.image)));
    return { ...e, lab: CONFIG.name ?? SLUG, image: e.image ? `img/${basename(e.image)}` : null };
  });
  writeJson(join(dest, 'exemplars.json'), ex);
  // Calibration pairs with the owner's pick, so a later lab can calibrate its judges without new pairs.
  const pairs = load(L('calibration/pairs.json'), []);
  const picks = Object.fromEntries((load(L('stages/gates/calibration.json'), { picks: [] }).picks ?? []).map((p) => [p.id, p]));
  const out = [];
  for (const p of pairs.filter((p) => picks[p.id])) {
    const copy = (side) => { const f = L(p[side].file); if (!existsSync(f)) return null; const n = `pair-${p.id}-${side}${extname(f)}`; copyFileSync(f, join(dest, 'img', n)); return `img/${n}`; };
    const a = copy('a'), b = copy('b');
    if (a && b) out.push({ lab: CONFIG.name ?? SLUG, id: p.id, area: p.area, question: p.question, a: { file: a, caption: p.a.caption }, b: { file: b, caption: p.b.caption }, pick: picks[p.id].pick, note: picks[p.id].note ?? '' });
  }
  writeJson(join(dest, 'picks.json'), out);
  if (existsSync(L('taste.md'))) copyFileSync(L('taste.md'), join(dest, 'taste.md'));
  console.log(`exported ${ex.length} exemplars and ${out.length} calibration picks to ${dest}`);
} else if (cmd === 'import') {
  const dest = join(TASTE, 'library');
  rmSync(dest, { recursive: true, force: true });
  ensureDir(dest);
  const labs = existsSync(LIBRARY) ? readdirSync(LIBRARY).filter((d) => d !== SLUG && existsSync(join(LIBRARY, d, 'exemplars.json'))) : [];
  const ex = [], picks = [];
  for (const lab of labs) {
    const src = join(LIBRARY, lab);
    ensureDir(join(dest, lab, 'img'));
    for (const f of existsSync(join(src, 'img')) ? readdirSync(join(src, 'img')) : []) copyFileSync(join(src, 'img', f), join(dest, lab, 'img', f));
    if (existsSync(join(src, 'taste.md'))) copyFileSync(join(src, 'taste.md'), join(dest, lab, 'taste.md'));
    const re = (p) => (p ? `taste/library/${lab}/${p}` : null);
    for (const e of load(join(src, 'exemplars.json'), [])) ex.push({ ...e, image: re(e.image) });
    for (const p of load(join(src, 'picks.json'), [])) picks.push({ ...p, a: { ...p.a, file: re(p.a.file) }, b: { ...p.b, file: re(p.b.file) } });
  }
  writeJson(join(dest, 'exemplars.json'), ex);
  if (picks.length) writeJson(join(dest, 'picks.json'), picks);
  console.log(`imported ${labs.length} lab(s) from ${LIBRARY}: ${ex.length} exemplars, ${picks.length} calibration picks`);
  index();
} else if (cmd === 'calibration') {
  // Judges are calibrated against picks the owner already made in earlier labs. Same owner, same
  // taste, different screens: that's the point. Writes what calibration.mjs pairs and the
  // calibration gate would have written, so the rest of section 3 runs unchanged.
  const all = load(L('taste/library/picks.json'), []);
  if (!all.length) throw new Error('no picks in taste/library/picks.json. Run: node tools/taste.mjs import');
  const chosen = shuffle(all, `library:${SLUG}`).slice(0, max);
  const pairs = [], ownerPicks = [];
  const pack = join(LAB, 'calibration/pack');
  rmSync(pack, { recursive: true, force: true });
  ensureDir(pack);
  const packPairs = chosen.map((p, i) => {
    const id = `p${String(i + 1).padStart(2, '0')}`;
    pairs.push({ id, area: `${p.lab}: ${p.area}`, question: p.question, a: p.a, b: p.b, from_library: p.lab });
    ownerPicks.push({ id, pick: p.pick, note: p.note });
    const a = `${id}-a${extname(p.a.file)}`, b = `${id}-b${extname(p.b.file)}`;
    copyFileSync(L(p.a.file), join(pack, a));
    copyFileSync(L(p.b.file), join(pack, b));
    return { id, question: p.question, a, b };
  });
  writeJson(L('calibration/pairs.json'), pairs);
  writeJson(join(pack, 'pairs.json'), packPairs);
  writeJson(L('stages/gates/calibration.json'), { gate: 'calibration', submitted: true, source: 'taste library', note: '', kept: [], nudged: [], scrapped: [], picks: ownerPicks });
  console.log(`calibration from the library: ${pairs.length} pairs with the owner's earlier picks. Next: node tools/jobs.mjs calibrate`);
} else {
  console.error('usage: taste.mjs record <gateId> | index | export | import | calibration [--max N]');
  process.exit(2);
}
