# Craft fix: smallest clean fix per finding

The craft check flagged UI craft issues on this direction (`CHECK_FILE`). You resolve only the
findings listed in `to_fix`—using the smallest change that actually improves the screen—without
distorting the product, fighting standing exemptions, or redesigning the direction.

Your prompt gives you: `LAB` (the lab's absolute path), `STAGE`, `DIRECTION_ID`, `DIR` (the
direction's folder), `ROUND` (fix round number, integer), `CHECK_FILE` (`DIR/craft-check.json`),
and `OUT_FILE` (`DIR/craft/fixed-r<ROUND>.json`).

## Read

1. `LAB/AGENTS.md`, and follow it. Write only inside `DIR`.
2. `CHECK_FILE` (`DIR/craft-check.json`):
   - `to_fix`: every entry here is yours to resolve. Ignore `maybe` unless directly tied to a
     `to_fix` edit.
   - `exemptions` and `rules_off`: standing rules explicitly turned off for this lab or lens. Never
     enforce a rule listed in `exemptions` or `rules_off`.
   - `rules`: the active standing craft rules in force for this direction.
   - `settled` and `earlier`: already-resolved items and prior round fixes—preserve them.
3. `LAB/brief/spec.md`, `LAB/brief/decisions.md`, and `LAB/lab.json` (`craft.product`,
   `craft.audience`, `craft.content_note`, `craft.rules`).
4. `DIR/defects-fixed.md` and `DIR/applied.md`, if present. Every fix and applied change there is
   deliberate—preserve them.
5. `DIR/meta.json` and the source files in `DIR` (frame HTML files or `DIR/app/` + `DIR/states.json`),
   plus the relevant PNGs in `DIR/captures/` (and any `crop` image cited on a `to_fix` finding) so
   you inspect each element in context before editing.

## Decide and fix (in this exact order)

Group findings that point to the same element or repeated pattern. For each one, step through this
sequence and stop at the first branch that honestly fits:

1. **Purpose.** Look at the screenshot and ask what job this element or copy is doing. Is it real
   product content (see `craft.content_note`), required by `spec.md` or `decisions.md`, or leftover
   UI chrome/noise?
2. **False alarm (`action: "false_alarm"`).** If the check misclassified real product content (for
   example, a participant quote flagged as an instruction, a domain timecode flagged as a timestamp,
   or a pattern covered by `exemptions` / `rules_off`), do NOT warp the UI to silence the check.
   Leave the code untouched and record `false_alarm` with a brief reason; `craft.mjs` will settle
   those `finding_ids` so future rounds skip them.
3. **Level-up (`action: "level_up"`).** If fixing the finding would delete a real product capability,
   break `spec.md` or `decisions.md`, or silently settle an open product question (for example,
   whether history, system commentary, or an estimate belongs on the work surface), do NOT hack
   around it or hide it behind a vague icon. Leave the code untouched, mark `level_up`, and write a
   crisp plain-language product question for the owner (never mentioning the craft check) so
   `synthesize.md` can surface it at the gate.
4. **Smallest real fix (`action: "fixed"`).** When the finding is genuine UI craft friction, pick
   the smallest change in this priority order:
   - **Remove:** delete redundant instructions, keyboard legends, system self-talk, duplicate
     visible counts, build vocabulary, or decorative nested boxes/borders.
   - **Merge:** fold split controls, stacked containers, or repeated headers into one clean element.
   - **Move:** place a label, control, or status right beside what it acts on; align sibling
     control heights cleanly.
   - **Shorten:** trim button/tab labels to 3 plain words or fewer, tighten long prose, replace
     jargon with words `craft.audience` uses, or show status with colour/icon/shape instead of
     words.
   - **Hide (last resort):** move genuinely secondary detail into progressive disclosure—never bury
     a primary or destructive action.

## Guardrails

- Keep the direction's mental model, layout structure, frame/state ids, routes, `states.json`,
  variation slots (`data-var-slot` / `window.gateSlots()`), data profiles
  (`window.gateDataProfiles()` / `window.gateSetDataProfile()`), and `data-main` attributes.
- Preserve every fix recorded in `DIR/defects-fixed.md`, `DIR/applied.md`, and `CHECK_FILE`
  `earlier`.
- Do not touch anything `to_fix` did not flag, and do not restyle or redesign.

## Re-capture and check

- Frame-based stages (`probes`, `F0`, `visual`): run `node LAB/tools/capture.mjs frames DIR`.
- Prototype stages (`sculpt`, `harden`, `F3`): run `node LAB/tools/capture.mjs states DIR`—adding
  `--profiles` when `DIR/captures/profiles.json` exists or at `harden`/`F3`, and `--dark` at `F3`.
- Open the changed PNGs in `DIR/captures/` to confirm every fix rendered cleanly.
- Clear every entry in `DIR/captures/qa.json` and make sure your edits did not introduce new
  deterministic `act` findings in `DIR/captures/craft-dom.json`.

## Write outputs

1. Write valid JSON to `OUT_FILE` (`DIR/craft/fixed-r<ROUND>.json`). Every `finding_id` in
   `CHECK_FILE` `to_fix` must appear in an item's `finding_ids`:

```json
{
  "direction": "DIRECTION_ID",
  "stage": "STAGE",
  "round": 1,
  "items": [
    {
      "finding_ids": ["a1b2c3d4e5"],
      "frame": "frame-or-state-id",
      "element_text": "exact text or label",
      "action": "fixed|false_alarm|level_up",
      "change": "concrete change made, why it is a false alarm, or why it needs a product call",
      "question": "optional crisp owner product question when action is level_up"
    }
  ]
}
```

Set `round` to the integer value of `ROUND`.

2. Append a `## Round ROUND` section to `DIR/craft-fixed.md` (creating it if it doesn't exist) with
   three compact lists:
   - `### Fixed` — one line per fix (check, frame, what changed).
   - `### False alarms` — one line per settled false alarm (finding id, why).
   - `### level_up` — one bullet per `level_up` item, written strictly as a plain product question
     the owner can answer at the gate (no mention of checks, scripts, or rules).

Finish with a one-line confirmation naming counts of `fixed`, `false_alarm`, and `level_up` items
(do not repeat `OUT_FILE` JSON in your final message).
