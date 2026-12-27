# Runbook: running a design-lab loop

This file tells the orchestrator (the Claude Code session running `/design-lab:run`) how every
step operates. Stage-specific steps live in [runbook/](runbook/); read only the file for the phase
`node tools/check.mjs` names. [PROCESS.md](PROCESS.md) explains the why; [AGENTS.md](AGENTS.md) holds
the rules every agent follows.

Run every command from the lab folder. All paths below are relative to it.

## 0. Before you start

1. Read `AGENTS.md`, `lab.json`, `brief/*`, and `log.md`. If `log.md` has entries, continue from the
   last recorded step; never redo finished work.
2. Run `node tools/check.mjs`. Fix every blocking setup problem first. If it says this session was
   not started in the lab folder, stop and have the owner restart Claude Code in the lab folder so
   `.claude/settings.json` loads the fail-closed isolation guard (`tools/guard.mjs`).
3. Load deferred tools once: `ToolSearch select:Workflow,PushNotification,Monitor`. Load Mobbin tools
   only during scouting if `lab.json` `references.source` is `"mobbin"`. If `Agent` or `SendMessage` is deferred
   too, load it: the live rounds keep two agents open with them.
4. Stay inside the lab. Only two steps may read outside it: copying `design_system.source` into
   `stages/F3/ds/`, and the optional reality check (which requires temporarily adding
   `product_repo` to `lab.json` `guard.read_allow`).
5. Read the single stage file in `runbook/` that `check.mjs` names.

## 1. How every step runs

1. **Generate run files:** `node tools/jobs.mjs <task> …` writes `stages/runs/<name>.claude-N.json`
   (at most 10 tasks each) and, when other families have work, `stages/runs/<name>.families.json`.
2. **Start other families first, in the background** (if `.families.json` exists):
   `node tools/family-batch.mjs stages/runs/<name>.families.json` (`run_in_background: true`).
3. **Run each Claude run file one at a time** via
   `Workflow({ scriptPath: "<absolute lab path>/workflows/claude-batch.js", args: <file JSON> })`.
   Wait for notifications; never poll.
4. **Verify outputs:**
   - After each Claude file: `node tools/jobs.mjs verify stages/runs/<name>.claude-N.json`. If any
     agent hit its turn cap without writing fresh output, run the generated retry file.
   - For failed non-Claude jobs: read `<out>.log`, fix the cause, and re-run `family-batch.mjs`
     (finished jobs are skipped automatically).
   - Spot-check one output per family. Fix prompts, never hand-patch agent outputs.
5. **Log one row** in `log.md` (date, step, counts, failures, re-runs, surprises).

### Spreading the load & multi-family builds

- Work spreads across every family enabled in `lab.json` `families` (`claude`, `codex`, `gemini` via
  `agy`, or custom CLIs). `--family <name>` shifts any compatible step to a specific family.
- **Multi-family building works for** `probes`, `ideas`, `draw-ideas`, `next-four`, `build-sculpt`, `riffs` and the
  extras. In live rounds the one builder is Claude, because it stays open between rounds. Non-Claude CLI sandboxes cannot launch Chromium, so those builders write clean
  HTML/CSS/JS and finish; the orchestrator immediately runs `tools/pipeline.mjs post-build` outside
  their sandbox and only dispatches a targeted fix turn if `qa.json` or `craft-check.json` flags
  issues.
- Browser-driving steps (`one-check`, fresh eyes, `fix-defects`, `build-harden`) default to Claude.

### Per-direction post-build pipeline (`tools/pipeline.mjs`)

Don't run 4–5 manual commands per direction or wait on the slowest sibling. Whenever one or more
directions finish building, run:

```bash
node tools/pipeline.mjs post-build <stage|dir> [--only id,id] [--round 0] [--dark] [--profiles] [--no-jev]
```

It runs in sequence for each finished direction:
1. `capture.mjs` (writes `captures/manifest.json`, `qa.json`, `craft-dom.json`, `slots.json`, and
   `profiles.json` when `--profiles` is set).
2. `craft.mjs check` (combines deterministic `craft-dom.mjs` with optional Tier 1 Jev element checks
   when `decisions.enabled` is true, honoring per-direction `craft_exemptions` and `craft.rules`).

If any direction has `craft-check.json` `to_fix` findings:
1. `node tools/jobs.mjs craft-fix <stage> --round 1` (run files as above).
2. Re-run `node tools/pipeline.mjs post-build <stage> --only <fixed ids> --round 1` (at most 2 rounds;
   whatever remains after round 2 is left, and goes on the bug list at the one check). A `level_up` note in
   `craft-fixed.md` is a design question: show it to the owner as two versions, or decide it, never as a list.
Live rounds do this themselves (`live.mjs check`), on the changed screens only.
Never mention the craft check on the board, in intros, or in pings.

### Gate steps

Gate ids: `gate-0-probes` (optional), `gate-1` (ideas; the owner picks), `gate-live` (live rounds), `gate-final`
(sign-off). Only the pick and the sign-off hold the loop up.

1. **Build the board data** with the `gate.mjs build` line in the phase's file, plus `--ask "…" --intro "…"`.
   - `--ask`: the one thing to do here, in a sentence of at most 25 words. It greets the owner.
   - `--intro`: what changed since the last gate, 2 to 4 lines each starting with `- `, at most 60 words together.
     Never a favourite, the craft check, or a lab id.
   - The build lists words to tighten. Fix them where they come from (`states.json`, `meta.json`,
     `brief/people-and-scenarios.md`) and build again before pinging the owner.
2. **Make sure the board is running:** `preview_start` (`board`) or `node tools/board.mjs` in the background
   (`http://127.0.0.1:4317/`). Record the address in `log.md`.
3. **Ping the owner:** `PushNotification`: `"<What is ready>. <address>"`.
4. **Listen.** At `gate-1`, `gate-live` and `gate-final`, run the loop in [runbook/3-live.md](runbook/3-live.md), and never end
   your turn without `node tools/live.mjs wait <gate>` running in the background. At `gate-0-probes`, and any gate from
   `extras.md`, watch `stages/gates/<gate>.feedback.json` for `"submitted": true` with Monitor.
5. **Record it:** `node tools/gate.mjs record <gate>`, then log a row in `log.md`.

## 2. The phases

Read only the file for the phase `node tools/check.mjs` names:

| Phase | What happens | File |
|---|---|---|
| 0 | Framing probes, light scout | [runbook/0-probes.md](runbook/0-probes.md) |
| 1 | Many written ideas, four drawn, reactions, four more, the pick | [runbook/1-ideas.md](runbook/1-ideas.md) |
| 2 | The first clickable prototype | [runbook/2-prototype.md](runbook/2-prototype.md) |
| 3 | Live rounds, and the design system once the flow is approved | [runbook/3-live.md](runbook/3-live.md) |
| 4 | Take away, build the remaining screens, one check, sign-off | [runbook/4-check.md](runbook/4-check.md) |
| 5 | Handoff | [runbook/5-handoff.md](runbook/5-handoff.md) |

Anything the owner might ask for beyond this is in [runbook/extras.md](runbook/extras.md).

## 3. What the owner says, and where it goes

Live gates sort notes themselves (the listener does it). You still move what outlives the gate into the brief:

- **A fact about the world, or a corrected assumption** ("we have two managers per site"): rewrite the sentence it
  contradicts in `brief/`, and add a row to the Changes table in `brief/frame.md`. Never leave the old claim standing.
  If it changes the core problem, stop and offer to re-frame.
- **A product decision:** a numbered entry in `brief/decisions.md`, with the owner's reason. A call the lab made for
  them is marked `(the lab's call)`.
- **A rule** ("no legends", "never say 'submit'"): `stages/rules.json`, from the first time it is said. The live loop
  does this itself. *Rules said before the live gates* (at the probes, or in chat) go in with
  `node tools/live.mjs rule "No legends on charts" --said "their words"`.
- **A note about something later** ("the colours feel cold", while the look isn't on yet): the record keeps it, and it
  is in the brief of the round that puts the design system on.

After a record, read the listener's `fact` entries in `stages/live/<gate>/record.md` and check each one is in `brief/`.

## 4. Troubleshooting

| Problem | Fix |
|---|---|
| `check.mjs` fails session guard check | Quit Claude Code, `cd` into the lab folder, restart `claude`, and re-run `/design-lab:run`. |
| Claude task hit turn cap with no output | Run `node tools/jobs.mjs verify <runFile>` and run the retry file it writes. |
| Non-Claude CLI job failed or timed out | Read `<out>.log`, fix adapter/auth, run `node tools/families.mjs test <family>`, then re-run `family-batch.mjs`. |
| Walker browser session left running | `node tools/walker.mjs <session> stop` (or wait 15m idle timeout). |
| Guard blocked a needed external path | Add the path to `lab.json` `guard.read_allow` for that step only (`design_system.source` or `product_repo`), then remove it afterward. |
| The owner wants the board on their phone | `node tools/board.mjs --share` (needs `cloudflared`) prints a link with a key in it. Only when they ask: anyone with the link can read the gates and leave notes. It ends with the server. |
| The board says nobody is listening | `node tools/live.mjs wait <gate>` isn't running. Start it in the background: notes left meanwhile are picked up at once. |
| A round is stuck: the builder died or went the wrong way | `node tools/live.mjs abandon <gate>`, then `live.mjs next <gate>`. The owner's version is untouched. Start a new builder with the message it prints. |
| The owner undid something while the builder was working | `commit` says so and what to tell the builder. Do that; don't force it. |
| Board cannot save | Restart `node tools/board.mjs` (`preview_start "board"`). Unsaved notes stay in the browser until reconnected. |
