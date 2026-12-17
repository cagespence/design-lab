# Runbook: running the design lab loop

This file tells the orchestrator (the Claude Code session that runs the loop) what to do at each
step. [PROCESS.md](PROCESS.md) explains why the loop has this shape. [AGENTS.md](AGENTS.md) holds
the rules every agent follows, the orchestrator included.

Run every command from the lab folder. All paths below are relative to it.

## 0. Before you start

1. Read `AGENTS.md`, `PROCESS.md`, `lab.json`, everything in `brief/`, and `log.md`. If `log.md`
   has entries, the loop is already under way: continue from the last step it records, and don't
   redo finished steps.
2. Run `node tools/check.mjs`. Fix every setup problem it lists before you start a step. It also
   names the next step, and follows the lab's track (`lab.json` `track`): the standard and quick
   tracks skip steps, and `check.mjs` lists what it skips.
3. Load the deferred tools you need in one call: `ToolSearch select:Workflow,PushNotification,Monitor`.
   Load the Mobbin tools only for the scout, and only if `lab.json` says `"source": "mobbin"`.
4. Stay inside the lab. Only two steps may read outside it: the F3 design system copy
   (`lab.json` `design_system.source`), and an optional `ui-hill-climb` skill run in F3.
5. Run from a Claude Code session started in the lab folder. The lab's `.claude/settings.json`
   registers the isolation guard (`tools/guard.mjs`), a hook that refuses any lab agent (every
   subagent and workflow agent; not you) a read outside the lab, a write outside it or to a file
   only you change, the shared browser tools, macOS Keychain commands, and the orchestrator-only
   decision scripts (`decide.mjs`, `screen-gate.mjs`, `triage.mjs`, `taste.mjs screen`). A session
   started elsewhere doesn't load it: tell the owner and restart in the lab before the first step
   that runs agents.

## 1. How every step runs

Each step is a set of agent tasks. Claude tasks run through one generic Workflow script. Tasks for
the other model families that are on in `lab.json` (`families`: Codex, Gemini or any other
command-line tool) run through a Node batch runner at the same time. `node tools/families.mjs`
lists them.

1. **Make the run files.** `node tools/jobs.mjs <task> …` writes `stages/runs/<name>.claude-N.json`
   (at most 10 tasks each) and, when other families have work, `stages/runs/<name>.families.json`.
   It prints what to run next.
2. **Start the other families first, in the background**, if there's a families file:
   Bash with `run_in_background: true`: `node tools/family-batch.mjs stages/runs/<name>.families.json`.
   Every family in the file runs at once, each `concurrency` jobs at a time.
3. **Run each Claude file, one at a time.** Read the run file, then call
   `Workflow({ scriptPath: "<absolute lab path>/workflows/claude-batch.js", args: <the file's JSON> })`.
   Pass the JSON object itself, not a string, and pass every task in the file: the script checks
   `count` and refuses a short list. Start the next file when the last one finishes. Judges,
   walkers and builders run as the plugin's agent types (`design-lab:judge`, `design-lab:walker`,
   `design-lab:builder`), whose frontmatter fixes their tools and model: judges get no shell, and
   none of them get a browser pane. If every task fails because the agent type is unknown, the
   plugin isn't installed in this session: set `lab.json` `claude_agents` to `null` and run again.
4. **Wait for the notifications.** Don't poll.
5. **Check the results.**
   - A Claude task with `ok: false`: write a run file that holds only the failed tasks (with the
     right `count`), and run it again.
   - A failed job on another family: read `<out>.log` (the command, and the tool's output), fix the
     cause, then run the same `family-batch` command again. It skips the jobs that finished.
   - Spot-check one output from each family before you go on. If outputs are empty, off-brief or
     break a lab rule, fix the prompt in `prompts/` and run the step again. Don't patch outputs by
     hand.
6. **Log it.** Add a row to `log.md`: the date, the step, the run ids, the counts, failures,
   re-runs, and anything surprising.

### Spreading the load

- By default, work is spread across every family that's on: F0 lenses and F1 builders take turns,
  judges sit on the family `rubrics.mjs` gave their seat, and the second opinions (static
  interrogation, graft critiques) take turns across the families other than Claude.
- `--family <name>` on most `jobs.mjs` tasks moves every task of that step that the family can do
  to it, for example `--family codex` or `--family gemini` when the owner says Claude usage is
  running high. `--family claude` does the reverse.
- Browser steps stay on Claude: walks, interrogate in the browser, reproduce, and every builder
  that checks its work with `capture.mjs`. The command-line families can't start a browser in
  their sandbox.
- With only Claude on, every task runs on Claude, the second opinions come from a second Claude
  agent, and councils can't measure own-family preference.
- After turning a family on, or changing its model or adapter, run `node tools/families.mjs test`.
  It runs three small jobs per family and checks that a judge can read files and see images, and
  that a worker can write in its folder.

### Eval funnel (Tier 0 → Tier 3)

Checks run cheapest and most objective first, so later tiers spend effort only on builds that pass:

- **Tier 0 — deterministic QA (always on).** `capture.mjs` writes `captures/qa.json` for unlabeled
  controls, unreadable contrast, and horizontal or clipped `overflow`. Fix every `qa.json` entry
  before moving on: `jobs.mjs walks` skips prototypes that still have unfixed `qa.json` entries
  (pass `--force` to override).
- **Tier 1 — System 1 decisions (opt-in, orchestrator-only).** Turned on with `lab.json`
  `decisions.enabled: true`. Never run by lab agents (`guard.mjs` blocks them and macOS Keychain
  access); only the orchestrator calls them:
  - `node tools/decide.mjs status` checks provider credentials (Keychain or env) before use.
  - `node tools/screen-gate.mjs <stage|directionDir>` screens captures after `capture.mjs`
    (F1/F2/F3) and writes `screen-gate.json` / `screen-gate.md`. Starts in `"mode": "shadow"` by
    default—logging findings without blocking—until `node tools/screen-gate.mjs compare <directionDir>`
    confirms agreement against the council and owner gate; only then consider promoting
    `decisions.mode` to `"gate"` (where `jobs.mjs walks`—or `--funnel`—scopes walks to hero,
    flagged, and sampled audit scenarios).
  - `node tools/taste.mjs screen <stage|directionDir>` screens 100% of captures against `taste/` exemplars and
    patterns into `taste-screen.json` so `taste-check` starts with frame pointers.
  - `node tools/triage.mjs <gateId>` runs advisory D31 note triage (kind, level 1–7, severity)
    after `gate.mjs record`; it never writes verdicts.
- **Tier 2 — scoped walks, interrogation, taste check and blind council.** Spend agent runs on
  builds that cleared Tier 0 (and Tier 1 when in `gate` mode).
- **Tier 3 — owner gate.** Taste decides; nothing synthetic outvotes the owner.

### Council steps (the same at every stage)

A council has a folder, `stages/<stage>/council/`.

```bash
node tools/pack.mjs <stage> <councilDir> <directionDir>... [--scenarios …]
node tools/jobs.mjs judge <councilDir>           # round 1: blind, independent
node tools/score.mjs <councilDir> --round round1
node tools/deliberation.mjs <councilDir>         # gives each seat the others' reports, relabeled
node tools/jobs.mjs deliberate <councilDir>      # round 2: each seat may revise once
node tools/score.mjs <councilDir> --round round2
node tools/jobs.mjs chair <councilDir> --keep N  # merge, dissents, dismissed findings, questions
```

Run each `jobs.mjs` line as described in "How every step runs". Before round 2 overwrites it, copy
`summary.json` and `summary.md` to `summary-round1.*`.

Read the chair's output before you build the gate:

- **Spec checks.** If two seats misread the same rule, add a reading rule to `brief/spec.md` before
  the next stage, and log it.
- **Own-family preference.** Judges favor work from their own model family, even though they never
  see who built what. `summary.md` shows each direction's cross-family score and each family's
  bias. When the bias is large, trust the cross-family score, and say so on the board.
- **Build defects vs design.** A blank button, a broken link or a missing frame is a build defect,
  not a design choice. Say which is which on the board. Fix the prompt, not the output.

### Gate steps (the same at every gate)

Gate ids: `calibration`, `gate-1` (F0), `gate-2` (F1), `gate-3` (F2), `gate-3b` (a combine round),
`gate-4` (F3). The quick track has no gate 2.

The owner's attention is the scarcest thing in the loop. In the first run the owner reviewed 475
frames at one gate, wrote "Fine" or "Perfect" in 14 of 50 scenario notes, and repeated the same
dislike seven times across three gates. Every step below exists to spend that attention only on
what needs their taste:

- the taste check catches what they already said;
- the council's defects are fixed without asking them;
- the board leads with the hero scenarios and asks about parts, not whole directions.

0. **Taste check (F1 and later), before the council.**
   1. When `lab.json` `decisions.enabled` is true, optionally run
      `node tools/taste.mjs screen <stage>` first so `taste-check` gets `taste-screen.json` frame
      pointers across 100% of captures.
   2. Run `node tools/jobs.mjs taste-check <stage>`, then `node tools/jobs.mjs taste-fix <stage>`
      for the directions it flagged.
   3. Re-run `capture.mjs` for each fixed direction if the fixer didn't.
   4. Judges score the fixed build.

   Violations marked `needs_owner` stay as they are; the board shows them on the card.
1. **Build the board data.** `node tools/gate.mjs build <gateId> <councilDir> --keep N --intro "…"`.
   Start the intro with a catch-up:
   - what changed since the owner last looked;
   - which brief assumptions changed (`frame.md` Changes);
   - what the taste check fixed;
   - what the scores do and don't tell: ties inside the noise floor, own-family preference;
   - everything that waits on them.

   The board also shows one plain line on what kind of feedback this gate is for, from `lab.json`
   `feedback_levels` (D31); `--ask "…"` overrides it. Don't repeat it in the intro.
   Say what they can skip: the scenarios outside `owner_scenarios` are folded away, correctness
   defects are listed but fixed either way, and parts need a verdict only where they have a view.
   Cluster near-duplicate directions, so the owner can scrap one of each pair.
2. **Open the board.** The board is a local page, served from this lab by `tools/board.mjs`.
   `gate.mjs build` wrote the gate to `board/gates/<gateId>/gate.json` and made it the live gate;
   earlier gates stay on the board, read-only.
   - Make sure the server is running: `preview_start` with `board` (from `.claude/launch.json`),
     or `node tools/board.mjs` in the background. It prints its address, normally
     `http://127.0.0.1:4317/`.
   - Write the address in `log.md` the first time.
3. **Ping the owner.** `PushNotification`: "Gate N is ready: <one line on what to decide>. <address>".
4. **Wait for Submit (and handle in-gate variation requests).** A gate blocks until final Submit.
   Either end your turn until the owner says they submitted or asked for variations, or watch both
   `stages/gates/<gateId>.feedback.json` (`submitted: true`) and
   `stages/gates/<gateId>.variations.json` (`status: "requested"`) with the Monitor tool. The board
   saves as the owner types, so the feedback file is there before Submit.

   **In-gate variations micro-round (no extra stage, no new council):** while a gate is open (F1,
   F2, Combine or F3), the owner may mark components with the **Variations** kind and click
   **Request variations** on the board (or ask in chat). When `stages/gates/<gateId>.variations.json`
   turns `"requested"` (or the owner asks):
   1. Run `node tools/jobs.mjs variations <stage> <gateId>` (defaults to 3 new options + verbatim
      `Original` = 4 total; pass `--count N` to change). It reads the live `feedback.json` (so
      other notes written so far are already respected), moves `.variations.json` to `"building"`,
      and writes one Claude builder task per affected direction using `prompts/build-variations.md`.
   2. Run the Claude workflow file. Each builder wires up in-place variation slots (`scope: "global"`
      for shared chrome like headers/sidebars, `scope: "screen"` for local widgets), captures every
      option with `capture.mjs`, and clears every `qa.json` issue (including `[slot=variant]` items).
   3. Run `node tools/gate.mjs refresh <gateId>`. This updates the open `gate.json` in place without
      closing the gate or changing council scores, marks the requested notes fulfilled, and pushes a
      live SSE refresh to the open board so the owner can immediately flip through `1/4`…`4/4` in
      place and leave notes (or ask for another micro-pass) before pressing Submit once.
   4. Resume waiting for final Submit.

5. **Read the feedback** once it's submitted:
   - `node tools/gate.mjs record <gateId>`. It reads `stages/gates/<gateId>.feedback.json` and
     writes the record `stages/gates/<gateId>.json`: the whole-gate note, answers, calibration
     picks with their reasons, every note with where it sits (direction, scenario, frame, part,
     picked element, variation slot & variant), its box kind and its crop, `variation_requests`,
     `slot_notes`, `active_variants` (passive context), and `no_words_on`.
   - Directions with no words follow the judges: every recommended one goes forward and the rest
     stop (D2, D13). The record already applies this (`by_default`).
   - Directions and parts with words have no verdict until you write one in step 6. The record
     lists them under `unsorted`.
   - If `submitted` is false, ask the owner before going on.
   - Notes marked `after_submit` came after Submit. Read them too; `text_at_submit` is what was sent.
6. **Read every note for what it really is.** An owner's note mixes four kinds of thing. Sort each
   sentence:
   - **Taste:** how something should look, read or feel. It goes in `taste.md` (step 7).
   - **A domain fact:** something true about the product or the world that the brief didn't say,
     for example "we meter anything, not only cloud cost", or "there's no such thing as running a
     view". It goes into the brief now (see "Late context"), so no later stage repeats the mistake.
   - **A decision:** a product call. It goes in `brief/decisions.md`.
   - **An answer** to a chair's question, written in a direction's note instead of the answer box.
     Treat it as that question's answer.

   Also tag each sentence with its **level** (1 problem, 2 concept and scope, 3 flow and
   structure, 4 layout and hierarchy, 5 interaction and states, 6 wording, 7 visual surface) and a
   severity (blocker, should fix, nit). The owner never tags anything (D13, D31). When
   `decisions.enabled` is true, `node tools/triage.mjs <gateId>` can draft an advisory D31 sort
   for you to review—it never sets verdicts. A note at a level
   the next stage will build, apply now. A note below that (looks, at a flow stage) is still
   applied if it's cheap, and also goes in `stages/gates/parked.md` under its level, so the stage
   where it fits checks it again (F3 polish reads it). A note above the stage's level (the idea,
   late on) is late context: see "Late context".
   **Verdicts:** the board has no verdict buttons (D13). Write
   `stages/gates/<gateId>.verdicts.json` (`{ "<item>": "keep|nudge|scrap|drop" }`, parts as
   `<direction>::<part>`, and inferred variation-slot judgements as `<direction>::slot:<slotId>`
   set to the winning variant id or `<direction>::slot:<slotId>::<variantId>` set to `keep|drop`
   when the owner synthesized multiple variants) from the words, then run `gate.mjs record` again,
   so `unsorted` is empty apart from parts the words don't settle. Then
   `node tools/taste.mjs record <gateId>`: the owner's verdicts, part verdicts, and controlled
   variation-slot judgements become exemplars (images plus their words) in `taste/`, using a note's
   saved crop or slot crop where there is one. Then `node tools/taste.mjs export`, so the owner's
   next lab starts with this taste.

   A chair's question left unanswered and not answered in any note is "you decide", unless it
   blocks the next build. Then ask once, in chat.
7. **Act on the answers** to the chair's questions (`answers` in the record, plus those you found
   in notes):
   - A written answer that settles a product question: add a numbered decision to
     `brief/decisions.md`, in the owner's words, with the gate id.
   - "You decide": make the call, write it in `brief/decisions.md` marked "(orchestrator's call)",
     and say so in the next board's intro, so the owner can overrule it.
   - "Explore both": write no decision. Give each option to a different direction in the next
     build (through grafts or a combine mix), or ask again at the next gate with the tradeoffs
     the builds showed.
   - The owner's overall note may change the brief (a new first-class surface, a new kind of
     user). Change `brief/` or `lab.json` and log it. If `lab.json` changed, run
     `node tools/rubrics.mjs`.
8. **Update `taste.md`.** Add the owner's overall note and every keep, nudge, scrap, part and
   answer note, in the owner's words, under a heading for the gate. Then a short "Patterns" list in
   your words: anything said twice, or about more than one direction, is a pattern, and the taste
   check holds every direction to it. Generators and builders read it. Judges never do.
9. **Write the grafts file** `stages/gates/<gateId>.grafts.json` as
   `{ "<kept id>": [{ "from": "<id>", "part": "…", "where": "frame or section" }] }`.
   - **Where grafts come from:**
     - parts the owner kept on directions they scrapped (`parts` in the record, verdict `keep`);
     - scrap notes that name a part;
     - the chair's grafts.
   - **Drop any graft that goes against `taste.md`** or a part verdict. The chair never reads
     taste, so the run's chair once proposed a part the owner had already said they didn't want.
   - **Assign** each graft to the one kept direction it fits best. Write `{}` if there are none.
   - **Dropped parts on kept directions** are cuts: the subtract pass reads them from the record.
10. **Log the gate** in `log.md`: what was kept, nudged and scrapped, the part verdicts, the
    answers, the domain facts that changed the brief, and the grafts.

### Pings

- **Gates** (blocking): one push per gate, as above.
- **FYI** (the loop keeps going): when the scout finishes, when F0 generation finishes, and when
  any step fails twice. Keep FYI pings to one line.

### Late context

Context keeps arriving: the owner's notes at a gate, an answer, a fact someone outside the lab
supplies, a constraint a builder trips over. That's normal. Absorb it the same way every time:

1. **Log it** as a row in the Changes table of `brief/frame.md`: the date, where it came from, its
   type (fact, decision, change or assumption), and what changed, with ids.
2. **Classify its impact.**
   - **Additive** (a new fact or constraint): write it into the right brief file, and mention it
     in one line on the next board.
   - **Touches an assumption:** flip its status (`confirmed`, `corrected` or `invalidated`) and
     cite the source.
   - **Contradicts a confirmed decision or assumption:** don't apply it. Put the conflict to the
     owner as a recommendation, at the next gate or in chat if it blocks.
   - **Changes the problem itself** (a new kind of person, a different outcome): stop, say so, and
     offer to re-frame. That can mean a new first-class surface, new scenarios, or a step back to
     an earlier stage. A big enough change can move the lab to a bigger track.
3. **Rewrite in place.** Leave no contradicting text in the brief. If `lab.json` changed, run
   `node tools/rubrics.mjs`.
4. **Propagate.** Say which stage outputs the change makes stale. Usually the current stage's
   builds pick it up at the next step. When kept directions would now fail it, run their builder,
   or the taste fix, again before the council.
5. **Batch small inputs.** Re-read the whole frame every few changes rather than after each one.

## 2. Scout references

1. Mobbin only: create a collection named "<lab name> references" with `create_collection`, and
   write its id in `lab.json` (`references.collection_id`) and in `log.md`.
2. `node tools/jobs.mjs scout`: one Claude task per area in `references/areas.json`. Scouts frame
   each area's `question` as a design decision, load the Mobbin tools themselves, or screenshot
   public pages with `tools/shoot.mjs` (passing `--measure` on live web UIs and component demos to
   capture `getComputedStyle` / `document.getAnimations()` into `<image>.measure.json`), or index
   the owner's own screenshots (`"source": "folder"`).
3. Check that each `references/<area>/` has 10 or more images from at least 5 products, and an
   `INDEX.md` with its table and `## Synthesis` (conventions, splits, outliers, what's left out).
   Spot-check one area. Send an FYI ping.

## 3. Calibrate the judges

1. `node tools/calibration.mjs pairs 2` (1 on the `standard` and `quick` tracks): pairs per area, plus a judge pack
   in `calibration/pack/`. Each pair holds two different products.
   **If `taste/library/picks.json` exists** (the owner calibrated in an earlier lab), you can
   instead run `node tools/taste.mjs calibration`. It reuses the owner's earlier picks and records
   them as the calibration gate, so the owner isn't asked again. Do this on the quick track (and
   offer it on standard). On the full track, ask the owner which they prefer: new pairs from this
   lab's references are closer to the subject.
2. `node tools/gate.mjs pairs calibration calibration/pairs.json`, then publish and ping as in
   "Gate steps". The owner picks the better screen in each pair and says why. (Skip this step
   after `taste.mjs calibration`: the picks are already recorded.)
3. Record the gate as `calibration`. Start `taste.md` from the owner's reasons, verbatim, plus the
   patterns you see.
4. `node tools/jobs.mjs calibrate`: every active council seat in `lab.json` once per enabled family
   (at `low` effort; pass `--all-seats` to include unused seat files).
5. `node tools/calibration.mjs score` writes `calibration/agreement.md` and
   `calibration/seat-families.json` (the family each seat agrees with the owner on most).
6. **If most seats agree under 60%,** look for the pattern in the misses (for example, every seat
   prefers the sparser screen and the owner prefers visible controls). Rewrite the seat files once,
   so they state the owner's reasons as principles in each seat's own voice. Keep the old seats in
   `calibration/seats-v1/` and the old results in `calibration/judges-v1/`, then run steps 4 and 5
   again into `calibration/judges-r2/` — pass `--seats <comma list>` to `jobs.mjs calibrate` to
   re-run only the seats you rewrote.
   **Rewrite at most once.** With a dozen binary pairs, one seat can't be told apart from chance
   (8 of 12 happens about 19% of the time by luck), and more rewrites overfit the same pairs.
   `score` pools every `judges*` folder.
7. `node tools/rubrics.mjs`: seats each council on its better family, and keeps at least two seats
   per family (one each when the council is too small for two), so splits and own-family
   preference stay measurable. With three families, councils of six keep two each. Log the
   assignment.

## 4. F0: theses (16 directions)

1. `node tools/jobs.mjs generate-F0`: one generator per active lens. The full track runs all 16;
   standard runs 8 (one of each kind) and quick runs 4. `lab.json` `stages.F0.lenses` overrides
   the count, and a lens with `"off": true` never runs. The lenses take turns across the families
   that are on.
2. Capture every direction: `for d in stages/F0/f0-*/; do node tools/capture.mjs frames "$d"; done`.
   Each needs `thesis.md`, `meta.json` and one capture per viewport. Run the missing ones again.
3. Send an FYI ping.
4. Council: `node tools/pack.mjs F0 stages/F0/council stages/F0/f0-*`, then run the council steps
   with `--keep` from `lab.json` (`stages.F0.keep`, about 6 on `full`, 4 on `standard`, 2 on `quick`).
   On the `standard` and `quick` tracks (`TRACK.deliberate_F0: false`), skip round-2 deliberation at
   F0: run `judge`, `score.mjs --round round1`, and `chair` directly (the owner reviews all F0
   sketches at Gate 1 anyway).
5. **Noise floor (once, here; full track only).** Other tracks use `noise_floor` from `lab.json`,
   or 0.3. Pack the same directions again into `stages/F0/council-noise/`
   (new shuffles). Run only round 1 there, then
   `node tools/score.mjs stages/F0/council --round round1 --compare stages/F0/council-noise`.
   This writes `stages/noise.json`. The board marks gaps smaller than the noise floor as ties, at
   this gate and every later one. You can run both round 1s in the same Workflow and families batch.
6. Gate 1: `node tools/gate.mjs build gate-1 stages/F0/council --keep N`, then the gate steps.

## 5. F1: grayscale storyboards (about 6 directions; not on the quick track)

1. `node tools/jobs.mjs subtract F0 gate-1`: one agent per kept or nudged direction writes
   `cuts.md` into its F0 folder.
2. `node tools/jobs.mjs build F1 gate-1`: builders take turns across the families. `builder.json`
   in each folder records which family built it.
3. Capture every kept direction with `node tools/capture.mjs frames stages/F1/<id>`. Fix every
   frame-size warning and every `captures/qa.json` entry (including `overflow`) by running that
   builder again. If `decisions.enabled` is true, optionally run `node tools/screen-gate.mjs F1`
   (shadow mode by default). Then run the taste check and fix ("Gate steps" step 0).
4. Council: `node tools/pack.mjs F1 stages/F1/council stages/F1/<id>... --scenarios <list>`. Pick 6
   to 8 scenarios that cover every entry point and every first-class surface, plus any the owner
   asked about at gate 1. Then run the council steps with `--keep` (about 3).
5. Gate 2: `node tools/gate.mjs build gate-2 stages/F1/council --keep N`, then the gate steps.
   Ask for grafts from the dropped directions.

## 6. F2: clickable prototypes (about 3 directions)

1. `node tools/jobs.mjs subtract F1 gate-2`. On the quick track, `subtract F0 gate-1`.
2. `node tools/jobs.mjs build F2 gate-2`: Claude builds every prototype, with the grafts applied.
   On the quick track, `build F2 gate-1`: the builders work from the F0 theses.
3. Capture: `node tools/capture.mjs states stages/F2/<id>` for each. Fix every `qa.json` entry
   (unlabeled controls, unreadable contrast, `overflow`). If `decisions.enabled` is true,
   optionally run `node tools/screen-gate.mjs F2`.
4. Start these at the same time:
   - `node tools/jobs.mjs graft F2 gate-2`: a family other than Claude reads each prototype and the dropped
     F1 directions, and writes `graft-critique.md`.
   - Walks: `node tools/jobs.mjs walks F2`. Prototypes with unfixed `captures/qa.json` entries are
     skipped automatically so walks fail fast on broken builds (`--force` overrides). The scenarios
     per viewport come from `lab.json` (`stages.F2.walks`, omitted by default so tracks control walk
     scope: every scenario on `full`, hero scenarios `owner_scenarios` on `standard`/`quick`);
     `--viewports` and `--scenarios` override them. Run the walk files one at a time, so only about
     10 browsers are open at once. Then run `node tools/walks-summary.mjs stages/F2/<id>` for each
     prototype.
5. `node tools/jobs.mjs interrogate F2`: Claude drives each prototype in a browser while a second
   agent, on another family, reads its source at the same time. Then `node tools/jobs.mjs reproduce F2`: Claude checks
   the source reader's findings in the browser and writes `interrogate/merged.json`.
6. Taste check and fix ("Gate steps" step 0), then council:
   `node tools/pack.mjs F2 stages/F2/council stages/F2/<id>... --scenarios <list>`
   (packs include `walks.md`), then the council steps with `--keep 1`.
7. Gate 3: `node tools/gate.mjs build gate-3 stages/F2/council --keep 1`, then the gate steps. The
   board lets the owner open each prototype inside the page, at any viewport, from any state.

## 7. Between F2 and F3: when the owner wants more

These steps run only when the owner asks, with one exception: when the owner's notes on the kept
prototype change its flow (level 3) or add an interaction (level 5), run a combine round on it
(one mix, base = the kept prototype, grafts from the others) before F3, and ask only about flow and
interaction at gate 3b (D31). F3 keeps flows as they are, so a flow change must be seen at
prototype fidelity first. Each step below is its own small round.

### Publish a prototype as its own artifact

The owner may want to share a prototype, or open it outside the board. First read every file in
its `app/` folder: it must hold only lab sample data, `example.com` addresses and no keys or
tokens. Then publish `app/index.html` with its other files (Artifact tool, `root` = the `app`
folder). Write the URL to `<prototype dir>/artifact.json` as `{ "url": "…" }`. The next board shows
an "Open as its own page" link for it.

### Combine round

When the owner nudges several prototypes and asks for them combined:

1. Write `stages/gates/<gateId>.mixes.json`: `[{ "id": "mix-07-headline", "base": "<F2 id>",
   "thesis": "…", "stance": "the side this mix takes on an open question, or none" }]`. One mix
   per base the owner named; give each open "explore both" question a different stance.
2. `node tools/jobs.mjs combine F2 F2-mix <gateId>`, then capture, interrogate, reproduce (walks
   are optional here), the taste check and fix (`taste-check F2-mix`), and the council on `stages/F2-mix/council` with
   `node tools/pack.mjs F2 stages/F2-mix/council stages/F2-mix/*`.
   - **Fix defects before the council**: `node tools/jobs.mjs fix-defects F2-mix` (one Claude
     builder per mix, severities `high,med`). The owner reviews inside this prototype at gate 3b, so lost words
     or notes tied to the wrong screen would break their review. They never see defects (D18).
   - With one mix, pack the base F2 prototype beside it, so the council checks that the revision
     beats what the owner saw.
3. Gate 3b: `node tools/gate.mjs build gate-3b stages/F2-mix/council --keep 1 --only <mix ids>`. The
   board names it a combine round and shows what each mix builds on.

### Flow matrix and best-of

When the owner wants every flow side by side, or one prototype that takes the best of each:

1. `node tools/jobs.mjs matrix <stage> <councilDir>` writes `stages/<stage>/flow-matrix.md` and
   `.json`: every scenario, capability area, first-class surface and edge case, the prototype that
   does each best, the agent's ranking, and the owner's ranking inferred from their notes. Send the
   owner the markdown and ask where they disagree. Put their answers in `taste.md` and the matrix.
2. `node tools/jobs.mjs best-of <stage> <councilDir> --base <id>` builds one prototype in
   `stages/best-of/best-of-<stage>/` from the matrix's picks. Capture it, then publish it as its own
   artifact for the owner to review. It isn't a gate unless the owner says so.

## 8. F3: hi-fi, then polish against rivals

1. **Design system.** If `lab.json` names `design_system.source`, copy only its tokens (light and
   dark), type scale, spacing and primitive components into `stages/F3/ds/`, and write
   `stages/F3/ds/README.md` saying what each one is for. Copy no screens or feature code. This is
   the only time the loop reads outside the lab. If there's no source, leave `stages/F3/ds/` empty:
   the port builds a small design system first.
2. **Port.** `node tools/jobs.mjs port <id> --from F2` (or `--from F2-mix`, or
   `port best-of-F2 --from best-of` for a best-of build).
   One Claude agent rebuilds the chosen prototype in `stages/F3/<id>/r0/` with the design system,
   keeping structure and flows. Capture it with `capture.mjs states`, in light and with `--dark`.
3. **Rivals.** `node tools/rivals.mjs`: the products the owner preferred at calibration, laid out
   as directions in `stages/F3/rivals/`.
4. **Polish rounds.** Run one polish round for each entry in `lab.json` `stages.F3.polish_levels`
   (levels 4, 5, 6, 7 in order, up to `stages.F3.rounds`):
   - Council on the last round beside the rivals:
     `node tools/pack.mjs F3 stages/F3/<id>/council-r<N-1> stages/F3/<id>/r<N-1> stages/F3/rivals/*`,
     then judge and score (round 1 only; skip deliberation and the chair to save cost).
   - `node tools/jobs.mjs polish <id> --round N --council stages/F3/<id>/council-r<N-1>`, then
     capture light and dark (`capture.mjs states --dark`), fix every `qa.json` entry, and
     optionally run `node tools/screen-gate.mjs stages/F3/<id>/r<N>` when `decisions.enabled` is true. Each round works
     on its level from `polish_levels`, plus the owner's parked notes at that level (D31).
   - Don't stop early on scalar score deltas (single-round score diffs sit near the noise floor);
     run the planned `polish_levels` rounds and let the owner pick the best round at Gate 4. If you
     want a fresh take on any round, another family can build one bold alternate for the next
     council:
     `node tools/family-batch.mjs --one <family> work stages/F3/<id>/alt stages/F3/<id>/alt/.cli-final.md "<prompt>"`,
     with a prompt that points at `prompts/build-F3.md` and the values it needs.
   - The `ui-hill-climb` skill, if the owner has it, can run these rounds instead.
5. **Gate 4 (final).** Pack the best rounds against the F2 prototype, blind:
   `node tools/pack.mjs F3 stages/F3/final stages/F2/<id> stages/F3/<id>/r<best> …`, run the
   council steps, then `gate.mjs build gate-4 stages/F3/final`. The owner picks the best round,
   which isn't always the last.
6. **After the final gate,** record and export the taste (`taste.mjs record gate-4`, then
   `taste.mjs export`). The chosen prototype is the design's spec. Optionally run
   `node tools/jobs.mjs handoff <id> --from F3` (or `--from best-of`) to write a concise
   (<500-word) high-trust implementation handoff (`stages/handoff/<id>-handoff.md`, via
   `prompts/handoff.md`) for a coding agent. Detailed specs, accessibility work, instrumentation
   and launch happen in implementation, outside the lab.

## 9. When something goes wrong

| Problem | What to do |
|---|---|
| A judge returns text that isn't JSON | `score.mjs` takes the outermost `{…}`. If that fails, delete that seat's output and its `.done` file, then run the step again. |
| A job on another family hangs | `family-batch.mjs` stops it after the family's `timeout_minutes` (30 by default) and records exit 124. Run the batch again; raise the timeout in `lab.json` if the work needs longer. |
| Every agy job fails with "Authentication required" | agy hasn't been signed in on this machine. Ask the owner to run `agy` once and log in with Google, then `node tools/families.mjs test gemini`. |
| A family's jobs all fail | Read one `<out>.log`: it starts with the exact command. Usually the CLI isn't signed in, a flag changed in a new CLI version, or the sandbox refused. Fix the adapter in `lab.json` `families`, then `node tools/families.mjs test <family>`. |
| A walker session is left open | Sessions stop after 15 idle minutes. `node tools/walker.mjs <session> stop` ends one now. |
| An agent says the isolation guard refused a call | The guard did its job. If the agent finished without that path, keep the output. If the path was needed on purpose (a step that reads a source outside the lab), add it to `lab.json` `guard.read_allow` and run that task again. For a step whose agents can't work under the guard at all (an F3 `ui-hill-climb` run that reaches rival products), set `guard.enabled` to `false` for that step only, then back to `true`; `check.mjs` warns while it's off. Log either change. |
| An agent used the shared browser pane, read outside the lab, or left files outside its folder anyway | The guard wasn't loaded (a session started outside the lab, a lab without `.agents/hooks.json` for agy, or a custom family CLI with no sandbox of its own). Throw the output away if it could have copied another direction, restart in the lab, run again, log it. |
| Every seat flags the same blank or unreadable control | It's a build defect: `captures/qa.json` should have caught it. Fix the prompt, rebuild that direction, and say so on the board. |
| A judge misreads the spec | The chair flags it. If two seats misread the same rule, add a reading rule to `brief/spec.md` before the next stage. |
| The owner changes direction mid-stage | Finish the current step, write the request in `taste.md` (and `brief/` if it changes the product), and run the affected step again, or a combine round. |
| The board says it can't save | The board's server stopped. Start it again (`preview_start` with `board`, or `node tools/board.mjs`). Nothing typed is lost: the board keeps it and saves when the server is back. |
| Run files were overwritten by a later step | Run files are named after the step, so a second council of the same stage overwrites them. Outputs are safe; only re-runs need the file again: run `jobs.mjs` again. |

## 10. lab.json reference

| Key | What it does |
|---|---|
| `name`, `subject` | What the lab designs. Shown on the board and in every prompt to another family. |
| `generic_baseline` | The obvious version a direction must beat. Used by the F0 distinctiveness score. |
| `track`, `entry` | `full`, `standard` or `quick`, chosen at intake from `entry` (`trigger`: where the idea came from; `stakes`: how much it matters and how hard it is to reverse). The track sets how many lenses run, whether F1 and the noise council run, and which scenarios are walked. `tools/lib.mjs` `TRACKS` has the numbers. |
| `owner_scenarios` | The hero scenarios (numbers) the owner reviews closely at every gate. The board shows these first and folds the rest away. Empty means all of them. |
| `taste_library` | Where `tools/taste.mjs` exports and imports the owner's taste across labs. Default `~/.design-lab/taste` (or `$DESIGN_LAB_TASTE`). |
| `first_class` | `[{ id, name, definition }]`: surfaces every direction designs for from the start. Each becomes a rubric category at F1–F3. |
| `edge_cases`, `constraints` | Fill the edge-case and soundness rubric lines, and every builder's checklist. |
| `viewports` | `{ name: { width, height, mobile? } }`. The first is the default. Every frame and capture exists at each one. |
| `families` | The model families that work in the lab. Claude is always on. `true` turns on a family with its built-in adapter (`codex`, `gemini`); an object overrides adapter fields, for example `"gemini": { "model": "<model id>", "concurrency": 4, "judge_concurrency": 8 }` or `"codex": { "concurrency": 2 }`; `false` turns it off. Any other command-line tool can be a family: give it `command`, `judge` and `work` arguments (see the adapter notes at the top of `tools/lib.mjs`), then run `node tools/families.mjs test <name>`. The `gemini` family runs through Google's Antigravity CLI (`agy`, signed in once by running `agy`), pinned to `gemini-4-neon` (passing per-task `--effort low|medium|high`; if an existing lab pins a suffixed id like `gemini-4-neon-high`, the suffix is stripped when a job overrides effort); `antigravity` is another name for it. agy's sandbox only limits shell commands, so the lab's `.agents/hooks.json` runs `.agents/agy-guard.mjs` before every agy tool call: the same rules as `tools/guard.mjs`, and judges write nothing. `families.mjs test` checks that every worker can't write outside the lab. |
| `references` | `source`: `mobbin`, `web` or `folder`; `collection_id` for Mobbin; `intent`. |
| `design_system` | `source`: a path the F3 copy step reads, or `null` to have the port build one. |
| `councils` | Seats per stage. `tools/rubrics.mjs` assigns families. |
| `stages` | `F0.keep`, `F0.lenses` (how many lenses run), `F1.keep`, `F2.keep`, `F2.walks` (omitted by default so `track` controls walk scope—all scenarios on `full`, hero scenarios on `standard`/`quick`; set `{ viewport: "all" | "hero" | [scenario numbers] }` to override), `F3.rounds`, `F3.rivals`, `F3.polish_levels`. |
| `decisions` | Opt-in Tier 1 System 1 decision checks (orchestrator-only; off by default). `enabled`: `false` by default; `mode`: `"shadow"` (log only, default) or `"gate"` (promote only after `screen-gate.mjs compare` confirms agreement); `providers`: `"auto"` or provider list; `keychain`: `true` to read keys from macOS Keychain; `gemini_resolution`: `"medium"`; `thresholds`: `{ fail, uncertain_low, split, audit_sample }`. |
| `noise_floor` | A fallback tie threshold, used until `stages/noise.json` exists. |
| `playwright_from` | A `package.json` path whose dependencies include Playwright, if the lab doesn't install its own. |
| `claude_agents` | The plugin that provides the judge, walker and builder agent types (`"design-lab"`), or `null` to run every Claude task as a plain workflow agent, for a lab used without the plugin. |
| `guard` | The isolation guard. `enabled`: `false` turns it off for a step that needs it (it's read on every call). `read_allow`: extra paths lab agents may read, besides `design_system.source`. Writes outside the lab are always refused. |
