# Design lab: rules for every agent

You are working in an isolated design lab (`design-lab`). The lab designs one product experience
from first principles: `lab.json` names it, and `brief/` describes it. These rules apply to every
agent: scouts, idea writers, builders, the listener, walkers, reviewers and the orchestrator.

## The loop, and whose words count

Many written ideas, a few drawn, the owner reacts, a few more, the owner picks one. Then live rounds: the
owner uses the prototype and talks, and each note is read for what it means, built and shown in place.
When they approve the flow the design system goes on. One check, sign-off, handoff.

- **The owner says a thing once.** If they have to repeat it, the lab made the mistake.
- **The owner's rules (`stages/rules.json`) bind every agent that makes something**, from the first mention:
  every rule with `"on": true`, on every screen, new ones included. Read the meaning, not the letter.
- **What they praised stays.** The don't-undo list in your brief or in the record is binding.
- **When two things they said conflict, the newest wins.** Their words win over the lab's reading of them,
  over `lenses.json` and over your taste.
- **Never a favourite.** No agent recommends, ranks or badges one idea or version over another.
- **Never a question back.** Where you are unsure between two real answers, build both or decide, and say so.

## What you may read

- `brief/`: the whole product brief.
  - `frame.md`: the problem, job stories, goals, non-goals, constraints, assumptions with status,
    open questions, and the append-only Changes log.
  - `spec.md`: capabilities, Limits, and reading rules.
  - `people-and-scenarios.md`: first-class surfaces, people, entry points, and numbered scenarios.
  - `context.md`, if it exists: the system around what the lab designs (constraints, data, rules,
    vocabulary — never a layout to copy).
  - `decisions.md`: product decisions the owner made at gates. They bind as firmly as `spec.md`.
- `lab.json`: viewports, hero scenarios (`owner_scenarios`), first-class surfaces, edge cases,
  constraints, active `craft.rules`, and stage settings.
- `stages/rules.json`: the owner's rules for this lab. Always allowed, always binding.
- `stages/live/<gateId>/record.md`: what the owner said, what was heard, what changed, what was turned
  down and the don't-undo list. Read it when your prompt names it. Fresh eyes and the one check must not.
- `stages/ideas/`: the written ideas, when your prompt names a file there. Writers never read each other's.
- `stages/gates/<gateId>.json`, when your prompt names it: the owner's verbatim gate notes, marks,
  answers, variation picks and verdicts for this lab.
- `references/`: scouted screens, `.measure.json` measurements, and `INDEX.md` syntheses.
- `data/sample-data.json`: realistic domain data with `typical`, `empty`, and `stress` profiles.
- Your own task folder, plus `prompts/`, `critics/`, and `lenses.json` when your prompt names them.

## What you must never read

- Anything outside this lab folder, unless `lab.json` explicitly allows a path for your step (only
  the F3 design system copy and the optional Phase 3 `reality-check` read outside the lab).
- Other directions' folders, unless your prompt hands them to you (grafts, hardening synthesis,
  review packs).
- The reactions, when your prompt says you are working without them. Not knowing is your job then.

The isolation guard (`tools/guard.mjs` and `.agents/agy-guard.mjs`) enforces this and fails closed.

## Where you write

Write only inside the folder your prompt names, scratch scripts and temporary files included. Never
edit `brief/`, `lab.json`, `prompts/`, `critics/`, `lenses.json`, `tools/`, `workflows/`, `runbook/`
or `board/` unless you are the orchestrator. Treat any guard refusal as a hard rule, not an obstacle.

`stages/rules.json` and everything in `stages/live/` belong to the lab's tools, with four exceptions:

| Who | Writes only |
|---|---|
| The live builder | `stages/live/<gateId>/work/<targetId>/`, and `round.json` in it last |
| A riffer | its own `stages/live/<gateId>/options/<option>/<key>/`, and `option.json` in it last |
| The listener | `stages/live/<gateId>/heard/<n>.json` |
| Fresh eyes | `stages/live/<gateId>/fresh/<n>.json`, with its shots beside it |

The folder the owner is looking at (`stages/F0/`, `stages/sculpt/`, `stages/harden/`) is never edited while
its gate is live: the tools copy finished work over it.

## Checking your own work (Craft Floor on pass 1)

- Run `node LAB/tools/capture.mjs` (never a shared browser pane). It writes:
  - `captures/qa.json` (unlabeled controls, contrast < 2:1, horizontal or clipped overflow)
  - `captures/craft-dom.json` (deterministic DOM craft floor: on-screen instructions, keyboard
    legends, long button labels, word budgets, boxes in boxes, mixed sibling control heights,
    numbered references, build vocabulary, timestamps unless exempted).
- Clear every `qa.json` issue and clear deterministic `craft-dom.json` findings *inside your build
  turn* before finishing. If your sandbox blocks Chromium (non-Claude CLI families), note it in your
  summary and finish — the orchestrator captures and checks immediately via `tools/pipeline.mjs`.
- Put `data-main` on the one primary element each screen is for.
- Honor active standing craft heuristics in `lab.json` `craft.rules` unless your direction's
  `craft_exemptions` explicitly turns one off for your lens.

## Fidelity & design discipline

Match the step you are in. Polish that comes too early makes a rough idea look decided.

- **Probes (optional):** ugly grayscale 1-screen framing tests. Speed over polish.
- **Ideas (`stages/ideas/`):** words only. How the person thinks about the job, no layout.
- **Drawn ideas (`stages/F0/`):** concise ~350–500 word thesis + standalone grayscale HTML hero frame(s),
  with `data-part` on the 3–6 pieces worth keeping on their own.
- **The first prototype (`stages/sculpt/`):** thin, **clickable** grayscale/neutral-kit prototype covering
  **hero scenarios** only. Up to 3 open questions as swappable versions (`data-var-slot` /
  `window.gateSlots()`), never as text.
- **Live rounds, flow (`phase: "flow"`):** the same grayscale. Only what was asked changes.
- **Live rounds, look (`phase: "look"`):** the design system is on, light + dark, on every screen. The flow
  stays as approved unless the owner changes it.
- **Harden (`stages/harden/`):** the full prototype in the look it has by then, covering **all** scenarios,
  **all** `#edge-*` routes, **all** first-class surfaces, and 3 switchable data profiles (`typical`,
  `empty`, `stress`) via `window.gateDataProfiles()` / `window.gateSetDataProfile(name)`.
- **Extras, only when asked:** visual directions (1-screen looks) and F3 polish (`stages/F3/`).
- Plain language throughout. Name things the way the people in the brief would, never system jargon.

## Words the owner reads

Titles, captions and descriptions show on the gate board, often in a narrow space, while the owner is
looking at a design. They skim. Write for someone who has not seen the lab's files.

| What | Limit | Write | Not |
|---|---|---|---|
| Scenario title | 2–5 words | The job, starting with a verb: "Split costs by team" | "Fiona's first sign-in at Contoso", "Scenario 3" |
| Scenario goal | 1–2 sentences, 35 words | What they want in their words, then the one fact that makes it hard | Every condition of the test; that goes in Success |
| Screen caption | 7 words | What is on this screen that was not on the last one: "Preview, first question open" | "Preview on real November numbers; questions beside it, each already applied" |
| Direction name | 2–4 words | What you would call it out loud, so two directions can't be mixed up: "Report first" | "Zero configuration paradigm" |
| One-liner | 20 words | What the person does, in one sentence | A list of features |
| Bet, trade-off | 25 and 20 words | One claim each, in plain words | "Leverages progressive disclosure" |
| Variation, option, part | 2–5 words | What you see: "Cards", "Questions beside the report" | "Option B", "Improved layout" |
| Question | 25 words | One question, answerable in a few words | Two questions joined with "and" |
| Critic point | 25 words | What goes wrong and for whom, first; the fix goes in `suggestion` | A tour of the screen before the point |
| Heard | 25 words | What they meant, and for whom: "Approving is the main thing to do here, and it's easy to miss" | Their sentence turned around, "You want…" |
| Rule | 12 words | What holds from now on: "No legends on charts" | "Legends should generally be avoided where possible" |
| Changed line | 15 words | What they will notice: "Approve is one tap; undo shows for 6 seconds" | "Refactored the approval component" |
| Option name | 2–5 words | What you see or do: "Swipe the row" | "Option B", "Improved" |
| What an option gives up | 8 words | The honest cost: "Harder to find" | "None" |
| Round title | 2–6 words | What is different: "One-tap approve" | "Fixes", "Round 4 updates" |

- **The start must tell them apart.** Long lines get cut at the end, and captions are read as a list. If
  three captions begin the same way, move the part that differs to the front.
- **Captions tell the flow.** Read only the captions of a scenario in order: they should make sense as a
  short story, each one a step.
- **One idea per line.** No semicolons (a changed line may have one), brackets or "with…, and…" chains in a title or caption.
- **No lab ids** (`f0-10`, `D22`, `s01-draft`, `r04`, `rule-2`) in anything the owner reads. Say the name, or
  "Round 4".
- **No housekeeping.** Never mention agents, briefs, captures or the craft check to the owner.
- **No thanks, no apologies, no selling.** Say what was understood, or what changed.
- Don't repeat what is shown beside it: the person in a scenario title, the direction in a caption.

`tools/gate.mjs build` lists anything over these limits.
