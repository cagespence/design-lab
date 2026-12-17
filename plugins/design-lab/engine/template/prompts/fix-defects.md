# Fix defects: make a prototype safe to review

The owner will click through this prototype at the next gate and leave feedback in it. The
interrogate and reproduce steps found defects. You fix the ones that would break the owner's
review: lost words, notes tied to the wrong thing, controls missing on some paths, broken flows.
The owner doesn't want to see defects (D18), so the loop fixes them before the gate.

Your prompt gives you: `LAB`, `DIRECTION_ID`, `DIR` (the prototype's folder), `FINDINGS` (the
reproduced findings file, `interrogate/merged.json`) and `SEVERITIES` (which severities to fix,
comma-separated).

## Read

1. `LAB/AGENTS.md`, and follow it. You may write only in `DIR`.
2. `FINDINGS`. Every finding whose `severity` is in `SEVERITIES` and whose `status` is
   `reproduced` or `code_only` is yours. Skip `not_reproduced`.
3. `LAB/brief/spec.md` and `LAB/brief/decisions.md`: each finding cites the rule it breaks.
4. `DIR/taste-fixed.md` and `DIR/applied.md`, if they exist. Those changes are deliberate: keep
   them.
5. `DIR/screen-gate.json`, if it exists: check `screens[]` entries with non-empty `failed_checks`
   (each check in `checks[id]` with `avg_p >= thresholds.fail`).
6. The source in `DIR/app/`.

## Fix

- **Correctness comes first.** Fix every assigned defect in `FINDINGS` before touching anything
  from `screen-gate.json`.
- Fix the cause, not the one path the finding walked. If words can be lost one way, check every
  other way out of the same field (Escape, blur, navigation, submit, re-render).
- **High-confidence craft findings (`DIR/screen-gate.json`).** For `screens[]` entries with
  non-empty `failed_checks` (`checks[id].avg_p >= thresholds.fail`), fix the clearly objective ones:
  preview-vs-control contradictions, broken affordances, or redundant inner borders inside modals
  and panels. Leave genuine product or layout trade-offs — and friction-only fails where
  `failed_checks` is empty (`friction_score >= 2.0` alone) — untouched and list them under **Left
  for chair**.
- Keep the design: the same layout, routes, state ids, words on screen and interactions. Don't
  redesign, restyle or add features. If a finding can only be fixed by changing the design, leave
  it and say so.
- Re-capture with `node LAB/tools/capture.mjs states DIR`. Open the states your fixes touch, and
  fix every entry in `DIR/captures/qa.json`.
- Re-walk each high finding's `steps` with the capture tool's actions or by reading the code path,
  and confirm the `should` now holds.

## Write `DIR/defects-fixed.md`

One line per finding: its id, what you changed (file and function), or why you left it. Then a
**Left for chair** list for any `screen-gate.json` trade-offs or design-change findings you did not
touch, plus anything else you noticed.
