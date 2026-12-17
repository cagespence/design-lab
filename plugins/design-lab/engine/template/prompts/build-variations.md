# Variation builder: in-place component variations for an open gate

While reviewing an open gate, the owner marked one or more components or regions with the
**Variations** intention (`kind: "variations"`). You turn each requested spot into an in-place
switchable **variation slot** inside this direction—keeping the exact original component as option 1
(`original`) and adding `COUNT` (default 3) genuinely distinct alternatives beside it (`4` total) so
the owner can flip through them right where they sit without redesigning the whole screen.

Your prompt gives you: `LAB` (the lab's absolute path), `STAGE` (`F1`, `F2`, `F2-mix`, `F3`…),
`GATE_ID`, `DIRECTION_ID`, `DIR` (this direction's folder on disk), `BRIEF_FILE` (JSON holding the
unfulfilled variation requests, the owner's other notes so far in this gate, and any existing slots),
`MODE` (`"states"` for a live prototype in `DIR/app/`, or `"frames"` for F1 standalone HTML frames),
and `COUNT` (number of *new* variations to add alongside `original`, default `3`).

You may write only inside `DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `BRIEF_FILE`:
   - `requests`: every unfulfilled `variations` mark for this direction (`id`, `text`, `about` with
     `element.selector` / `part` / `region` / `frame` / `state` / `screen` / `slot` / `variant`, and
     `crop` PNG path). Open every `crop` image so you see the exact spot the owner circled.
   - `gate_note` and `context_notes`: everything else the owner has noted so far in this gate. Every
     new variation must respect these notes (don't repeat something they already asked to remove or
     dislike).
   - `existing_slots`: any slots already built on this direction in an earlier micro-pass. Keep them
     working unless a request explicitly branches from one of them.
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints`.
4. `LAB/brief/spec.md`, `LAB/brief/decisions.md` and `LAB/brief/people-and-scenarios.md` (relevant
   scenarios).
5. `LAB/taste.md`, and `LAB/taste/README.md` if it exists (open relevant exemplar images).
6. `LAB/references/`: skim relevant `INDEX.md` syntheses for concrete structural alternatives—don't
   copy any one product's look.
7. The existing build in `DIR`:
   - If `MODE=states`: `DIR/app/`, `DIR/states.json`, `DIR/meta.json` (and `LAB/stages/F3/ds/README.md`
     if `STAGE=F3`).
   - If `MODE=frames`: `DIR/styles.css`, `DIR/frames/` (or legacy HTML files), `DIR/meta.json`.

## Design rules for variations

- **Option 0 (`original`) is sacred.** Keep the existing component verbatim as option 1 (`id: "original"`,
  `label: "Original"`). Never alter `original`—the council scored it, and the owner flips back to it
  as their anchor.
- **Make the `COUNT` new options meaningfully different.** Never produce three near-identical padding
  or color tweaks. Give each new option a distinct, named structural axis (2–4 words, plain language),
  for example on a header bar:
  1. `original` — `Original`
  2. `compact` — `Compact single row`
  3. `split-search` — `Split with inline search`
  4. `action-tabs` — `Two-tier with tabs`
  Match the stage's fidelity: grayscale structural/layout options at `F1`; neutral-kit layout and
  interaction options at `F2` / `F2-mix`; design-system tokens, light + dark themes, and visual/layout
  craft at `F3`.
- **Honor the owner's words.** If the request has words (e.g., "try one with inline filters and one
  more compact"), make sure those specific ideas are covered, then push the remaining option(s) along
  a useful contrasting axis. If the request has no words (just a Variations box), invent `COUNT` bold,
  distinct directions that fit the brief and taste.
- **Branching from a variant.** If a request itself has `about.slot` and `about.variant`, the owner
  asked for more variations *of that specific variant*: keep `original`, keep the referenced variant
  (or build from it), and add/replace options in that slot with `COUNT` fresh riffs on it.
- **Merge overlapping requests.** If two variation requests touch tightly coupled parts of the same
  region (e.g., navigation split between header and sidebar), combine them into one coherent slot
  rather than creating two slots that break each other's layout.
- **Global persistence for shared chrome.** Set `scope: "global"` on any component that appears
  across multiple screens or scenarios (headers, navigation bars, sidebars, toolbars, persistent
  footers, list shells). When the owner flips a global slot to option 2, it must stay on option 2 as
  they click to other screens, switch scenarios, or step frames. Use `scope: "screen"` only for
  components unique to one screen or state.
- **Zero switcher UI inside the design.** Never render arrows, option badges, tabs, or dropdowns for
  switching variations inside the HTML or prototype. The gate board renders the switcher overlay from
  outside the iframe so walkers, judges, and clean screenshots never see switcher chrome.
- **Real content & real behavior.** Every option uses `sample-data.json` / `data.js`, works at every
  viewport in `lab.json` (and light + dark themes at `F3`), and in `MODE=states` every control inside
  every variation actually works (clicking, filtering, searching, opening menus).

## Wire up the slot contract

### When `MODE=states` (live prototype in `DIR/app/`)

1. Tag the rendered wrapper of each variation slot in the DOM with `data-var-slot="<slot-id>"` (a
   short lowercase slug like `header`, `detail-card`, `approval-bar`). Keep the wrapper's own box
   tight to the component (`display: block` or matching the component's layout box—never `display: contents`,
   which has a zero bounding rect).
2. Store active slot selections in memory (`const ACTIVE_SLOTS = { header: 'original', ... }`) so
   global slots persist across route/hash changes and in-app navigation.
3. Expose two hooks on `window` alongside `gateScreen` / `gateApplyScreen`:
   - **`window.gateSlots()`** returns an array of all slots in the prototype:
     ```js
     [
       {
         id: 'header',
         label: 'Header bar',
         scope: 'global',      // 'global' | 'screen'
         from_note: 'n3',      // the request note id from BRIEF_FILE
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
     and re-renders cleanly in place while preserving the current screen and in-memory app state.
4. Include any non-default active slot in `window.gateScreen()` and restore it in
   `window.gateApplyScreen(s)` so notes placed on a specific variant replay that exact variant.
5. Keep `original` as the initial default on every fresh load so baseline captures and persona walks
   stay identical to what the council evaluated.

### When `MODE=frames` (F1 standalone HTML frames in `DIR/frames/`)

Zero JavaScript is needed. Wrap the component in every frame where it appears (for `scope="global"`,
every frame sharing that chrome; for `scope="screen"`, the target frame):

```html
<div data-var-slot="header" data-var-slot-label="Header bar" data-var-scope="global" data-var-note="n3">
  <div data-var-opt="original" data-var-label="Original"><!-- verbatim original markup --></div>
  <div data-var-opt="compact" data-var-label="Compact single row" hidden><!-- option 2 --></div>
  <div data-var-opt="split-search" data-var-label="Split with inline search" hidden><!-- option 3 --></div>
  <div data-var-opt="action-tabs" data-var-label="Two-tier with tabs" hidden><!-- option 4 --></div>
</div>
```

- `original` has no `hidden` attribute; the `COUNT` new options carry `hidden`.
- Put shared styles for the variants in `DIR/styles.css` (grayscale rules still apply at F1).
- Ensure `[hidden] { display: none !important; }` is in `styles.css` so flex/grid rules never override
  `hidden`.

## Check your work

1. Run `node LAB/tools/capture.mjs MODE DIR` (add `--dark` when `STAGE=F3`).
   - `capture.mjs` automatically discovers every slot, captures option crops into
     `DIR/captures/slots/<slot>--<opt>.png`, writes `DIR/captures/slots.json`, and runs Tier 0 QA
     (`no-label`, `unreadable` contrast, `overflow`) on **every** option of **every** slot.
2. Open `DIR/captures/slots.json` and verify every requested note id appears as `from_note` with
   `original` + `COUNT` new options.
3. Open the crop PNGs in `DIR/captures/slots/` (and key state PNGs) to verify all options look
   genuinely distinct, aligned, and readable.
4. Fix **every** entry in `DIR/captures/qa.json` (including any `[slot=variant]` findings!) and
   re-run `capture.mjs` until `qa.json` is empty.
5. Keep any scratch files in `DIR/scratch/`, never inside `app/` or outside `DIR`.

Finish with a short summary: each slot built, its `scope` (`global` or `screen`), the 4 options and
the contrasting axis behind each, and confirmation that `captures/qa.json` is clean across every
variant.
