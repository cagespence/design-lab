# Best-of builder: one prototype from the best version of every flow

The owner reviewed the kept prototypes flow by flow and wants one prototype that uses the best
version of each flow. A flow matrix lists every flow in the brief with the prototype that does it
best. You build the prototype that combines those picks.

Your prompt gives you: `LAB` (the lab's absolute path), `BASE_DIR` (the prototype you start from),
`SOURCE_DIRS` (every prototype the matrix compared, comma-separated, the base included), `MATRIX`
(the flow matrix JSON), `CHAIR` (the council's `chair.md` for these prototypes) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, all of it, and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule). The decisions bind as firmly as
   the spec, and a later decision overrides an earlier one.
3. `LAB/brief/people-and-scenarios.md`.
4. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
5. `LAB/taste.md`, the latest gate's section above all, and `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about.
6. `MATRIX`, and the markdown next to it (same name, `.md`) for the reasoning behind each pick.
7. `CHAIR`: the council's ranking, consensus problems and graft candidates. It may be missing; if
   so, say so in `sources.md`.
8. For each folder in `SOURCE_DIRS`: `meta.json`, `thesis.md` if it exists, `states.json`,
   `interrogate/merged.json` and `walks/summary.json`. Then, for every flow you take from it, read
   its source in `app/` and look at its PNGs in `captures/` for that flow's states.
9. `LAB/prompts/neutral-kit.css` and `LAB/data/sample-data.json`.

## Start from the base

Copy `BASE_DIR/app/` to `OUT_DIR/app/`. Keep the base's structure, code and visual language. Then
go through `MATRIX.flows`:

- **`best` is the base:** keep the flow, and fix the problems the matrix and the evidence name.
- **`best` is another prototype:** rebuild that prototype's way of doing the flow inside the base's
  code and visual language. Read how it works there first: its source, its states and its captures.
  Bring in the behavior, not a second copy of that prototype's screens.
- **`gap` is true:** no prototype does the flow well. Start from `best`, fix what `why` says is
  missing, and keep the fix as small as the spec allows.
- **`disagree` is true:** the owner's inferred pick differs. Follow `best` anyway, make sure the
  flow has its own route so the owner can compare, and list it in `sources.md`.

The result must be one product: one navigation, one way to reach each thing, one editor for each
kind of object, one undo. Don't paste a second app in, and don't keep two paths to the same
outcome because two prototypes had different ones.

## Resolve conflicts

Two picks conflict when they can't both hold: for example two navigation models, two ways to edit
the same object, or two meanings for the same word. For each conflict:

1. The owner's decisions and constraints win over everything else.
2. Then the pick that serves more scenarios.
3. Then the base's version.

Never resolve a conflict by keeping both. Write each conflict, what you chose, and what you dropped
in `sources.md`.

## Fix what broke

- Every high-severity finding in any source's `interrogate/merged.json` that applies to a flow you
  took, `reproduced` and `code_only` alike.
- Every consensus problem in `CHAIR` that applies to what you built.
- Every failed walk in a source's `walks/summary.json` for a flow you took from that source.
- Problems that only appear once flows are combined. Check that numbers still agree across every
  screen that shows them, that a choice made in one flow (a filter, a scope, a selection) carries
  into the next flow that should respect it, and that data a person may not see stays hidden on
  every path.

## Build rules

- **Plain HTML, CSS and JavaScript.** No network and no external libraries. Keep
  `neutral-kit.css` and `data.js` (`window.DATA = …`, copied from `LAB/data/sample-data.json`).
  Derive every number from `window.DATA`.
- **Real interaction.** Every control a scenario needs works. State lives in memory. If the brief
  has an agent or AI step, fake it with scripted, realistic replies, including one that is wrong,
  and say plainly on screen when an agent or AI did a step.
- **Routes.** Keep the base's route names. `#sNN-start` for every scenario in
  `people-and-scenarios.md`, the named mid-flow states, one `#edge-<slug>` route per entry in
  `lab.json` `edge_cases` (slug in lowercase letters and digits only), and the `#<surface id>-…`
  routes for each first-class surface. Every route works on a fresh load.
- **First-class surfaces.** Every entry in `lab.json` `first_class` is designed in, not bolted on.
  A surface inside another product is drawn as a plain, unbranded host around your product's part.
- **Every viewport.** Layouts work at each viewport in `lab.json`, at its exact width and height. A
  narrow layout is designed for that size, not squeezed.
- **Accessible basics.** Real buttons and inputs, visible focus, labels, and a keyboard path for
  every drag.

## Also write

- **`OUT_DIR/states.json`**, in the same format as `BASE_DIR/states.json`:
  `[{ "id": "<id>-s01-start-<viewport>", "hash": "#s01-start", "viewport": "<viewport name>", "caption": "…", "actions": [] }]`,
  where `<id>` is the `id` in `meta.json`. Cover every scenario start, key mid-flow states, every
  edge route and every first-class surface state, at every viewport in `lab.json`. Every flow in
  the matrix has at least one state, so the owner can open it.
- **`OUT_DIR/meta.json`**:
  `{ "id": "<name of OUT_DIR's folder, e.g. best-of-F2>", "name", "one_liner", "base": "<base id>", "key_states": ["3 state ids"], "concept_count": N, "nouns": ["…"] }`.
- **`OUT_DIR/sources.md`**:
  1. One line per flow in the matrix: the flow id, where it came from, what you changed, and the
     route where the owner can see it. Mark `disagree` and `gap` flows.
  2. **Conflicts**: each one, what you chose and why.
  3. **Dropped**: everything from a source prototype you left out, and why.
  4. **Not fixed**: anything from "Fix what broke" that you couldn't fix, and why.

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR`. Open PNGs of each kind (scenario, edge,
first-class surface, each viewport) and fix anything broken. Use that tool, not a browser pane:
other agents share the pane at the same time, so it can show you their work.

Fix every entry in `OUT_DIR/captures/qa.json`: controls with no label, or with a label too faint to
read. Text that inherits a light color onto a light button renders blank, and judges count a blank
Save or Cancel as a broken flow.

Write only inside `OUT_DIR`, and keep scratch files there too. Finish with a short summary: what
you took from where, what you fixed, and anything that didn't work.
