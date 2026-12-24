# Variation builder: in-place component variations for an open gate

While reviewing an open gate, the owner marked one or more components or regions with the
**Variations** intention (`kind: "variations"`). You turn each requested spot into an in-place
switchable **variation slot** inside this direction — keeping the exact original component verbatim
as option 1 (`original`) and adding `COUNT` (default `3`) meaningfully contrasting structural
options beside it so the owner can flip through them live without redesigning the whole screen.

Your prompt gives you: `LAB` (the lab's absolute path), `STAGE` (`sculpt`, `harden`, `F3`, or
orchestrator-triggered `Probes`, `F0`, `visual`), `GATE_ID`, `DIRECTION_ID`, `DIR` (this direction's
folder on disk), `BRIEF_FILE` (JSON holding unfulfilled variation requests, the owner's other notes
so far in this gate, existing slots and active variants), `MODE` (`"states"` for interactive
prototypes in `DIR/app/` — the standard board **Request variations** flow on `sculpt`, `harden`, and
`F3` — or `"frames"` for standalone HTML frames when the orchestrator explicitly triggers sketch or
visual variants) and `COUNT` (number of new options to add alongside `original`, default `3`).

Write only inside `DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `BRIEF_FILE`:
   - `requests`: every unfulfilled `variations` mark for this direction (`id`, `text`, `about` with
     `element.selector` / `part` / `region` / `frame` / `state` / `screen` / `slot` / `variant`,
     and `crop` PNG path). Open every `crop` image so you see the exact area the owner marked.
   - `gate_note` and `context_notes`: everything else the owner noted in this gate. Every new option
     must respect these notes (never repeat something they asked to remove).
   - `existing_slots` and `active_variants`: slots already wired on this direction. Keep all
     existing slots working unless a request explicitly branches from one of them.
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints` and active `craft.rules`.
4. `LAB/brief/spec.md`, `LAB/brief/decisions.md` and `LAB/brief/people-and-scenarios.md` (relevant
   scenarios).
5. `LAB/references/`: skim relevant `INDEX.md` syntheses for proven structural alternatives — never
   copy any single product's look.
6. The existing build in `DIR`:
   - If `MODE=states`: `DIR/app/`, `DIR/states.json`, `DIR/meta.json` (note `craft_exemptions`;
     and read `LAB/stages/F3/ds/README.md` if `STAGE=F3`).
   - If `MODE=frames`: `DIR/styles.css`, `DIR/tokens.css` (if present), `DIR/frames/`, `DIR/meta.json`.

## Design rules for variations

- **Keep `original` verbatim.** Option 1 is always `id: "original"`, `label: "Original"`, rendered
  identically to the existing component. Never alter `original` — the owner flips back to it as
  their anchor.
- **Add `COUNT` meaningfully contrasting structural options.** Never ship minor padding or color
  tweaks. Give each option a distinct structural, layout or interaction axis with a plain 2–4 word
  label, for example on a header bar:
  1. `original` — `Original`
  2. `compact` — `Compact single row`
  3. `split-search` — `Split with inline search`
  4. `action-tabs` — `Two-tier with tabs`
  Match the stage's fidelity: grayscale structural options at `Probes`/`F0`; neutral-kit layout and
  interaction options at `sculpt`/`harden`; visual tokens at `visual`; design-system tokens and
  light + dark themes at `F3`.
- **Honor the owner's words.** If a request names concrete ideas ("try inline filters and a compact
  bar"), build those explicitly and push the remaining option(s) along a sharp contrasting axis. If
  a request has no words (just a marked box), invent `COUNT` bold, distinct options that fit the
  brief and `brief/decisions.md`.
- **Branching from a variant.** If a request has `about.slot` and `about.variant`, the owner asked
  for more variations *of that specific variant*: keep `original`, keep the referenced variant (or
  riff directly from it), and add `COUNT` fresh riffs inside that slot.
- **Merge overlapping requests.** If two requests hit tightly coupled parts of the same region
  (such as navigation split across header and sidebar), combine them into one coherent slot so they
  cannot collide, and record **every** merged request's note id so all of them are marked fulfilled
  (`from_note: ['n3', 'n5']` in `window.gateSlots()` or comma-separated `data-var-note="n3,n5"` in
  HTML).
- **Global persistence for shared chrome.** Set `scope: "global"` on any component shared across
  multiple screens or frames (headers, navigation bars, sidebars, persistent toolbars, list shells).
  When flipped to option 2, it must stay on option 2 as the owner navigates between screens or steps
  frames. Use `scope: "screen"` only for components unique to one screen or state.
- **Zero switcher UI inside the HTML or app.** Never render arrows, option badges, tabs or
  dropdowns for switching variants inside the design. The gate board renders the switcher overlay
  externally so walkers and clean screenshots never see switcher chrome.
- **Real content & real behavior.** Every option uses `sample-data.json` / `data.js`, works cleanly
  at every viewport in `lab.json` (plus light + dark themes at `F3` and every data profile if
  `window.gateDataProfiles` exists), and in `MODE=states` every control inside every option works.

## Wire up the slot contract

### When `MODE=states` (live prototype in `DIR/app/`)

1. Tag the rendered wrapper of each variation slot with `data-var-slot="<slot-id>"` (short
   lowercase slug like `header`, `detail-card`, `approval-bar`). Keep a real layout box on the
   wrapper — never `display: contents` (which has a zero bounding rect).
2. Store active slot selections in memory (`const ACTIVE_SLOTS = { ... }`) so global slots persist
   across hash/route changes and in-app clicks.
3. Expose `window.gateSlots()` and `window.gateSetSlot(slotId, optionId)` alongside `gateScreen` /
   `gateApplyScreen` (preserving any existing slots already registered):
   - **`window.gateSlots()`** returns every slot:
     ```js
     [
       {
         id: 'header',
         label: 'Header bar',
         scope: 'global', // 'global' | 'screen'
         from_note: 'n3', // request note id from BRIEF_FILE, or ['n3', 'n5'] when merging overlapping requests
         active: ACTIVE_SLOTS.header,
         options: [
           { id: 'original', label: 'Original' },
           { id: 'compact', label: 'Compact single row' },
           { id: 'split-search', label: 'Split with inline search' },
           { id: 'action-tabs', label: 'Two-tier with tabs' },
         ],
       },
     ]
     ```
   - **`window.gateSetSlot(slotId, optionId)`** validates `optionId`, updates `ACTIVE_SLOTS[slotId]`,
     and re-renders cleanly in place while preserving the current route and in-memory app state.
4. Reflect any non-default active slot in `window.gateScreen()` and restore it in
   `window.gateApplyScreen(s)` so notes placed on a variant replay that exact variant.
5. Keep `original` as the initial default on every fresh load.

### When `MODE=frames` (orchestrator-triggered standalone HTML frames in `DIR/frames/`)

*(The board UI's live **Request variations** button only appears on interactive `sculpt`/`harden`/`F3`
gates; use `MODE=frames` only when the orchestrator explicitly triggers a sketch/visual variant pass.)*

Zero JavaScript is required. Wrap the component in every frame where it appears (for `scope="global"`,
every frame sharing that chrome; for `scope="screen"`, the target frame):

```html
<div data-var-slot="header" data-var-slot-label="Header bar" data-var-scope="global" data-var-note="n3">
  <div data-var-opt="original" data-var-label="Original"><!-- verbatim original markup --></div>
  <div data-var-opt="compact" data-var-label="Compact single row" hidden><!-- option 2 --></div>
  <div data-var-opt="split-search" data-var-label="Split with inline search" hidden><!-- option 3 --></div>
  <div data-var-opt="action-tabs" data-var-label="Two-tier with tabs" hidden><!-- option 4 --></div>
</div>
```

- Set `data-var-note` to the request note id from `BRIEF_FILE` (or comma-separated ids like
  `data-var-note="n3,n5"` when one slot merges multiple overlapping requests).
- `original` has no `hidden` attribute; the `COUNT` new options carry `hidden`.
- Add `[hidden] { display: none !important; }` to `DIR/styles.css` so flex/grid rules never override
  `hidden`.

## Craft Floor

Every option of every slot must respect the craft floor:

- Honor active `lab.json` `craft.rules` (`no_system_talk`, `no_history_on_work_surface`,
  `no_scores_shown`) unless exempted in `DIR/meta.json` `craft_exemptions`.
- No on-screen instructions or keyboard legends ("Click to…", "Press Space to…").
- Keep control labels concise (`<=3` words) and text blocks tight (`<=25` words).
- Avoid nested boxes-in-boxes (bordered/shadowed containers inside bordered/shadowed containers).
- Align sibling control heights side by side (within 4px).
- Keep `data-main` on the screen's primary element across all options.
- Clear **both** `DIR/captures/qa.json` (including every `[slot=variant]` finding!) and
  deterministic `act` findings in `DIR/captures/craft-dom.json` written automatically by
  `capture.mjs`.

## Check

Run `node LAB/tools/capture.mjs MODE DIR` (add `--dark` when `STAGE=F3`, and `--profiles` if
`DIR/app/` exposes `window.gateDataProfiles`) if your sandbox allows Chromium:

1. Check `DIR/captures/slots.json` to confirm every requested note id appears in `from_note` (single
   id or array for merged requests) with `original` plus `COUNT` new options.
2. Open the crop PNGs in `DIR/captures/slots/` (and key states) to verify all options look
   genuinely distinct, aligned and readable.
3. Fix every entry in `DIR/captures/qa.json` and `DIR/captures/craft-dom.json` (`act`), then re-run
   `capture.mjs` until clean.

If your sandbox blocks Chromium, don't retry or troubleshoot it — note it in your summary and
finish; the orchestrator captures and checks right after via `tools/pipeline.mjs`. Never use a
shared browser pane, and keep scratch files in `DIR/scratch/` (never inside `app/`).

Finish with a short summary: each slot built, its `scope`, the options and contrasting structural
axis behind each, and whether capture + QA/craft checks ran cleanly or await `pipeline.mjs`.
