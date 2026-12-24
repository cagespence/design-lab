# Framing probe: one fast, ugly screen to test the problem

Before the lab spends runs on deep scouting or a full F0 set, you build one ultra-rough,
grayscale, single-screen HTML probe. Its job is speed and honesty: make one concrete
interpretation of the problem visible in minutes so the owner can point at it and say what rings
true and what we misunderstood.

Your prompt gives you: `LAB` (the lab's absolute path), `PROBE_ID`, `ANGLE` (the framing bet this
probe tests), `FAMILY` (the model family you run on) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it. Write only inside `OUT_DIR`.
2. `LAB/brief/frame.md`: the problem (`P1`), jobs, goals, non-goals, constraints and assumptions
   (especially anything still marked `assumed`).
3. `LAB/brief/people-and-scenarios.md`: the people, entry points and hero scenarios.
4. `LAB/brief/spec.md` (skimmed for domain nouns and core jobs).
5. `LAB/lab.json`: `name`, `subject`, `viewports`, `first_class`, `constraints` and active
   `craft.rules`.
6. `LAB/data/sample-data.json`: grab real names, items and numbers from `typical` (or top-level
   keys) so the screen shows real domain content, never lorem ipsum.

Don't over-research. Move fast and commit to `ANGLE`.

## Write into `OUT_DIR`

1. **`thesis.md`** (**~150 words** — keep it blunt and short):
   - **Framing bet:** how this probe interprets `P1` under `ANGLE` (2–3 sentences).
   - **Assumption tested:** which specific assumption(s) in `brief/frame.md` (cite ids like `A1`,
     `A3`) or scope call this screen puts to the test, and what breaks if it's false.
   - **What to react to:** the single sharpest question for the owner looking at this screen.

2. **`styles.css` and `frames/PROBE_ID-VIEWPORT.html`**: one shared grayscale stylesheet and one
   standalone HTML frame per viewport in `lab.json` (for example `frames/PROBE_ID-desktop.html` and
   `frames/PROBE_ID-phone.html` if `phone` is configured):

   ```html
   <!doctype html>
   <html lang="en" data-frame="PROBE_ID-VIEWPORT" data-viewport="VIEWPORT"
         data-caption="…what this screen shows, up to 7 words…">
   <head>
     <meta charset="utf-8">
     <link rel="stylesheet" href="../styles.css">
   </head>
   <body>…</body>
   </html>
   ```

   - **Ugly and rough on purpose.** Grayscale only (`#fff`, `#f4f4f4`, `#ddd`, `#666`, `#111`),
     system fonts, plain borders, zero decoration, zero shadows, zero polish.
   - **One screen per viewport.** Show the single moment that sharpest-tests `ANGLE`. Adapt the
     phone frame for a narrow screen rather than squeezing desktop down.
   - **Real content, zero scripts, zero network.** Pull real names and figures from
     `sample-data.json`. Fit each viewport cleanly (`html, body { margin: 0; }`,
     `box-sizing: border-box`, no horizontal overflow).

3. **`meta.json`**:

   ```json
   {
     "id": "PROBE_ID",
     "name": "short name (2-4 words)",
     "family": "FAMILY",
     "one_liner": "this reading of the problem, one sentence, up to 20 words",
     "bet": "the core assumption or scope bet this probe tests",
     "assumes": []
   }
   ```

## Craft Floor

Even rough probes must stay clean and legible:

- Honor every active standing rule in `lab.json` `craft.rules` (`no_system_talk`,
  `no_history_on_work_surface`, `no_scores_shown`).
- No on-screen instructions, tutorial tips, or keyboard legends ("Click to…", "Press Space to…").
- Keep control labels concise (`<=3` words) and paragraphs tight (`<=25` words).
- Avoid nested boxes-in-boxes (bordered or shadowed containers inside bordered containers).
- Align sibling controls side by side to matching heights (within 4px).
- Put `data-main` on the one primary element each screen is for.
- Clear every issue in `OUT_DIR/captures/qa.json` (unlabeled controls, contrast < 2:1, horizontal
  or clipped overflow) and every `act` finding in `OUT_DIR/captures/craft-dom.json` written
  automatically by `capture.mjs`.

## Check

Run `node LAB/tools/capture.mjs frames OUT_DIR` if your sandbox allows Chromium, open the PNGs in
`OUT_DIR/captures/`, and fix any `qa.json` or `craft-dom.json` (`act`) findings before finishing.
If your sandbox blocks Chromium, don't retry or troubleshoot it — note it in your summary and
finish; the orchestrator captures and checks right after via `tools/pipeline.mjs`. Never use a
shared browser pane, and leave no extra `.html` files under `OUT_DIR`.

Finish with a two-sentence summary: the framing bet you drew, which assumption it tests, and
whether capture ran cleanly or awaits `pipeline.mjs`.
