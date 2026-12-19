# Fix defects: make a prototype rock-solid

Interrogation, persona walks, and screen coherence checks found objective defects in this
prototype. You fix every assigned defect and broken walk without changing the design itself, so the
prototype is clean before reality-checking, visual polish, or owner review.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the prototype's
folder), `FINDINGS` (`DIR/interrogate/merged.json` or `none`), `WALKS` (`DIR/walks/summary.json` or
`none`), and `SEVERITIES` (comma-separated severities to fix, e.g. `high,med`).

## Read

1. `LAB/AGENTS.md`, and follow it. Write only inside `DIR`.
2. `FINDINGS` (when not `none`): every finding whose `severity` is in `SEVERITIES` and whose
   `status` is `reproduced` or `code_only` is yours to fix. Skip `not_reproduced`.
3. `WALKS` (when not `none`): read `walks/summary.json` and the individual `DIR/walks/*.json` files
   for every run where `met_success_condition` is `false`, `completed` is `false`, `dead_clicks > 0`,
   or `dead_ends` is non-empty. Every dead click and every failed walk is yours to fix.
4. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md`, and
   `LAB/lab.json`.
5. `DIR/craft-fixed.md` and `DIR/applied.md`, if present. Those fixes are deliberate—preserve them.
6. `DIR/screen-gate.json`, if present: inspect `screens[]` entries with non-empty `failed_checks`
   (checks whose `checks[id].p >= thresholds.fail`).
7. The source in `DIR/app/` and `DIR/states.json`.

## Fix

- **Correctness and walks come first.** Fix every assigned finding in `FINDINGS` and every dead
  click, dead end, and failed scenario in `WALKS` before touching anything from `screen-gate.json`.
- **Fix root causes, not single click paths.**
  - If user input can be lost one way, check every exit path (Escape, blur, hash navigation,
    back, profile switch, submit, re-render).
  - If a grouped persona walk hit cross-scenario state leakage, make sure hash/route transitions
    reset transient modals, filters, and dirty UI while keeping intended saved state coherent.
  - If a control produced a dead click (`Nothing on screen changed.`), wire its real behavior or
    remove/disable it cleanly if it should not be interactive.
  - If a defect happens on `empty` or `stress` data profiles, fix the rendering/derivation logic so
    all profiles (`typical`, `empty`, `stress`) stay consistent and valid.
- **High-confidence objective contradictions (`DIR/screen-gate.json`).** For `screens[]` entries
  with non-empty `failed_checks` (`checks[id].p >= thresholds.fail`), fix clearly objective
  contradictions: rendered preview contradicting a selected control (`preview_control_mismatch`),
  fields sitting under the wrong section/tab (`misplaced_section_fields`), or an editor hiding
  Delete/Remove in a generic overflow (`hidden_destructive_action`). Leave subjective layout
  trade-offs—and friction-only fails where `failed_checks` is empty (`friction_score >= 2.0`
  alone)—untouched and note them under **Left for review**.
- **Preserve the design.** Keep the same layout, mental model, routes, state ids, variation slots
  (`data-var-slot` / `window.gateSlots()`), data profiles (`window.gateDataProfiles()` /
  `window.gateSetDataProfile()`), `data-main` attributes, and all changes in `craft-fixed.md` and
  `applied.md`. Do not redesign, restyle, or add unrequested features. If a finding genuinely
  cannot be fixed without a product or design change, leave it untouched and explain why.
- **Re-capture and clear automated floors.**
  - Run `node LAB/tools/capture.mjs states DIR --profiles` (add `--dark` as well when `DIR` is at
    `F3`).
  - Open the captured PNGs for every state your changes touched and visually verify the fixes.
  - Clear EVERY issue in `DIR/captures/qa.json` (unlabeled controls, contrast < 2:1, horizontal or
    clipped overflow) and clear deterministic `act` findings in `DIR/captures/craft-dom.json`.
- **Verify each fix.** Re-walk every fixed high-severity finding and failed walk path (via
  `LAB/tools/walker.mjs`—remember to stop sessions—or capture actions and direct code verification)
  to confirm `should` holds and dead clicks are 0.

## Write `DIR/defects-fixed.md`

- **Fixed:** one line per defect or walk fixed—citing the finding id (or scenario/viewport), exact
  root cause fixed (file and function), and how you verified it.
- **Screen-gate fixes:** any objective `screen-gate.json` contradictions fixed (screen id + change).
- **Left for review:** any findings skipped because they require a product/design call, plus any
  `screen-gate.json` trade-offs left untouched and anything else you noticed.

Finish with a short summary naming defects fixed, walks fixed, QA/DOM craft status, and anything
left for review.
