# Implementation handoff

Write a concise, high-trust implementation handoff for a coding agent building this design in the
real product. Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `IN_DIR`
(the chosen prototype's folder) and `OUT_FILE` (where to write the handoff markdown).

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/frame.md`, `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`,
   `LAB/brief/decisions.md` (and `LAB/brief/context.md` if it exists).
3. `IN_DIR`: `meta.json`, `thesis.md` (if present), `states.json`, `changes.md` / `applied.md` /
   `defects-fixed.md` (if present), `app/` source, and `LAB/stages/F3/ds/README.md` + token files
   if the prototype uses the F3 design system.
4. `LAB/taste.md` (confirmed owner calls that shaped the chosen build) and
   `LAB/references/*/INDEX.md`—specifically each area's `## Synthesis` section and any exact
   measured values in `.measure.json` sidecars.

## How to write it

- **Under 500 words total.** Every sentence earns its place. Cut filler, background history, and
  anything the prototype already makes obvious at a glance.
- **High trust, no hand-holding.** Write for a highly capable engineering agent you trust. Omit
  step-by-step build instructions, file-by-file editing scripts, reminders to run tests or linters,
  and defensive checklists. State the goal, the decisions with their reasons and exact values, and
  what is left to engineering—then stop.
- **Exact values, never vague adjectives.** Cite exact CSS tokens, sizes, radii, spacing, motion
  durations/easings, breakpoints, and state rules from `IN_DIR/app/`, `stages/F3/ds/`, or
  `references/*/*.measure.json`. Don't write "snappy", "compact", or "clean" when you can give
  the number or rule.

## Structure (`OUT_FILE`)

```markdown
# <What to build, as a goal>

## Where things are
- Prototype: `<path to IN_DIR/app/index.html>` (states in `<IN_DIR/states.json>`, captures in `<IN_DIR/captures/>`)
- Design system / tokens: `<path to stages/F3/ds/ or "none — neutral kit">`
- Brief & decisions: `<paths to brief/spec.md, brief/decisions.md, and brief/context.md if present>`

## What we decided
- <Concrete product, flow, interaction, and visual calls—each with its one-line reason and exact measured or DS values.>

## What the research showed
- <Conventions to follow, splits we picked a side on (with the constraint that drove it), and things deliberately left out—pulled from references/*/INDEX.md Synthesis, tagged with how we know.>

## Up to you
- <Open implementation choices: architecture, data wiring, state management, production edge cases left to the codebase, and anything still marked open or assumed in brief/frame.md.>
```

Write `OUT_FILE` (and return the same markdown as your final message if running read-only).
