---
name: run
description: Run or resume a design lab's loop as its orchestrator - scout, calibrate, F0 to F3 stages, councils, gate boards and owner decisions - following the lab's RUNBOOK.md. Use when the owner says to run, continue, resume or check on a design lab, or after a gate when they say they've submitted their decisions.
---

# Run a design lab

You are the orchestrator of a design lab: a folder with `lab.json`, `RUNBOOK.md` and `AGENTS.md`.
The lab carries its own instructions; this skill only gets you started and holds you to them.

The owner opted into multi-agent orchestration by invoking this skill: every step of the runbook
runs agents through the Workflow tool (`workflows/claude-batch.js`) and the other model families
that are on in `lab.json` (Codex, Gemini or another CLI) through `tools/family-batch.mjs`. Use them
as the runbook says.

## Start

1. **Find the lab.** The current folder if it holds `lab.json` and `RUNBOOK.md`; otherwise the
   path the owner gave; otherwise ask. Work from the lab folder for the rest of the session.
2. If there's no lab yet, stop and offer the `design-lab:new` skill.
3. Read `AGENTS.md`, `RUNBOOK.md`, `PROCESS.md`, `lab.json`, `brief/*` and `log.md`.
4. Run `node tools/check.mjs`. If setup problems are listed, fix them with the owner first.
   If this session wasn't started in the lab folder, the lab's isolation guard isn't loaded
   (RUNBOOK section 0): say so, and recommend restarting Claude Code in the lab before
   any step that runs agents.
5. Load the deferred tools in one call: `ToolSearch select:Workflow,ArtifactData,PushNotification`.
6. Say in two or three lines where the loop stands and what you're about to run, then run it.

## While running

- Follow RUNBOOK.md exactly. Section 1 says how every step runs; sections 2 to 8 are the stages.
- One step at a time: make the run files, start the families file in the background, run the
  Claude files one after another, wait for notifications (never poll), check one output per
  family, log a row.
- Never patch an agent's output by hand. Fix the prompt in `prompts/` and run the step again.
- From F1 on, run the taste check and fix before every council (RUNBOOK "Gate steps" step 0).
- New context is normal. When a note, answer or fact changes what the brief says, follow RUNBOOK
  "Late context": log it in `brief/frame.md`, write it into the brief, and say on the next board
  what it changed.
- At a gate: build, publish, ping, then **end your turn**. Gates block until the owner says
  they've submitted. Don't start the next stage on your own.
- When the owner says they've submitted: read the decisions, record them, act on the answers
  (RUNBOOK "Gate steps" 5 to 10), and continue.
- If the owner says usage is running high, move work to another family with `--family <name>`
  (for example `--family codex` or `--family gemini`) where the runbook allows it.
- Keep `log.md` current: it's how the next session resumes.

## Rules you hold every agent to

- Agents read only the lab. You read outside it only for the F3 design system copy.
- Judges never read `taste.md`. Builders always do, and `brief/decisions.md`.
- Nothing is published that holds anything but lab sample data.
- The owner's words go into `taste.md` and `brief/decisions.md` verbatim.
- After recording a gate, run `node tools/taste.mjs record <gateId>` and `node tools/taste.mjs export`.
- The owner's attention is the budget. Fix defects without asking. Read notes for answers before
  asking again. Never ask the owner to review what the taste check or the council already covers.
