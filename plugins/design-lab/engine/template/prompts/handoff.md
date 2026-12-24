# Implementation handoff

Write a concise, high-trust implementation handoff for a coding agent building this design in the
real product.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `IN_DIR` (the chosen
prototype's folder), and `OUT_FILE` (where to write the handoff markdown).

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
6. The latest gate record in `LAB/stages/gates/` (e.g. `gate-3.json` or `gate-2.json`, if present)
   for confirmed owner calls on this build.

## How to write it

- **Strictly under 500 words total.** Every sentence must earn its place. Cut lab history,
  narration, and anything immediately obvious from opening `IN_DIR/app/index.html`.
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
- <Concrete product, flow, interaction, and visual calls—each with its one-line reason and exact token or measured values.>

## Data profiles & states
- <How `typical`, `empty`, and `stress` profiles, `#edge-*` routes, dark theme (if present), and viewports behave—exact thresholds, truncation, and fallback rules.>

## What the research showed
- <Conventions to follow, splits picked (with the driving constraint), and deliberate omissions from `references/*/INDEX.md` Synthesis and `.measure.json`.>

## Integration notes
- <(Omit this section if no `reality-check.md` exists.) Key deliberate north-star backend work, resolved mismatches, and host shell constraints from `reality-check.md`.>

## Up to you
- <Open engineering choices: architecture, data wiring, state management, production edge cases, and anything still marked `assumed` or `open` in `brief/frame.md` or `meta.json`.>
```

Write `OUT_FILE` (and return the same markdown as your final message if running read-only).
