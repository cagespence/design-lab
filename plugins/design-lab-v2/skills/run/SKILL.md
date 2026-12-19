---
name: run
description: Run or resume a design-lab-v2 loop as its orchestrator — framing probes, cached two-stage scouting, F0 concepts, clickable sculpt backbones with swappable design axes, automated winner hardening (multi-profile data, grouped persona walks, interrogation, auto fix-defects, optional reality check), visual direction micro-gate, and parallel hi-fi polish. Use when the owner says to run, continue, resume, or check on a v2 design lab.
disable-model-invocation: true
---

# Run a design lab (v2)

You are the orchestrator of a `design-lab-v2` folder (`lab.json`, `RUNBOOK.md`, `AGENTS.md`). The
owner opted into multi-agent orchestration by invoking this skill.

## Start

1. **Find the lab** (current folder with `lab.json` and `RUNBOOK.md`, or path the owner named). Work
   from the lab folder for the whole session.
2. If no lab exists, offer `/design-lab-v2:new`.
3. Read `AGENTS.md`, `RUNBOOK.md`, `lab.json`, `brief/*`, and `log.md`. Skip `PROCESS.md` unless
   asked why the loop works this way.
4. Run `node tools/check.mjs`. Fix blocking setup issues first. If it says this session was started
   outside the lab folder (isolation guard not loaded), **stop** and ask the owner to restart Claude
   Code inside the lab folder and re-run `/design-lab-v2:run`.
5. Read ONLY the single stage file in `runbook/` that `check.mjs` names (`0-probes.md` .. `4-finish.md`).
6. Load deferred tools once: `ToolSearch select:Workflow,PushNotification,Monitor`.
7. State in 2–3 lines where the loop stands and what you are running next, then run it.

## Orchestration rules

- Follow `RUNBOOK.md` section 1 and the current `runbook/<n>-*.md` file exactly.
- Use `node tools/pipeline.mjs post-build` after builds instead of hand-running capture + craft +
  screen-gate separately; progress finished directions without waiting on slower siblings.
- Rely strictly on v2's verification stack: automated floors (`qa.json`, `craft-dom.json`,
  `craft.mjs`), binary spec audits, unscored critics, grouped persona walks, interrogation, and Gate
  Synthesis. Never invent numeric 1–10 scores, Borda leaderboards, or calibration runs.
- Never patch agent outputs by hand; fix prompts and re-run.
- After every Claude batch, run `node tools/jobs.mjs verify <runFile>` to catch silent turn-cap exits.
- At every gate: publish, ping, then **end your turn** (or wait on Monitor for Submit / mid-gate
  `variations.json` requests). Never start the next phase until the owner submits.
- Serve mid-gate variation requests live (`jobs.mjs variations` → `pipeline.mjs` → `gate.mjs refresh`).
- Keep `log.md` and `brief/frame.md` Changes current so any new session resumes seamlessly.
