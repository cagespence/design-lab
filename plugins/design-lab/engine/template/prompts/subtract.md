# Subtract pass: conceptual, structural and flow cuts after the live rounds

The owner shaped this prototype round after round, and rounds add things. Before `build-harden`
expands it to every scenario, edge case and data profile, you run **one** dedicated subtraction pass
to strip out conceptual, structural and flow bloat, without taking back anything they decided.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the prototype's folder
at `sculpt`), `GATE_FILE` (the gate's record in `LAB/stages/gates/`), `RECORD_FILE` (what the owner said
in the live rounds and what was built) and `RULES_FILE` (their rules). The last three can be `none`.

Write **only** `DIR/cuts.md`. Do not edit `app/`, `states.json`, `meta.json` or any other file in
`DIR`: `build-harden` applies `cuts.md` next.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `first_class`, `edge_cases`, `constraints` and `viewports`.
3. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md` and
   `LAB/brief/frame.md` (goals, non-goals, constraints; an assumption still marked `assumed` or
   `open` is not a rule). `brief/decisions.md` binds as firmly as `spec.md`.
4. `RECORD_FILE` and `RULES_FILE`: the don't-undo list, the rules that are on, what was turned down,
   and why each thing was added. Something an entry asked for is there on purpose, even if you can't
   see its use: the reason is in the entry.
5. `GATE_FILE`, if it isn't `none`:
   - The owner's verdict and notes for `DIRECTION_ID` (`kept` / `nudged`), overall `note`,
     `answers`, `slot_verdicts` (`[{ direction, slot, verdict }]` — the inferred winning variant id
     or synthesis call per variation slot, taking precedence over raw UI toggle state when present),
     `active_variants` (the toggle left selected in the board), and `slot_notes` (what the owner
     liked or disliked on specific variants, or on all of them: `[slot:X, all options]`).
   - `parts` with verdict `drop` — these are mandatory first cuts.
6. Everything in `DIR`: `app/`, `meta.json`, `states.json`, `captures/` and `captures/slots.json`.

## What to cut (and what to leave alone)

Focus **strictly on conceptual, structural and flow subtraction**. Ask: what can this direction
lose and still fulfill every capability in `spec.md`, every scenario in `people-and-scenarios.md`,
every first-class surface and every edge case?

Hunt for:

- **What the rounds left behind:** an older way of doing something that a later round replaced but didn't
  remove, a control whose reason went away, two answers to the same note. This is the richest place.
- **Dropped parts & losing concepts:** anything marked `drop` in `GATE_FILE`, concepts from
  variation-slot options rejected by `slot_verdicts` / `active_variants`, or ideas the owner's gate
  notes / `brief/decisions.md` pushed against.
- **Duplicate paths** to the same outcome (two ways to start, filter, edit or commit the same job).
- **Mergeable nouns** (two domain objects or collections that behave like one concept to the user).
- **Collapsible modes or views** (separate edit/view, list/manage, or setup/work modes that can be
  one direct surface).
- **Rare-case controls & exposed plumbing** (controls only needed in edge cases, or system toggles
  that should just happen automatically).
- **Settings replaceable by a strong default** (knobs and preferences where one smart default covers
  95% of cases).

**Leave micro-UI chrome to the automated Craft Floor.** Do **not** spend cuts on inner dividers,
padding tweaks, badge styling, sibling button heights, long button labels or wording polish —
`captures/craft-dom.json` and `tools/craft.mjs` enforce those automatically. Keep `cuts.md` 100%
focused on mental model, nouns, modes, flows and structural simplicity.

## Domain-safety rules

- **Ask why it might be there before cutting.** If an element carries a real domain job, **fold**
  that job into an existing concept, control or surface instead of silently deleting it.
- **Hiding is not cutting.** Pushing a frequent action behind a kebab menu, modal, sheet or second
  screen adds a step and often creates a new mode — only cut when the job truly disappears or
  merges cleanly.
- **Don't undo is binding.** Never cut, fold, move or rename anything on that list, and never propose a
  cut that breaks a rule. If a line on it is the biggest source of bloat, say so under **Rejected cuts**
  and leave it.
- **Hard floors:** never cut a first-class surface in `lab.json`, the handling of an edge case or
  constraint, or anything required by `brief/decisions.md` or explicitly kept by the owner in
  `GATE_FILE` (including winning variants or syntheses named in `slot_verdicts`).

## Write `DIR/cuts.md`

Use these exact three sections:

1. **Cuts.** For each cut:
   - What goes (noun, mode, path, setting or dropped part).
   - Why it might be there (what job it tried to do).
   - What absorbs or folds that job (or why the job is unnecessary).
   - Which spec capability (e.g. `spec 3.2`) or scenario (by number) proves nothing is lost.
2. **Rejected cuts.** Concepts, modes or flows you seriously considered cutting and kept, each with
   the concrete reason.
3. **Result.** `Concept count: before N, after M`, followed by the updated list of nouns.

Return a one-paragraph summary: how many cuts you made, the concept count change (`N → M`), and the
single biggest structural simplification `build-harden` should make.
