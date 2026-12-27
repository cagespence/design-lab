# design-lab Reference

Details for people running or modifying `design-lab`. See [README.md](../README.md) for the
overview and [PROCESS.md](../plugins/design-lab/engine/template/PROCESS.md) for the design
philosophy.

## The loop

```
Phase 0  Brief (assume → confirm), 3–4 framing probes, light scout
Phase 1  Ideas: a fleet writes 12–36, four are drawn → you react → four more → you pick        (gate-1)
Phase 2  The first clickable prototype of the pick
Phase 3  Live rounds: each note is heard, built and shown in place. Flow approved → design system  (gate-live)
Phase 4  Take away → build the remaining screens → one click-through → you sign off             (gate-final)
Phase 5  Handoff: prototype, decisions with reasons, bugs that can wait
```

The files, commands and board API behind phases 1, 3 and 4 are in [LIVE.md](LIVE.md).

### Tracks (`lab.json` `track`)

| Track | Probes | Ideas written | Drawn first | Drawn next |
|---|---:|---:|---:|---:|
| `full` | yes (4) | 36 | 4 | 4 |
| `standard` | yes (4) | 24 | 4 | 4 |
| `quick` | skip | 12 | 4 | only if asked for |

### Settings for the live rounds (`lab.json` `live`)

| Setting | Default | What it does |
|---|---:|---|
| `settle_seconds` | 4 | How long a note must sit still before it is read |
| `fresh_eyes_every` | 3 | Rounds between looks from someone who has read only the brief |
| `options` | 2 | How many versions are built when you sound unsure |

`extras` (`visual_gate`, `polish_takes`, `rivals`) are off. What else is in the box, and when it's worth it, is in the
lab's `runbook/extras.md`.

## Evaluation & Craft Floor (zero numeric scoring)

`design-lab` removes judge calibration, 1–10 rubrics, Borda counts, Round-2 deliberation, noise
floors, and subjective exemplar loops. Instead:

- **Tier 0 — Always-on deterministic floor inside `capture.mjs`:**
  - `captures/qa.json`: missing labels, contrast < 2:1, horizontal page overflow, clipped text.
  - `captures/craft-dom.json` (`tools/craft-dom.mjs`): on-screen instructions, keyboard legends,
    long labels (>3 words), word budgets, nested boxes-in-boxes, mixed sibling control heights,
    numbered references, build vocabulary, and timestamps (unless exempted). Because `capture.mjs`
    runs inside the builder's turn with zero secrets, builders clear deterministic craft issues on
    pass 1.
  - Multi-profile capture (`--profiles`): tests `typical`, `empty`, and `stress` data profiles
    exposed via `window.gateDataProfiles()` / `window.gateSetDataProfile(name)`.
- **Tier 1 — Silent craft check (orchestrator-only):**
  - `tools/craft.mjs`: combines `craft-dom.mjs` with optional Jev element checks
    (`decisions.enabled: true`) and enforces active `lab.json` `craft.rules` (`no_system_talk`,
    `no_history_on_work_surface`, `no_scores_shown`), honoring per-direction `craft_exemptions` from
    `lenses.json` / `meta.json`. The owner's own rules (`stages/rules.json`) that can be measured are checked
    here too and can't be exempted. Fixed silently: by the builder in a live round (changed screens only, one
    fix), by `jobs.mjs craft-fix` elsewhere (max 2 rounds). False alarms aren't raised again.
- **Tier 2 — One check, and extras on request:**
  - `prompts/audit.md`: pass/fail brief, reading-rule, decision, first-class & edge-case coverage.
  - `prompts/critic.md`: 2–3 sharply opinionated critics (`critics/*.md`) writing 3–5 concrete
    challenges per direction—no numbers.
  - `prompts/synthesize.md`: clusters mental models, names each direction's core bet & trade-off,
    extracts clickable `parts` + regions, folds defects, surfaces product questions and `open_axes`.
  - Before sign-off: one click-through of every scenario by an agent that hasn't seen the design
    (`jobs.mjs one-check harden`), `jobs.mjs fix-defects harden` for what would change the owner's mind, and
    `jobs.mjs bugs harden` for the rest. The audit, critics, synthesis, persona walks and interrogation are extras.
- **Tier 3 — The owner, on the local board (`tools/board.mjs`):**
  - At a live gate the board says whether the lab is listening. Each note shows what the lab heard, where it has got
    to, what changed, before and after, and a way to undo it or say "that's not what I meant". The owner's rules and
    every round are listed, and each can be taken back. Options are flipped in place on the same screen.
  - Renders live HTML sketches (`Probes`, `F0`, `visual`), clickable prototypes (`sculpt`, `harden`,
    `F3`), scenario-by-scenario comparison (`Across`), in-place `data-var-slot` variation flipping
    (`[` / `]`) with live SSE mid-gate `Request variations`, live data-profile toggling
    (`typical` / `empty` / `stress`) on hardened/F3 prototypes, comment mode (or ⌥-click any time)
    with DOM element picking, and optional local voice review (`Talk` via MLX Whisper + Silero VAD; when it stops, `claude -p` tidies the new notes' words, with Undo).
  - Scenario gates open on a **canvas**: every direction's frames in rows, by scenario or by
    direction. Click a frame to move in, arrows to walk the flow or compare directions, `Enter` to run
    the prototype from there, `Esc` to go back out. The **View** menu holds the ways to look (canvas by scenario, canvas by
    direction, or a grid with one tile per scenario) and which directions and scenarios show.
  - **Few controls, in the same places on every view.** Top left says where you are: the design, whose
    menu has the other designs, the side-by-side view and the idea behind it; then the scenario, which
    opens to the whole story. Top right has Agents, Notes and Submit. Bottom centre has **Comment** and
    **Talk**, with this view's own menu on either side: **Variations** and **Screens** (with start over)
    on a prototype, **View** and zoom on the canvas.
  - **Told once, then on request.** A gate opens with its ask, and a scenario with what the person wants.
    Both leave on the first press. The gate's name and the scenario's name open them again.
  - Changing direction, or between prototype and frames, keeps the screen you were on when the other
    side has it, and says so when it doesn't.
  - **Talking never aims itself.** Words go to one running note on the scenario in view, wherever the
    mouse is. A note opened on something (Comment, ⌥-click, a variation's note button) or a field with
    the caret in it takes the words while it is open. It closes itself once the remark is over: something
    was said, it has been quiet for two seconds, and the mouse has left it.
  - **A pin stays with what it was made on**, by what that says and not only where it was. When that is
    gone, so is the pin; the note stays in the list.
  - **Questions** are answered in words. One left blank is the lab's call, written down as such.
  - **Agents' notes** (summary, critics, audit) are a list beside the design, the ones about the screen
    in view first and lettered on it (the owner's own notes are numbered). The owner agrees, disagrees or replies; `gate.mjs record` passes
    that on with the note it answers.
  - **Variations** are one list with every option a press away; `[` and `]` flip without it. A note can
    be on the option showing or on all of them (`about.slot_scope: "all"`).
  - **The words are short because agents are told how to write them**: titles, captions and descriptions
    have limits in `AGENTS.md` ("Words the owner reads"), and `gate.mjs build` lists what goes over. A
    scenario has a `Title` of 2–5 words, the last column of its table; labs without one show the person.
  - Keys: `V` use, `C` comment, `T` talk, `N` notes, `[` / `]` options, `←` / `→` previous and next.

## Key tools (`plugins/design-lab/engine/template/tools/`)

| Tool | Purpose |
|---|---|
| `pipeline.mjs` | Per-direction deterministic post-build runner (`capture` → `craft`) |
| `craft-dom.mjs` | Zero-secret deterministic DOM craft linter (shared by `capture.mjs` and `craft.mjs`) |
| `capture.mjs` | Headless Playwright frame/state capture + `qa.json` + `craft-dom.json` + slots + `--profiles` |
| `craft.mjs` | Tier 0 + optional Tier 1 Jev element craft check with per-lens `craft_exemptions` and `--dark` |
| `refs-cache.mjs` | Cross-lab reference library cache (`~/.design-lab/references` or `$DESIGN_LAB_REFS`) |
| `pack.mjs` | Builds review packs (contact sheets, key frames, `walks.md`, `slots.json`) for the critics and audit extras |
| `rivals.mjs` | Assembles light & dark rival benchmarks from `references/` for F3 visual polish |
| `live.mjs` / `live-core.mjs` | The live loop: listens for notes, names the next step, opens, checks and commits rounds, options, undo, rules, fresh eyes, and the hand-over to other tools |
| `ideas.mjs` | Collects the fleet's written ideas and checks the picker's choice of four |
| `captures.mjs` | Keeps a prototype's pictures valid when its folder is copied |
| `gate.mjs` | Builds `gate.json` from a stage folder (or a review), adds and refreshes directions in an open gate, records the pick |
| `words.mjs` | Finds titles, captions and descriptions on a gate that are too long, or use lab ids (run by `gate.mjs build`) |
| `board.mjs` | Local HTTP + SSE server for the Gate Board, prototypes, crops, variations, and local voice. `--network` also opens it to this computer's own network, with no key and without voice. `--share` also opens it through a throwaway Cloudflare tunnel, behind a key in the link, for a phone. Only when the owner asks: whoever has the link can read the gates and leave notes. Serves small copies of the captures (`/small/320/…`, `/small/960/…`, made with macOS's `sips` and kept in the system's temporary folder; elsewhere the capture itself), versioned addresses that browsers keep, and the page with its gate inside |
| `walker.mjs` | Private headless browser driver with `goto <hash>` and `profile <name>` for grouped persona walks |
| `walks-summary.mjs` | Aggregates grouped per-persona (and single-scenario) walk logs + dead-click counts |
| `jobs.mjs` | Generates Claude Workflow run files and multi-family CLI batch files + `verify` turn-cap checker |
| `family-batch.mjs` / `families.mjs` | Multi-family runner and probe for Codex, Gemini (`agy`), or custom CLIs |
| `guard.mjs` / `.agents/agy-guard.mjs` | Fail-closed PreToolUse isolation hooks + session verification |
| `check.mjs` | Setup checker (including guard session verification) and phase progress tracker |

## Multi-family builds everywhere

Turn on `codex` and/or `gemini` (`agy`, pinned to `gemini-4-neon`) in `lab.json` `families`.
Because `tools/pipeline.mjs` runs Playwright captures and craft checks outside CLI sandboxes, non-Claude
families write and draw ideas, build the first prototype and offer alternatives in live rounds, and can take the
extras too. In live rounds the one builder is Claude, because it stays open from round to round.

## Upgrading a lab

```bash
node plugins/design-lab/engine/bin/lab.mjs upgrade <lab>
```

Add `--dry-run` to see what would change. Version 1 is the tag
[`v0.7.0`](https://github.com/cagespence/design-lab/tree/v0.7.0). Its `report` skill isn't in version 2.

`lab.mjs upgrade <lab>` replaces the files the engine owns and keeps a copy of any the lab had changed in
`.engine-backup/`. What it does depends on the version in the lab's `.engine.json`:

| Lab | `upgrade` | `upgrade --to-v3` |
|---|---|---|
| Version 2 or 3 | The whole engine, in place. `lab.json` and every record stay. It prints where the lab carries on | Not needed |
| Version 1 | The gate board only (the board app and the tools it needs). `engine_version` stays; `board_version` is added | The whole engine and the critics, if gate 1 (F0) is recorded and no later gate is recorded or holds your notes. Later open gates move to `stages/v1-gates/` |

Where a version 2 lab carries on: with gate 1 recorded, it builds the prototype of the pick (or uses the one that's
there) and goes into live rounds; with gate 2 recorded, the kept prototype goes straight into live rounds; with gate 3
recorded, it's done.

A version 1 lab isn't moved by default because its gates are numbered differently, so `check.mjs` would name the wrong
next step. The `judge` agent is still in the plugin for these labs only. `--to-v2` still works as the old name.

## Isolation & guards

- `tools/guard.mjs` (Claude Code PreToolUse hook, `"onFailure": "block"`) and `.agents/agy-guard.mjs`
  (Antigravity CLI hook) fail closed, keep lab agents inside the lab, protect orchestrator files,
  keep the owner's rules and the live record in the tools' hands, and block Keychain and
  orchestrator-only scripts (`live.mjs`, `gate.mjs`, `jobs.mjs`, `craft.mjs` and the rest), while allowing builders to run local `capture.mjs` and
  `walker.mjs`.
- `check.mjs` verifies that the current Claude Code session loaded the guard hook before any agents
  run.
- Plugin agents (`design-lab:builder`, `design-lab:listener`, `design-lab:reviewer`, `design-lab:walker`) enforce
  tool sets and `maxTurns` caps, backed by `jobs.mjs verify`.
- `/design-lab:run` sets `disable-model-invocation: true` so multi-agent loops start only on
  explicit owner invocation.

## Running tests

```bash
# Engine: the whole loop on a throwaway lab, the live rounds, and the capture, craft, gate and guard tools
export PLAYWRIGHT_FROM=board-app/package.json
node test/smoke.mjs
node test/live.mjs
node test/live-tools.mjs

# Board app build & Playwright UI tests
cd board-app && npm run build && npm run test:canvas && npm run test:tools && npm run test:phone && npm run test:variations && npm run test:voice && npm run test:v2 && npm run test:live
```
