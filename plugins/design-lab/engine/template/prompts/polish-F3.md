# F3 parallel polish take: focused hi-fi refinement from `r0`

Multiple polish takes run in parallel from `r0` across model families, each attacking a distinct
craft lens so the owner can compare concrete, focused polish takes at Gate 3 and pick the strongest
prototype to ship. You build one focused polish take without changing flows, scope or data
contracts.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `FAMILY` (the model family
you run on), `IN_DIR` (`LAB/stages/F3/DIRECTION_ID/r0`), `DS_DIR` (`LAB/stages/F3/ds`), `TAKE_ID`
(e.g. `DIRECTION_ID-take-1`), `FOCUS` (the polish focus for this take — for example
`"hierarchy and density (level 4)"`, `"interaction and states (level 5)"`, or
`"wording and visual surface (levels 6-7)"`), `RIVALS_DIR` (`LAB/stages/F3/rivals`, or `"none"`)
and `OUT_DIR` (`LAB/stages/F3/DIRECTION_ID/take-N`).

Write **only** inside `OUT_DIR` — sibling takes run in parallel, so never edit shared `DS_DIR` or
`IN_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md` and
   `LAB/brief/frame.md` (goals, non-goals, constraints).
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints` and active `craft.rules`.
4. `LAB/stages/gates/parked.md`, if it exists: owner notes parked at earlier gates, tagged with
   their feedback level (4 layout/hierarchy, 5 interaction/states, 6 wording, 7 visual surface).
   Every parked note matching `FOCUS` goes onto your fix list.
5. `DS_DIR/README.md`, `DS_DIR/tokens.css`, `DS_DIR/components.css` (and `DS_DIR/additions.css` if
   present).
6. `IN_DIR`: `meta.json` (note its `id`, `key_states` and `craft_exemptions`), `states.json`,
   `changes.md`, the whole source in `app/`, and the light/dark/profile PNGs in `IN_DIR/captures/`.
7. **`RIVALS_DIR`** (if not `"none"`): inspect the rival folders under `RIVALS_DIR` (each has
   `captures/manifest.json` and light + dark screenshots). Study their craft bar — visual
   hierarchy, spacing density, typographic precision, surface contrast, dark-mode restraint and
   control polish — without copying any rival's look or layout.

## Step 1: Deep focused self-audit on `FOCUS`

Audit `IN_DIR` across every state, viewport, theme (light & dark) and data profile (`typical`,
`empty`, `stress`) through the lens of `FOCUS`:

- **Hierarchy and density (level 4):** ensure `data-main` reads immediately first, tighten
  alignment and spacing rhythm, cut redundant wrappers or visual noise, balance whitespace vs
  information density across both `typical` and `stress` (80–200 items), and make table/list scans
  effortless on desktop and phone.
- **Interaction and states (level 5):** sharpen hover, focus-visible, active, selected, disabled,
  loading, empty and error states in both themes; make clickability unmistakable (nothing plain
  looks clickable, nothing clickable looks flat/dead); refine keyboard focus order, Escape/Enter
  ergonomics, smooth restrained transitions honoring `prefers-reduced-motion`, and crisp feedback on
  every action.
- **Wording and visual surface (levels 6–7):** tighten every label, heading, empty state, error
  message and button verb into crisp plain language for the people in the brief; sharpen type scale
  contrast, border subtlety, elevation steps, icon consistency, chart readability, and light + dark
  surface harmony against `RIVALS_DIR`.

Also add every note in `LAB/stages/gates/parked.md` matching `FOCUS`. Fix issues outside `FOCUS`
only when they are glaring high-severity visual or usability defects.

## Step 2: Polish in `OUT_DIR/app/`

Copy `IN_DIR/app/`, `IN_DIR/states.json` and `IN_DIR/meta.json` into `OUT_DIR`, then apply your
focused refinements cleanly:

- **Never change flows, scope or data contracts.** Keep every route (`#sNN-*`, `#edge-*`), state,
  scenario step, control and `data.js` record. Keep `window.gateScreen()` /
  `window.gateApplyScreen(s)` and **`window.gateDataProfiles()` /
  `window.gateSetDataProfile(name)`** (`typical`, `empty`, `stress`) working identically. If an
  issue can only be solved by changing a flow, leave the flow intact and record it under
  `"Needs a flow change"` in `changes.md`.
- **Stay inside `DS_DIR` tokens.** Every color, type step, space, radius, border and shadow comes
  from `OUT_DIR/app/ds/` tokens. If a fix genuinely requires a new token or primitive, add it to
  `OUT_DIR/app/ds/additions.css` (built from existing tokens — do **not** write to shared `DS_DIR`
  while sibling takes run in parallel) and document every addition cleanly under `"Design system
  additions"` in `OUT_DIR/changes.md` so the orchestrator can merge the winning take back into
  `DS_DIR`.
- **Fix patterns system-wide.** When you improve a component or pattern on one screen, apply the
  exact same refinement everywhere that pattern appears so the whole app feels cohesive.
- **Hold across light + dark, every viewport, and all 3 data profiles** (`typical`, `empty`,
  `stress`).

## Also write

- **`OUT_DIR/states.json`:** copied from `IN_DIR/states.json` with every id's prefix renamed from
  `IN_DIR`'s id to `TAKE_ID` (`TAKE_ID-s01-start-VIEWPORT`, `TAKE_ID-edge-empty-VIEWPORT`). Keep
  hashes, viewports, captions and actions; update a selector only if markup changed under it.
- **`OUT_DIR/meta.json`:** copied from `IN_DIR/meta.json`, updated with:
  - `"id": "TAKE_ID"`
  - `"direction": "DIRECTION_ID"` *(required — preserves the base direction id so `handoff` and
    `craftExemptionsFor` always resolve `stages/harden/DIRECTION_ID/reality-check.md` and
    `lenses.json` exemptions)*
  - `"name": "<IN_DIR meta.json name> · Take <N>"` *(update `"name"` with the take number from
    `TAKE_ID`, e.g. `"Compact Desk · Take 1"`, so `r0` and each `take-*` render distinct card titles
    on Gate 3)*
  - `"family": "FAMILY"`
  - `"base": "<IN_DIR meta.json id>"`
  - `"base_name": "r0"`
  - `"stance": "FOCUS"`
  - `"key_states"`: renamed with `TAKE_ID` prefix
  - Preserve `craft_exemptions`, `concept_count`, `nouns`, `edge_routes` and `assumes`.
- **`OUT_DIR/changes.md`:**
  1. **Focus & self-audit findings:** top concrete gaps spotted under `FOCUS`.
  2. **Parked notes applied:** every matching note from `stages/gates/parked.md` and how you
     resolved it (or `None` if no parked notes matched `FOCUS`).
  3. **Rival benchmark takeaways** (when `RIVALS_DIR` is not `"none"`): concrete craft bars taken
     from light and dark rival captures without copying any rival's look.
  4. **Changed:** each concrete refinement, why it improves `FOCUS`, and which states it touches.
  5. **Design system additions:** exact tokens/primitives added to `OUT_DIR/app/ds/additions.css`
     and why (or `None`).
  6. **Needs a flow change:** anything that requires altering flows or scope (left untouched).
  7. **Left / out of focus:** low-priority or other-level items intentionally left untouched.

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
Open PNGs of changed states (plus a few untouched states) in light, dark, `--empty` and `--stress`,
and compare against `IN_DIR/captures/` to confirm the polish improvement is clearly visible and
nothing regressed. Fix every `qa.json` and `craft-dom.json` (`act`) issue before finishing.

If your sandbox blocks Chromium, don't retry or troubleshoot it — note it at the top of
`changes.md` and in your summary and finish; the orchestrator captures and checks right after via
`tools/pipeline.mjs`. Never claim you checked screens you didn't see. Never use a shared browser
pane, and keep scratch files in `OUT_DIR/scratch/` (never inside `app/`).

Finish with a short summary: the focus lens, top refinements made, parked notes applied, rival
benchmark takeaways (if any), any DS additions logged, and whether capture ran cleanly or awaits
`pipeline.mjs`.
