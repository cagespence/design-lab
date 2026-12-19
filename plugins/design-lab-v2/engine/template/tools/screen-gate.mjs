// Tier 1 Whole-Screen Coherence Gate (deduplicated against craft.mjs; shadow mode by default).
//
//   node tools/screen-gate.mjs <stage|directionDir> [--providers auto|jev|gemini|both] [--box] [--mode shadow|gate] [--max N] [--mock]
//
// Strict Cold-Eyes Firewall: evaluates ONLY captured screenshots from <dir>/captures/manifest.json.
// Element-level craft (boxes in boxes, mixed heights, jargon, instructions, status words, system talk,
// history, scores, repeat counts) is owned by tools/craft-dom.mjs + tools/craft.mjs.
// This tool checks ONLY whole-screen visual coherence that element crops cannot see:
//   - preview_control_mismatch (rendered preview contradicts selected control)
//   - misplaced_section_fields (fields sitting under the wrong tab/section heading)
//   - unbalanced_stacked_rows  (cramped repeating rows with heavy stacked pills)
//   - hidden_destructive_action (editor/detail view hiding Delete/Remove in generic overflow)
//   - visual_hierarchy_unclear (no clear focal point or competing top-level elements)
//   - overall_craft_friction   (4-level holistic screen friction score)
// Plus optional Jev-only --box discoverability probes (primary action & destructive action boxes).
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, groupOf, readJson, rel, writeJson } from './lib.mjs';
import { availableProviders, decide, getDecisionsConfig, isMockMode, mapLimit } from './decide.mjs';

const COHERENCE_QUESTIONS = {
  preview_control_mismatch: {
    type: 'noul',
    instructions:
      'In `screen`, does a rendered visual, data preview, or live canvas clearly contradict a visible selected control or setting (for example, a selector says one mode while the preview renders another)?',
    criteria: {
      true: 'There is a concrete factual contradiction between a visible selected control value and the rendered visual or preview.',
      false: 'The rendered preview matches visible selected controls, or no preview + settings pair is shown together.',
    },
  },
  misplaced_section_fields: {
    type: 'noul',
    instructions:
      'In `screen`, are controls or metadata fields (such as Title, Description, or display naming) placed under the wrong tab or section heading where a first-time user would not expect them?',
    criteria: {
      true: 'One or more fields or controls clearly belong under a different tab or section heading than the one they appear under.',
      false: 'Visible fields match their section or tab headings, or no tabbed/sectioned form is shown.',
    },
  },
  unbalanced_stacked_rows: {
    type: 'noul',
    instructions:
      'In `screen`, are there dense repeating cards or rows with visually heavy badges or pills stacked vertically above text, making rows feel tall, cramped, or unbalanced?',
    criteria: {
      true: 'Repeating cards or rows stack heavy badges/pills vertically in a way that looks tall, crowded, or visually unbalanced.',
      false: 'Repeating rows and cards are balanced and cleanly aligned, or no dense stacked rows appear.',
    },
  },
  hidden_destructive_action: {
    type: 'noul',
    instructions:
      'In `screen`, if this is an editor, modal, or detail view for an existing item, does a core destructive action (Delete or Remove) have no obvious direct home, forcing guesswork into a generic "..." menu?',
    criteria: {
      true: 'This is an editor/detail view where Delete or Remove is missing from sight and appears hidden inside a generic overflow menu.',
      false: 'A clear delete/remove action is directly visible, or this screen is not an item editor/detail view where delete belongs.',
    },
  },
  visual_hierarchy_unclear: {
    type: 'noul',
    instructions:
      'In `screen`, do multiple unrelated panels, headers, or callouts compete equally for attention so a first-time user cannot tell what the screen is mainly for within two seconds?',
    criteria: {
      true: 'No clear focal element stands out; multiple panels or banners compete equally for first glance.',
      false: 'The main subject and primary action of the screen are clear at first glance.',
    },
  },
  overall_craft_friction: {
    type: 'score',
    instructions:
      'Rate the level of whole-screen layout coherence and clarity friction in `screen` for a first-time user.',
    criteria: [
      'Clean, self-explanatory hierarchy and coherent layout',
      'Minor layout or grouping rough edges',
      'Noticeable contradictions, misplaced sections, or competing visual noise',
      'Major usability confusion, contradictions, or broken screen hierarchy',
    ],
  },
};

const DEFECT_IDS = Object.keys(COHERENCE_QUESTIONS).filter((k) => COHERENCE_QUESTIONS[k].type === 'noul');

const BOX_PROBE_QUESTIONS = {
  primary_action_present: {
    type: 'noul',
    instructions: 'Is there a clearly identifiable primary action, save, confirm, or submit button directly visible in `screen`?',
    criteria: { true: 'A primary action button is visibly present.', false: 'No clear primary action button is visible.' },
  },
  primary_action_box: { type: 'box', instructions: 'the primary action, save, confirm, or submit button in `screen`' },
  is_editor_or_modal: { type: 'noul', instructions: 'Is `screen` an editor, modal dialog, or item settings view where a user might expect to delete or remove the item?' },
  destructive_action_present: {
    type: 'noul',
    instructions: 'Is a delete, remove, or discard button directly visible (not hidden in a menu) in `screen`?',
    criteria: { true: 'A delete/remove button is directly visible.', false: 'No delete/remove button is directly visible.' },
  },
  destructive_action_box: { type: 'box', instructions: 'the delete, remove, or discard button in `screen`' },
};

const round3 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 1000) / 1000);

const SKIP_DIRS = new Set(['review', 'ds', 'rivals', 'final']);
function resolveTargets(arg) {
  if (!arg) return [];
  const direct = resolve(LAB, arg);
  if (existsSync(join(direct, 'captures/manifest.json'))) return [direct];
  const stageDir = existsSync(direct) && statSync(direct).isDirectory() ? direct : join(LAB, 'stages', arg);
  if (!existsSync(stageDir) || !statSync(stageDir).isDirectory()) return [];
  const out = [];
  for (const d of readdirSync(stageDir).sort()) {
    if (SKIP_DIRS.has(d)) continue;
    const p = join(stageDir, d);
    if (!statSync(p).isDirectory()) continue;
    if (existsSync(join(p, 'captures/manifest.json'))) {
      out.push(p);
    } else {
      for (const child of readdirSync(p).sort()) {
        if (SKIP_DIRS.has(child)) continue;
        const cp = join(p, child);
        if (statSync(cp).isDirectory() && existsSync(join(cp, 'captures/manifest.json'))) out.push(cp);
      }
    }
  }
  return out;
}

function resolveProviders(flagVal, cfg) {
  const want = flagVal ?? cfg.providers ?? 'auto';
  if (want === 'both') return ['jev', 'gemini'];
  if (want === 'jev' || want === 'gemini') return [want];
  if (isMockMode()) return ['jev', 'gemini'];
  const avail = availableProviders();
  return avail.length ? avail : ['jev'];
}

function summarizeCheck(ans) {
  if (!ans || ans.missing) return { p: null, spread: 0, by_provider: {} };
  const byProvider = {};
  for (const [prov, a] of Object.entries(ans.by_provider ?? {})) {
    if (a && typeof a.p === 'number') byProvider[prov] = round3(a.p);
  }
  return {
    p: typeof ans.p === 'number' ? round3(ans.p) : null,
    spread: typeof ans.split === 'number' ? round3(ans.split) : 0,
    by_provider: byProvider,
  };
}

function summarizeScore(ans) {
  if (!ans || ans.missing) return { score: null, by_provider: {} };
  const byProvider = {};
  for (const [prov, a] of Object.entries(ans.by_provider ?? {})) {
    if (a && typeof a.score === 'number') byProvider[prov] = round3(a.score);
  }
  return {
    score: typeof ans.score === 'number' ? round3(ans.score) : null,
    by_provider: byProvider,
  };
}

function routeScreen(checks, frictionScore, thresholds) {
  const failed = [];
  const uncertain = [];
  const splits = [];
  for (const id of DEFECT_IDS) {
    const c = checks[id];
    if (!c || c.p == null) continue;
    if (c.p >= thresholds.fail) failed.push(id);
    else if (c.p >= thresholds.uncertain_low) uncertain.push(id);
    if (c.spread >= thresholds.split) splits.push(id);
  }
  const highFriction = frictionScore != null && frictionScore >= 2.0;
  if (failed.length || highFriction) return { routing: 'fail', failed, uncertain, splits };
  if (uncertain.length || splits.length) return { routing: 'uncertain_or_split', failed, uncertain, splits };
  return { routing: 'pass', failed, uncertain, splits };
}

async function screenDirection(dir, { providers, mode, wantBox, maxScreens }) {
  const cfg = getDecisionsConfig();
  const thresholds = cfg.thresholds;
  const manifest = readJson(join(dir, 'captures/manifest.json'));
  const light = manifest.filter((c) => c.theme !== 'dark' && !c.profile);
  const targets = maxScreens ? light.slice(0, maxScreens) : light;
  const results = await mapLimit(targets, 4, async (c) => {
    const imgPath = join(LAB, c.file);
    const res = await decide({
      state: { screen: 'screen', viewport: c.viewport ?? 'desktop' },
      images: { screen: imgPath },
      questions: COHERENCE_QUESTIONS,
      providers,
      resolution: cfg.gemini_resolution,
    });
    const checks = Object.fromEntries(DEFECT_IDS.map((id) => [id, summarizeCheck(res.answers?.[id])]));
    const friction = summarizeScore(res.answers?.overall_craft_friction);
    const routed = routeScreen(checks, friction.score, thresholds);
    let box = null;
    if (wantBox && (providers.includes('jev') || isMockMode())) {
      try {
        const b = await decide({ state: { screen: 'screen' }, images: { screen: imgPath }, questions: BOX_PROBE_QUESTIONS, providers: 'jev' });
        box = b.answers;
      } catch (e) { box = { error: e.message }; }
    }
    const g = groupOf(c.id);
    return {
      id: c.id,
      file: c.file,
      viewport: c.viewport ?? 'desktop',
      scenario: /^s\d\d$/.test(g) ? g : null,
      group: g,
      routing: routed.routing,
      failed_checks: routed.failed,
      uncertain_checks: routed.uncertain,
      split_checks: routed.splits,
      friction_score: friction.score,
      checks,
      ...(box ? { box } : {}),
    };
  });

  // Roll up scenario-level routing for jobs.mjs walks --funnel.
  const routing = {};
  const rank = { fail: 3, uncertain_or_split: 2, pass: 1 };
  for (const s of results) {
    if (!s.scenario) continue;
    const key = `${s.scenario}-${s.viewport}`;
    if (!routing[key] || rank[s.routing] > rank[routing[key]]) routing[key] = s.routing;
    if (!routing[s.scenario] || rank[s.routing] > rank[routing[s.scenario]]) routing[s.scenario] = s.routing;
  }

  const counts = results.reduce((m, r) => ({ ...m, [r.routing]: (m[r.routing] ?? 0) + 1 }), { pass: 0, uncertain_or_split: 0, fail: 0 });
  const report = {
    direction: basename(dir),
    dir: rel(dir),
    mode,
    providers,
    mock: isMockMode(),
    checked_at: new Date().toISOString(),
    thresholds,
    summary: { screens: results.length, ...counts },
    routing,
    screens: results,
  };
  writeJson(join(dir, 'screen-gate.json'), report);

  const md = [
    `# Whole-Screen Coherence Gate: ${report.direction}`,
    '',
    `- **Mode:** \`${mode}\` · **Providers:** ${providers.join(', ')}${report.mock ? ' (mock)' : ''}`,
    `- **Screens:** ${results.length} (${counts.pass} pass, ${counts.uncertain_or_split} uncertain/split, ${counts.fail} fail)`,
    '',
    '| Screen | Viewport | Routing | Friction | Failed checks | Uncertain / Split |',
    '|---|---|---|---:|---|---|',
    ...results.map((s) => `| ${s.id} | ${s.viewport} | **${s.routing}** | ${s.friction_score ?? '–'} | ${s.failed_checks.join(', ') || '–'} | ${[...s.uncertain_checks, ...s.split_checks.map((x) => `${x} (split)`)].join(', ') || '–'} |`),
    '',
  ];
  writeFileSync(join(dir, 'screen-gate.md'), md.join('\n'));
  console.log(`${rel(dir)}: ${results.length} screens — ${counts.pass} pass, ${counts.uncertain_or_split} uncertain/split, ${counts.fail} fail (${mode})`);
}

const argv = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const has = (name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true; };
const providersFlag = flag('--providers');
const modeFlag = flag('--mode');
const maxFlag = flag('--max');
const wantBox = has('--box');
if (has('--mock')) process.env.DESIGN_LAB_DECIDE_MOCK = '1';
const target = argv[0];
const dirs = resolveTargets(target);
if (!dirs.length) {
  console.error('usage: screen-gate.mjs <stage|directionDir> [--providers auto|jev|gemini|both] [--box] [--mode shadow|gate] [--max N] [--mock]');
  process.exit(2);
}
const cfg = getDecisionsConfig();
const providers = resolveProviders(providersFlag, cfg);
const mode = modeFlag ?? cfg.mode ?? 'shadow';
const maxScreens = maxFlag ? Number(maxFlag) : null;
for (const d of dirs) await screenDirection(d, { providers, mode, wantBox, maxScreens });
