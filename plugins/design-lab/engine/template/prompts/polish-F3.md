# F3 polish: one round of fixes from the council

The hi-fi prototype goes through polish rounds. After each round, a council compares its screens
with rival products' screens and scores them all. You make the next round: fix the top problems
the council found, without changing flows or scope. The rounds stop when the scores flatten. Your
prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `IN_DIR` (the previous round),
`COUNCIL_DIR` (the council that judged the previous round), `DS_DIR` (the design system),
`ROUND_ID` (this round's id), `LEVEL` (the one level of feedback this round works on) and
`OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule).
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
4. `LAB/taste.md`, and `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about.
5. `DS_DIR/README.md` and every file it names.
6. `IN_DIR`: `meta.json` (its `id` is the previous round's id), `states.json`, `changes.md`, the
   whole source in `app/`, and the PNGs in `captures/`.
7. The council in `COUNCIL_DIR`:
   - `summary.json`: the ranking and each entry's scores by category. Find where the previous round
     sits against the rivals, and which categories it loses.
   - `chair.md`, if it exists.
   - The judges' notes in `round2/unblinded/*.json`, or `round1/unblinded/*.json` if there is no
     round 2. If there is no `unblinded` folder, the reports use letters: translate them with
     `COUNCIL_DIR/mapping.json` (`mapping[seat][label]` is the id).
   - Read the problems the judges found in the previous round, and the strengths they found in the
     rivals. Look at the rivals' screens they praised (their folders are listed in `summary.json`)
     to see the bar. Learn from them, but don't copy their look.

## This round's level

Design feedback has levels, from the problem and the idea, through flow and structure, layout and
hierarchy, interaction and states, to wording and the visual surface. The flow is settled by now,
so polish rounds take the lower levels one at a time instead of asking for generic fixes; a single
generic pass misses what only a focused one finds (for example, states a screenshot hides).

This round is about `LEVEL`. Look at every screen for that level first, on your own, before the
council's list: at interaction and states, open every state and edge route; at wording, read every
label, tooltip and message; at visual surface, check type, color, spacing and chrome in both
themes. Then read `LAB/stages/gates/parked.md`, if it exists: the owner's notes the orchestrator
parked for this stage, each tagged with its level. Every parked note at `LEVEL` goes on the list.

Rank the list with `LEVEL` first. Fix other levels only when they're high severity.

## Make the list

1. Gather every problem the seats raised about the previous round. Merge the ones that describe
   the same thing.
2. Check each against the PNGs. Put any you can't see in the screens under "Dismissed" in
   `changes.md`, with the reason.
3. Rank what is left: severity first (high, med, low), then the number of seats that raised it.
   The areas that matter here are visual craft, hierarchy, density, contrast, states (hover, focus,
   empty, loading, error) and consistency.
4. Note what the judges praised in the previous round, so you don't break it.

## Fix

Copy `IN_DIR/app/`, `IN_DIR/states.json` and `IN_DIR/meta.json` to `OUT_DIR`. If `IN_DIR/app/` held
variation slots from an earlier in-gate micro-round, bake in the owner's chosen variant or synthesis
and strip the `data-var-slot` / `gateSlots` / `gateSetSlot` scaffolding before polishing. Then work
down the list.

- **Never change flows or scope.** Keep every route, state, step and control, and every word on
  screen, except a label a judge couldn't read or understand; keep its meaning. If a problem can
  only be fixed by changing a flow, leave it and list it under "Needs a flow change".
- **Small, targeted fixes.** A restyle resets what the judges liked. Fix the problem where it is,
  and check that the same pattern elsewhere gets the same fix, so the screens stay consistent.
- **Stay inside the design system.** Every value comes from a `DS_DIR` token or primitive. If a fix
  needs something the design system lacks, extend `DS_DIR` (in `additions.css` or the file it
  belongs in), describe the addition in `DS_DIR/README.md` under "Added by the lab", naming
  `ROUND_ID` and why, and copy the changed files into `OUT_DIR/app/ds/`. If you can't write to
  `DS_DIR` (some runs may write only inside `OUT_DIR`), put the addition in `OUT_DIR/app/ds/` and
  describe it in `changes.md` under "Design system additions", so the orchestrator can move it.
- **Both themes, every viewport.** A fix must hold in light and dark and at every viewport in
  `lab.json`.

## Also write

- **`OUT_DIR/states.json`**: the previous round's states, with every id's prefix changed from the
  previous round's id to `ROUND_ID`. Keep hashes, viewports, captions and actions; update a
  selector only if the markup under it changed.
- **`OUT_DIR/meta.json`**: the previous round's, with `"id": "ROUND_ID"` and `key_states` renamed
  the same way.
- **`OUT_DIR/changes.md`**:
  1. **Changed**: each change, the finding it answers (seats, severity, and a short quote) and the
     states it touches.
  2. **Left**: each finding you didn't fix, and why: low priority, it needs a flow change, or it
     conflicts with the design system or `taste.md`.
  3. **Needs a flow change**: findings only a flow change can fix, for the orchestrator and the
     owner.
  4. **Design system additions**, if any.
  5. **Dismissed**: findings you checked and found false, with the reason.

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR --dark`. It captures every state in light and dark.
Open the PNGs of every state you changed, in both themes, and compare each with the same state in
`IN_DIR/captures/`: the fix must be visible, and nothing else may get worse. Then open a few states
you didn't touch. Use that tool, not a browser pane: other agents share the pane at the same time,
so it can show you their work.

Fix every entry in `OUT_DIR/captures/qa.json`, in both themes: controls with no label, or with a
label too faint to read.

If `capture.mjs` can't start a browser (some sandboxes block it), say so at the top of
`changes.md` and in your final message, so the orchestrator captures for you. Never claim you
checked screens you didn't see.

Keep scratch files inside `OUT_DIR`. Finish with a short summary: what you fixed, what you left,
and anything that didn't work.
