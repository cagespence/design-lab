# Runbook: running a design-lab-v2 loop

This file tells the orchestrator (the Claude Code session running `/design-lab-v2:run`) how every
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
   only during scouting if `lab.json` `references.source` is `"mobbin"`.
4. Stay inside the lab. Only two steps may read outside it: copying `design_system.source` into
   `stages/F3/ds/`, and the optional Phase 3 `reality-check` (which requires temporarily adding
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
- **Multi-family building works at every stage** (`probes`, `F0`, `sculpt`, `variations`, `visual`,
  `polish-parallel`). Non-Claude CLI sandboxes cannot launch Chromium, so those builders write clean
  HTML/CSS/JS and finish; the orchestrator immediately runs `tools/pipeline.mjs post-build` outside
  their sandbox and only dispatches a targeted fix turn if `qa.json` or `craft-check.json` flags
  issues.
- Browser-driving steps (`walks`, browser `interrogate`, `reproduce`, `fix-defects`, `build-harden`,
  `port`) default to Claude.

### Per-direction post-build pipeline (`tools/pipeline.mjs`)

Don't run 4–5 manual commands per direction or wait on the slowest sibling. Whenever one or more
directions finish building, run:

```bash
node tools/pipeline.mjs post-build <stage|dir> [--only id,id] [--round 0] [--dark] [--profiles] [--no-jev] [--screen-gate]
```

It runs in sequence for each finished direction:
1. `capture.mjs` (writes `captures/manifest.json`, `qa.json`, `craft-dom.json`, `slots.json`, and
   `profiles.json` when `--profiles` is set).
2. `craft.mjs check` (combines deterministic `craft-dom.mjs` with optional Tier 1 Jev element checks
   when `decisions.enabled` is true, honoring per-direction `craft_exemptions` and `craft.rules`).
3. Optional `screen-gate.mjs` (deduplicated whole-screen coherence check when `decisions.enabled` or
   `--screen-gate`).

If any direction has `craft-check.json` `to_fix` findings:
1. `node tools/jobs.mjs craft-fix <stage> --round 1` (run files as above).
2. Re-run `node tools/pipeline.mjs post-build <stage> --only <fixed ids> --round 1` (at most 2 rounds;
   whatever remains after round 2 is left untouched, and `level_up` notes in `craft-fixed.md` flow
   silently to the Gate Synthesizer as product questions).
Never mention the craft check on the gate board, in intros, or in pings.

### Review & synthesis (no numeric scoring councils)

Before Gates 1 and 2 (and optionally Gate 3), pack the directions and run verification + synthesis:

```bash
node tools/pack.mjs <stage> stages/<stage>/review <directionDir>... [--scenarios <list>] [--blind]
node tools/jobs.mjs audit <stage> stages/<stage>/review    # binary spec/decision coverage check
node tools/jobs.mjs critic stages/<stage>/review           # 2–3 unscored opinionated critics
node tools/jobs.mjs synthesize stages/<stage>/review       # defaults --keep from active track (pass --keep N to override)
```

- At **F0**, you can skip `critic` and run `audit` + `synthesize` directly (fast clustering, core
  bets, spec gaps, parts and open axes).
- At **sculpt**, run `critic` + `synthesize` (plus `audit` on hero scenarios).
- **Never** invent 1–10 scores, Borda ranks, calibration runs, or noise-floor councils.

### Gate steps (the same at every gate)

Gate ids: `gate-0-probes` (optional), `gate-1` (F0), `gate-2` (sculpt), `gate-2b` (harden,
optional), `gate-3a-visual` (optional), `gate-3` (final hi-fi).

1. **Build the board data:**
   `node tools/gate.mjs build <gateId> <reviewOrStageDir> [--stage S] [--keep N] --ask "…" --intro "…"`
   - `--ask`: the one thing to decide, in a sentence of at most 25 words. It greets the owner.
   - `--intro`: what changed since the last gate, as 2 to 4 lines each starting with `- `, at most 60
     words together: what you did with their notes, any assumption in `frame.md` that changed, defects
     already fixed. Never the craft check, and no lab ids.
   - The build lists words to tighten. Fix them where they come from (`states.json`, `meta.json`,
     `synthesis.json`, `brief/people-and-scenarios.md`) and build again before pinging the owner.
2. **Ensure the local board server is running:** `preview_start` (`board`) or `node tools/board.mjs`
   in the background (`http://127.0.0.1:4317/`). Record the URL in `log.md`.
3. **Ping the owner:** `PushNotification`: `"Gate <id> is ready: <one-line call>. <address>"`.
4. **Wait for Submit (and serve live in-gate variation requests):**
   Watch `stages/gates/<gateId>.feedback.json` (`submitted: true`) and
   `stages/gates/<gateId>.variations.json` (`status: "requested"`) with Monitor, or end your turn.
   - **When variations are requested mid-gate:**
     1. `node tools/jobs.mjs variations <stage> <gateId>` and run the resulting job files.
     2. Re-capture only the affected direction(s) while preserving the stage's capture flags (so
        dark or multi-profile captures stay intact in `manifest.json`) and clearing `qa.json`:
        - At `sculpt`: `node tools/pipeline.mjs post-build sculpt --only <affected ids> --no-jev`
        - At `harden` (`gate-2b`): `node tools/pipeline.mjs post-build harden --only <affected ids> --profiles --no-jev`
        - At `F3` (`gate-3`): `node tools/pipeline.mjs post-build stages/F3/<winner> --only <affected take folders, e.g. take-1> --dark --profiles --no-jev`
          *(Target `stages/F3/<winner>`, not bare `F3`, because takes live nested under `<winner>/`.)*
     3. `node tools/gate.mjs refresh <gateId>` (updates `gate.json` atomically and pushes SSE live to
        the open board so the owner flips `‹ 1/4 ›` in place).
     4. Resume waiting for final Submit.
5. **Record feedback:** `node tools/gate.mjs record <gateId>`.
   Optionally run `node tools/triage.mjs <gateId>` (advisory D31 sorting when `decisions.enabled`).
6. **Sort every note and write verdicts:**
   Sort each sentence by kind (preference, domain fact, product decision, cut, answer to a question)
   and D31 level (1–7).
   - Domain facts & changed assumptions → update `brief/frame.md` Changes table + rewrite brief in
     place ("Late context" below).
   - Decisions & answers → add numbered entries to `brief/decisions.md` (a question left blank,
     or "you decide" in the owner's words = orchestrator makes the call and notes
     `(orchestrator's call)`; "explore both" in their words = add to `stages/gates/<gateId>.axes.json`
     so `build-sculpt` wires it as a live variation slot!).
   - Lower-level notes (e.g., wording or visual polish noted during F0/sculpt) → park in
     `stages/gates/parked.md` under their D31 level so Phase 4 (`polish-F3`) applies them.
   - Write `stages/gates/<gateId>.verdicts.json` (`{ "<dir>": "keep|nudge|scrap", "<dir>::<part>": "keep|drop", "<dir>::slot:<slotId>": "<variantId>" }`) from the owner's words, then run
     `node tools/gate.mjs record <gateId>` again so `unsorted` is empty and `<dir>::slot:<slotId>`
     entries are persisted into `slot_verdicts` inside `stages/gates/<gateId>.json`.
7. **Write grafts & axes (when moving to `sculpt` or `harden`):**
   - `stages/gates/<gateId>.grafts.json`: `{ "<kept id>": [{ "from": "<id>", "part": "…", "where": "…" }] }`
     from kept parts of scrapped directions and synthesizer grafts.
   - After Gate 1, write `stages/gates/gate-1.axes.json` — a JSON array of 2–5 open design tensions
     (`"both"` answers + `synthesis.json` `open_axes` + `areas.json` splits) to wire as live
     `data-var-slot` axes inside Phase 2 (`sculpt`):
     ```json
     [
       {
         "id": "axis-slug",
         "label": "Short axis name",
         "question": "Design tension to compare live in sculpt",
         "options": [
           { "id": "opt-a", "label": "Short label", "summary": "How option A works" },
           { "id": "opt-b", "label": "Short label", "summary": "How option B works" }
         ]
       }
     ]
     ```
8. **Log the gate** in `log.md`.

### Late context

When a gate note, answer, or external fact changes what the brief says:
1. Append a row to the Changes table in `brief/frame.md`.
2. Classify impact: additive (write into brief), touches an assumption (flip status), contradicts a
   confirmed decision (ask owner), or changes the core problem (pause and offer to re-frame).
3. Rewrite contradicting text in place so agents never read stale claims.

## 2. The five phases

Read only the file for the phase `node tools/check.mjs` names:

| Phase | Stage | File |
|---|---|---|
| 0 | Framing probes & light paradigm scout / cache | [runbook/0-probes.md](runbook/0-probes.md) |
| 1 | F0: wide concept divergence → Gate 1 | [runbook/1-F0.md](runbook/1-F0.md) |
| 2 | Deep decision scout + Sculpt (interactive backbones + swappable axes) → Gate 2 | [runbook/2-sculpt.md](runbook/2-sculpt.md) |
| 3 | Harden the ONE winner (subtract, full spec, 3 data profiles, grouped walks, interrogate, auto fix-defects, optional reality check) | [runbook/3-harden.md](runbook/3-harden.md) |
| 4 | Visual direction micro-gate → Port + Parallel hi-fi polish takes → Gate 3 & Handoff | [runbook/4-finish.md](runbook/4-finish.md) |

## 3. Troubleshooting

| Problem | Fix |
|---|---|
| `check.mjs` fails session guard check | Quit Claude Code, `cd` into the lab folder, restart `claude`, and re-run `/design-lab-v2:run`. |
| Claude task hit turn cap with no output | Run `node tools/jobs.mjs verify <runFile>` and run the retry file it writes. |
| Non-Claude CLI job failed or timed out | Read `<out>.log`, fix adapter/auth, run `node tools/families.mjs test <family>`, then re-run `family-batch.mjs`. |
| Walker browser session left running | `node tools/walker.mjs <session> stop` (or wait 15m idle timeout). |
| Guard blocked a needed external path | Add the path to `lab.json` `guard.read_allow` for that step only (`design_system.source` or `product_repo`), then remove it afterward. |
| The owner wants the board on their phone | `node tools/board.mjs --share` (needs `cloudflared`) prints a link with a key in it. Only when they ask: anyone with the link can read the gates and leave notes. It ends with the server. |
| Board cannot save | Restart `node tools/board.mjs` (`preview_start "board"`). Unsaved notes stay in the browser until reconnected. |
