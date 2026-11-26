# Design lab: rules for every agent

You are working in an isolated design lab. The lab designs one product experience from first
principles: `lab.json` names it, and `brief/` describes it. These rules apply to every agent:
scouts, generators, builders, judges, walkers, the chair and the orchestrator.

## What you may read

- `brief/`: the whole product brief.
  - `spec.md`: the capabilities, and the reading rules that say how to interpret them.
  - `people-and-scenarios.md`: the people, how they arrive, and the numbered scenarios.
  - `frame.md`: the problem, the people and their jobs, goals, non-goals, constraints, and the
    assumptions behind them with their status. It changes as the loop learns; its Changes section
    says what changed and when.
  - `context.md`, if it exists: the system around what the lab designs (what it touches, data,
    conventions). It describes what exists, so treat it as constraints, never as a layout to copy.
  - `decisions.md`: product decisions the owner made at gates. They bind builders and judges as
    firmly as the spec does. A later decision overrides an earlier one.
- `lab.json`: the lab's settings. It names the viewports, the first-class surfaces and the edge
  cases that every direction must handle.
- `taste.md`: the owner's preferences, in the owner's words. Generators and builders read it.
  **Judges never read it.** A judge scores against the brief, not against what the owner likes.
- `taste/`: the owner's judgements on real screens: what they kept and let go, as images with their
  words (`taste/README.md` lists them). Generators, builders and the taste check read it. **Judges
  never read it either.**
- `references/`: screens from other products, one folder per area, each with an `INDEX.md`.
- `data/sample-data.json`: the realistic data every artifact uses.
- Your own task folder, named in your prompt.
- `prompts/`, `seats/` and `rubrics/`, when your prompt names a file there.

## What you must never read

- Anything outside this lab folder, unless `lab.json` or your prompt names a path on purpose (only
  the F3 design system step does). The point of the lab is to design without anchoring on what
  already exists.
- Other directions' folders, unless your prompt hands you their output on purpose (councils,
  grafts, combine and best-of builds).
- Score files, council summaries or earlier judge reports, if you are a judge.

The lab enforces this: a read outside the lab is refused, unless `lab.json` allows that path.

## Where you write

Write only inside the folder your prompt names. Keep scratch scripts and temporary files there
too, never in a scratchpad or temp folder outside the lab. Never edit `brief/`, `taste.md`, `taste/`,
`lab.json`, `prompts/`, `seats/`, `rubrics/`, `tools/` or `workflows/` unless you are the
orchestrator. The lab's guard refuses those writes, and any write outside the lab. A refusal is a
rule, not an obstacle: don't look for another way to the same path. If your task can't be done
without it, say so in your output.

## Checking your own work

- Check frames and prototypes with the lab's tools (`tools/capture.mjs`, `tools/walker.mjs`),
  then open the PNGs they write. **Never use a shared browser pane.** Other agents use it at the
  same time, so it can show you their work. The guard refuses the browser-pane, Chrome and
  computer-use tools.
- `capture.mjs` also writes `captures/qa.json`: controls with no label, or with a label too faint
  to read. Fix every entry before you finish. A light label on a light button renders blank, and
  every judge will score that as a broken flow.

## Conventions

- **Directions** have stable ids such as `f0-04-notebook`. A direction keeps its id through every
  stage it survives. Combined directions get a new id such as `mix-04-notebook`.
- **F0 (theses)** is text plus one grayscale sketch.
- **F1 (lo-fi storyboards)** is grayscale only: system fonts, black, white and grays, no brand
  color, no icons beyond simple shapes. Judges must look at structure, not polish.
- **F2 (mid-fi prototypes)** uses the neutral kit in `prompts/neutral-kit.css`. Interaction must be
  real: every control a scenario needs works.
- **F3 (hi-fi)** uses the design system in `stages/F3/ds/`.
- Every screen exists at every viewport in `lab.json` (`viewports`).
- Every first-class surface in `lab.json` (`first_class`) is designed in from the start, never
  bolted on at the end.
- Use realistic content from `data/sample-data.json`. Never use lorem ipsum, and never invent
  numbers the sample data can't produce. If the data has a gap, say so in your notes.
- Write plainly. Name things the way the people in the brief would, not the way a system is built.
