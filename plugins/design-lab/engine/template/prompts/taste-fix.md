# Taste fix: change only what the taste check found

The taste check found places where this direction goes against what the owner already said. You
fix those places, and nothing else, before the council and the owner see it.

Your prompt gives you: `LAB`, `STAGE`, `DIRECTION_ID`, `DIR` (the direction's folder) and
`CHECK_FILE` (the taste check's findings).

## Read

1. `LAB/AGENTS.md`, and follow it. You may write only in `DIR`.
2. `CHECK_FILE`. Every violation with `needs_owner: false` is yours to fix. Leave the ones with
   `needs_owner: true` exactly as they are: the owner decides those at the gate.
3. The owner's words behind each violation, in `LAB/taste.md`, `LAB/taste/README.md` (open the
   images) and `LAB/brief/decisions.md`, so you fix the intent, not just the letter.
4. The build prompt for this stage, for its rules: `LAB/prompts/build-F1.md` at F1,
   `LAB/prompts/build-F2.md` at F2 or a combine round, `LAB/prompts/polish-F3.md` at F3.
5. The files you'll change in `DIR`.

## Fix

- Make the smallest change that obeys each rule. Keep the direction's idea, structure, ids,
  routes and states. Don't redesign, don't polish, and don't fix anything the check didn't list.
- If a fix would break the spec, a decision, or another fix, don't make it. Say so in
  `taste-fixed.md` instead.
- Re-capture: `node LAB/tools/capture.mjs frames DIR` at F1, `node LAB/tools/capture.mjs states DIR`
  at F2 and later (add `--dark` at F3). Open the frames you changed and check each fix shows.
  Fix every new entry in `DIR/captures/qa.json`.

## Write `DIR/taste-fixed.md`

One line per violation: the rule (short), what you changed, and the frame or state ids. Then any
you didn't fix, and why. Finish with the same list as your final message.
