# Design lab (v2): rules for every agent

You are working in an isolated design lab (`design-lab-v2`). The lab designs one product experience
from first principles: `lab.json` names it, and `brief/` describes it. These rules apply to every
agent: scouts, builders, walkers, reviewers, the synthesizer and the orchestrator.

## What you may read

- `brief/`: the whole product brief.
  - `frame.md`: the problem, job stories, goals, non-goals, constraints, assumptions with status,
    open questions, and the append-only Changes log.
  - `spec.md`: capabilities, Limits, and reading rules.
  - `people-and-scenarios.md`: first-class surfaces, people, entry points, and numbered scenarios.
  - `context.md`, if it exists: the system around what the lab designs (constraints, data, rules,
    vocabulary — never a layout to copy).
  - `decisions.md`: product decisions the owner made at gates. They bind as firmly as `spec.md`.
- `lab.json`: viewports, hero scenarios (`owner_scenarios`), first-class surfaces, edge cases,
  constraints, active `craft.rules`, and stage settings.
- `stages/gates/<gateId>.json`, when your prompt names it: the owner's verbatim gate notes, marks,
  answers, variation picks and verdicts for this lab.
- `references/`: scouted screens, `.measure.json` measurements, and `INDEX.md` syntheses.
- `data/sample-data.json`: realistic domain data with `typical`, `empty`, and `stress` profiles.
- Your own task folder, plus `prompts/`, `critics/`, and `lenses.json` when your prompt names them.

## What you must never read

- Anything outside this lab folder, unless `lab.json` explicitly allows a path for your step (only
  the F3 design system copy and the optional Phase 3 `reality-check` read outside the lab).
- Other directions' folders, unless your prompt hands them to you (grafts, hardening synthesis,
  review packs).

The isolation guard (`tools/guard.mjs` and `.agents/agy-guard.mjs`) enforces this and fails closed.

## Where you write

Write only inside the folder your prompt names, scratch scripts and temporary files included. Never
edit `brief/`, `lab.json`, `prompts/`, `critics/`, `lenses.json`, `tools/`, `workflows/`, `runbook/`
or `board/` unless you are the orchestrator. Treat any guard refusal as a hard rule, not an obstacle.

## Checking your own work (Craft Floor on pass 1)

- Run `node LAB/tools/capture.mjs` (never a shared browser pane). It writes:
  - `captures/qa.json` (unlabeled controls, contrast < 2:1, horizontal or clipped overflow)
  - `captures/craft-dom.json` (deterministic DOM craft floor: on-screen instructions, keyboard
    legends, long button labels, word budgets, boxes in boxes, mixed sibling control heights,
    numbered references, build vocabulary, timestamps unless exempted).
- Clear every `qa.json` issue and clear deterministic `craft-dom.json` findings *inside your build
  turn* before finishing. If your sandbox blocks Chromium (non-Claude CLI families), note it in your
  summary and finish — the orchestrator captures and checks immediately via `tools/pipeline.mjs`.
- Put `data-main` on the one primary element each screen is for.
- Honor active standing craft heuristics in `lab.json` `craft.rules` unless your direction's
  `craft_exemptions` explicitly turns one off for your lens.

## Fidelity & design discipline

- **Probes (Phase 0):** ugly grayscale 1-screen framing tests. Speed over polish.
- **F0 (Concepts):** concise ~350–500 word thesis + standalone grayscale HTML hero frame(s).
- **Sculpt (Phase 2):** thin, **clickable** grayscale/neutral-kit prototype covering **hero
  scenarios** only, pre-wired with `data-var-slot` / `window.gateSlots()` swappable design axes.
- **Harden (Phase 3):** full-spec clickable neutral-kit prototype covering **all** scenarios, **all**
  `#edge-*` routes, **all** first-class surfaces, and 3 switchable data profiles (`typical`, `empty`,
  `stress`) via `window.gateDataProfiles()` / `window.gateSetDataProfile(name)`.
- **Visual (Phase 4a):** 1-screen hi-fi visual tone/density explorations before porting the full app.
- **F3 (Phase 4b):** hi-fi prototype in `stages/F3/ds/`, light + dark themes, preserving all flows
  and data profiles.
- Plain language throughout. Name things the way the people in the brief would, never system jargon.
