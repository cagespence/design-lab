// Tier 1 Cold-Eyes Screen Gate (shadow mode by default).
//
//   node tools/screen-gate.mjs <stage|directionDir> [--providers auto|jev|gemini|both] [--box] [--mode shadow|gate] [--max N] [--mock]
//   node tools/screen-gate.mjs compare <directionDir>
//
// Strict Cold-Eyes Firewall: never reads spec.md, decisions.md, taste.md, or thesis.md.
// Evaluates ONLY captured screenshots from <dir>/captures/manifest.json with a 12-question
// product-agnostic UI craft & clarity battery (11 noul + 1 score), plus optional Jev-only
// companion Noul + Box discoverability probes (--box).
//
// Writes <dir>/screen-gate.json and <dir>/screen-gate.md.
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { LAB, groupOf, readJson, rel, writeJson } from './lib.mjs';
import { availableProviders, decide, getDecisionsConfig, isMockMode, mapLimit } from './decide.mjs';

const COLD_EYES_QUESTIONS = {
  nested_chrome_border: {
    type: 'noul',
    instructions:
      'In `screen`, is there an unnecessary extra outer border or inner frame wrapping almost the entire content area inside a modal, dialog, or panel that already has its own visible boundary?',
    criteria: {
      true: 'A visible redundant full-area outer box or inner border wraps almost everything inside an already-bounded modal, dialog, or panel.',
      false: 'No redundant full-interior border wrapping everything inside a container, or borders separate distinct inner sections.',
    },
  },
  preview_control_mismatch: {
    type: 'noul',
    instructions:
      'In `screen`, does a rendered visual, data preview, or live canvas clearly contradict a visible selected control or setting (for example, a selector says one mode while the preview renders another)?',
    criteria: {
      true: 'There is a concrete factual contradiction between a visible selected control value and the rendered visual or preview.',
      false: 'The rendered preview matches visible selected controls, or no preview + settings pair is shown together.',
    },
  },
  floating_status_chip: {
    type: 'noul',
    instructions:
      'In `screen`, is there a detached state or inheritance pill/badge floating awkwardly next to a control instead of being shown inside the control itself?',
    criteria: {
      true: 'A detached status or inheritance pill sits awkwardly beside an input or control rather than integrated cleanly inside it.',
      false: 'No awkward detached state or inheritance chip floating beside a control.',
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
  exposed_system_plumbing: {
    type: 'noul',
    instructions:
      'In `screen`, is there a prominent system-mechanic toggle or plumbing control (such as "Auto-run", sync/cache internals, or execution switches) that a first-time user should not have to decipher?',
    criteria: {
      true: 'A prominent control exposes internal system or execution plumbing that forces a first-time user to guess what it does.',
      false: 'Visible controls reflect user tasks and domain concepts rather than internal system plumbing.',
    },
  },
  redundant_status_telemetry: {
    type: 'noul',
    instructions:
      'In `screen`, is there a passive status indicator (such as "Up to date" or "Synced") adding chrome without clear user action or necessity?',
    criteria: {
      true: 'Passive status telemetry adds visual chrome without informing an immediate user decision or action.',
      false: 'No unnecessary passive status telemetry cluttering the interface.',
    },
  },
  dynamic_count_badges: {
    type: 'noul',
    instructions:
      'In `screen`, do dynamic rule, filter, or list rows display match-count badges (such as "3 cells" or "4 matches") duplicating visible preview information?',
    criteria: {
      true: 'Repeating dynamic rules or rows carry noisy match-count badges duplicating visible preview information.',
      false: 'No redundant match-count badges cluttering repeating rule or filter rows.',
    },
  },
  unbalanced_stacked_rows: {
    type: 'noul',
    instructions:
      'In `screen`, are there dense repeating cards or rule rows with visually heavy badges or pills stacked vertically above text, making rows feel tall, cramped, or unbalanced?',
    criteria: {
      true: 'Repeating cards or rule rows stack heavy badges/pills vertically in a way that looks tall, crowded, or visually unbalanced.',
      false: 'Repeating rows and cards are balanced and cleanly aligned, or no dense stacked rows appear.',
    },
  },
  opaque_control_labels: {
    type: 'noul',
    instructions:
      'In `screen`, are there cryptic, jargon-heavy, or ambiguous control labels where a first-time user cannot predict what clicking them will do?',
    criteria: {
      true: 'One or more visible controls have cryptic or ambiguous labels whose click outcome cannot be predicted.',
      false: 'Visible control labels clearly communicate what clicking or changing them will do.',
    },
  },
  control_size_mismatch: {
    type: 'noul',
    instructions:
      'In `screen`, do adjacent or stacked controls in the same group have visibly mismatched heights, padding, or visual weights?',
    criteria: {
      true: 'Controls sitting together in the same group or toolbar have noticeably inconsistent heights or visual weight.',
      false: 'Controls within the same group share consistent sizing and visual weight.',
    },
  },
  hidden_destructive_action: {
    type: 'noul',
    instructions:
      'In `screen`, if this is an editor, modal, or detail view for an existing item, does a core lifecycle or destructive action (such as Delete or Remove) have no obvious direct home, forcing guesswork into a generic "More" or "..." menu?',
    criteria: {
      true: 'This is an editor/detail view where Delete or Remove is missing from sight and appears hidden inside a generic overflow menu.',
      false: 'A clear lifecycle/delete action is directly visible, or this screen is not an item editor/detail view where delete belongs.',
    },
  },
  overall_craft_friction: {
    type: 'score',
    instructions:
      'Rate the level of visible UI craft, clarity, or unnecessary chrome friction in `screen` for a first-time user.',
    criteria: [
      'Clean, self-explanatory, balanced controls with minimal clutter',
      'Minor clarity or proportion rough edges',
      'Noticeable redundant chrome, misplaced fields, or ambiguous controls',
      'Major usability confusion, contradictions, or cluttered chrome',
    ],
  },
};

const DEFECT_IDS = Object.keys(COLD_EYES_QUESTIONS).filter((k) => COLD_EYES_QUESTIONS[k].type === 'noul');

const BOX_PROBE_QUESTIONS = {
  primary_action_present: {
    type: 'noul',
    instructions: 'Is there a clearly identifiable primary action, save, confirm, or submit button directly visible in `screen`?',
    criteria: {
      true: 'A primary action, save, confirm, or submit button is visibly present.',
      false: 'No clear primary action button is visible on this screen.',
    },
  },
  primary_action_box: {
    type: 'box',
    instructions: 'the primary action, save, confirm, or submit button in `screen`',
  },
  is_editor_or_modal: {
    type: 'noul',
    instructions: 'Is `screen` an editor, modal dialog, or item settings view where a user might expect to delete or remove the item?',
  },
  destructive_action_present: {
    type: 'noul',
    instructions: 'Is a clearly labeled Delete, Remove, or Cancel-item destructive action directly visible in `screen` (without opening a generic overflow menu)?',
    criteria: {
      true: 'A direct Delete or Remove control is visibly present without opening an overflow menu.',
      false: 'No direct Delete or Remove control is visible on screen.',
    },
  },
  destructive_action_box: {
    type: 'box',
    instructions: 'the Delete or Remove button in `screen`',
  },
};

const RANK = { pass: 0, uncertain_or_split: 1, fail: 2 };
const r3 = (n) => Number(Number(n).toFixed(3));

function resolveTargetDirs(target) {
  const candidates = [resolve(target), join(LAB, target)];
  for (const c of candidates) {
    if (existsSync(join(c, 'captures/manifest.json'))) return [c];
  }
  const stageCandidates = [join(LAB, 'stages', target), resolve(target), join(LAB, target)];
  for (const base of stageCandidates) {
    if (!existsSync(base) || !statSync(base).isDirectory()) continue;
    const dirs = readdirSync(base)
      .filter((d) => !d.startsWith('council') && existsSync(join(base, d, 'captures/manifest.json')))
      .sort()
      .map((d) => join(base, d));
    if (dirs.length) return dirs;
  }
  return [];
}

function classifyScreen(answers, thresholds) {
  const checks = {};
  const failed_checks = [];
  const uncertain_checks = [];
  const split_checks = [];
  let max_defect_p = 0;
  let max_split = 0;

  for (const id of DEFECT_IDS) {
    const a = answers[id];
    const avg_p = a?.avg_p ?? 0;
    const split = a?.split ?? 0;
    checks[id] = {
      avg_p,
      split,
      providers_agree: a?.providers_agree ?? true,
      by_provider: a?.by_provider ?? {},
    };
    if (avg_p > max_defect_p) max_defect_p = avg_p;
    if (split > max_split) max_split = split;
    if (avg_p >= thresholds.fail) failed_checks.push(id);
    else if (avg_p >= thresholds.uncertain_low) uncertain_checks.push(id);
    if (split >= thresholds.split) split_checks.push(id);
  }

  const friction = answers.overall_craft_friction ?? {};
  const friction_score = friction.avg_score ?? null;

  let classification = 'pass';
  if (failed_checks.length > 0 || (friction_score != null && friction_score >= 2.0)) {
    classification = 'fail';
  } else if (uncertain_checks.length > 0 || split_checks.length > 0) {
    classification = 'uncertain_or_split';
  }

  return {
    classification,
    routing: classification,
    max_defect_p: r3(max_defect_p),
    max_split: r3(max_split),
    friction_score: friction_score != null ? r3(friction_score) : null,
    failed_checks,
    uncertain_checks,
    split_checks,
    checks,
    overall_craft_friction: {
      avg_score: friction_score,
      split: friction.split ?? 0,
      providers_agree: friction.providers_agree ?? true,
      by_provider: friction.by_provider ?? {},
    },
  };
}

function summarizeByScenario(screens) {
  const groups = {};
  for (const s of screens) {
    const sc = s.scenario;
    if (!groups[sc]) groups[sc] = [];
    groups[sc].push(s);
  }
  const out = {};
  for (const sc of Object.keys(groups).sort()) {
    const list = groups[sc];
    let worst = 'pass';
    for (const s of list) {
      if (RANK[s.classification] > RANK[worst]) worst = s.classification;
    }
    const defectCounts = {};
    for (const s of list) {
      for (const k of [...s.failed_checks, ...s.uncertain_checks]) {
        defectCounts[k] = (defectCounts[k] ?? 0) + 1;
      }
    }
    const top_defects = Object.entries(defectCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 4)
      .map(([id, count]) => ({ id, count }));
    out[sc] = {
      classification: worst,
      routing: worst,
      total: list.length,
      fail: list.filter((s) => s.classification === 'fail').length,
      uncertain_or_split: list.filter((s) => s.classification === 'uncertain_or_split').length,
      pass: list.filter((s) => s.classification === 'pass').length,
      max_defect_p: r3(Math.max(0, ...list.map((s) => s.max_defect_p))),
      max_friction: r3(Math.max(0, ...list.map((s) => s.friction_score ?? 0))),
      top_defects,
    };
  }
  return out;
}

function renderMarkdown(report) {
  const s = report.summary;
  const lines = [
    `# Cold-Eyes Screen Gate: ${report.direction}`,
    '',
    `- **Mode:** \`${report.mode}\`${report.mock ? ' (mock)' : ''} · **Providers:** ${report.providers.join(', ')}${report.box_enabled ? ' · **Box probes:** on' : ''}`,
    `- **Screens:** ${s.total_screens} total — **${s.fail} fail**, **${s.uncertain_or_split} uncertain/split**, **${s.pass} pass**`,
    `- **Thresholds:** fail >= ${report.thresholds.fail}, uncertain >= ${report.thresholds.uncertain_low}, split >= ${report.thresholds.split}, friction >= 2.0`,
    '',
    '## By scenario',
    '',
    '| Scenario | Verdict | Screens | Fail | Uncertain/Split | Pass | Max p | Max friction | Top flags |',
    '|---|---|---:|---:|---:|---:|---:|---:|---|',
  ];
  for (const [sc, g] of Object.entries(report.by_scenario)) {
    const flags = g.top_defects.map((d) => `${d.id} (${d.count})`).join(', ') || '–';
    lines.push(`| ${sc} | ${g.classification} | ${g.total} | ${g.fail} | ${g.uncertain_or_split} | ${g.pass} | ${g.max_defect_p} | ${g.max_friction} | ${flags} |`);
  }

  const flagged = report.screens.filter((sc) => sc.classification !== 'pass');
  lines.push('', `## Flagged screens (${flagged.length})`, '');
  if (!flagged.length) {
    lines.push('All scanned screens passed cold-eyes checks.');
  } else {
    for (const sc of flagged) {
      const hits = [...sc.failed_checks.map((k) => `${k}=${sc.checks[k].avg_p} [FAIL]`), ...sc.uncertain_checks.map((k) => `${k}=${sc.checks[k].avg_p}`), ...sc.split_checks.map((k) => `${k} split=${sc.checks[k].split}`)];
      lines.push(`### ${sc.id} (${sc.classification} · ${sc.viewport} · friction=${sc.friction_score ?? '–'})`);
      lines.push(`- File: \`${sc.file}\``);
      if (sc.error) lines.push(`- Error: ${sc.error} (treated as uncertain_or_split so it is not skipped)`);
      if (hits.length) lines.push(`- Signals: ${hits.join(', ')}`);
      if (sc.boxes) {
        for (const [name, b] of Object.entries(sc.boxes)) {
          if (b.discoverability_miss) lines.push(`- Discoverability miss: **${name}** (presentP=${b.presentP})`);
          else if (b.region) lines.push(`- Located **${name}**: presentP=${b.presentP} region={x:${b.region.x}, y:${b.region.y}, w:${b.region.w}, h:${b.region.h}}`);
        }
      }
      lines.push('');
    }
  }
  return lines.join('\n') + '\n';
}

async function runDirection(dir, { providers, box, mode, max, mock, thresholds }) {
  const manifestPath = join(dir, 'captures/manifest.json');
  const manifest = readJson(manifestPath);
  const light = manifest.filter((c) => c.theme !== 'dark');
  let frames = light.length ? light : manifest;
  if (max && max > 0) frames = frames.slice(0, max);

  const canBox = box && providers !== 'gemini' && (mock || providers === 'jev' || providers === 'both' || (providers === 'auto' && availableProviders().includes('jev')));
  const usedProviders = new Set();

  const screens = await mapLimit(frames, 3, async (frame) => {
    const imgPath = join(LAB, frame.file);
    try {
      // Strict cold-eyes state: only the screenshot asset reference, zero spec/taste/caption leakage.
      const res = await decide({
        state: { screen: 'ui_screen' },
        questions: COLD_EYES_QUESTIONS,
        images: { ui_screen: imgPath },
        providers,
        mock,
      });
      res.providers.forEach((p) => usedProviders.add(p));
      const classified = classifyScreen(res.answers, thresholds);

      let boxes = null;
      if (canBox) {
        const boxRes = await decide({
          state: { screen: 'ui_screen' },
          questions: BOX_PROBE_QUESTIONS,
          images: { ui_screen: imgPath },
          providers: 'jev',
          mock,
        });
        const ba = boxRes.answers;
        const primP = ba.primary_action_present?.avg_p ?? 0;
        const destP = ba.destructive_action_present?.avg_p ?? 0;
        const editorExpected = (ba.is_editor_or_modal?.avg_p ?? 0) >= 0.50 || classified.checks.hidden_destructive_action.avg_p >= thresholds.uncertain_low;

        boxes = {
          primary_action: {
            presentP: r3(primP),
            region: primP >= 0.50 ? (ba.primary_action_box?.region ?? null) : null,
            confidence: primP >= 0.50 ? (ba.primary_action_box?.confidence ?? null) : null,
            expected: true,
            discoverability_miss: primP < 0.50,
          },
          destructive_action: {
            presentP: r3(destP),
            region: destP >= 0.50 ? (ba.destructive_action_box?.region ?? null) : null,
            confidence: destP >= 0.50 ? (ba.destructive_action_box?.confidence ?? null) : null,
            expected: editorExpected,
            discoverability_miss: editorExpected && destP < 0.50,
          },
        };
      }

      return {
        id: frame.id,
        file: frame.file,
        viewport: frame.viewport ?? 'desktop',
        scenario: groupOf(frame.id),
        ...classified,
        boxes,
        latencyMs: res.latencyMs,
      };
    } catch (err) {
      return {
        id: frame.id,
        file: frame.file,
        viewport: frame.viewport ?? 'desktop',
        scenario: groupOf(frame.id),
        classification: 'uncertain_or_split',
        routing: 'uncertain_or_split',
        max_defect_p: 0,
        max_split: 0,
        friction_score: null,
        failed_checks: [],
        uncertain_checks: [],
        split_checks: [],
        checks: {},
        boxes: null,
        error: err.message,
        latencyMs: 0,
      };
    }
  });

  const by_scenario = summarizeByScenario(screens);
  const routing = {};
  for (const [sc, g] of Object.entries(by_scenario)) routing[sc] = g.routing;
  for (const s of screens) {
    const key = `${s.scenario}-${s.viewport}`;
    if (!routing[key] || RANK[s.routing] > RANK[routing[key]]) routing[key] = s.routing;
  }
  const defectTotals = {};
  for (const s of screens) {
    for (const k of [...s.failed_checks, ...s.uncertain_checks]) {
      defectTotals[k] = (defectTotals[k] ?? 0) + 1;
    }
  }
  const failCount = screens.filter((s) => s.classification === 'fail').length;
  const uncCount = screens.filter((s) => s.classification === 'uncertain_or_split').length;
  const passCount = screens.filter((s) => s.classification === 'pass').length;
  const totalLatency = screens.reduce((sum, s) => sum + (s.latencyMs ?? 0), 0);
  const discoverabilityMisses = screens.reduce((sum, s) => {
    if (!s.boxes) return sum;
    return sum + Object.values(s.boxes).filter((b) => b.discoverability_miss).length;
  }, 0);

  const report = {
    direction: basename(dir),
    mode,
    gate_passed: failCount === 0,
    mock: isMockMode(mock),
    providers: [...usedProviders],
    box_enabled: canBox,
    thresholds,
    generated_at: new Date().toISOString(),
    summary: {
      total_screens: screens.length,
      fail: failCount,
      uncertain_or_split: uncCount,
      pass: passCount,
      discoverability_misses: canBox ? discoverabilityMisses : null,
      total_latency_ms: totalLatency,
      avg_latency_ms: Math.round(totalLatency / (screens.length || 1)),
      top_defects: Object.entries(defectTotals)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([id, count]) => ({ id, count })),
    },
    routing,
    by_scenario,
    screens,
  };

  writeJson(join(dir, 'screen-gate.json'), report);
  writeFileSync(join(dir, 'screen-gate.md'), renderMarkdown(report));
  const tag = mode === 'gate' ? (failCount ? 'GATE FAIL' : 'GATE PASS') : 'shadow';
  console.log(`${rel(dir)}: ${screens.length} screens [${tag}] — ${failCount} fail, ${uncCount} uncertain/split, ${passCount} pass -> ${rel(join(dir, 'screen-gate.json'))}`);
  return report;
}

// ---- Shadow-mode calibration comparison ----

function extractFindingScenarios(f) {
  const blob = [f.rule ?? '', f.saw ?? '', ...(f.steps ?? []), ...(Array.isArray(f.evidence) ? f.evidence : [f.evidence ?? ''])].join(' ');
  const found = new Set();
  for (const m of blob.matchAll(/(?:#|\b)(s\d\d)(?:-|\b)/gi)) found.add(m[1].toLowerCase());
  for (const m of blob.matchAll(/(edge-[a-z0-9]+)/gi)) found.add(m[1].toLowerCase());
  return found.size ? [...found] : ['general'];
}

function runCompare(dirArg) {
  const dir = existsSync(resolve(dirArg)) ? resolve(dirArg) : join(LAB, dirArg);
  const sgPath = join(dir, 'screen-gate.json');
  if (!existsSync(sgPath)) {
    console.error(`No screen-gate.json found at ${rel(sgPath)}. Run screen-gate.mjs on this direction first.`);
    process.exit(1);
  }
  const sg = readJson(sgPath);
  const intrPath = join(dir, 'interrogate/merged.json');
  const walksPath = join(dir, 'walks/summary.json');
  const intr = existsSync(intrPath) ? readJson(intrPath) : null;
  const walks = existsSync(walksPath) ? readJson(walksPath) : null;

  const intrBySc = {};
  const reproduced = (intr?.findings ?? []).filter((f) => !f.status || f.status === 'reproduced');
  for (const f of reproduced) {
    for (const sc of extractFindingScenarios(f)) {
      if (!intrBySc[sc]) intrBySc[sc] = [];
      intrBySc[sc].push({ id: f.id, severity: f.severity ?? 'med', rule: f.rule ?? '' });
    }
  }

  const walksBySc = {};
  for (const w of walks?.walks ?? []) {
    const sc = `s${String(w.scenario).padStart(2, '0')}`;
    if (!walksBySc[sc]) walksBySc[sc] = { total: 0, failed: 0, dead_ends: 0, confusions: 0 };
    walksBySc[sc].total++;
    if (!w.met_success_condition) walksBySc[sc].failed++;
    walksBySc[sc].dead_ends += (w.dead_ends ?? []).length;
    walksBySc[sc].confusions += (w.confusions ?? []).length;
  }

  const allScenarios = [...new Set([...Object.keys(sg.by_scenario ?? {}), ...Object.keys(intrBySc), ...Object.keys(walksBySc)])].sort();
  const rows = [];
  const counts = { both_flagged: 0, both_clean: 0, screen_gate_only: 0, missed_by_screen_gate: 0 };

  for (const sc of allScenarios) {
    const sgVerdict = sg.by_scenario?.[sc]?.classification ?? 'not_scanned';
    const sgFlagged = sgVerdict === 'fail' || sgVerdict === 'uncertain_or_split';
    const iList = intrBySc[sc] ?? [];
    const wStat = walksBySc[sc] ?? null;
    const walkIssues = wStat ? wStat.failed + wStat.dead_ends + wStat.confusions : 0;
    const downstreamIssue = iList.length > 0 || walkIssues > 0;

    let alignment = 'not_scanned';
    if (sgVerdict !== 'not_scanned') {
      if (sgFlagged && downstreamIssue) alignment = 'both_flagged';
      else if (!sgFlagged && !downstreamIssue) alignment = 'both_clean';
      else if (sgFlagged && !downstreamIssue) alignment = 'screen_gate_only';
      else alignment = 'missed_by_screen_gate';
      counts[alignment]++;
    }

    rows.push({
      scenario: sc,
      screen_gate: sgVerdict,
      interrogate_reproduced: iList.length,
      interrogate_severities: iList.map((x) => x.severity),
      walk_failed: wStat?.failed ?? 0,
      walk_friction: wStat ? wStat.dead_ends + wStat.confusions : 0,
      alignment,
    });
  }

  const compared = counts.both_flagged + counts.both_clean + counts.screen_gate_only + counts.missed_by_screen_gate;
  const sgFlagTotal = counts.both_flagged + counts.screen_gate_only;
  const sgPassTotal = counts.both_clean + counts.missed_by_screen_gate;
  const comparison = {
    direction: sg.direction,
    generated_at: new Date().toISOString(),
    sources: {
      screen_gate: rel(sgPath),
      interrogate_merged: intr ? rel(intrPath) : null,
      walks_summary: walks ? rel(walksPath) : null,
    },
    summary: {
      scenarios_compared: compared,
      ...counts,
      flagged_overlap_rate: sgFlagTotal ? r3(counts.both_flagged / sgFlagTotal) : null,
      pass_clean_rate: sgPassTotal ? r3(counts.both_clean / sgPassTotal) : null,
    },
    rows,
  };

  writeJson(join(dir, 'screen-gate-compare.json'), comparison);
  console.log(`# Shadow Calibration Compare: ${sg.direction}\n`);
  console.log(`Sources: screen-gate (${sg.providers.join(',')}), interrogate=${intr ? `${reproduced.length} reproduced` : 'missing'}, walks=${walks ? `${walks.met}/${walks.total} met` : 'missing'}\n`);
  console.log('| Scenario | Screen Gate | Interrogate | Walk Fails | Walk Friction | Alignment |');
  console.log('|---|---|---:|---:|---:|---|');
  for (const r of rows) {
    console.log(`| ${r.scenario} | ${r.screen_gate} | ${r.interrogate_reproduced} | ${r.walk_failed} | ${r.walk_friction} | ${r.alignment} |`);
  }
  console.log(`\nSummary: compared=${compared}, both_flagged=${counts.both_flagged}, both_clean=${counts.both_clean}, screen_gate_only=${counts.screen_gate_only}, missed=${counts.missed_by_screen_gate}`);
  console.log(`Saved: ${rel(join(dir, 'screen-gate-compare.json'))}`);
}

// ---- CLI ----

const argv = process.argv.slice(2);
const takeFlag = (name, dflt = null) => {
  const i = argv.indexOf(name);
  if (i < 0) return dflt;
  const v = argv[i + 1];
  argv.splice(i, 2);
  return v;
};
const hasFlag = (name) => {
  const i = argv.indexOf(name);
  if (i < 0) return false;
  argv.splice(i, 1);
  return true;
};

const providersFlag = takeFlag('--providers');
const modeFlag = takeFlag('--mode');
const maxFlag = Number(takeFlag('--max', '0')) || 0;
const boxFlag = hasFlag('--box');
const mockFlag = hasFlag('--mock');
const [first, second] = argv;

if (!first) {
  console.error('usage: screen-gate.mjs <stage|directionDir> [--providers auto|jev|gemini|both] [--box] [--mode shadow|gate] [--max N] [--mock]');
  console.error('       screen-gate.mjs compare <directionDir>');
  process.exit(2);
}

if (first === 'compare') {
  if (!second) {
    console.error('usage: screen-gate.mjs compare <directionDir>');
    process.exit(2);
  }
  runCompare(second);
} else {
  const cfg = getDecisionsConfig();
  const useMock = isMockMode(mockFlag);
  if (!cfg.enabled && !providersFlag && !useMock) {
    console.log('screen-gate: skipped (lab.json "decisions.enabled" is false; set decisions.enabled=true or pass --providers / --mock to run).');
    process.exit(0);
  }
  const mode = modeFlag ?? cfg.mode ?? 'shadow';
  if (!['shadow', 'gate'].includes(mode)) {
    console.error(`Invalid --mode "${mode}" (use shadow or gate).`);
    process.exit(2);
  }
  const dirs = resolveTargetDirs(first);
  if (!dirs.length) {
    console.error(`No captured directions found for "${first}" (expected captures/manifest.json).`);
    process.exit(1);
  }
  const providers = providersFlag ?? cfg.providers ?? 'auto';
  for (const dir of dirs) {
    await runDirection(dir, { providers, box: boxFlag, mode, max: maxFlag, mock: useMock, thresholds: cfg.thresholds });
  }
}
