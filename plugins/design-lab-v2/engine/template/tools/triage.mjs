// Advisory Gate Note Triage (D31 levels, note kinds, cut/park signals, suggested verdicts).
//
//   node tools/triage.mjs <gateId> [--providers auto|jev|gemini|both] [--mock]
//
// Reads stages/gates/<gateId>.feedback.json and board/gates/<gateId>/gate.json.
// Writes stages/gates/<gateId>.triage.json and stages/gates/<gateId>.triage.md.
// Strictly advisory: NEVER writes stages/gates/<gateId>.verdicts.json.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, LAB, readJson, rel, writeJson } from './lib.mjs';
import { availableProviders, decide, getDecisionsConfig, isMockMode, mapLimit } from './decide.mjs';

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
  preference: 'Preference about look, feel, layout, density, wording, or interaction style.',
  domain_fact: 'Fact about how the real product, users, or domain works.',
  decision: 'Explicit product call settling what should or should not be included.',
  cut_request: 'Explicit request to remove, hide, or simplify an unnecessary element or feature.',
  open_question: 'Uncertain thought, exploration idea, or request to test contrasting options.',
};

const VERDICT_CRITERIA = {
  keep: 'The reviewer likes it, endorses it, or wants to keep or build on it as-is.',
  nudge: 'The reviewer sees value in it but wants changes, tweaks, simplifications, cuts, or grafts.',
  drop: 'The reviewer dislikes it, finds it unnecessary or wrong, or wants to drop, scrap, or remove it.',
};

const LEVEL_ORDER = Object.keys(FEEDBACK_LEVEL_CRITERIA);

function buildQuestions(stage, stageAsk) {
  const focus = stageAsk ? `${stage} ("${stageAsk}")` : stage;
  return {
    feedback_level: { type: 'choice', instructions: 'Which design feedback level (L1–L7) does `owner_note` primarily address?', criteria: FEEDBACK_LEVEL_CRITERIA },
    note_kind: { type: 'choice', instructions: 'What kind of feedback is `owner_note`?', criteria: NOTE_KIND_CRITERIA },
    wants_cut_or_simplify: {
      type: 'noul',
      instructions: 'Is `owner_note` asking to remove, cut, hide, or simplify something?',
      criteria: { true: 'The owner asks to remove, drop, hide, trim, or simplify an element or feature.', false: 'The owner is not asking to cut or simplify anything.' },
    },
    should_park_for_later_stage: {
      type: 'noul',
      instructions: `Given the current gate stage is ${focus}, is \`owner_note\` mainly about a later-stage concern (such as wording L6 or visual polish L7 during F0/sculpt) that should be parked for Phase 4?`,
      criteria: { true: `The note targets a later stage than ${stage} and should be parked.`, false: `The note fits ${stage} (or a higher level) and should be handled now.` },
    },
    suggested_verdict: { type: 'choice', instructions: 'Based ONLY on `owner_note`, which verdict does the reviewer lean toward for this item?', criteria: VERDICT_CRITERIA },
  };
}

function itemKeyOf(n) {
  if (n.about?.direction) return n.about.part ? `${n.about.direction}::${n.about.part}` : n.about.direction;
  if (n.about?.question) return `question:${n.about.question}`;
  if (n.id === 'gate' || n.about?.gate) return 'gate';
  return 'general';
}

function topChoice(ans) {
  if (!ans) return { choice: null, p: null };
  if (ans.choice) return { choice: ans.choice, p: ans.p ?? ans.probabilities?.[ans.choice] ?? null };
  const probs = ans.probabilities ?? {};
  const best = Object.entries(probs).sort(([, a], [, b]) => b - a)[0];
  return best ? { choice: best[0], p: best[1] } : { choice: null, p: null };
}

function renderMarkdown(report) {
  const s = report.summary;
  const lines = [
    `# Advisory Gate Triage: ${report.gate}`,
    '',
    '> **Advisory only** — never writes `verdicts.json`. Read the owner\'s words before recording verdicts.',
    '',
    `- **Stage:** ${report.stage} · **Providers:** ${report.providers.join(', ')}${report.mock ? ' (mock)' : ''}`,
    `- **Notes:** ${s.triaged} triaged, ${s.skipped} skipped · **Needs review:** ${s.needs_orchestrator_review}`,
    '',
    '| Item | Note ID | Suggested | p_max | Level | Kind | Park? | Owner note |',
    '|---|---|---|---:|---|---|---:|---|',
    ...report.notes.map((n) => `| ${n.item} | ${n.id} | **${n.suggested_verdict ?? '–'}** | ${n.p_max ?? '–'} | ${n.feedback_level ?? '–'} | ${n.note_kind ?? '–'} | ${n.should_park_for_later_stage ?? '–'} | ${n.text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').slice(0, 120)} |`),
    '',
  ];
  return lines.join('\n');
}

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const has = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
const providersFlag = flag('--providers');
if (has('--mock')) process.env.DESIGN_LAB_DECIDE_MOCK = '1';
const gateId = argv[0];
if (!gateId) { console.error('usage: triage.mjs <gateId> [--providers auto|jev|gemini|both] [--mock]'); process.exit(2); }

const fbPath = join(LAB, 'stages/gates', `${gateId}.feedback.json`);
if (!existsSync(fbPath)) { console.error(`No feedback at ${rel(fbPath)}`); process.exit(1); }
const fb = readJson(fbPath);
const gatePath = join(LAB, 'board/gates', gateId, 'gate.json');
const gate = existsSync(gatePath) ? readJson(gatePath) : null;
const stage = gate?.stage ?? 'F0';
const stageAsk = gate?.ask ?? CONFIG.feedback_levels?.[stage]?.ask ?? '';
const cfg = getDecisionsConfig();
const want = providersFlag ?? cfg.providers ?? 'auto';
const providers = want === 'both' ? ['jev', 'gemini']
  : want === 'jev' || want === 'gemini' ? [want]
  : isMockMode() ? ['jev', 'gemini']
  : (availableProviders().length ? availableProviders() : ['jev']);

const rawNotes = fb.notes ?? [];
const textNotes = rawNotes.filter((n) => (n?.text ?? '').trim());
const questions = buildQuestions(stage, stageAsk);

const triaged = await mapLimit(textNotes, 4, async (n) => {
  const res = await decide({
    state: { owner_note: n.text.trim(), item: itemKeyOf(n), stage },
    questions,
    providers,
  });
  const lvl = topChoice(res.answers.feedback_level);
  const kind = topChoice(res.answers.note_kind);
  const verd = topChoice(res.answers.suggested_verdict);
  const cutP = res.answers.wants_cut_or_simplify?.p ?? null;
  const parkP = res.answers.should_park_for_later_stage?.p ?? null;
  const lowConf = verd.p != null && verd.p < 0.65;
  return {
    id: n.id,
    item: itemKeyOf(n),
    text: n.text.trim(),
    feedback_level: lvl.choice,
    note_kind: kind.choice,
    suggested_verdict: verd.choice,
    p_max: verd.p != null ? Math.round(verd.p * 1000) / 1000 : null,
    wants_cut_or_simplify: cutP != null ? Math.round(cutP * 1000) / 1000 : null,
    should_park_for_later_stage: parkP != null ? Math.round(parkP * 1000) / 1000 : null,
    needs_orchestrator_review: lowConf || kind.choice === 'domain_fact' || kind.choice === 'decision',
  };
});

const report = {
  gate: gateId,
  stage,
  providers,
  mock: isMockMode(),
  triaged_at: new Date().toISOString(),
  summary: {
    triaged: triaged.length,
    skipped: rawNotes.length - textNotes.length,
    needs_orchestrator_review: triaged.filter((n) => n.needs_orchestrator_review).length,
  },
  notes: triaged,
};
writeJson(join(LAB, 'stages/gates', `${gateId}.triage.json`), report);
writeFileSync(join(LAB, 'stages/gates', `${gateId}.triage.md`), renderMarkdown(report));
console.log(`triage ${gateId}: ${triaged.length} note(s) triaged (${report.summary.needs_orchestrator_review} flagged for review) → stages/gates/${gateId}.triage.md`);
