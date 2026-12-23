# Harden builder: expand the locked Gate 2 winner to full spec and 3 data profiles

The owner locked in one winning direction at Gate 2. You expand that single winner into a complete,
rock-solid, full-spec mid-fi prototype covering **all** scenarios, **all** `#edge-*` routes, **all**
first-class surfaces, keyboard/accessibility basics, and **three live switchable data profiles**
(`typical`, `empty`, `stress`) — ready for grouped persona walks, interrogation and Phase 4 visual
finish.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `FAMILY` (the model family
you run on), `IN_DIR` (`LAB/stages/sculpt/DIRECTION_ID`), `OTHER_DIRS` (comma-separated absolute
paths of sibling directions from `sculpt`, or `"none"`), `GATE_FILE`
(`LAB/stages/gates/<gateId>.json`), `GRAFTS` (JSON list of `{ "from", "part", "where" }`, possibly
`[]`) and `OUT_DIR` (`LAB/stages/harden/DIRECTION_ID`).

Write only inside `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints`, `generic_baseline`,
   `stages.harden.data_profiles` and active `craft.rules`.
3. `LAB/brief/spec.md` (every capability, Limits and reading rules),
   `LAB/brief/people-and-scenarios.md` (every person, entry point and **all** numbered scenarios),
   `LAB/brief/decisions.md` and `LAB/brief/frame.md` (goals, non-goals, constraints; an assumption
   still marked `assumed` or `open` is not a rule). `brief/decisions.md` binds as firmly as
   `spec.md`.
4. Everything in `IN_DIR`: `app/`, `states.json`, `meta.json` (preserve `craft_exemptions`),
   `captures/`, `captures/slots.json`, and **`IN_DIR/cuts.md`** (the Phase 3 subtract pass — apply
   every cut in it).
5. `GATE_FILE`:
   - Owner verdicts and notes (`kept`/`nudged` entries and notes, `parts` verdicts, overall `note`,
     `answers`, `notes`).
   - **Variation slot decisions (`slot_verdicts`, `active_variants`, `slot_notes`, `notes`):** read
     `slot_verdicts` (`[{ direction, slot, verdict }]`) first for `DIRECTION_ID` — each entry records
     the inferred winning variant id or synthesis call for that slot and takes precedence over
     `active_variants` (the raw toggle left selected on the board). Combine with `slot_notes` and
     `notes` to lock in the chosen option — or exact synthesis of traits praised across variants —
     for every slot from Gate 2.
6. For each graft in `GRAFTS`: inspect the referenced `from` direction inside `OTHER_DIRS` (or
   sibling folder next to `IN_DIR`) and integrate the grafted part smoothly into this direction's
   mental model.
7. `LAB/references/`: check relevant `INDEX.md` syntheses and `.measure.json` files for keyboard,
   ARIA and edge-case patterns.
8. `LAB/prompts/neutral-kit.css` and `LAB/data/sample-data.json` (inspect all three profiles:
   `profiles.typical`, `profiles.empty`, `profiles.stress`).

## Build the full-spec prototype in `OUT_DIR/app/`

### 1. Lock in cuts, slot winners and grafts

- **Apply every cut in `IN_DIR/cuts.md`** cleanly so dropped nouns, duplicate paths and modes are
  truly gone.
- **Bake in Gate 2's chosen variation-slot options (honoring `slot_verdicts` first, falling back to
  `active_variants` when no explicit `slot_verdicts` entry exists, plus any synthesis in
  `slot_notes`) and STRIP all slot scaffolding.**
  Remove all `data-var-slot`, `data-var-opt`, `window.gateSlots` and `window.gateSetSlot` code from
  `OUT_DIR/app/` so the hardened prototype has one clean, settled architecture.
- **Integrate every graft in `GRAFTS`** seamlessly without duplicating concepts or breaking flow.

### 2. Full spec, all scenarios, all edge routes, all surfaces

- **Single-page plain HTML/CSS/JS inside `OUT_DIR/app/`.** Relative paths only, zero network calls,
  zero external libraries, never open new windows or tabs. Copy `neutral-kit.css` in and build on
  its tokens (still neutral-kit mid-fi — no visual polish, new colors, shadows, gradients or custom
  icon packs yet; use `--accent` sparingly, status colors only for status, chart colors only for
  data).
- **ALL scenarios in `brief/people-and-scenarios.md`** (not just hero scenarios!). Every scenario
  gets `#sNN-start` (plus key mid-flow hash routes), works on a fresh load, and is completable from
  `#sNN-start` using only visible controls at every viewport in `lab.json`. Grouped persona walkers
  will walk multiple scenarios sequentially per person, so state transitions across routes must be
  clean and consistent.
- **ALL `#edge-*` routes:** create one working route per entry in `lab.json` `edge_cases`, named
  `#edge-<slug>` (lowercase letters and digits only, no hyphens — e.g. `#edge-empty`,
  `#edge-noaccess`, `#edge-error`, `#edge-extremes`). Add routes for every spec Limit or constraint
  a user can hit (`#edge-limit`), and `#edge-agentwrong` if an agent/automation appears in the brief
  (showing a scripted mistake and clean human override/recovery).
- **ALL first-class surfaces** in `lab.json` `first_class`, designed in properly (touch-first mobile
  layouts for `"mobile": true` viewports, never squeezed desktop).
- **Real interaction & keyboard/a11y basics.** Every control works (clicking, typing, filtering,
  sorting, adding, editing, reordering, deleting, undoing). Use real semantic buttons/links/inputs,
  explicit labels, visible `:focus-visible` outlines, logical tab order, Escape to close overlays,
  keyboard alternatives for every drag/reorder action, and `prefers-reduced-motion` support.

### 3. Three live switchable data profiles (`typical`, `empty`, `stress`)

Copy `LAB/data/sample-data.json` into `OUT_DIR/app/data.js` (`window.DATA = …`).

- Store the active profile name in memory (default `'typical'`) and clone working app state from
  `window.DATA.profiles[profileName]` (falling back to top-level `window.DATA` for `'typical'`).
- Expose two required hooks on `window` (plus an optional getter):
  - **`window.gateDataProfiles()`** → returns `['typical', 'empty', 'stress']`.
  - **`window.gateSetDataProfile(name)`** → validates `name` against `['typical', 'empty', 'stress']`,
    switches the active profile, resets in-memory working records to a fresh clone of
    `window.DATA.profiles[name]`, and re-renders the current screen cleanly **in place** without
    reloading the page or losing the current route.
  - *(Optional)* **`window.gateDataProfile()`** → returns the active profile id string
    (`() => activeProfile`) so the board and walkers can read it directly.
- **Every screen must hold up under all three profiles:**
  - `typical`: normal day-to-day scenarios and numbers.
  - `empty`: clean, helpful first-run / empty states with a clear next action (never blank broken
    containers, `NaN`, `undefined`, or dead tables).
  - `stress`: 80–200 items, very long names, accents/non-Latin text, extremes, `null` values and
    spec limit hits — with proper wrapping/truncation (`text-overflow: ellipsis` or clean line wrap),
    tabular numbers, bounded scroll/pagination, and **zero** horizontal overflow or unreadable
    collisions.
- **Persist active profile in `gateScreen()` / `gateApplyScreen(s)`:** include non-default profile
  in `window.gateScreen()` (for example `profile=stress`) and restore it inside
  `window.gateApplyScreen(s)` (calling `gateSetDataProfile` before restoring screen state).
- Do **not** put fake debug profile-switcher buttons inside the product UI — the gate board and
  `capture.mjs` / `walker.mjs` drive `window.gateSetDataProfile(name)` externally.

## Also write

- **`OUT_DIR/states.json`:** cover EVERY scenario start, key mid-flow states, and EVERY `#edge-*`
  route at EVERY viewport in `lab.json`:
  - Scenario ids: `DIRECTION_ID-sNN-<state>-VIEWPORT`
  - Edge ids: `DIRECTION_ID-edge-<slug>-VIEWPORT`
  - Captions are read in order, as the flow: up to 7 words each, saying what is new on this screen, the part that differs first
    ("Preview, first question open"). See "Words the owner reads" in `AGENTS.md`.
  - Optional `actions` (`click`, `fill`, `press`, `wait`).
- **`OUT_DIR/meta.json`:**
  ```json
  {
    "id": "DIRECTION_ID",
    "name": "…",
    "family": "FAMILY",
    "one_liner": "…",
    "bet": "…",
    "key_states": ["3 state ids from states.json"],
    "concept_count": 0,
    "nouns": ["…"],
    "craft_exemptions": [],
    "edge_routes": { "#edge-empty": "exact description from lab.json" },
    "assumes": []
  }
  ```
  **Preserve `craft_exemptions`** from `IN_DIR/meta.json` (and `lenses.json`). Update
  `concept_count` and `nouns` to match `IN_DIR/cuts.md`.
- **`OUT_DIR/applied.md`:** brief, factual log of each cut applied from `cuts.md`, each Gate 2 slot
  winner/synthesis baked in, each graft integrated, and how the 3 data profiles are handled.

## Craft Floor

- Follow active `lab.json` `craft.rules` (`no_system_talk`, `no_history_on_work_surface`,
  `no_scores_shown`) unless exempted in `meta.json` `craft_exemptions`.
- No on-screen instructions, tutorial tips, or keyboard legends ("Click to…", "Press Space to…").
- Keep button/tab/menu/switch/checkbox/radio labels concise (`<=3` words), paragraphs tight
  (`<=25` words), and regions within budget (`<=45` words and `<=7` control kinds per region).
- Avoid nested boxes-in-boxes (bordered/shadowed containers inside bordered/shadowed containers).
- Align sibling control heights side by side (within 4px).
- Avoid build vocabulary and numbered references ("item #2", "Q1") unless domain content.
- Put `data-main` on the one primary element each screen is for.
- Clear **both** `OUT_DIR/captures/qa.json` and deterministic `act` findings in
  `OUT_DIR/captures/craft-dom.json` across **all states and all three data profiles** (`typical`,
  `empty`, `stress`)!

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR --profiles` if your sandbox allows Chromium. Confirm:
1. `OUT_DIR/captures/profiles.json` lists `["typical", "empty", "stress"]`.
2. Every scenario, edge route and `--empty` / `--stress` PNG renders cleanly at every viewport
   (open representative PNGs across all three profiles and viewports).
3. `OUT_DIR/captures/qa.json` is empty and `OUT_DIR/captures/craft-dom.json` has zero `act`
   findings across typical, empty and stress renders.

If your sandbox blocks Chromium, note it in your summary and finish — the orchestrator captures and
checks right after via `tools/pipeline.mjs`. Never use a shared browser pane, and keep scratch
files in `OUT_DIR/scratch/` (never inside `app/`).

Finish with a short summary: cuts applied, Gate 2 slot choices baked in, grafts added, scenario and
`#edge-*` counts, verification of `typical`/`empty`/`stress` profiles, any sample-data gaps, and
capture/QA status.
