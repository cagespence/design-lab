---
name: new
description: Start a new design lab. Interviews the owner about what to design, then creates the lab folder with its brief (capabilities, people, scenarios, decisions), lab.json, judge seats, F0 lenses, reference areas and sample data, ready for the design-lab run skill. Use when someone wants to design a product experience from first principles with a multi-agent loop, or says "new design lab".
---

# New design lab

You set up one design lab with the owner. A lab is a self-contained folder where many agents
design one product experience from first principles (see the engine's PROCESS.md). Your job here is
the intake: create the folder, interview the owner, and write a brief good enough that a hundred
agents who never see the product can design from it.

The engine lives at `${CLAUDE_PLUGIN_ROOT}/engine`. Read `${CLAUDE_PLUGIN_ROOT}/engine/template/PROCESS.md`
and `${CLAUDE_PLUGIN_ROOT}/engine/template/AGENTS.md` before you start, so you know what the
brief is for.

## 1. Create the folder

1. Ask the owner, in one question, what the lab designs, in a sentence, and where to create it.
   Default: a new folder named `<short-name>-lab` next to the current repository (never inside a
   product repository, because agents in the lab must not see the product's code).
2. Run `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" init <dir> --name "<name>"`.
3. Work inside that folder from now on. Write only there.

## 2. Interview

Ask in a few short rounds (AskUserQuestion for choices, plain questions for open answers). Offer
your best guess as the first option whenever you can infer one. Ask for existing material first:
a spec, docs, a PRD, user research, support tickets, screenshots. Read what they point to. The
interview fills the gaps.

Cover:

1. **Subject and baseline.** What exactly is in scope, what is out, and what is the obvious,
   generic version a new design must beat (`generic_baseline`)?
2. **People.** Every kind of person who uses or is affected by it, including agents if any: what
   their relationship to it is and what they care about.
3. **Entry points.** Every way people arrive (from blank, from a link, from a notification, from
   an agent, from an error…).
4. **Scenarios.** 8 to 14 tasks. Each has a person, an entry point, a goal in their words, and a
   success condition someone could check on a screen. Cover every person, every entry point and
   every first-class surface at least once. Include the hard ones.
5. **First-class surfaces.** What must be designed in from the start, never bolted on: often the
   phone, an agent (inside the product, and from other clients through an API or MCP), a
   screen reader, a second language, offline use. Each gets an id, a name and a one-sentence
   definition a judge can score.
6. **Edge cases and constraints.** Empty, no access, errors, stale data, extremes, limits, legal
   or brand rules.
7. **Viewports.** Default desktop 1440×900 and phone 390×844. Ask only if the subject suggests
   otherwise (tablet, TV, watch, embedded).
8. **References.** Is the Mobbin connector available (check for its tools)? Otherwise: public web
   pages (`web`), or a folder of the owner's own screenshots (`folder`). Then agree 4 to 8 reference
   areas, each a question such as "How do strong products handle …?" and a calibration question
   such as "Which screen does … better?".
9. **Design system for F3.** A path to the product's tokens and primitive components, or none (the
   lab then builds a small one).
10. **Model families.** Claude always runs. Check which other model CLIs are installed: run
    `codex --version` and `gemini --version`, and ask whether the owner uses any other agent CLI
    that can run one prompt headless. Recommend turning on every one they have and are signed in
    to: more families give more independent taste, and each family's judges keep the others
    honest. Ask which model to use for each (or the CLI's default). Write them to `lab.json`
    `families`, for example `{ "claude": true, "codex": true, "gemini": { "model": "…" } }`. A CLI
    with no built-in adapter needs `command`, `judge` and `work` arguments (see `tools/lib.mjs`).
    With Claude alone, every task runs on Claude and councils can't measure own-family
    preference; say so.
11. **Budget.** How many directions to keep at each gate (defaults 6, 3, 1) and how many F3 polish
    rounds (default 4). Mention that a full run is a few hundred agent runs over several days of
    wall time, mostly waiting on gates.

## 3. Write the lab

Write these from the interview, in plain language. Keep the owner's words wherever you can.

- **`brief/spec.md`**: key concepts, then numbered capability sections and lines ("3.2"), then
  limits, then reading rules. Describe what must be possible, never what screens look like: no UI
  words such as tabs, banners, sidebars, modals, wizards or chips, and no description of the current
  product's layout. Directions must invent the structure. Add reading rules for everything a
  judge could read two ways.
- **`brief/people-and-scenarios.md`**: first-class surfaces, the people table, entry points, and
  the scenario table in exactly the template's columns (`| # | Person | Entry | Goal | Success |`).
- **`brief/decisions.md`**: keep the template. Add a numbered decision for anything the owner
  already decided in the interview that a builder might otherwise get wrong.
- **`lab.json`**: every key (see RUNBOOK.md section 10). Remove every TODO.
- **`references/areas.json`**: the agreed areas.
- **`lenses.json`**: keep the 16 lenses, but rewrite each `force` in the words of this subject, so
  a generator can act on it. Replace a lens that can't apply with another of the same kind. Keep
  the two lenses of each kind next to each other: `jobs.mjs` gives lenses to the families in turn,
  so neighbours land on different families.
- **`seats/`**: keep `interface-designer`, `complexity-critic` and `accessibility`. Keep `ai-native`
  if agents are in scope. Rename `power-user` and `glance-reader` for this domain if they fit (and
  rewrite their sore spots), or replace them. Add one seat per important person the library doesn't
  cover, from `seats/_persona-template.md`. Then set `lab.json` `councils`: 4 to 6 seats per stage
  (6 with three families, so each keeps two seats), accessibility from F1 on, the domain seats at
  every stage.
- **`data/sample-data.json`**: follow `prompts/make-sample-data.md` yourself, or hand it to one
  agent with LAB and OUT_FILE. Check that it covers every scenario and edge case.
- **`taste.md`**: anything the owner said about what they like or dislike, verbatim.

## 4. Check and hand over

1. In the lab: `npm install`, then `npx playwright install chromium` (ask before installing if
   the owner hasn't approved installs). If the owner already has Playwright in another project,
   `lab.json` `playwright_from` can point to that project's `package.json` instead.
2. `node tools/rubrics.mjs`, then `node tools/check.mjs`. Fix everything it lists.
3. Show the owner a short summary: scenarios, first-class surfaces, councils, references plan, and
   what runs first. Ask them to read `brief/spec.md` and `brief/people-and-scenarios.md`, because
   every judge scores against them.
4. Offer to commit the lab (it's its own git repository) and to start the loop with the
   `design-lab:run` skill. Recommend starting the loop in a new Claude Code session opened in the
   lab folder, so the lab's own CLAUDE.md is loaded.
