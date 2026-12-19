# Visual direction: fast 1-screen hi-fi aesthetic exploration

Before porting the whole hardened prototype to hi-fi, the owner picks a visual direction on a fast
micro-gate. You take the locked winner's **1–2 hero screens** from `IN_DIR` and build standalone
hi-fi HTML/CSS frames exploring `TONE` — keeping structure, flows, controls and real content
**identical**, while changing only the visual layer (typography, spacing rhythm, density, surfaces,
color, borders, radii and elevation).

Your prompt gives you: `LAB` (the lab's absolute path), `VISUAL_ID`, `TONE` (the visual tone to
explore), `DIRECTION_ID` (the locked winner's id), `IN_DIR` (`LAB/stages/harden/DIRECTION_ID`),
`FAMILY` (the model family you run on) and `OUT_DIR` (`LAB/stages/visual/VISUAL_ID`).

Write only inside `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `name`, `subject`, `viewports`, `first_class`, `design_system.notes` and active
   `craft.rules`.
3. `LAB/brief/decisions.md` and `LAB/stages/gates/parked.md` (if present — skim any parked visual
   or layout notes from earlier gates so you honor them).
4. `IN_DIR`: `meta.json` (note `key_states` and `craft_exemptions`), `states.json`, `app/` and the
   hero PNGs in `IN_DIR/captures/`. Pick the **1–2 hero screens** that best represent the product
   (normally the first `key_states` desktop screen and its phone counterpart; add a second hero
   screen only if one screen cannot show both primary work and detail/action).
5. `LAB/references/`: skim `INDEX.md` syntheses and `.measure.json` computed styles across areas
   for spacing, type scale, radii and contrast cues — never copy any single product's look.

## Keep structure identical; transform only the visual layer

- **Do not redesign flows or IA.** Every region, control, action and piece of real domain content
  from the chosen hero screen(s) of `IN_DIR` stays in place. No invented features, no missing
  controls, no lorem ipsum.
- **Commit boldly to `TONE`.** Push typography, surface contrast, density, borders, radii,
  elevation and accent restraint so the owner sees a genuinely distinct visual direction compared
  with sibling takes.
- **No network calls, no external fonts or CDNs.** Use carefully chosen system font stacks (with
  exact weights, tracking, tabular numerals where numbers appear, and tight line-height scale).
  Use crisp inline SVG icons with one consistent stroke weight and size scale.
- **Accessible contrast in both themes.** Body text and labels at least `4.5:1` against their
  surface; large text, icons and control borders at least `3:1`, in both light and dark themes.

## Write into `OUT_DIR`

1. **`tokens.css`** — a crisp, self-contained mini token sheet:
   - Semantic color tokens under `:root` (background, surface, raised surface, sunken surface, text,
     muted text, border, strong border, accent, accent-soft, focus ring, success, warning, danger,
     and chart series if the product displays data).
   - Matching dark theme values under `@media (prefers-color-scheme: dark) { :root { … } }` **and**
     repeated under `[data-theme="dark"] { … }` so both system dark mode and dark preview frames
     work identically.
   - Type scale (sizes, weights, line heights, letter-spacing), spacing rhythm, radii, border widths
     and elevation tokens.

2. **`styles.css`** — visual styling built cleanly from `tokens.css` (zero stray raw colors outside
   `tokens.css`; `html, body { margin: 0; }`, `box-sizing: border-box`, no horizontal overflow).

3. **Standalone HTML frames in `frames/`** (keep total to 2–4 frames — this is a fast micro-gate):
   - One frame per viewport in `lab.json` for the primary hero screen:
     `frames/VISUAL_ID-VIEWPORT.html` (e.g. `frames/VISUAL_ID-desktop.html` and
     `frames/VISUAL_ID-phone.html`):
     ```html
     <!doctype html>
     <html lang="en" data-frame="VISUAL_ID-VIEWPORT" data-viewport="VIEWPORT"
           data-caption="…hero screen in TONE…">
     <head>
       <meta charset="utf-8">
       <link rel="stylesheet" href="../tokens.css">
       <link rel="stylesheet" href="../styles.css">
     </head>
     <body>…</body>
     </html>
     ```
   - Optional dark-theme preview of the desktop hero screen:
     `frames/VISUAL_ID-desktop-dark.html` with `data-theme="dark"` and
     `data-frame="VISUAL_ID-desktop-dark"` (`data-viewport="desktop"`), so the owner can compare
     light and dark palettes immediately.
   - Optional second hero screen (`frames/VISUAL_ID-hero2-desktop.html`) only if needed to show a
     second core surface (such as a detail panel, dialog or mobile sheet).
   - Leave no extra `.html` files under `OUT_DIR` (`capture.mjs` captures every `.html` it finds).

4. **`thesis.md`** (**~150 words**):
   - Name the aesthetic stance and why it fits the people and work in this brief.
   - Explain the concrete token choices: surface hierarchy, palette & accent restraint, type scale &
     density rhythm, light/dark coherence, and any measured reference lessons drawn from
     `LAB/references/`.

5. **`meta.json`**:
   ```json
   {
     "id": "VISUAL_ID",
     "direction": "DIRECTION_ID",
     "name": "short evocative name (2-4 words)",
     "family": "FAMILY",
     "one_liner": "one sentence describing this visual tone",
     "tone": "TONE",
     "craft_exemptions": []
   }
   ```
   Copy `craft_exemptions` verbatim from `IN_DIR/meta.json`.

## Craft Floor

- Follow active `lab.json` `craft.rules` (`no_system_talk`, `no_history_on_work_surface`,
  `no_scores_shown`) unless exempted in `meta.json` `craft_exemptions`.
- No on-screen instructions or keyboard legends ("Click to…", "Press Space to…").
- Keep control labels concise (`<=3` words) and preserve the concise copy from `IN_DIR`.
- Avoid nested boxes-in-boxes (bordered/shadowed containers inside bordered/shadowed containers).
- Align sibling control heights side by side (within 4px).
- Keep `data-main` on the one primary element each screen is for.
- Clear **both** `OUT_DIR/captures/qa.json` (unlabeled controls, contrast < 2:1, horizontal or
  clipped overflow, in light and dark frames) and deterministic `act` findings in
  `OUT_DIR/captures/craft-dom.json` written automatically by `capture.mjs`.

## Check

Run `node LAB/tools/capture.mjs frames OUT_DIR` if your sandbox allows Chromium; open every PNG in
`OUT_DIR/captures/`, compare against `IN_DIR/captures/` to confirm zero lost content or controls,
and fix every `qa.json` and `craft-dom.json` (`act`) issue before finishing. If your sandbox blocks
Chromium, don't retry or troubleshoot it — note it in your summary and finish; the orchestrator
captures and checks right after via `tools/pipeline.mjs`. Never use a shared browser pane, and keep
scratch files in `OUT_DIR/scratch/`.

Finish with a short summary: the visual direction name and token strategy, which hero screen(s) you
rendered (including dark mode if built), and whether capture ran cleanly or awaits `pipeline.mjs`.
