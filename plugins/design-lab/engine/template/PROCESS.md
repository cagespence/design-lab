# Why the loop has this shape

A design lab designs one product experience from first principles. Many agents, from as many model
families as you have (Claude, plus Codex, Gemini or another CLI), generate directions in parallel.
Councils of independent judges score them. The owner decides at every gate. Fidelity rises one stage
at a time, so effort goes only to directions that survived.

[RUNBOOK.md](RUNBOOK.md) has the exact steps. This file says why each part exists, and what the
first real run taught.

## The shape

```mermaid
flowchart LR
  B[Brief] --> S[Scout references]
  S --> C[Calibrate judges on the owner's taste]
  C --> F0[F0 Theses<br/>16 directions]
  F0 --> G1{{Gate 1}}
  G1 --> F1[F1 Lo-fi storyboards<br/>~6 directions]
  F1 --> G2{{Gate 2}}
  G2 --> F2[F2 Clickable prototypes<br/>~3 directions]
  F2 --> G3{{Gate 3}}
  G3 -.optional.-> M[Combine round,<br/>flow matrix, best-of]
  M -.-> G3b{{Gate 3b}}
  G3 --> F3[F3 Hi-fi, polished<br/>against rivals]
  G3b -.-> F3
  F3 --> G4{{Gate 4: final}}
  G1 & G2 & G3 -.notes.-> T[(taste.md and<br/>brief/decisions.md)]
  T -.-> F1 & F2 & F3
```

Every stage follows the same pattern:

1. **Subtract.** One agent per kept direction asks "what can this lose and still meet the brief?"
   and writes `cuts.md`. It runs after the gate, so it's spent only on directions the owner kept,
   and it can use the owner's notes.
2. **Generate or build** in parallel. Each agent works alone and never sees the others' output,
   except grafts the orchestrator hands it on purpose.
3. **Test** (F2 and later): persona walks drive each prototype the way a person would, and two
   agents try to break it, one in the browser and one reading the source.
4. **Council** in two rounds. Judges score alone (blind, read-only, every family). Then each
   judge reads the others' anonymized reports and may revise once. A chair merges the results,
   writes the dissents and the findings it dismissed, and turns open product questions into
   questions for the owner.
5. **Gate.** The loop publishes a board, pings the owner and stops. Keep, nudge or scrap, notes,
   and answers go into `taste.md` and `brief/decisions.md`. Only then does the next stage start.

Within a stage the loop never waits on the owner. It sends one-line FYI pings and carries on.

## Why each part exists

| Part | Why |
|---|---|
| **Isolation.** Agents read only the lab. | Designers anchor on what exists. The lab holds the brief and nothing else, so directions start from the problem, not from today's screens. |
| **Brief with reading rules.** | Judges misread specs, and all of them tend to misread the same rule. Reading rules settle the ambiguous parts, and every judge restates them before scoring, so the chair catches misreadings. |
| **Scout references.** | Generators borrow from real products and cite what they took. Calibration pairs and F3 rivals come from the same references. |
| **Calibration.** | Judges should be trusted only as far as they agree with the owner. The owner's reasons also start the taste file. |
| **16 forcing lenses at F0.** | Without a constraint, parallel generators converge on the same safe design. Each lens forces a different idea, and the lenses take turns across the families, so no family gets only one kind. |
| **Fidelity rises slowly.** | Polish hides structure. F1 is grayscale so judges see flows, not styling. F2 uses a neutral kit so interaction is real but no direction wins on looks. Only F3 uses a design system. |
| **Concept count and subtract passes.** | Score loops reward adding things. Counting concepts, and cutting before every build, push the other way. |
| **More than one model family.** | One vendor's taste shouldn't decide the design. Every family that's on generates, builds, judges and attacks. The board shows where they agree and split. Claude alone works, but nothing then checks its taste. |
| **Blind, shuffled packs.** | Each seat gets its own A/B/C labels and never sees who built what, past scores or the owner's taste. |
| **Deliberation and a chair.** | One round of reading the others' reports catches what a single judge missed, without collapsing into consensus. The chair keeps the dissents. |
| **Owner at every gate.** | The loop can rank, but only the owner decides. Notes flow forward to builders, never to judges. |
| **Files as state.** | Everything lives in the lab folder: brief, taste, log, stages, councils, gate records. A loop can stop, resume in a new session, or be audited. |

## Lessons from the first run

The loop was first run on a real product (a reporting experience: 16 directions, 4 gates, more
than 250 agent runs). These lessons are now built into the engine.

### Judges

- **Every judge preferred the sparser screen. The owner didn't.** At calibration, every seat on
  both families picked screens that hid controls behind menus and sheets; the owner picked screens
  with controls, categories and presets in plain sight. Switching family couldn't fix a shared
  blind spot. The library seats now say "visible beats hidden" and "hiding a setting cuts nothing".
- **Calibrate once, then stop.** With a dozen binary pairs, one seat can't be told apart from
  chance (8 of 12 happens about 19% of the time by luck). Rewriting seats again and again only
  overfits the same pairs. The runbook allows one rewrite and pools both rounds.
- **Judges favor their own family's work,** even though they never see who built what. At F0,
  every Codex judge's top 6 were Codex-made, and every Claude judge's top 6 were Claude-made.
  `score.mjs` now reports a cross-family score and each family's bias; `rubrics.mjs` keeps at
  least two seats per family on every council (one each when the council is too small); and the
  chair keeps a direction when it ranks high on at least two of: Borda, family-balanced rank,
  cross-family rank. This holds for any number of families.
- **Measure the noise floor once.** Two councils on the same packs differed by about 0.1 on
  average and up to 0.33. Rank moves smaller than that are ties, and the board says so.
- **Build defects look like design problems.** One direction's toolbar buttons rendered white on
  white. Every judge scored it as a broken flow, and it sank to last. `capture.mjs` now writes
  `captures/qa.json` for unlabeled and unreadable controls, and every builder must fix them.

### Agents

- **Never share a browser.** A generator checked its sketch in the shared browser pane and saw
  another generator's work. Agents now check only with `capture.mjs` and `walker.mjs`.
- **Keep scratch files in your folder.** A builder kept its scripts in a scratchpad outside the
  lab. The rules now say so explicitly.
- **Command-line families can't start Chromium** inside their sandbox. Walks, browser
  interrogation, reproduce and F2 builds stay on Claude. The other families read source, judge,
  build theses and storyboards, and write critiques.
- **When Claude usage runs high,** `--family <name>` moves every task that family can do.
- **Families are configuration, not code.** The first run had Claude and Codex wired in. Now any
  CLI that can run one prompt headless is a family: an adapter in `lab.json` says how to call it
  as a read-only judge and as a worker, and `tools/families.mjs test` checks it before a run
  depends on it.
- **A workflow once received 2 of its 9 tasks.** Run files now carry a `count` that the workflow
  checks.

### The owner's side

- **Scenarios with many screens must be readable.** The owner couldn't read contact sheets or zoom
  into them. The board now ships every judged frame at full size, with a viewer that steps through
  a scenario, fits without cropping, and zooms.
- **Prototypes must open from the board.** A new tab from the board opened an empty page, because
  the board runs inside a claude.ai frame. The board now opens prototypes inside its own page, at
  any viewport and from any state. A prototype can also be published as its own page.
- **Answer questions where they're asked.** The chair's questions used to share one note box. Each
  question now has its own answer, plus "You decide" and "Explore both". Both are real answers:
  "you decide" makes the orchestrator decide and say so; "explore both" splits the options across
  the next builds.
- **The owner's notes change the brief.** "The AI interaction is both in the app and through MCP"
  turned one surface into two first-class ones. Decisions now live in `brief/decisions.md`, and
  first-class surfaces in `lab.json`, so builders and judges are held to them.
- **The owner wanted more than a ranking.** After gate 3 they asked to combine prototypes, for every
  flow side by side with the best prototype for each (with their ranking and the agent's), and for
  one prototype that takes the best of each. These are now the combine round, the flow matrix and
  the best-of build.
- **Publishing has limits.** One publish takes at most 255 files, and an artifact version holds at
  most 511. `gate.mjs` now splits the board into ordered publishes and removes the last gate's files.

## Sources

| Source | What the loop takes from it |
|---|---|
| `ui-hill-climb` (from Theo Browne's "Agents Sucked At UI") | Blind, read-only judges score screenshots against rival apps; fix, re-score, stop inside the noise floor. Used at F3, and its rules apply to every council. |
| pstack (Lauren Tan) | Arena (parallel attempts, a judge from another family, pick a base and graft), exhaust the design space, interrogate, subtract before you add, trust before parallel, never block on the human, and a "ketchup" of everything waiting on you. |
| Luke Wroblewski's published writing | The interface designer seat's principles. The seat never speaks as him. |
| Mobbin | Optional reference source: screens and flows from real products. |
