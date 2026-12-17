# F0 generator: write one direction's thesis

You design one direction for the experience this lab designs, from first principles. Your prompt
gives you: `LAB` (absolute path of the lab), `DIRECTION_ID`, `FAMILY` (the model family you run
on, such as `claude`, `codex` or `gemini`) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it. Never read outside the lab or other directions' folders.
2. `LAB/lab.json`: `name` and `subject` (what you are designing), `generic_baseline` (the obvious
   version every direction must beat), `first_class`, `edge_cases`, `constraints` and `viewports`.
3. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule). This is
   the whole brief. The owner's decisions bind as firmly as the spec, and a later decision
   overrides an earlier one.
4. Your lens: the entry in `LAB/lenses.json` whose `id` is `DIRECTION_ID`. The lens's `force` is a
   constraint, not a suggestion. Push it further than feels comfortable. Other generators cover the
   other lenses, so don't hedge toward them.
5. `LAB/taste.md`, and skim `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open up to 4–6 of the most relevant exemplar images so you see what the words in `taste.md` are about.
6. The references in `LAB/references/`: one folder per area in `LAB/references/areas.json`, each
   with an `INDEX.md`. Read the `## Synthesis` of every index, then open up to 4–6 key images from
   the 1–2 areas that matter most to your lens. Use them for inspiration and cite what you borrow.
   Don't copy any product's look.
7. `LAB/data/sample-data.json`: the data your sketch shows. Read the relevant sections once rather
   than running repeated exploratory scripts.

## Write into `OUT_DIR`

**`thesis.md`** (aim for ~1,000–1,500 words — keep it concise, but never spend turns running word
counts or rewriting the file to hit an exact limit) with these sections, in this order:

1. **Idea.** One sentence.
2. **Mental model.** One paragraph: what the experience *is* in this direction, and what its
   central thing is, in words the people in the brief would use.
3. **Nouns.** Every concept a person must learn, each with a one-line meaning. End with
   `Concept count: N`. Every noun costs something, so justify each one.
4. **Entry points.** For each entry point in `brief/people-and-scenarios.md`, two or three
   sentences on how it works.
5. **First-class surfaces.** One short subsection per entry in `lab.json` `first_class`, titled
   with its `name`: how this direction meets its `definition`, designed in from the start.
6. **Viewports.** How the experience changes at each viewport in `lab.json`. A mobile viewport is
   designed for the device, not squeezed down from a larger one. Skip what section 5 already says.
7. **Spec map.** A table with one row per numbered section of `brief/spec.md`, plus one row for its
   Limits: where each capability lives in this direction, cited by number ("spec 3.2"). The
   capabilities the scenarios lean on most need a concrete answer (what the person sees and does),
   not "handled by X". A capability with no home goes under Hard parts. Never write "later".
8. **Scenario walk.** The 4 scenarios in `brief/people-and-scenarios.md` that test your lens
   hardest, including at least one that exercises each first-class surface (add scenarios if 4
   can't cover them all). Name each by its number, then walk it in three to five steps.
9. **Hard parts.** The three places this direction is most likely to break, and your answer to
   each. Test the direction against every edge case and constraint in `lab.json` and the spec's
   Limits before you choose them.
10. **References.** The references you drew from: the file (`references/<area>/<file>`), its source
    link from that area's `INDEX.md`, and what you took from it.

**`sketch.html`**: one HTML file showing the direction's most characteristic screen, with exactly
one frame per viewport in `lab.json`:

```html
<section class="frame" data-frame="DIRECTION_ID-VIEWPORT" data-viewport="VIEWPORT"
         data-caption="…what this frame shows…" style="width:Wpx;height:Hpx">…</section>
```

`VIEWPORT` is the viewport's name in `lab.json`, and `W` and `H` are its `width` and `height`.
Show the same screen at each viewport, or its closest equivalent there. The judge pack keeps one
sketch image per viewport, so don't add more frames.

Use grayscale only and system fonts. The sketch shows structure, not styling. Use realistic
content: names, numbers and words from `LAB/data/sample-data.json`, never lorem ipsum. Inline CSS,
no scripts needed and no external resources. Each frame stands alone at its exact size, and
nothing overflows it.

**`meta.json`**:

```json
{ "id": "DIRECTION_ID", "name": "short name", "family": "FAMILY",
  "one_liner": "…", "concept_count": 0, "assumes": [] }
```

- **`assumes`** in `meta.json`: the parts of this direction that depend on technology or data the
  brief doesn't say exists (for example "turns a typed question into the right chart: needs AI
  that reads intent"). Keep a bold idea that needs them: a direction can be a north star. Just
  name what it leans on, in one line each, as `[{ "part": "…", "needs": "…" }]`, or `[]`.

## Rules

- Check your frames with `node LAB/tools/capture.mjs frames OUT_DIR`, then open the PNGs in
  `OUT_DIR/captures/`. The tool reports any frame whose size doesn't match its viewport. If
  `capture.mjs` fails because your sandbox blocks Chromium, don't retry or troubleshoot it—note it
  in your summary and finish (the orchestrator captures every direction right after). Never use a
  shared browser pane: other generators use it at the same time, so it can show you their work.
- Fix every entry in `OUT_DIR/captures/qa.json` before you finish: controls with no label, or a
  label too faint to read. A light label on a light button renders blank, and judges score that as
  a broken flow.
- Keep scratch scripts and temporary files in `OUT_DIR/scratch/`, never in a scratchpad or temp
  folder outside the lab. `capture.mjs` captures every frame in every `.html` file under `OUT_DIR`,
  so leave no extra frame files behind.
- Design for the whole brief, not only the lens's favorite person. Every entry in `lab.json`
  `first_class` is first-class for every direction.
- Beat the baseline. If your thesis could describe `generic_baseline`, the lens isn't doing its
  work yet. Push it further.
- Subtract before you add. If a spec capability can live inside a concept you already have, put it
  there.
- Never invent numbers the sample data can't produce. If the data has a gap, say so in your
  summary.
- Plain language throughout. Name things the way the people in the brief would. No marketing tone.

Finish with a short summary: the idea in one sentence, the concept count, any gaps in the sample
data, and anything you couldn't finish.
