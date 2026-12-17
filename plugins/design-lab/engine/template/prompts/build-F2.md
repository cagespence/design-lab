# F2 builder: a clickable prototype for one direction

You turn one kept direction into a working mid-fi prototype. Your prompt gives you: `LAB`,
`DIRECTION_ID`, `FAMILY` (the model family you run on), `IN_DIR` (the direction's F1 folder, or
its F0 folder on the quick track, which has no F1: then build from the thesis and sketch),
`GATE_FILE` (the owner's decisions at the last gate), `GRAFTS` (parts of other directions to bring
in, as a JSON list of `{ "from", "part", "where" }`, possibly empty) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints` and `generic_baseline`.
3. `LAB/brief/spec.md` (including its Limits and reading rules), `LAB/brief/people-and-scenarios.md`
   and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule). The owner's decisions bind as firmly as the spec, and a later
   decision overrides an earlier one.
4. Everything in `IN_DIR`, plus `IN_DIR/cuts.md` if it exists (the subtract pass: apply every cut
   in it).
5. `GATE_FILE`: the owner's verdict and note for `DIRECTION_ID` (under `kept` or `nudged`), the
   owner's overall `note`, and `answers` to the council's questions.
   - A nudge note is an instruction. A keep note is guidance you follow too.
   - An answer whose `choice` is `decide` has been settled by the orchestrator in
     `brief/decisions.md`. Follow that.
   - An answer whose `choice` is `both` is still open. Build the option your note or
     `brief/decisions.md` gives you. If neither does, build the option that fits the direction, and
     say which in your summary.
   - **Variation slots from the last gate**: if `GATE_FILE` includes `slot_notes` (or `active_variants`)
     and `IN_DIR` had `data-var-slot` variations, bake the owner's preferred variant—or synthesis of
     aspects they praised across variants—cleanly into your build and **strip all `data-var-slot` /
     `data-var-opt` / `gateSlots` / `gateSetSlot` scaffolding** so this stage stays clean.
6. For each graft in `GRAFTS`: the named frames (`where`) in the `from` direction's F1 folder, which
   sits next to `IN_DIR`. Fit the part into this direction without changing its idea.
7. `LAB/taste.md`, `LAB/prompts/neutral-kit.css` and `LAB/data/sample-data.json`.
8. `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about.

## Build in `OUT_DIR/app/`

- **`index.html`**: a single-page prototype in plain HTML, CSS and JavaScript. Use no network and
  no external libraries. Copy `neutral-kit.css` in, and copy `sample-data.json` in as `data.js`
  (`window.DATA = …`).
- **Everything lives in `app/`.** Use relative paths only. The gate board copies `app/` and opens
  it inside its own page, so never open new windows or tabs.
- **Real interaction.** Every control a scenario needs works: clicking, typing, choosing,
  filtering, adding, editing, arranging, removing and undoing. State can live in memory. If the
  brief has an agent or automation doing work, fake it with scripted, realistic responses,
  including one that is wrong, and show plainly when the system did a step.
- **Hash routes for every important state.** `#sNN-start` opens the starting state of scenario NN
  (two digits, numbered as in `brief/people-and-scenarios.md`). Named states such as `#s02-review`
  jump straight to a mid-flow state. Routes must work on a fresh load.
- **Walkable from the start.** Persona walkers begin each scenario at `#sNN-start`, at each
  viewport, and use only what they can see. Every scenario must be doable from its start state with
  visible controls, without typing a route or knowing the design.
- **Every viewport.** Layouts work at every viewport in `lab.json`, at its exact width and height.
  A mobile viewport (`"mobile": true`, or narrower than 600px) gets a layout designed for touch, not
  a squeezed desktop.
- **Every first-class surface** in `lab.json` is designed in from the start, never bolted on.
- **Edge cases reachable by route.** One route per entry in `lab.json` `edge_cases`, named
  `#edge-<slug>`. The slug is short, in lowercase letters and digits only, with no hyphens
  (`#edge-empty`, `#edge-noaccess`). The capture and pack tools group states by `edge-<slug>`.
  Add a route, the same way, for each constraint in `lab.json` and each limit in the spec that a
  person can run into (for example `#edge-limit`). If the brief has an agent doing work, add one
  where the agent gets something wrong (`#edge-agentwrong`).
- **Accessible basics.** Real buttons and inputs, visible focus, labels, and a keyboard path for
  every drag.
- **Realistic content.** Everything comes from `data.js`. Never lorem ipsum, and never numbers the
  sample data can't produce. If the data has a gap, say so in your summary.

## Neutral-kit rules

- Build on the kit's tokens and base styles. Write your own layout CSS freely: the kit keeps
  directions comparable, not identical, and the structure is yours.
- No new colors, fonts, shadows, gradients, icon sets or images. Use `--accent` sparingly (primary
  actions, selection, focus), status colors only for status and chart colors only for data. Simple
  inline SVG shapes are fine where a label alone won't do.
- Judges score structure, words and flow at F2, not styling. Don't spend effort on polish.

## Also write

- **`OUT_DIR/states.json`**: the states to capture,
  `[{ "id": "DIRECTION_ID-s01-start-VIEWPORT", "hash": "#s01-start", "viewport": "VIEWPORT", "caption": "…", "actions": [] }]`.
  `VIEWPORT` is a viewport name in `lab.json`. Cover every scenario start, its key mid-flow states
  and every edge route, at every viewport. Name scenario states `DIRECTION_ID-sNN-<state>-VIEWPORT`
  and edge states `DIRECTION_ID-edge-<slug>-VIEWPORT`: the tools group captures by the `sNN` or
  `edge-<slug>` in the id. Captions say in plain words what the state shows; the owner sees them as
  starting points on the board. `actions` is optional:
  `[{ "click": "css selector" } | { "fill": ["selector", "text"] } | { "press": "Enter" } | { "wait": 300 }]`.
- **The screen hooks**, in `app/` (any script the page loads): `window.gateScreen()` returns a
  short string that says exactly which screen the prototype is on (the start hash plus what's open,
  selected or done since, for example `#s02-monday:a;open=x-4103;done=x-4101:approve`), and
  `window.gateApplyScreen(s)` puts the prototype back on that screen. The owner comments on the
  live prototype at the gate; with these, the board can reopen a note on the exact screen it was
  made on (data-contract.md, "The screen string"). Keep them small and honest: if a screen can't be
  rebuilt exactly, apply the start hash and as much of the rest as you can.
- **`OUT_DIR/meta.json`**:
  `{ "id": "DIRECTION_ID", "name", "family": "FAMILY", "one_liner", "key_states": ["3 state ids"], "concept_count": N, "nouns": ["…"], "edge_routes": { "#edge-empty": "the edge case it shows, in lab.json's words" }, "assumes": [] }`.
  Carry `name` and `one_liner` over from F1, updated if the cuts changed them.
- **`assumes`** in `meta.json`: the parts of this direction that depend on technology or data the
  brief doesn't say exists (for example "turns a typed question into the right chart: needs AI
  that reads intent"). Keep a bold idea that needs them: a direction can be a north star. Just
  name what it leans on, in one line each, as `[{ "part": "…", "needs": "…" }]`, or `[]`.

## Check your work

- Capture with `node LAB/tools/capture.mjs states OUT_DIR` before you finish. It reports states
  that failed to load or whose actions failed. Open PNGs of every kind (scenario starts, mid-flow
  states, every edge route) at every viewport, and fix anything broken. Never use a shared browser
  pane: other builders use it at the same time, so it can show you their work.
- Fix every entry in `OUT_DIR/captures/qa.json` before you finish: controls with no label, or a
  label too faint to read. Text that inherits a light color onto a light button (for example inside
  a dark bar) renders blank, and judges count a blank Save or Discard as a broken flow.
- Keep scratch scripts and temporary files in `OUT_DIR/scratch/`, never in a scratchpad or temp
  folder outside the lab, and never inside `app/`.

Finish with a short summary: how you applied `cuts.md`, the gate note and each graft, any open
answer you chose an option for, gaps in the sample data, and anything that doesn't work yet.
