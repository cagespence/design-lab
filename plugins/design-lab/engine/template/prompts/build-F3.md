# F3 port: rebuild the hardened prototype in the hi-fi design system

The hardened prototype is verified and the visual direction is chosen. You build round 0 (`r0`) of
F3: establish or apply the design system in `DS_DIR` and port `IN_DIR/app/` onto it cleanly in
light and dark themes — preserving every flow, state, route and live data profile without breaking
verified behavior.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `IN_DIR`
(`LAB/stages/harden/DIRECTION_ID`), `DS_DIR` (`LAB/stages/F3/ds`), `VISUAL_GATE`
(`LAB/stages/gates/<visualGateId>.json`, or `"none"`), `ROUND_ID` (e.g. `DIRECTION_ID-r0`) and
`OUT_DIR` (`LAB/stages/F3/DIRECTION_ID/r0`).

You may write only inside `DS_DIR` and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it. Never read outside the lab.
2. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md` and
   `LAB/brief/frame.md` (goals, non-goals, constraints; an assumption still marked `assumed` or
   `open` is not a rule).
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints`, `design_system`
   (`name`, `source`, `notes`) and active `craft.rules`.
4. `VISUAL_GATE` (if not `"none"`): read the owner's chosen visual direction (`kept` / `nudged` id
   and notes), then read that chosen folder under `LAB/stages/visual/<chosenId>/` (`tokens.css`,
   `styles.css`, `thesis.md`, `captures/`).
5. `IN_DIR`: the full source in `app/`, `states.json`, `meta.json` (note `craft_exemptions`,
   `key_states`, `concept_count`, `nouns`, `edge_routes`, `assumes`), `applied.md`,
   `reality-check.md` (if present — read all three buckets: **1. Deliberate north-star bets**,
   **2. Accidental mismatches**, **3. Hard blockers**), `LAB/stages/gates/gate-2b.json` (if an
   optional Phase 3 confirmation gate ran), and the PNGs in `captures/`.
6. `DS_DIR/README.md` and every file it names, if it exists.
7. `LAB/references/`: `INDEX.md` syntheses and `.measure.json` measurements for spacing, type,
   elevation and dark-mode contrast cues (never copy any single product's look).

## Step 1: Set up the design system in `DS_DIR`

One of three cases applies:

- **Case 1 — `DS_DIR/README.md` already exists.** Use the design system in `DS_DIR` as is.
- **Case 2 — `lab.json` `design_system.source` is set.** The orchestrator copied the product's
  tokens and primitives into `DS_DIR`. Use **only** what is inside `DS_DIR` (never read
  `design_system.source` or anything outside the lab). If `DS_DIR/README.md` is missing, write one
  documenting the tokens, primitives and plain-HTML usage. If components came from a framework,
  reproduce their markup, class names, token names and states in plain HTML/CSS with no build step.
  Put any missing primitive needed by the prototype into `DS_DIR/additions.css` built strictly from
  the system's own tokens, and list it in `DS_DIR/README.md` under `"Added by the lab"`.
- **Case 3 — Build a focused design system in `DS_DIR`.** Guided by the chosen visual direction
  from `VISUAL_GATE` (when not `"none"`), `brief/decisions.md`, `lab.json` `design_system.notes`,
  and `LAB/references/`, build only what this prototype needs:
  - **`tokens.css`**: semantic color tokens (background, surface, raised surface, sunken surface,
    text, muted text, border, strong border, accent, accent-soft, focus, success, warning, danger,
    and chart series if used). Light values under `:root`; dark values under
    `@media (prefers-color-scheme: dark) { :root { … } }` **and** repeated under
    `[data-theme="dark"] { … }` so both OS dark mode and explicit dark containers work. Plus type
    scale (system font stacks or local font files in `DS_DIR` — never loaded from the network),
    spacing scale, radii, borders, elevation and motion durations (respecting
    `prefers-reduced-motion`).
  - **`components.css`**: only the primitives this prototype uses (buttons, inputs, selects,
    checkboxes, switches, tabs, menus, dialogs/sheets, tables, cards, chips/badges, toasts, empty
    states, focus rings). Every interactive primitive defines hover, focus-visible, active and
    disabled states.
  - **WCAG contrast in both themes:** body text and labels >= `4.5:1` against their surface; large
    text, icons and control borders >= `3:1`.
  - **`README.md`**: principles tied to `VISUAL_GATE` / `brief/decisions.md` / reference files,
    token list, primitive markup examples, and dark-mode contract.
  - **`specimen.html`**: light and dark showcase frames using
    `<section data-frame="ds-light-1" data-viewport="<first viewport in lab.json>" style="width:…px;height:…px">`
    (and `data-theme="dark"` for dark frames). Check with `node LAB/tools/capture.mjs frames DS_DIR`
    if your sandbox allows Chromium.

## Step 2: Port `IN_DIR/app/` into `OUT_DIR/app/`

Copy `IN_DIR/app/` to `OUT_DIR/app/`. Copy the `DS_DIR` CSS files you load into `OUT_DIR/app/ds/`
and link them with relative paths (`capture.mjs` and the gate board serve only `app/`, so nothing
may reference files outside `app/`). Remove `neutral-kit.css`. Zero network calls and zero external
libraries. Strip any leftover `data-var-slot` / `gateSlots` scaffolding if any remained.

**Preserve everything beneath the visual layer** *(except explicit Bucket 2 reality-check
alignments or owner overrides in `brief/decisions.md` / `gate-2b.json` below)*:

- Every route (`#sNN-*`, `#edge-*`), state, flow, step and control in the same order.
- Every word on screen and every realistic figure from `data.js`.
- Every interactive behavior, keyboard path and scripted agent reply.
- **`window.gateScreen()` and `window.gateApplyScreen(s)`** (restoring route, open/selected/done
  state and active data profile).
- **`window.gateDataProfiles()` and `window.gateSetDataProfile(name)`** (`typical`, `empty`,
  `stress` — verified to re-render cleanly in place in both light and dark themes!).

**Apply `IN_DIR/reality-check.md` (if present):**

- **Bucket 2 — Accidental mismatches (apply cleanly during this port):** apply every small alignment
  listed under `## 2. Accidental mismatches` (such as real field/role names, units, status values,
  pagination caps, host shell boundaries, or route conventions) cleanly inside `OUT_DIR/app/` (and
  `data.js` if affected) without altering verified flows, and log each applied fix under
  `"Reality-check alignments"` in `OUT_DIR/changes.md`.
- **Bucket 1 — Deliberate north-star bets (preserve verbatim):** keep every intentional leap listed
  under `## 1. Deliberate north-star bets` intact — do **not** roll it back to match today's
  codebase unless the owner explicitly overrode it in `brief/decisions.md` or `gate-2b.json`. Keep
  these documented in `meta.json` `assumes`.
- **Bucket 3 — Hard blockers:** only alter flows or constraints for Bucket 3 items when an owner
  decision is recorded in `brief/decisions.md` or `gate-2b.json`; otherwise leave the flow intact
  and note it under `"Found, not fixed"` in `OUT_DIR/changes.md`.

**Upgrade the visual layer cleanly:**

- Every color, font, size, spacing step, radius and shadow comes from `OUT_DIR/app/ds/` tokens.
  Audit your CSS for stray raw colors or magic pixel values before finishing.
- Every control uses its design-system primitive and styles all states (hover, focus-visible,
  active, selected, disabled, loading, empty, error).
- Refine within-screen hierarchy, alignment, density and spacing rhythm without altering flows or
  navigation structure.
- **Light + dark themes:** dark mode responds automatically to `prefers-color-scheme: dark` (used
  by `capture.mjs --dark`) and `[data-theme="dark"]`. Zero hard-coded white panels, invisible
  borders, or vanished chart/icon strokes in dark mode.
- **Every viewport and first-class surface:** every viewport in `lab.json` fits cleanly at exact
  dimensions. If a first-class surface lives inside a third-party host product, keep the host plain
  and unbranded while styling your product's own surface with the design system.
- **Never silently change a broken flow:** if you notice a flow bug, leave the flow intact and log
  it under `"Found, not fixed"` in `OUT_DIR/changes.md`.

## Also write

- **`OUT_DIR/states.json`:** copy `IN_DIR/states.json` with identical hashes, viewports, captions
  and actions, renaming every id prefix to `ROUND_ID` (`ROUND_ID-s01-start-VIEWPORT`,
  `ROUND_ID-edge-empty-VIEWPORT`). Update an action selector only if the markup changed under it.
- **`OUT_DIR/meta.json`:**
  ```json
  {
    "id": "ROUND_ID",
    "direction": "DIRECTION_ID",
    "name": "…",
    "one_liner": "…",
    "bet": "…",
    "key_states": ["same key states as IN_DIR, prefixed with ROUND_ID"],
    "concept_count": 0,
    "nouns": ["…"],
    "craft_exemptions": [],
    "edge_routes": {},
    "assumes": []
  }
  ```
  Preserve `concept_count`, `nouns`, `craft_exemptions`, `edge_routes` and `assumes` from
  `IN_DIR/meta.json`.
- **`OUT_DIR/changes.md`:** which design system case applied (and which visual direction from
  `VISUAL_GATE` guided it); a short neutral-kit → design-system mapping table; any additions to
  `DS_DIR` and why; `"Reality-check alignments"` (every Bucket 2 fix applied from
  `IN_DIR/reality-check.md` and confirmation that Bucket 1 north-star bets stayed intact, or `None`
  if no `reality-check.md` exists); anything unmapped; `"Found, not fixed"`.

## Craft Floor

- Follow active `lab.json` `craft.rules` (`no_system_talk`, `no_history_on_work_surface`,
  `no_scores_shown`) unless exempted in `meta.json` `craft_exemptions`.
- No on-screen instructions or keyboard legends ("Click to…", "Press Space to…").
- Keep control labels concise (`<=3` words), avoid nested boxes-in-boxes, align sibling control
  heights side by side (within 4px), and keep `data-main` on the one primary element each screen is
  for.
- Clear **both** `OUT_DIR/captures/qa.json` and deterministic `act` findings in
  `OUT_DIR/captures/craft-dom.json` across **light mode, dark mode, and all three data profiles**
  (`typical`, `empty`, `stress`)!

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR --dark --profiles` if your sandbox allows Chromium.
Confirm `OUT_DIR/captures/profiles.json` lists `["typical", "empty", "stress"]`. Open PNGs across
scenarios, `#edge-*` routes, viewports, light + dark themes and `--empty`/`--stress` profiles,
comparing against `IN_DIR/captures/` so no content or control disappeared. Fix every `qa.json` and
`craft-dom.json` (`act`) issue before finishing.

If your sandbox blocks Chromium, note it at the top of `changes.md` and in your summary and finish
— the orchestrator captures and checks right after via `tools/pipeline.mjs`. Never use a shared
browser pane, and keep scratch files in `OUT_DIR/scratch/` (never inside `app/`).

Finish with a short summary: which design system case applied, visual gate guidance used, any DS
additions, confirmation that `gateScreen`/`gateDataProfiles` work across light and dark, and
whether capture ran cleanly or awaits `pipeline.mjs`.
