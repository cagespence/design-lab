# Why the loop has this shape

A design lab designs one product experience from first principles. Many agents, from as many model
families as you have (Claude, plus Codex, Gemini or another CLI), generate directions in parallel.
Councils of independent judges score them. The owner decides at every gate. Fidelity rises one stage
at a time, so effort goes only to directions that survived.

[RUNBOOK.md](RUNBOOK.md) has the exact steps. This file says why each part exists, and what the
first real run taught.

## Taste decides

The lab is built for one person with taste, not for a committee or a focus group. Steve Jobs
argued that people often don't know what they want until you show it to them, and that it isn't
the customer's job to know. He started from the customer's experience and worked backwards to the
technology, and he put the final call on taste: exposing yourself to the best work people have
done, and bringing that into your own. The lab takes the same stance:

- **The owner decides.** The loop generates, tests and ranks, but at every gate the owner chooses,
  and the owner's choices steer every build after it. Nothing synthetic outvotes them.
- **Synthetic checks find what's broken, not what's good.** Councils, persona walks and
  interrogation are very good at correctness: a dead end, a number that doesn't add up, data a
  viewer shouldn't see, a rule the brief set. They are poor proxies for taste. In the first run,
  calibrated judges agreed with the owner's picks 51% of the time, about chance. So the loop fixes
  defects without asking, and leaves taste to the owner.
- **Empathy comes first, through the frame.** The people, their jobs and their scenarios come
  before any design, so every direction starts from someone's experience, not from a technology or
  a feature request.
- **Exposure feeds taste.** The scouts bring the best screens in each area. Calibration and every
  gate put real work in front of the owner, and the judgements they make sharpen their taste for
  the next round.

Taste is hard to put into words, and the lab doesn't try to reduce it to rules. The owner described
it as opinions formed from many experiences in a domain, judged mostly below conscious thought,
refined by judgement in a loop that needs constant exposure, and living in the thing produced, not
in a description of it. So the lab keeps taste the way it exists: as judgements on real artifacts.
`taste.md` holds the owner's words, but `taste/` holds what those words were about: the screens and
parts the owner kept and let go, with the words as captions. Builders look at the images. The taste
library carries them from one lab to the next.

## The shape

```mermaid
flowchart LR
  X[Context extraction<br/>if the subject exists] -.-> FR
  FR[Frame: assume, then confirm<br/>track from entry point and stakes] --> B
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
  G1 & G2 & G3 -.notes.-> T[(taste.md, taste/ exemplars,<br/>brief/decisions.md)]
  G1 & G2 & G3 -.late context.-> FR
  T -.-> F1 & F2 & F3
```

The quick track skips F1 and builds F2 from the F0 theses. The standard track runs half the F0
lenses, a short calibration, a single-round F0 council, and no noise council. The Tracks row below
says why.

Every stage follows the same pattern:

1. **Subtract.** One agent per kept direction asks "what can this lose and still meet the brief?"
   and writes `cuts.md`. It runs after the gate, so it's spent only on directions the owner kept,
   and it can use the owner's notes.
2. **Generate or build** in parallel. Each agent works alone and never sees the others' output,
   except grafts the orchestrator hands it on purpose.
3. **Test** (F2 and later): persona walks drive each prototype the way a person would, and two
   agents try to break it, one in the browser and one reading the source.
4. **Taste check** (F1 and later): one agent per direction holds the build to the owner's earlier
   words and judgements, and a fixer changes only what it flags, before anyone scores it.
5. **Council** in two rounds. Judges score alone (blind, read-only, every family). Then each
   judge reads the others' anonymized reports and may revise once. A chair merges the results,
   writes the dissents and the findings it dismissed, and turns open product questions into
   questions for the owner. It sorts problems into defects (fixed either way) and design
   problems, and lists each direction's parts.
6. **Gate.** The loop publishes a board, pings the owner and stops. Keep, nudge or scrap, notes,
   and answers go into `taste.md` and `brief/decisions.md`. Only then does the next stage start.

Within a stage the loop never waits on the owner. It sends one-line FYI pings and carries on.

## The fail-fast eval funnel

Running every deep check on every build wastes agents on broken screens and buries real craft calls
in noise. Evaluation is layered from cheapest deterministic checks to human taste:

| Tier | What runs | Role |
|---|---|---|
| **Tier 0: Deterministic QA** | `capture.mjs` (`qa.json`: missing labels, low contrast, horizontal/clipped `overflow`), `walker.mjs` dead-click detection, `jobs.mjs walks` skipping unfixed `qa.json` | Fail fast on broken builds before spending walks or council runs. Always on. |
| **Tier 1: System 1 decisions (opt-in)** | Orchestrator-only `decide.mjs`, `screen-gate.mjs`, `taste.mjs screen`, `triage.mjs` (`lab.json` `decisions.enabled: true`) | Fast calibrated binary/choice checks across 100% of captures and advisory D31 note triage. |
| **Tier 2: Scoped walks, interrogation & council** | Persona walks, browser + static interrogation, taste check, blind multi-family council | Deep functional and structural critique on builds that passed lower tiers. |
| **Tier 3: Owner gate** | The gate board | Taste decides. Nothing synthetic outvotes the owner. |

**Calibrate decision models in shadow mode before routing.** Fast System 1 models (TypeSafe Jev,
Gemini Decisions) return calibrated probabilities rather than essay critiques, which makes them
cheap enough to screen every capture. Even so, an uncalibrated gate can silently reject good work
or flag false positives. That is why `decisions.mode` starts in `"shadow"` (observe and log only):
compare Tier 1 flags against the council and owner gates (`screen-gate.mjs compare`) first, and
promote to `"gate"` only once agreement is proven. High-confidence objective craft flags go to
`fix-defects`; uncertain mid-band flags and cross-family splits become owner questions via the
chair—never extra judge scores.

## Why each part exists

| Part | Why |
|---|---|
| **Frame first: assume, then confirm.** | The commonest failure in design is solving before framing ("add a dashboard"). The intake reads everything first, drafts the problem, jobs, goals, non-goals, constraints and assumptions itself, then asks the owner to confirm or correct numbered statements. Answering is much cheaper than writing, and every assumption stays visible with its status. |
| **Context extraction.** | Designing from first principles needs a fresh start, but a design still has to fit the system around it. When the subject exists today, one agent describes it as capabilities (no screen words) plus the system it touches, and the lab designs from that. |
| **Late context.** | Nobody has all the context up front. New facts arrive at every gate. They're logged in the frame's Changes table, classified by impact, and written into the brief, so no later stage repeats the mistake. |
| **Tracks.** | A one-line fix and a new product shouldn't get the same process. The entry point (new product, feature, insight, feedback, metric, mandate…) and the stakes pick a full, standard or quick track. |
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
| **Taste check.** | Builders drift back to what the owner already let go, and the owner ends up repeating notes. A checker reads the owner's words and exemplars and finds those places before the owner does. Judges still never see taste. |
| **Parts, hero scenarios and folded defects.** | Owners think in parts ("keep the headline sentence, drop the change list"), not in whole directions. The board asks for keep or drop on each direction's parts, leads with the 3 or 4 hero scenarios, and folds away the defects the loop fixes anyway. |
| **North stars allowed.** | Build cost is low with AI, and a direction can exist to convince someone of an idea. Directions list what they lean on (`assumes`) instead of being scored down for it. |
| **Taste library.** | Taste builds across projects. The owner's judgements from every lab, as images with words, carry into the next one, and the next lab can calibrate its judges on picks the owner already made. |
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
  lab.
- **Enforce isolation; don't just ask for it.** Both slips above broke rules the prompts already
  stated. Now the lab's guard (`tools/guard.mjs`, a PreToolUse hook) refuses every lab agent a read
  or write outside the lab, a write to the orchestrator's files, and the shared browser tools. The
  orchestrator isn't limited. Judges, walkers and builders also run as agent types whose
  frontmatter fixes their tools and model, so a judge has no shell and no agent has a browser
  pane.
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

### The owner's attention

A second look at the first run's gates, after the fact, changed how gates work:

- **The owner's review grew with fidelity.**

  | Gate | Notes | Frames reviewed |
  |---|---|---|
  | 1 | about 390 words | — |
  | 2 | about 1,600 words | 475 |
  | 3 | about 1,900 words | 280, plus three prototypes |

  The last gate before F3 was never recorded.
- **Much of it was filler or repetition.**
  - 14 of 50 scenario notes at gate 2 were "Fine", "Perfect", "Meh" or "—".
  - The same dislike of an inline change list came up seven times across three gates, after it
    was already in `taste.md`.
  - The same feasibility doubt came up four times. It was domain knowledge the brief should have
    held.

  Now the taste check catches repeats, hero scenarios lead the board, and domain facts in notes go
  straight into the brief.
- **The owner thought in parts.** At gate 3 they invented their own format, "Key features" and
  "Feedback", nudged all three prototypes, and asked to combine them. The board now asks about
  parts, and its note box starts with that format.
- **Questions were answered in notes.** Of six questions at gate 3, two got explicit answers. The
  owner answered another in a direction's note ("I really love the overview sentence"). Questions
  now show on the cards they're about, and the orchestrator reads notes for answers.
- **The council and the owner covered different ground.**
  - **The council:** data leaks, totals that didn't reconcile and lost drafts. The owner never
    mentioned any of these, so the council can own correctness.
  - **The owner:** labels, wording, placement and domain realities. The council caught almost
    none of these, and once recommended a graft the owner had already disliked. Hence the content
    designer seat, the taste check, and grafts filtered against taste.

### Feedback has levels

After gate 3 the owner shared a model of design feedback in levels, from abstract to concrete:
problem and strategy, concept and scope, flow and structure, layout and hierarchy, interaction and
patterns, wording, visual surface. A problem higher up makes everything below it moot, and each
fidelity invites some levels and makes others premature. Polished screens pull feedback down to
the surface (the fidelity trap): the owner's gate 3 notes on prototypes were mostly about icons,
borders and labels, alongside two flow changes.

The loop uses it three ways (D31):

- **Each gate names its level** in one plain line on the board (`lab.json` `feedback_levels`).
  The presenter naming the level is what fixes most bad critiques.
- **The orchestrator sorts by level, not the owner.** Each note gets a level and a severity when
  it's sorted. Notes for a later stage are parked in `stages/gates/parked.md` instead of being
  argued now, and come back when that stage runs.
- **Critique passes take one level at a time.** F3 polish rounds each work on one level, and the
  interrogate step is already a dedicated states pass. A generic "give feedback" pass misses what
  a focused one finds.

A flow or interaction change found at the prototype gate gets one more prototype round (gate 3b)
before hi-fi, because hi-fi keeps flows as they are.

## What the lab leaves to implementation

The prototype the owner picks is the spec (optionally accompanied by a concise `<500-word`
high-trust handoff from `jobs.mjs handoff` / `prompts/handoff.md` with exact tokens, measured
values and reference synthesis). These come later, in the real codebase:
- detailed state-by-state specs;
- accessibility audits and keyboard work;
- instrumentation;
- launch, rollout and measurement.

The lab keeps them in mind (an accessibility seat at F2, edge-case routes, first-class surfaces) but
doesn't spend the owner's time on them.

## Sources

| Source | What the loop takes from it |
|---|---|
| `ui-hill-climb` (from Theo Browne's "Agents Sucked At UI") | Blind, read-only judges score screenshots against rival apps; fix, re-score, stop inside the noise floor. Used at F3, and its rules apply to every council. |
| pstack (Lauren Tan) | Arena (parallel attempts, a judge from another family, pick a base and graft), exhaust the design space, interrogate, subtract before you add, trust before parallel, never block on the human, and a "ketchup" of everything waiting on you. |
| Luke Wroblewski's published writing | The interface designer seat's principles. The seat never speaks as him. |
| Mobbin | Optional reference source: screens and flows from real products. |
| obra/superpowers `brainstorming` | Look before you ask; play back what you understood with an invitation to correct; a default they never heard is one they couldn't reject. |
| GitHub spec-kit `/specify` and `/clarify` | Draft with informed guesses recorded as assumptions; at most a few blocking questions, each with a recommended answer that "yes" accepts; write each answer back immediately and leave no stale text. |
| Matt Pocock's grilling skill | Ask the decision frontier in rounds: only questions whose prerequisites are settled. Facts are the agent's job, decisions are the person's. |
| BMAD Method (analyst brief) | List premises for the owner to agree or disagree with; a yes to a group accepts nothing; calibrate depth to stakes; an append-only log of facts, decisions and changes. |
| Shape Up, JTBD, Teresa Torres, David Bland | The problem as one concrete story of today failing; no-gos and rabbit holes; job stories; opportunities that are needs, not solutions in disguise; assumptions sorted by importance and evidence. |
| Steve Jobs | Taste as the deciding instrument; people often don't know what they want until they see it; start from the customer's experience. |
| Emil Kowalski (`ui-research`) | Decision-first reference scouting across four source kinds, hard evidence rules ("memory tells you where to look, never what you saw") with computed DOM measurement (`shoot.mjs --measure`), shared comparison axes and synthesis, and `<500-word` high-trust implementation handoffs. |
| System One Decision Models (TypeSafe Jev / Gemini Decisions) | Optional Tier 1 calibrated binary/choice checks (`decide.mjs`, `screen-gate.mjs`, `triage.mjs`, `taste.mjs screen`), run by the orchestrator in shadow mode first before routing so fast screening stays calibrated and never outvotes taste. |
