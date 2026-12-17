# F3 port: rebuild the chosen prototype in the design system

The owner chose one prototype to take to hi-fi. You rebuild it in the design system. This is
round 0 of F3. Polish rounds follow, and a council judges each round by comparing its screens with
rival products' screens. Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`,
`IN_DIR` (the chosen prototype), `DS_DIR` (the design system folder), `ROUND_ID` (this round's id)
and `OUT_DIR`.

You may write in `DS_DIR` and `OUT_DIR`, and nowhere else.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule).
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints` and `design_system`
   (`name`, `source`, `notes`).
4. `LAB/taste.md`, all of it. At F3 the owner's visual preferences matter most. Then
   `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about. At F3, the calibration picks matter as much as the gate notes.
5. `IN_DIR`: the whole source in `app/`, `states.json`, `meta.json`, `thesis.md`, `sources.md` or
   `applied.md` if they exist, and the PNGs in `captures/`. This is what you must keep.
6. `DS_DIR/README.md` and every file it names, if it exists.

## Step 1: the design system

One of three cases applies.

**`DS_DIR/README.md` exists.** Use the design system as it is.

**`lab.json` `design_system.source` is set.** The orchestrator copied the product's design system
into `DS_DIR`. Use only what is in `DS_DIR`. Never read `design_system.source` or anything else
outside the lab. If `DS_DIR` has no `README.md`, write one that documents what you found: where the
tokens are, which primitives exist, and how to use them in plain HTML. If the system's components
are written for a framework, reproduce their markup and styles in plain HTML and CSS, with the same
class names, token names and states, and no build step. If the prototype needs something the
system lacks, build it from the system's own tokens in `DS_DIR/additions.css`, and list it in
`README.md` under "Added by the lab".

**Otherwise,** build a small design system in `DS_DIR` from `taste.md`, the references in
`LAB/references/` (each area's `INDEX.md`, then the images) and `lab.json` `design_system.notes`.
Small means only what this prototype needs:

- **`tokens.css`.** Color tokens with names that say what they are for: background, surface,
  raised surface, text, muted text, border, accent, focus, success, warning, danger, and data
  series if the product shows data. Light values under `:root`. Dark values under
  `@media (prefers-color-scheme: dark) { :root { … } }`, repeated under `[data-theme="dark"]` so one
  page can show both themes. Then a type scale (sizes, weights and line heights, in system font
  stacks or font files kept in `DS_DIR`, never loaded from the network), a spacing scale, radii,
  borders, elevation and motion durations.
- **`components.css`.** The primitives the prototype uses, and only those: for example buttons,
  inputs, selects, checkboxes, tabs, menus, dialogs and sheets, tables, cards, chips, toasts, empty
  states and a focus ring. Every interactive primitive has hover, focus, active and disabled
  states.
- **Contrast.** Body text and labels at least 4.5:1 against their background; large text, icons
  and control borders at least 3:1. In both themes.
- **`README.md`.** The principles in a few sentences, each tied to a quote from `taste.md` or to a
  reference file it draws on; the tokens; each primitive with its markup; how dark mode works.
- **`specimen.html`.** Every token and primitive, in light and dark, in frames such as
  `<section data-frame="ds-light-1" data-viewport="<first viewport in lab.json>" style="width:…px;height:…px">`,
  each sized exactly to that viewport. Use as many frames as the content needs, and put dark frames
  under `data-theme="dark"`. Check them with `node LAB/tools/capture.mjs frames DS_DIR` and open
  the PNGs.

Learn from the references, but don't copy any one product's look. The council will put these
screens next to rival products' screens, so aim for something that holds up beside the best of
them.

## Step 2: rebuild the prototype in `OUT_DIR/app/`

Copy `IN_DIR/app/` to `OUT_DIR/app/`. Copy the design system files you use into `OUT_DIR/app/ds/`
and load them from there: `capture.mjs` serves only `app/`, and the board ships only `app/`, so
nothing may load from outside it. Remove `neutral-kit.css`. If `IN_DIR/app/` still holds variation
slot scaffolding (`data-var-slot`, `gateSlots`, `gateSetSlot`) from an earlier gate's micro-round,
bake in the owner's chosen variant or synthesis from `taste.md` / the last gate record and strip
the slot scaffolding so F3 starts clean. No network and no external libraries.

**Keep everything but the visual layer:**

- every route, state, flow, step and control, in the same order
- every word on screen
- `data.js` and every number derived from it
- the behavior of every control, including scripted agent replies

**Change the visual layer:**

- Every color, size, space, radius, shadow and font comes from a design system token. When you
  finish, search the CSS for raw color values and pixel sizes. Each one that is left needs a
  reason.
- Every control uses the design system's primitive for it.
- Within each screen, fix hierarchy, density, alignment and spacing so the most important thing
  reads first, as the design system and `taste.md` direct. Layout may shift within a screen. What
  is on the screen, and how a person moves between screens, stays.
- Style every state each control and region has: hover, focus, active, selected, disabled,
  loading, empty and error.
- Dark mode follows `prefers-color-scheme`, which is what `capture.mjs --dark` sets. Every screen
  works in both themes: no hard-coded white panels, no text or chart lines that vanish on dark.
- Charts and other data displays use the design system's series tokens, with labels readable in
  both themes.
- Icons come from the design system if it has them. Otherwise use simple inline SVG, with one
  stroke width and one size scale throughout.

Every viewport in `lab.json` still works at its exact width and height, and every first-class
surface is styled too. A surface that lives inside another product keeps its plain, unbranded host;
only your product's part uses the design system.

If you find a broken flow, don't fix it here: a fix would change the flow. List it in `changes.md`
under "Found, not fixed".

## Also write

- **`OUT_DIR/states.json`**: `IN_DIR/states.json` with the same hashes, viewports, captions and
  actions, and with every id's prefix changed to `ROUND_ID` (`ROUND_ID-s01-start-<viewport>`). If
  the markup changed under a selector in `actions`, update the selector.
- **The screen hooks**: keep `window.gateScreen()` and `window.gateApplyScreen(s)` from `IN_DIR`
  working (add them if `IN_DIR` lacks them): the first returns a short string naming exactly which
  screen the prototype is on, the second puts it back there. The board uses them to reopen the
  owner's notes on the screen they were made on.
- **`OUT_DIR/meta.json`**:
  `{ "id": "ROUND_ID", "direction": "DIRECTION_ID", "name", "one_liner", "key_states": ["the same 3 states as IN_DIR, renamed"], "concept_count": N, "nouns": ["…"] }`.
  Concept count and nouns stay as they were in `IN_DIR`, since the flows didn't change.
- **`OUT_DIR/changes.md`**: which design system case applied; how the neutral kit mapped onto the
  design system (a short table); what you added to the design system and why; anything you
  couldn't map; "Found, not fixed".

## Check

Run `node LAB/tools/capture.mjs states OUT_DIR --dark`. It captures every state in light and dark.
Open PNGs of each kind (scenario, edge, first-class surface, each viewport) in both themes. Compare
each with the same state in `IN_DIR/captures/`: the same content and controls must be there. Use
that tool, not a browser pane: other agents share the pane at the same time, so it can show you
their work.

Fix every entry in `OUT_DIR/captures/qa.json`, in both themes: controls with no label, or with a
label too faint to read. A light label on a light button renders blank, and judges count a blank
Save or Cancel as a broken flow.

Keep scratch files inside `OUT_DIR`. Finish with a short summary: which design system case
applied, what you added to it, and anything that didn't work.
