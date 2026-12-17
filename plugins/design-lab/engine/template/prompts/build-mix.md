# Combine-round builder: one combined prototype

At a gate, the owner kept several prototypes and asked to combine them into one experience. The
orchestrator turned the owner's notes into a few mixes. Each mix starts from a different base
prototype, follows its own thesis, and may take one side of an open question that the owner hasn't
settled. Other builders build the other mixes at the same time. You build one.

Your prompt gives you: `LAB` (the lab's absolute path), `MIX_ID`, `BASE_ID`, `BASE_DIR` (the
prototype you start from), `OTHER_DIRS` (the other mixes' base prototypes, comma-separated),
`THESIS` (how this combination is shaped), `STANCE` (`none`, or the open question this mix takes a
side on, and its side), `GRAFTS` (JSON: the parts to bring in, as `[{ "from", "part", "where" }]`),
`GATE_FILE` (the owner's decisions at that gate) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, all of it, and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule). The decisions bind as firmly as
   the spec, and a later decision overrides an earlier one. The decisions from this gate are the
   newest.
3. `LAB/brief/people-and-scenarios.md`.
4. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
5. `LAB/taste.md`, this gate's section above all, and `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about.
   Read the owner's notes on every prototype, not only on your base: each note applies to your mix
   wherever it touches what you build. The owner's part verdicts in the gate record (`parts`) bind
   too: kept parts must survive the mix, dropped ones must go.
6. `GATE_FILE`: the same notes, the owner's overall note, and the answers to the chair's questions.
7. Your base: `BASE_DIR/app/` (the whole source), `BASE_DIR/states.json` and
   `BASE_DIR/meta.json`. Then, if they exist: `BASE_DIR/thesis.md`,
   `BASE_DIR/interrogate/merged.json` (what broke), `BASE_DIR/walks/summary.json` (where walkers
   got stuck) and `BASE_DIR/graft-critique.md`.
8. For each graft, the matching code, states and captures in the `from` prototype's folder (a
   sibling of `BASE_DIR`, usually one of `OTHER_DIRS`). See how the part works there before you
   rebuild it.
9. `LAB/prompts/neutral-kit.css` and `LAB/data/sample-data.json`.

## Build in `OUT_DIR/app/`

Start by copying `BASE_DIR/app/` to `OUT_DIR/app/`. Then reshape it into the combination that
`THESIS` describes. Keep what the owner liked in the base, bring in every part in `GRAFTS`, and
make the result one product: one navigation, one way to reach each thing, one editor for each kind
of object. Don't stack several apps side by side, and don't keep two paths to the same outcome
because two prototypes had different ones.

- **Plain HTML, CSS and JavaScript.** No network and no external libraries. Keep
  `neutral-kit.css` and `data.js` (`window.DATA = …`, copied from `LAB/data/sample-data.json`).
  Derive every number from `window.DATA`. If you need data it doesn't have, say so in `thesis.md`
  instead of inventing it.
- **Real interaction.** Every control a scenario needs works: clicking, typing, choosing, adding,
  editing, arranging, undoing. State lives in memory. If the brief has an agent or an AI step, fake
  it with scripted, realistic replies, including one that is wrong, so the prototype shows how a
  person notices and corrects it. Say plainly on screen when an agent or AI did a step.
- **Apply every owner note.** Go through each note in `GATE_FILE` (on every prototype, plus the
  overall note and the answers) and each decision in `decisions.md`. Each one either changes what
  you build or doesn't touch your mix. Record which in `applied.md` (below). A note the owner wrote
  about another prototype still applies when your mix has the same thing. If `BASE_DIR` carried
  variation slots (`data-var-slot`, `gateSlots`, `gateSetSlot`), bake in the owner's chosen variant
  or synthesis from `slot_notes` (and `active_variants` as context) and strip the slot scaffolding.
- **Fix what broke.** Fix every finding in `BASE_DIR/interrogate/merged.json` that still applies,
  `reproduced` and `code_only` alike, and every failed walk in `BASE_DIR/walks/summary.json` that
  your mix still has. Above all: data a person may not see stays hidden on every path (search,
  export, share, back, hover), and unsaved work never vanishes on navigation.
- **Hash routes for every important state.** `#sNN-start` opens the starting state of scenario NN,
  for every scenario in `people-and-scenarios.md`. Named states such as `#s02-review` jump to a
  mid-flow state. Every route works on a fresh load, without another route having run first. Keep
  your base's route names wherever the state still exists.
- **Edge cases reachable by route.** One `#edge-<slug>` route for each entry in `lab.json`
  `edge_cases`, with the slug in lowercase letters and digits only (`#edge-empty`,
  `#edge-noaccess`). Keep the slugs your base used. The same situations must also come up in normal
  flows, not only on their routes.
- **First-class surfaces.** Every entry in `lab.json` `first_class` is designed in, not bolted on.
  A surface that is not a viewport (for example an agent working through another client) gets its
  own routes, `#<surface id>-…`, showing at least the start, what a person or agent does there, and
  how they move into the product. When a surface lives inside another product, draw that host as a
  plain, unbranded frame and design only your product's part of it. Don't imitate any real product.
- **Every viewport.** Layouts work at each viewport in `lab.json`, at its exact width and height.
  A narrow layout is designed for that size, not squeezed. If a decision allows a task to stay on
  one viewport, the other viewports say so in one line.
- **Limits and constraints.** Respect the spec's Limits and every constraint in `lab.json`. A person
  learns about a limit before they hit it, not after.
- **Accessible basics.** Real buttons and inputs, visible focus, labels, and a keyboard path for
  every drag.

## The stance

If `STANCE` is `none`, skip this section. Otherwise `STANCE` names a question the owner hasn't
settled, and the side this mix takes. Other mixes take other sides, so don't hedge: show your side
fully. Give it at least two states, reachable by route, that show the stance at work in a real
scenario. Put them in `states.json` and make one of them a key state.

## Also write

- **`OUT_DIR/thesis.md`**, at most 300 words: what this combination is, in two sentences; what came
  from each prototype; how the parts fit into one product; the stance and why, if there is one; and
  up to 3 open questions for the owner.
- **`OUT_DIR/applied.md`**: one line per owner note and per decision from this gate. Say what you
  did, or why it doesn't touch this mix. Then one line per graft: what you took, and what it
  replaced.
- **`OUT_DIR/states.json`**: the states to capture,
  `[{ "id": "MIX_ID-s01-start-<viewport>", "hash": "#s01-start", "viewport": "<viewport name>", "caption": "…", "actions": [] }]`.
  Cover every scenario start, its key mid-flow states, every edge route and every first-class
  surface state, at every viewport in `lab.json`. Name edge states `MIX_ID-edge-<slug>-<viewport>`.
  `actions` is optional:
  `[{ "click": "css selector" } | { "fill": ["selector", "text"] } | { "press": "Enter" } | { "wait": 300 }]`.
- **`OUT_DIR/meta.json`**:
  `{ "id": "MIX_ID", "name", "one_liner", "base": "BASE_ID", "key_states": ["3 state ids"], "concept_count": N, "nouns": ["…"], "assumes": [] }`.
- **`assumes`** in `meta.json`: the parts of this direction that depend on technology or data the
  brief doesn't say exists (for example "turns a typed question into the right chart: needs AI
  that reads intent"). Keep a bold idea that needs them: a direction can be a north star. Just
  name what it leans on, in one line each, as `[{ "part": "…", "needs": "…" }]`, or `[]`.

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR` before you finish. Open PNGs of each kind
(scenario, edge, first-class surface, stance, each viewport) and fix anything broken. Use that
tool, not a browser pane: other builders share the pane at the same time, so it can show you their
work.

Fix every entry in `OUT_DIR/captures/qa.json`: controls with no label, or with a label too faint to
read. Text that inherits a light color onto a light button (for example inside a dark bar) renders
blank, and judges count a blank Save or Cancel as a broken flow.

Keep scratch files inside `OUT_DIR`. Finish with a short summary: what you combined, what you
dropped and why, and anything that didn't work.
