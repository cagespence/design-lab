# Implementation handoff

Write a concise, high-trust implementation handoff for a coding agent building this design in the
real product.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `IN_DIR` (the chosen
prototype's folder), `RECORD_FILES` (comma-separated records of what the owner said and decided),
`RULES_FILE` (their rules), `BUGS_FILE` (faults that can wait) — any of these can be `none` — and
`OUT_FILE` (where to write the handoff markdown).

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/frame.md`, `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`,
   `LAB/brief/decisions.md`, and `LAB/brief/context.md` if present.
3. `IN_DIR`: `meta.json` (read its `direction` field if present — e.g. on F3 `r0` / `take-*`
   folders where `DIRECTION_ID` may be a take slug rather than the base direction id), `thesis.md`
   (if present), `states.json`, `captures/profiles.json` (if present), `changes.md` / `applied.md` /
   `defects-fixed.md` (if present), `app/` source (including `IN_DIR/app/ds/additions.css` if
   present), and `LAB/stages/F3/ds/README.md` + token/addition files (`tokens.css`,
   `components.css`, `additions.css`) if the prototype uses the F3 design system.
4. `IN_DIR/reality-check.md` or `LAB/stages/harden/<direction>/reality-check.md` (using
   `IN_DIR/meta.json`'s `direction` field, falling back to `DIRECTION_ID`), if either exists.
5. `LAB/references/*/INDEX.md`—specifically each area's `## Synthesis` section—and exact measured
   values in `.measure.json` sidecars.
6. `RECORD_FILES`, oldest first, and `RULES_FILE`. This is where the decisions and their reasons are.
   Later words replace earlier ones; anything undone or replaced isn't a decision any more. Without a
   record, use the latest gate record in `LAB/stages/gates/`.
7. `BUGS_FILE`.

## How to write it

- **Under 500 words, not counting "Turned down" and "Bugs that can wait".** Every sentence must earn its place. Cut lab history,
  narration, and anything immediately obvious from opening `IN_DIR/app/index.html`.
- **Decisions carry the owner's reason, not the lab's.** Someone who knows why can make the next call
  without asking: "Giving a dose is one tap, because it happens 40 times a shift". Use their reason in
  their words where the record has it. If the lab decided, write "(our call)" so it can be changed freely.
- **Pick what a coding agent would get wrong.** Leave out a decision anyone would make by looking at the
  prototype. Put in every rule that is on, and everything on the don't-undo list that looks like it could
  be simplified away.
- **High trust, zero hand-holding.** Write for an expert coding agent. Omit step-by-step build
  recipes, file-edit scripts, reminders to run tests or linters, and boilerplate checklists. Give
  the goal, exact paths, concrete decisions with exact values, data-profile behavior, integration
  highlights, and open engineering calls—then stop.
- **Exact values, never vague adjectives.** Cite exact CSS tokens, sizes, radii, spacing, motion
  durations/easings, breakpoints, limits, and state rules from `IN_DIR/app/`, `stages/F3/ds/`, or
  `references/*/*.measure.json`. Never say "snappy", "compact", or "clean" when a real number or
  rule exists.

## Structure (`OUT_FILE`)

```markdown
# <What to build, as a goal>

## Where things are
- Prototype: `<IN_DIR/app/index.html>` (states: `<IN_DIR/states.json>`, captures: `<IN_DIR/captures/>`)
- Design system / tokens: `<LAB/stages/F3/ds/ (plus IN_DIR/app/ds/additions.css if present and unmerged) or "none — neutral kit">`
- Brief & decisions: `<LAB/brief/spec.md>`, `<LAB/brief/decisions.md>` (plus `<LAB/brief/context.md>`, `<reality-check.md>` if present)

## What we decided
- <Concrete product, flow, interaction, and visual calls—each with the owner's reason in one line and exact token or measured values.>

## Rules for anything new
- <Every rule that is on, with its reason. They hold for screens the prototype doesn't have. Omit if there are none.>

## Turned down
- <What was tried or shown and refused, and why, one line each, so nobody builds it again.>

## Data profiles & states
- <How `typical`, `empty`, and `stress` profiles, `#edge-*` routes, dark theme (if present), and viewports behave—exact thresholds, truncation, and fallback rules.>

## What the research showed
- <Conventions to follow, splits picked (with the driving constraint), and deliberate omissions from `references/*/INDEX.md` Synthesis and `.measure.json`.>

## Integration notes
- <(Omit this section if no `reality-check.md` exists.) Key deliberate north-star backend work, resolved mismatches, and host shell constraints from `reality-check.md`.>

## Bugs that can wait
- <From `BUGS_FILE`, worst first, one line each: the screen by name, what happens. At most 10, then "and N small ones in `<BUGS_FILE>`". Omit if there are none.>

## Up to you
- <Open engineering choices: architecture, data wiring, state management, production edge cases, and anything still marked `assumed` or `open` in `brief/frame.md` or `meta.json`.>
```

Write `OUT_FILE` (and return the same markdown as your final message if running read-only).
