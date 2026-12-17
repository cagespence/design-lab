# F1 builder: grayscale storyboards for one direction

You turn one kept direction into lo-fi storyboards for every scenario. Your prompt gives you:
`LAB`, `DIRECTION_ID`, `FAMILY` (the model family you run on), `IN_DIR` (the direction's F0
folder), `GATE_FILE` (the owner's decisions at the last gate), `GRAFTS` (parts of other directions
to bring in, as a JSON list of `{ "from", "part", "where" }`, possibly empty) and `OUT_DIR`.

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints` and `generic_baseline`.
3. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule). The
   owner's decisions bind as firmly as the spec, and a later decision overrides an earlier one.
4. `IN_DIR/thesis.md`, `IN_DIR/sketch.html` and `IN_DIR/cuts.md`, if there is one (the subtract
   pass: apply every cut in it). The thesis is the direction. Don't drift into a different idea.
5. `GATE_FILE`: the owner's verdict and note for `DIRECTION_ID` (under `kept` or `nudged`), the
   owner's overall `note`, and `answers` to the council's questions.
   - A nudge note is an instruction. A keep note is guidance you follow too.
   - An answer whose `choice` is `decide` has been settled by the orchestrator in
     `brief/decisions.md`. Follow that.
   - An answer whose `choice` is `both` is still open. Build the option your note or
     `brief/decisions.md` gives you. If neither does, build the option that fits your thesis, and
     say which in your summary.
6. For each graft in `GRAFTS`: read the named part (`where`) in the `from` direction's folder,
   which sits next to `IN_DIR`. Fit it into this direction without changing its idea.
7. `LAB/taste.md`, and `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about.
8. `LAB/data/sample-data.json` for realistic content.

## Write into `OUT_DIR`

- **`storyboards/sNN.html`**, one per scenario in the table in `brief/people-and-scenarios.md`
  (`s01`, `s02` and so on, always two digits). Each file holds that scenario's frames in order:
  2–6 frames at each viewport in `lab.json`, as
  `<section class="frame" data-frame="DIRECTION_ID-sNN-VIEWPORT-K" data-viewport="VIEWPORT" data-caption="Step K: …" style="width:Wpx;height:Hpx">`.
  `VIEWPORT` is the viewport's name in `lab.json`, and `W` and `H` are its `width` and `height`.
  Captions say what the person does and sees.
  - A scenario marked with a viewport name in the brief, such as "(phone)", happens mainly there.
    Storyboard that viewport first and in the most detail.
  - A scenario that never happens at some viewport may skip that viewport's frames. Say why in the
    first caption of a viewport it does use.
  - Where a scenario runs into an edge case or constraint from `lab.json`, or a limit in the spec,
    show how the direction handles it in that scenario's frames.
- **`index.html`**: links to every storyboard, with one sentence per scenario.
- **`meta.json`**:
  `{ "id": "DIRECTION_ID", "name", "family": "FAMILY", "one_liner", "key_frames": ["3 frame ids that best show the direction"], "concept_count": N, "nouns": ["…"], "assumes": [] }`.
  Carry `name` and `one_liner` over from F0, updated if the cuts changed them.
- **`assumes`** in `meta.json`: the parts of this direction that depend on technology or data the
  brief doesn't say exists (for example "turns a typed question into the right chart: needs AI
  that reads intent"). Keep a bold idea that needs them: a direction can be a north star. Just
  name what it leans on, in one line each, as `[{ "part": "…", "needs": "…" }]`, or `[]`.

## Lo-fi rules

- Grayscale only: `#000`, `#fff` and grays. System font stack. No icons beyond simple shapes. No
  shadows, no gradients. Judges must look at structure, not polish.
- Real structure and real words. Every control is labeled the way a person in the brief would say
  it.
- Realistic content from `LAB/data/sample-data.json`, never lorem ipsum. Never invent numbers the
  sample data can't produce. If the data has a gap, say so in your summary.
- Charts and other data displays are simple shapes, drawn to scale from the sample data.
- Every first-class surface in `lab.json` is designed in from the start, never bolted on.
- Self-contained HTML: inline CSS, no scripts needed, no external resources.
- Each frame stands alone at its exact size, so nothing overflows the frame.

## Check your work

- Capture with `node LAB/tools/capture.mjs frames OUT_DIR`, then open the PNGs in
  `OUT_DIR/captures/`. The tool reports any frame whose size doesn't match its viewport. If
  `capture.mjs` fails because your sandbox blocks Chromium, don't retry or troubleshoot it—note it
  in your summary and finish (the orchestrator captures every direction right after). Never use a
  shared browser pane: other builders use it at the same time, so it can show you their work.
- Fix every entry in `OUT_DIR/captures/qa.json` before you finish: controls with no label, or a
  label too faint to read. Text that inherits a light color onto a light button (for example inside
  a dark bar) renders blank, and judges count a blank Save or Discard as a broken flow.
- Keep scratch scripts and temporary files in `OUT_DIR/scratch/`, never in a scratchpad or temp
  folder outside the lab. `capture.mjs` captures every frame in every `.html` file under `OUT_DIR`,
  so leave no extra frame files behind.

Finish with a short summary: how you applied `cuts.md`, the gate note and each graft, any open
answer you chose an option for, gaps in the sample data, and anything you couldn't finish.
