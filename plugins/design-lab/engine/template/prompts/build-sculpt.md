# Sculpt builder: the first clickable prototype

You turn the idea the owner picked into a thin, clickable grayscale/neutral-kit prototype covering
only the hero scenarios. From then on the owner uses it and talks, and it is changed in place round
after round until it is right. Get the idea across and make every step work: the live rounds are
where it becomes good. Where something is truly open, build two versions they can flip between.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `FAMILY` (the model family
you run on), `IN_DIR` (`LAB/stages/F0/DIRECTION_ID`), `GATE_FILE` (`LAB/stages/gates/<gateId>.json`),
`GRAFTS` (JSON list of `{ "from", "part", "where" }` to pull in, possibly `[]`), `RULES_FILE` (the
owner's rules) and `RECORD_FILE` (everything they said about the ideas and what the lab understood),
each a path or `"none"`, `AXES_FILE` (`LAB/stages/gates/<gateId>.axes.json`, or `"none"`) and `OUT_DIR`.

Write only inside `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `viewports`, `owner_scenarios` (the hero scenarios you build here), `first_class`,
   `constraints`, `generic_baseline` and active `craft.rules`.
3. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md` and
   `LAB/brief/frame.md` (goals, non-goals, constraints; an assumption still marked `assumed` or
   `open` is not a rule). `brief/decisions.md` binds as firmly as `spec.md`.
4. Everything in `IN_DIR`: `thesis.md`, `meta.json` (note its `craft_exemptions`), `styles.css`,
   `frames/` and `captures/`.
5. `RULES_FILE`: every rule that is on binds every screen you build, including the ones the idea
   never drew. Look for what a rule means, not its letter.
6. `RECORD_FILE`: what they said, about this idea *and* the others, and what was heard in it. A reason
   given about another idea ("I need to see all of them at once") holds for this one too. Nothing they
   praised gets lost and nothing they turned down comes back: having to say it again is the one thing
   that must not happen.
7. `GATE_FILE`:
   - This direction's entry under `kept` or `nudged` and its `note` (a nudge note is an instruction;
     a keep note is binding guidance), plus the owner's overall `note`.
   - `parts` with verdict `drop` (cut or fold these upfront) or `keep`.
   - `answers`: a `decide` answer is already settled in `brief/decisions.md`; a `both` answer is an
     open tension to wire as a live variation axis below.
8. `AXES_FILE` (if not `"none"`): the open design axes to wire as live variation slots.
9. `GRAFTS`: parts the owner kept from other ideas. Look at each one in `LAB/stages/F0/<from>/` (it is
   marked `data-part="<part>"` in the frames), find out what they liked about it (its `said`, or `RECORD_FILE`), and
   rebuild it in the way of thinking of this idea. It must still do what they liked; it doesn't have to
   look the same. One that truly can't fit: leave it out and say so in your summary.
10. Deep-scouted `LAB/references/*/INDEX.md` syntheses (and `.measure.json` files where helpful) for
   exact interaction patterns, keyboard semantics and edge handling.
11. `LAB/prompts/neutral-kit.css` and `LAB/data/sample-data.json`.

## Step 1: Upfront Conceptual Cuts

Before writing code, do a fast conceptual cut pass on `IN_DIR`:

- Drop every part marked `drop` in `GATE_FILE` and remove anything the owner's notes, `RULES_FILE` or
  `brief/decisions.md` rejected.
- Look for duplicate paths, mergeable nouns, extra modes or rare settings a sensible default can
  replace. Fold any genuine domain job into an existing control instead of hiding it behind a new
  menu or screen.
- Never cut a first-class surface or a binding decision in `brief/decisions.md`.
- Do **not** write `OUT_DIR/cuts.md` — that filename is reserved for the `subtract` pass that comes
  after the live rounds. Record your upfront cuts concisely in your final summary.

## Step 2: Build the thin clickable prototype in `OUT_DIR/app/`

- **Scope to hero scenarios + key entry points.** Build **only** the hero scenarios listed in
  `lab.json` `owner_scenarios` (if `owner_scenarios` is empty, build the 3–4 primary scenarios from
  `brief/people-and-scenarios.md`), plus the key entry points and first-class surfaces they touch.
  Do **not** spend turns building non-hero scenarios or the full `#edge-*` catalog yet —
  `build-harden` does that once the live rounds have settled the design.
- **`index.html` + plain HTML/CSS/JS.** Everything lives inside `OUT_DIR/app/` with relative paths
  only, zero network calls and zero external libraries. Never open new windows or tabs.
- **Copy `neutral-kit.css` and `sample-data.json` into `app/`.** Save the sample data as
  `app/data.js` (`window.DATA = …`) and read `window.DATA.profiles?.typical ?? window.DATA`. Never
  use lorem ipsum or numbers the sample data cannot produce.
- **Neutral-kit / grayscale fidelity.** Build on `neutral-kit.css` tokens and base styles. Write
  your own layout CSS freely, but add no new colors, fonts, shadows, gradients, icon sets or visual
  polish. Use `--accent` sparingly (primary action, selection, focus). Simple inline SVG shapes are
  fine where words alone won't do.
- **Real interaction on hero flows.** Every control the hero scenarios need actually works:
  clicking, typing, choosing, filtering, adding, editing, reordering, removing, undoing. Keep state
  in memory. If an agent or automation is part of a hero flow, script realistic replies and show
  plainly when automation acted.
- **Hash routes & walkable starts.** Expose `#sNN-start` for every hero scenario (two-digit number
  matching `brief/people-and-scenarios.md`) and named mid-flow states (e.g. `#s02-review`), all
  working on a fresh load. Every hero scenario must be completable from `#sNN-start` using only
  visible controls.
- **Every viewport in `lab.json`.** Layouts must fit each configured viewport cleanly at its exact
  width and height. Mobile viewports (`"mobile": true` or width < 600px) get touch-first layouts,
  not squeezed desktop.

## Step 3: Wire live swappable variation axes

Never put an open question to the owner in words: show it. An open question is one from `AXES_FILE`
(if not `"none"`), a `"both"` answer in `GATE_FILE`, something they sounded unsure about in
`RECORD_FILE`, or a fork you hit yourself where two answers would make the product *work* differently
and the brief doesn't say which. Take the **0 to 3** that matter most; everything smaller is yours to
decide, in a line of your summary. No open question is a fine outcome: then skip this step. Wire each
one as a live variation slot, so the owner can flip it while clicking through the prototype:

- **2–4 meaningfully distinct, functional options per axis.** Never make trivial padding or color
  tweaks — each option must embody a genuinely different structural, layout or interaction answer
  with a plain 2–4 word label. Option 0 is this backbone's default on fresh load. Every control
  inside every option must genuinely work.
- **DOM wrapper (`data-var-slot`).** Wrap each axis's rendered region in an element carrying
  `data-var-slot="<slot-id>"` (short lowercase slug, e.g. `detail-layout`, `commit-flow`). Give the
  wrapper a real layout box (`display: block`/flex/grid — never `display: contents`, which has a
  zero bounding rect).
- **Global persistence for shared chrome.** Set `scope: "global"` on any axis that spans multiple
  screens (navigation, header, shell, layout split, toolbar) and keep `ACTIVE_SLOTS` in memory so
  switching screens never resets the owner's choice. Use `scope: "screen"` only for single-screen
  components.
- **Zero switcher chrome inside the app.** Never render arrows, variant tabs, pills or dropdowns
  for switching axes inside `app/`. The gate board renders the switcher externally over the iframe.
- **Expose `window.gateSlots()` and `window.gateSetSlot(slotId, optionId)`**:
  - `window.gateSlots()` returns an array of all slots:
    ```js
    [
      {
        id: 'detail-layout',
        label: 'Detail view',
        scope: 'global', // 'global' | 'screen'
        active: ACTIVE_SLOTS['detail-layout'],
        options: [
          { id: 'inline', label: 'Inline expand' },
          { id: 'drawer', label: 'Side drawer' },
          { id: 'split', label: 'Split pane' },
        ],
      },
    ]
    ```
  - `window.gateSetSlot(slotId, optionId)` validates `optionId`, updates `ACTIVE_SLOTS[slotId]`,
    and re-renders cleanly in place while preserving the current route and in-memory user state.

## Step 4: Screen hooks, `states.json` and `meta.json`

- **Screen hooks in `app/`:**
  - `window.gateScreen()` returns a compact string naming the exact current screen: start hash,
    open/selected/done state, and any non-default active slot selections (e.g.
    `#s01-start;open=item-14;slot:detail-layout=drawer`).
  - `window.gateApplyScreen(s)` restores that screen and active slot selections cleanly (falling
    back to the start hash plus whatever state can be restored).
- **`OUT_DIR/states.json`:** cover every hero scenario start and key mid-flow states at every
  viewport in `lab.json`:
  `[{ "id": "DIRECTION_ID-s01-start-VIEWPORT", "hash": "#s01-start", "viewport": "VIEWPORT", "caption": "…", "actions": [] }]`
  Keep `sNN` in each id (`DIRECTION_ID-sNN-<state>-VIEWPORT`) so `pack.mjs` and `gate.mjs` group
  captures by scenario. Captions are read in order, as the flow: up to 7 words each, saying what is new on this screen, the part that differs first
  ("Preview, first question open"). See "Words the owner reads" in `AGENTS.md`. `actions`
  is optional: `[{ "click": "sel" } | { "fill": ["sel", "val"] } | { "press": "Enter" } | { "wait": 200 }]`.
- **`OUT_DIR/meta.json`:**
  ```json
  {
    "id": "DIRECTION_ID",
    "name": "…",
    "family": "FAMILY",
    "one_liner": "…",
    "bet": "…",
    "tradeoff": "…",
    "key_states": ["3 state ids from states.json"],
    "concept_count": 0,
    "nouns": ["…"],
    "craft_exemptions": [],
    "assumes": []
  }
  ```
  **Preserve `craft_exemptions`** from `IN_DIR/meta.json` (and `lenses.json`). Carry forward `bet`,
  `tradeoff` and `assumes`, updated if the owner's notes altered them.

- **Keep `data-part` / `data-part-what`** on the parts that came with them, so the owner can still point
  at one.

## Craft Floor

- Follow active `lab.json` `craft.rules` (`no_system_talk`, `no_history_on_work_surface`,
  `no_scores_shown`) unless exempted in `meta.json` `craft_exemptions`.
- Avoid on-screen instructions, how-to banners, and keyboard legends ("Click to…", "Press K to…",
  instructional placeholders).
- Keep control labels concise (`<=3` words), text paragraphs tight (`<=25` words), and region
  density within budget (`<=45` words and `<=7` control kinds per region).
- Avoid nested boxes-in-boxes (bordered/shadowed containers inside bordered/shadowed containers).
- Align sibling control heights side by side (within 4px).
- Never leak build vocabulary or numbered references ("item #2", "Q1") unless domain content.
- Put `data-main` on the one primary element each screen is for.
- Clear **both** `OUT_DIR/captures/qa.json` (across every state and every variation-slot option!)
  and deterministic `act` findings in `OUT_DIR/captures/craft-dom.json` written automatically by
  `capture.mjs`.

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR` if your sandbox allows Chromium. Open PNGs of
every hero scenario at every viewport plus the option crops in `OUT_DIR/captures/slots/`, confirm
`captures/slots.json` lists every wired axis cleanly, and fix every `qa.json` and `craft-dom.json`
(`act`) issue before finishing. If your sandbox blocks Chromium, don't retry or troubleshoot it —
note it in your summary and finish; the orchestrator captures and checks right after via
`tools/pipeline.mjs`. Never use a shared browser pane, and keep scratch files in `OUT_DIR/scratch/`
(never inside `app/`).

Finish with a short summary: upfront conceptual cuts applied, notes and grafts folded in (and any left
out, with why), what you decided yourself, each variation axis wired (`id`, `scope`, options), updated
concept count, any sample-data gaps,
and whether capture ran or awaits `pipeline.mjs`.
