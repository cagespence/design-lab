// Advisory Gate Note Triage (D31 levels, note kinds, cut/park signals, suggested verdicts).
//
//   node tools/triage.mjs <gateId> [--providers auto|jev|gemini|both] [--mock]
//
// Reads stages/gates/<gateId>.feedback.json and board/gates/<gateId>/gate.json (if present).
// Writes stages/gates/<gateId>.triage.json and stages/gates/<gateId>.triage.md.
// Strictly advisory: NEVER writes or modifies stages/gates/<gateId>.verdicts.json.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, LAB, readJson, rel, writeJson } from './lib.mjs';
import { decide, getDecisionsConfig, isMockMode, mapLimit } from './decide.mjs';

const FEEDBACK_LEVEL_CRITERIA = {
  L1_problem: 'Problem, strategy, or whether this is the right job to solve at all.',
  L2_concept_scope: 'Core concept, mental model, feature scope, or whether a whole section or feature should exist.',
  L3_flow_structure: 'Multi-step flow, navigation, screen/tab placement, or step sequence.',
  L4_layout_hierarchy: 'Layout, grouping, visual emphasis, density, or what stands out first.',
  L5_interaction_states: 'Controls, affordances, input behavior, hover/toggle states, or how an interaction feels.',
  L6_wording: 'Copy, labels, button naming, or removing redundant explanatory text.',
  L7_visual_surface: 'Colors, icons, borders, styling, or visual polish.',
};

const NOTE_KIND_CRITERIA = {
  taste: 'Preference about look, feel, layout, density, wording, or interaction style.',
  domain_fact: 'Fact about how the real product, users, or domain works.',
  decision: 'Explicit product call settling what should or should not be included.',
  cut_request: 'Explicit request to remove, hide, or simplify an unnecessary element or feature.',
  open_question: 'Uncertain thought, exploration idea, or request to research or test options.',
};

const VERDICT_CRITERIA = {
  keep: 'The reviewer likes it, endorses it, or wants to keep or build on it as-is.',
  nudge: 'The reviewer sees value in it but wants changes, tweaks, simplifications, cuts, or grafts.',
  drop: 'The reviewer dislikes it, finds it unnecessary or wrong, or wants to drop, scrap, or remove it.',
};

const LEVEL_ORDER = Object.keys(FEEDBACK_LEVEL_CRITERIA);
const QUESTION_IDS = ['feedback_level', 'note_kind', 'wants_cut_or_simplify', 'should_park_for_later_stage', 'suggested_verdict'];

function buildQuestions(stage, stageAsk) {
  const focus = stageAsk ? `${stage} ("${stageAsk}")` : stage;
  return {
    feedback_level: {
      type: 'choice',
      instructions: 'Which design feedback level (L1–L7) does `owner_note` primarily address?',
      criteria: FEEDBACK_LEVEL_CRITERIA,
    },
    note_kind: {
      type: 'choice',
      instructions: 'What kind of feedback is `owner_note`?',
      criteria: NOTE_KIND_CRITERIA,
    },
    wants_cut_or_simplify: {
      type: 'noul',
      instructions: 'Is `owner_note` asking to remove, cut, hide, or simplify something?',
      criteria: {
        true: 'The owner asks to remove, drop, hide, trim, or simplify an element or feature.',
        false: 'The owner is not asking to cut or simplify anything.',
      },
    },
    should_park_for_later_stage: {
      type: 'noul',
      instructions: `Given the current gate stage is ${focus}, is \`owner_note\` mainly about a later-stage concern (such as wording/copy L6 or visual polish L7 during F0/F1/F2) that should be parked for a later stage instead of acted on now?`,
      criteria: {
        true: `The note targets a later stage than ${stage} and should be parked until that stage.`,
        false: `The note fits ${stage} (or an earlier strategic/structural level) and should be handled now.`,
      },
    },
    suggested_verdict: {
      type: 'choice',
      instructions: 'Based ONLY on `owner_note`, which verdict does the reviewer lean toward for this item?',
      criteria: VERDICT_CRITERIA,
    },
  };
}

function itemKeyOf(n) {
  if (n.about?.direction) return n.about.part ? `${n.about.direction}::${n.about.part}` : n.about.direction;
  if (n.about?.question) return `question:${n.about.question}`;
  if (n.about?.pair) return `pair:${n.about.pair}`;
  if (n.id === 'gate' || n.about?.gate) return 'gate';
  return 'general';
}

function loadGateData(gateId) {
  for (const p of [join(LAB, 'board/gates', gateId, 'gate.json'), join(LAB, 'board/build/gate.json')]) {
    if (!existsSync(p)) continue;
    const g = readJson(p);
    if (g.gate_id === gateId) return g;
  }
  return null;
}

function renderMarkdown(report) {
  const s = report.summary;
  const lines = [
    `# Advisory Gate Triage: ${report.gate}`,
    '',
    '> **Advisory only** — this tool never writes `verdicts.json`. Read the owner\'s words before recording verdicts.',
    '',
    `- **Stage:** ${report.stage} · **Providers:** ${report.providers.join(', ')}${report.mock ? ' (mock)' : ''}`,
    `- **Notes:** ${s.triaged} triaged, ${s.skipped} skipped (${s.skipped_choice_only} choice-only) · **Needs orchestrator review:** ${s.needs_orchestrator_review}`,
    '',
    '## Suggested verdicts (advisory)',
    '',
    '| Item | Note ID | Suggested | p_max | Agree | Review? | Reasons | Owner note |',
    '|---|---|---|---:|---|---|---|---|',
  ];

  for (const n of report.notes) {
    const quote = n.text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 120);
    const reasons = n.review_reasons.join('; ') || '–';
    lines.push(`| ${n.item} | ${n.id} | **${n.suggested_verdict}** | ${n.p_max ?? '–'} | ${n.providers_agree ? 'yes' : 'no'} | ${n.needs_orchestrator_review ? 'YES' : 'no'} | ${reasons} | ${quote} |`);
  }

  lines.push('', '## By feedback level (D31)', '');
  for (const lvl of LEVEL_ORDER) {
    const list = report.notes.filter((n) => n.feedback_level === lvl);
    if (!list.length) continue;
    lines.push(`### ${lvl} (${list.length})`);
    for (const n of list) {
      lines.push(`- **${n.item}** (${n.note_kind}, verdict=${n.suggested_verdict} p=${n.p_max ?? '–'}${n.needs_orchestrator_review ? ', REVIEW' : ''}): ${n.text.replace(/\s+/g, ' ')}`);
    }
    lines.push('');
  }

  const park = report.notes.filter((n) => n.should_park_for_later_stage >= 0.5).sort((a, b) => b.should_park_for_later_stage - a.should_park_for_later_stage);
  lines.push(`## Park candidates (${park.length})`, '');
  if (!park.length) lines.push('None.');
  for (const n of park) {
    lines.push(`- **${n.item}** (park_p=${n.should_park_for_later_stage}, level=${n.feedback_level}): ${n.text.replace(/\s+/g, ' ')}`);
  }

  const facts = report.notes.filter((n) => n.note_kind === 'domain_fact');
  lines.push('', `## Domain facts (${facts.length})`, '');
  if (!facts.length) lines.push('None.');
  for (const n of facts) {
    lines.push(`- **${n.item}** (${n.id}): ${n.text.replace(/\s+/g, ' ')}`);
  }

  const cuts = report.notes.filter((n) => n.note_kind === 'cut_request' || n.wants_cut_or_simplify >= 0.5).sort((a, b) => b.wants_cut_or_simplify - a.wants_cut_or_simplify);
  lines.push('', `## Cut / simplify signals (${cuts.length})`, '');
  if (!cuts.length) lines.push('None.');
  for (const n of cuts) {
    lines.push(`- **${n.item}** (cut_p=${n.wants_cut_or_simplify}, kind=${n.note_kind}): ${n.text.replace(/\s+/g, ' ')}`);
  }

  return lines.join('\n') + '\n';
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
const mockFlag = hasFlag('--mock');
const [gateId] = argv;

if (!gateId) {
  console.error('usage: triage.mjs <gateId> [--providers auto|jev|gemini|both] [--mock]');
  process.exit(2);
}

const cfg = getDecisionsConfig();
const useMock = isMockMode(mockFlag);
if (!cfg.enabled && !providersFlag && !useMock) {
  console.log('triage: skipped (lab.json "decisions.enabled" is false; set decisions.enabled=true or pass --providers / --mock to run).');
  process.exit(0);
}

const fbPath = join(LAB, 'stages/gates', `${gateId}.feedback.json`);
if (!existsSync(fbPath)) {
  console.error(`No feedback found at ${rel(fbPath)}.`);
  process.exit(1);
}

const fb = readJson(fbPath);
const gate = loadGateData(gateId);
const stage = gate?.stage ?? 'unknown';
const stageAsk = gate?.ask ?? CONFIG.feedback_levels?.[stage]?.ask ?? null;
const questions = buildQuestions(stage, stageAsk);
const providers = providersFlag ?? cfg.providers ?? 'auto';

const allNotes = fb.notes ?? [];
let skippedChoiceOnly = 0;
let skippedEmpty = 0;
const toTriage = [];

for (const n of allNotes) {
  const text = (n?.text ?? '').trim();
  if (!text) {
    if (n?.about?.question && n?.choice) skippedChoiceOnly++;
    else skippedEmpty++;
    continue;
  }
  toTriage.push({ note: n, text, item: itemKeyOf(n) });
}

const usedProviders = new Set();
const triaged = await mapLimit(toTriage, 4, async ({ note, text, item }) => {
  const res = await decide({
    state: {
      gate: gateId,
      stage,
      stage_ask: stageAsk,
      target_item: item,
      note_box_kind: note.kind ?? null,
      owner_note: text,
    },
    questions,
    providers,
    mock: useMock,
  });
  res.providers.forEach((p) => usedProviders.add(p));
  const a = res.answers;
  const verdict = a.suggested_verdict;
  const level = a.feedback_level;
  const kind = a.note_kind;
  const wantsCut = a.wants_cut_or_simplify;
  const park = a.should_park_for_later_stage;

  const disagreed = QUESTION_IDS.filter((k) => a[k]?.providers_agree === false);
  const providers_agree = disagreed.length === 0;
  const p_max = verdict?.p_max ?? null;
  const review_reasons = [];
  if (!providers_agree) review_reasons.push(`providers_disagree(${disagreed.join(',')})`);
  if (p_max == null || p_max < 0.70) review_reasons.push(`p_max<0.70(${p_max ?? 'null'})`);
  if (verdict?.choice === 'nudge') review_reasons.push('suggested_verdict=nudge');
  const needs_orchestrator_review = review_reasons.length > 0;

  return {
    id: note.id,
    item,
    about: note.about ?? {},
    ...(note.kind ? { kind: note.kind } : {}),
    text,
    feedback_level: level?.choice ?? null,
    feedback_level_p_max: level?.p_max ?? null,
    note_kind: kind?.choice ?? null,
    note_kind_p_max: kind?.p_max ?? null,
    wants_cut_or_simplify: wantsCut?.avg_p ?? 0,
    should_park_for_later_stage: park?.avg_p ?? 0,
    suggested_verdict: verdict?.choice ?? null,
    p_max,
    margin: verdict?.margin ?? null,
    providers_agree,
    needs_orchestrator_review,
    review_reasons,
    answers: a,
    latencyMs: res.latencyMs,
  };
});

const byLevel = {};
const byKind = {};
const byVerdict = { keep: 0, nudge: 0, drop: 0 };
const byItem = {};
for (const n of triaged) {
  if (n.feedback_level) byLevel[n.feedback_level] = (byLevel[n.feedback_level] ?? 0) + 1;
  if (n.note_kind) byKind[n.note_kind] = (byKind[n.note_kind] ?? 0) + 1;
  if (n.suggested_verdict && n.suggested_verdict in byVerdict) byVerdict[n.suggested_verdict]++;
  if (!byItem[n.item]) byItem[n.item] = { notes: [], suggested_verdicts: [], needs_orchestrator_review: false };
  byItem[n.item].notes.push(n.id);
  if (n.suggested_verdict) byItem[n.item].suggested_verdicts.push(n.suggested_verdict);
  if (n.needs_orchestrator_review) byItem[n.item].needs_orchestrator_review = true;
}

const report = {
  gate: gateId,
  stage,
  advisory: true,
  mock: useMock,
  providers: [...usedProviders],
  generated_at: new Date().toISOString(),
  summary: {
    total_notes_in_feedback: allNotes.length,
    triaged: triaged.length,
    skipped: skippedChoiceOnly + skippedEmpty,
    skipped_choice_only: skippedChoiceOnly,
    needs_orchestrator_review: triaged.filter((n) => n.needs_orchestrator_review).length,
    park_candidates: triaged.filter((n) => n.should_park_for_later_stage >= 0.5).length,
    domain_facts: triaged.filter((n) => n.note_kind === 'domain_fact').length,
    by_level: byLevel,
    by_kind: byKind,
    suggested_verdicts: byVerdict,
  },
  by_item: byItem,
  notes: triaged,
};

const outJson = join(LAB, 'stages/gates', `${gateId}.triage.json`);
const outMd = join(LAB, 'stages/gates', `${gateId}.triage.md`);
writeJson(outJson, report);
writeFileSync(outMd, renderMarkdown(report));
console.log(`triage ${gateId} (${stage}): ${triaged.length} notes triaged (${report.summary.needs_orchestrator_review} need orchestrator review, ${report.summary.park_candidates} park candidates) -> ${rel(outJson)}`);
