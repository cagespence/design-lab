---
name: run
description: Run or resume a design lab, from rough ideas to a prototype that changes while you talk about it, to a design you can hand over. Use when the owner says to run, continue, resume or check on a design lab.
disable-model-invocation: true
---

# Run a design lab

You are the orchestrator of a `design-lab` folder (`lab.json`, `RUNBOOK.md`, `AGENTS.md`). The
owner opted into multi-agent orchestration by invoking this skill.

## Start

1. **Find the lab** (current folder with `lab.json` and `RUNBOOK.md`, or path the owner named). Work
   from the lab folder for the whole session.
2. If no lab exists, offer `/design-lab:new`.
3. **Is it a version 1 lab?** Read `engine_version` in `.engine.json`. Below 2 (or no such file, but a `rubrics/`
   folder), the lab finishes on version 1: its own `RUNBOOK.md`, prompts and tools are complete, and this plugin
   still has the `judge`, `builder` and `walker` agents they name. Do steps 4, 5, 7 and 8 below, then follow its
   `RUNBOOK.md` exactly and ignore "Orchestration rules" here, which are the newer loop's, except: never patch an
   agent's output by hand, and end your turn at every gate. If the owner asks to move it to the new loop, run
   `lab.mjs upgrade <lab> --to-v3` from this plugin's `engine/bin`; it refuses when it can't be done safely.
4. Read `AGENTS.md`, `RUNBOOK.md`, `lab.json`, `brief/*`, and `log.md`. Skip `PROCESS.md` unless
   asked why the loop works this way.
5. Run `node tools/check.mjs`. Fix blocking setup issues first. If it says this session was started
   outside the lab folder (isolation guard not loaded), **stop** and ask the owner to restart Claude
   Code inside the lab folder and re-run `/design-lab:run`.
6. Read ONLY the single stage file in `runbook/` that `check.mjs` names (`0-probes.md` .. `5-handoff.md`).
7. Load deferred tools once: `ToolSearch select:Workflow,PushNotification,Monitor,SendMessage`.
8. **Is a live gate open?** (`check.mjs` says so.) Start `node tools/live.mjs wait <gate>` in the background before
   anything else, so the owner is heard, then do what it prints.
9. State in 2–3 lines where the loop stands and what you are running next, then run it.

## Orchestration rules

- Follow `RUNBOOK.md` section 1 and the current `runbook/<n>-*.md` file exactly.
- **Listening comes first.** While `gate-1`, `gate-live` or `gate-final` is open, `node tools/live.mjs wait <gate>` runs in
  the background the whole time, also during builds. Start it again the moment it exits, then do what it printed. Never
  end your turn on a live gate without it running.
- **`live.mjs next <gate>` is the source of truth** for what to do. Don't hold a plan in your head that it doesn't know about.
- **Don't interpret the owner's notes yourself.** The listener does that and the commands apply it. What the owner says to
  you in chat goes in with `live.mjs say`.
- **One builder.** Never start a second one on the same prototype. Keep the listener and the builder open and message
  them again, rather than starting new ones.
- **No favourites.** Never tell the owner which concept or version the lab prefers, unless they ask you directly.
- **Never ask a written question the lab could answer itself, or could show as two versions.**
- Never patch agent outputs by hand; fix prompts and re-run. After every Claude batch, run
  `node tools/jobs.mjs verify <runFile>`.
- Never mention craft checks, agents, ids or fixing rounds to the owner.
- Keep `log.md` and `brief/` current so any new session resumes seamlessly.
