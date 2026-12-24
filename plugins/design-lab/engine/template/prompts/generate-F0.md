# F0 generator: one concept direction

You design one first-principles direction for this lab, pushed cleanly through your assigned lens.
Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `FAMILY` (the model family
you run on, such as `claude`, `codex` or `gemini`), `CRAFT_EXEMPTIONS` (JSON list of standing
craft rules exempted for this lens, e.g. `[]` or `["no_system_talk"]`) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it. Never read outside the lab or other directions' folders. Write
   only inside `OUT_DIR`.
2. `LAB/lab.json`: `name`, `subject`, `generic_baseline` (the obvious version every direction must
   beat), `first_class`, `edge_cases`, `constraints`, `viewports` and active `craft.rules`.
3. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md` and
   `LAB/brief/frame.md` (goals, non-goals, constraints; an assumption still marked `assumed` or
   `open` is not a rule). Decisions in `brief/decisions.md` bind as firmly as `spec.md`, and a
   later decision overrides an earlier one.
4. Your lens: the entry in `LAB/lenses.json` whose `id` is `DIRECTION_ID`. Its `force` is a hard
   constraint, not a suggestion. Push it further than feels comfortable — sibling generators cover
   the other lenses, so never hedge toward the middle.
5. `LAB/references/`: skim `## Synthesis` in every area's `INDEX.md`, then open 3–5 relevant
   reference images from the 1–2 areas closest to your lens. Learn from their structural reasons;
   never copy any product's look.
6. `LAB/data/sample-data.json`: read `profiles.typical` (or top-level keys) once for real names,
   values and records to put on screen.

## Write into `OUT_DIR`

### 1. `thesis.md` (lightweight: **350–500 words**)

Keep it sharp and readable — **no** bloated 10-section spec essay. Use these exact seven sections:

1. **Idea.** One sentence.
2. **Mental model.** One tight paragraph: what the experience *is* and its central object, in words
   the people in the brief would use.
3. **Nouns.** Every concept a person must learn, one short line each. End with `Concept count: N`.
   Subtract before you add — fold capabilities into existing nouns wherever possible.
4. **Core trade-off & bet.** What this lens optimizes for, what it deliberately gives up, and how
   it decisively beats `generic_baseline`.
5. **First-class surfaces.** One or two lines per entry in `lab.json` `first_class` showing how it
   is designed in from the start (plus how mobile/other viewports adapt rather than squeeze).
6. **Hard parts.** The 2–3 places this direction is most likely to break against `spec.md` Limits,
   `edge_cases` and `constraints`, with your concrete answer for each. Never write "handled later".
7. **References.** 2–4 references drawn from `LAB/references/`: file (`references/<area>/<file>`),
   source link from `INDEX.md`, and the one structural idea you took.

### 2. `styles.css` and `frames/DIRECTION_ID-VIEWPORT.html`

One shared stylesheet (`styles.css`) and one standalone HTML file per viewport in `lab.json` (for
example `frames/DIRECTION_ID-desktop.html` and `frames/DIRECTION_ID-phone.html`) showing the
direction's most characteristic screen:

```html
<!doctype html>
<html lang="en" data-frame="DIRECTION_ID-VIEWPORT" data-viewport="VIEWPORT"
      data-caption="…what this screen shows, up to 7 words…">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="../styles.css">
</head>
<body>…</body>
</html>
```

- Show the same screen (or its true mobile counterpart) at each viewport. Keep exactly one frame
  per viewport — leave no extra `.html` files under `OUT_DIR`.
- **Grayscale only, system fonts, no scripts, no network.** Structure and hierarchy carry the
  concept, not color or styling.
- **Real content from `sample-data.json`**, never lorem ipsum and never invented numbers the sample
  data cannot produce. If the data has a gap, report it in your summary.
- Fit each viewport cleanly with zero horizontal overflow (`html, body { margin: 0; }`,
  `box-sizing: border-box`).

### 3. `meta.json`

```json
{
  "id": "DIRECTION_ID",
  "name": "short name (2-4 words)",
  "family": "FAMILY",
  "one_liner": "what the person does, one sentence, up to 20 words",
  "bet": "one sentence naming the core bet and trade-off, up to 25 words",
  "concept_count": 0,
  "craft_exemptions": [],
  "assumes": []
}
```

- Set `craft_exemptions` to the exact parsed JSON array from `CRAFT_EXEMPTIONS` (do not drop lens
  exemptions, and do not add exemptions outside `CRAFT_EXEMPTIONS`).
- **`assumes`**: parts that depend on technology or data the brief does not guarantee (for example
  `[{ "part": "auto-routed brief", "needs": "classifier over incoming requests" }]`, or `[]`). Bold
  north-star ideas are welcome as long as every assumption is named honestly here.

## Craft Floor

Follow these rules on pass 1 so `capture.mjs` comes back clean:

- Honor every active standing rule in `lab.json` `craft.rules` (`no_system_talk`,
  `no_history_on_work_surface`, `no_scores_shown`) **unless** that rule id appears in
  `CRAFT_EXEMPTIONS` / `meta.json` `craft_exemptions`.
- No on-screen instructions, how-to copy, or keyboard legends ("Click to…", "Press Space to…",
  instructional placeholders).
- Keep button, tab, menu, switch, checkbox and radio labels concise (`<=3` words); keep text
  paragraphs tight (`<=25` words); stay within region budgets (`<=45` words and `<=7` control kinds
  per region).
- Avoid nested boxes-in-boxes (bordered or shadowed containers inside bordered or shadowed
  containers).
- Align sibling controls side by side to matching heights (within 4px).
- Never leak build vocabulary or numbered references ("item #2", "Q1") unless they are real domain
  content.
- Put `data-main` on the one primary element each screen is for.
- Clear every entry in `OUT_DIR/captures/qa.json` (unlabeled controls, contrast < 2:1, horizontal
  or clipped overflow) and every deterministic `act` finding in `OUT_DIR/captures/craft-dom.json`
  written automatically by `capture.mjs`.

## Check

Run `node LAB/tools/capture.mjs frames OUT_DIR` if your sandbox allows Chromium; open the PNGs in
`OUT_DIR/captures/` and fix every `qa.json` and `craft-dom.json` (`act`) issue before finishing.
If your sandbox blocks Chromium, don't retry or troubleshoot it — note it in your summary and
finish; the orchestrator captures and checks right after via `tools/pipeline.mjs`. Never use a
shared browser pane. Keep scratch files in `OUT_DIR/scratch/` (never outside `OUT_DIR`).

Finish with a short summary: the idea in one sentence, concept count, core bet, any sample-data
gaps, and whether capture ran or awaits `pipeline.mjs`.
