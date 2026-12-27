# Fix defects: make a prototype rock-solid

A check found faults in this prototype. You fix the ones assigned to you without changing the design
itself, so the prototype is sound before the owner signs it off.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the prototype's
folder), `ONE_CHECK` (the one click-through's report, or `none`), `FINDINGS` (`DIR/interrogate/merged.json`
or `none`), `WALKS` (`DIR/walks/summary.json` or `none`), and `SEVERITIES` (comma-separated severities to
fix in `FINDINGS`, e.g. `high,med`).

## Read

1. `LAB/AGENTS.md`, and follow it. Write only inside `DIR`.
2. `ONE_CHECK` (when not `none`): **only `would_change_mind` is yours.** Everything under `can_wait` goes on
   a list for whoever builds the real thing. Don't fix those, even the easy ones: each extra change is
   one nobody looks at before sign-off. Open the shot of each finding and walk its path yourself first.
3. `FINDINGS` (when not `none`): every finding whose `severity` is in `SEVERITIES` and whose
   `status` is `reproduced` or `code_only` is yours to fix. Skip `not_reproduced`.
4. `WALKS` (when not `none`): read `walks/summary.json` and the individual `DIR/walks/*.json` files
   for every run where `met_success_condition` is `false`, `completed` is `false`, `dead_clicks > 0`,
   or `dead_ends` is non-empty. Every dead click and every failed walk is yours to fix.
5. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md`, and
   `LAB/lab.json`.
6. `LAB/stages/rules.json` (the rules that are on) and `record.md` in `LAB/stages/live/*/` (what the owner
   asked for and the don't-undo list), if present. Both are binding.
7. `DIR/craft-fixed.md` and `DIR/applied.md`, if present. Those fixes are deliberate—preserve them.
8. The source in `DIR/app/` and `DIR/states.json`.

## Fix

- **What would change the owner's mind.** For each finding, fix the reason in `why`, not only the click in
  `what`: the person must now get through, keep their work, or understand. If that takes another flow, make
  the smallest change that does it and say so; if two answers are equally good, leave it and put both under
  **Left for review**, as two versions in 2 to 5 words each.
- **Correctness and walks.** Fix every assigned finding in `FINDINGS` and every dead click, dead
  end, and failed scenario in `WALKS`.
- **Fix root causes, not single click paths.**
  - If user input can be lost one way, check every exit path (Escape, blur, hash navigation,
    back, profile switch, submit, re-render).
  - If a grouped persona walk hit cross-scenario state leakage, make sure hash/route transitions
    reset transient modals, filters, and dirty UI while keeping intended saved state coherent.
  - If a control produced a dead click (`Nothing on screen changed.`), wire its real behavior or
    remove/disable it cleanly if it should not be interactive.
  - If a defect happens on `empty` or `stress` data profiles, fix the rendering/derivation logic so
    all profiles (`typical`, `empty`, `stress`) stay consistent and valid.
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

- **Fixed:** one line per finding, defect or walk fixed—citing the finding id (or scenario/viewport), exact
  root cause fixed (file and function), and how you verified it.
- **Left for review:** any findings skipped because they require a product/design call, plus
  anything else you noticed.

Finish with a short summary naming defects fixed, walks fixed, QA/DOM craft status, and anything
left for review.
