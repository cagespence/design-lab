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
4. The owner's words, if there are any: `LAB/stages/rules.json` (the rules that are on) and
   `record.md` in `LAB/stages/live/*/` (its don't-undo list).
5. `DIR/defects-fixed.md` and `DIR/applied.md`, if present. Every fix and applied change there is
   deliberate—preserve them.
6. `DIR/meta.json` and the source files in `DIR` (frame HTML files or `DIR/app/` + `DIR/states.json`),
   plus the relevant PNGs in `DIR/captures/` (and any `crop` image cited on a `to_fix` finding) so
   you inspect each element in context before editing.

## Decide and fix (in this exact order)

Group findings that point to the same element or repeated pattern. For each one, step through this
sequence and stop at the first branch that honestly fits:

1. **Purpose.** Look at the screenshot and ask what job this element or copy is doing. Is it real
   product content (see `craft.content_note`), required by `spec.md` or `decisions.md`, or leftover
   UI chrome/noise?
2. **The owner's own rule (`check: "owner_rule"`).** Always fix it: they said it, and a screen that still
   breaks it means saying it twice. Fix every place on this direction with the same fault, not just the
   one flagged. Never record it as `false_alarm` to be done with it. Only if the check matched something
   the owner clearly didn't mean (the word "legend" in a customer's name), record `false_alarm` and say
   exactly what was matched and why the rule doesn't reach it.
3. **False alarm (`action: "false_alarm"`).** If the check misclassified real product content (for
   example, a participant quote flagged as an instruction, a domain timecode flagged as a timestamp,
   or a pattern covered by `exemptions` / `rules_off`), do NOT warp the UI to silence the check.
   Leave the code untouched and record `false_alarm` with a brief reason; `craft.mjs` will settle
   those `finding_ids` so future rounds skip them.
4. **Level-up (`action: "level_up"`).** If the fault is in the design itself — fixing it would delete a real
   product capability, break `spec.md` or `decisions.md`, change the flow, undo something the owner
   praised, or silently settle an open product question (whether history belongs on the work surface) —
   do NOT hack around it or hide it behind a vague icon. Leave the code untouched, mark `level_up`, and
   hand it back as **a choice between two versions**: `question` (up to 12 words, what is being compared)
   and `between`, two names of 2 to 5 words, the one that is there now first. Never mention the craft
   check. The lab shows the owner both, or decides; it doesn't send them a question to answer.
5. **Smallest real fix (`action: "fixed"`).** When the finding is genuine UI craft friction, pick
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

- A craft fix never changes the flow: same steps, screens, order and controls. It never undoes a line on
  the don't-undo list, and never breaks one of the owner's rules to satisfy a check. The owner wins.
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
      "question": "only for level_up: what the two versions compare",
      "between": ["What is there now", "The other way"]
    }
  ]
}
```

Set `round` to the integer value of `ROUND`.

2. Append a `## Round ROUND` section to `DIR/craft-fixed.md` (creating it if it doesn't exist) with
   three compact lists:
   - `### Fixed` — one line per fix (check, frame, what changed).
   - `### False alarms` — one line per settled false alarm (finding id, why).
   - `### level_up` — one bullet per `level_up` item: the question and the two versions, in plain words
     (no mention of checks, scripts, or rules).

Finish with a one-line confirmation naming counts of `fixed`, `false_alarm`, and `level_up` items
(do not repeat `OUT_FILE` JSON in your final message).
