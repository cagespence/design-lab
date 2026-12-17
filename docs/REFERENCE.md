# Reference

Details for people running or changing the lab. The [README](../README.md) has the overview.

## How the loop runs

```
frame (assume → confirm) → brief → scout references → calibrate judges → F0 theses (16) → gate
      → F1 lo-fi storyboards (~6) → taste check → gate
      → F2 clickable prototypes (~3) + persona walks + interrogation → taste check → gate
      → [combine round · flow matrix · best-of] → F3 hi-fi, polished against rival products → final gate
```

**Frame first.** The intake reads what you have and writes the brief. If the subject exists today, an agent first describes it as capabilities and system context (what it can do, what it touches, what its terms mean) and leaves out how its screens look. Directions can then design past today's screens and still fit the system.

**Fidelity rises one stage at a time.** Each stage costs more than the one before, so it only builds what you kept:

| Stage | What gets made | What checks it |
|---|---|---|
| F0 | A thesis and a grayscale sketch per direction | A blind council of judges |
| F1 | Grayscale storyboards of every scenario | Council, taste check |
| F2 | Clickable prototypes in a neutral kit | Council, persona walks, interrogation, taste check |
| F3 | Hi-fi in your design system, polished against rival products | Council, final gate |

**Fail-fast eval funnel.** Checks layer from cheapest deterministic checks to human taste:
- **Tier 0 (always on):** `capture.mjs` flags unlabeled controls, unreadable contrast and horizontal/clipped `overflow` in `qa.json`; `jobs.mjs walks` skips prototypes with unfixed `qa.json` (`--force` overrides); `walker.mjs` flags dead clicks and stuck loops.
- **Tier 1 (opt-in, orchestrator-only):** `lab.json` `decisions.enabled: true` turns on fast System 1 decision tools (`decide.mjs`, `screen-gate.mjs`, `taste.mjs screen`, `triage.mjs`). They start in `shadow` mode by default—logging findings without blocking—so you calibrate agreement against councils and owner gates (`screen-gate.mjs compare`) before promoting `decisions.mode` to `gate`.
- **Tier 2:** scoped persona walks, interrogation, taste check and blind multi-family councils.
- **Tier 3:** the owner gate. Taste decides; nothing synthetic outvotes you.

**Empirical reference scouting.** Scouts research decision-first across direct products, cross-domain tools, open-source UI primitives and WAI-ARIA patterns—measuring live pages with `shoot.mjs --measure` and synthesizing conventions, splits, outliers and gaps instead of browsing aimlessly.

**Gates are where you decide.** The board renders F0 sketches and F1 storyboards as live HTML/CSS (with sharp zoom and real DOM element picking) alongside clickable F2/F3 prototypes, shows your hero scenarios first, keeps defects apart from design problems, and only asks questions that need you. You keep, drop or nudge directions, keep or drop their parts, and write notes in your own words—either silently by drawing marks and typing, or hands-free with the optional local **Talk** toggle (point and narrate using local MLX Whisper + Silero VAD, with an explicit **Clean up** button to merge pauses and fix mishearings). When you mark a component with **Variations** (F1–F3) and click **Request variations**, an in-gate micro-round builds 3 contrasting options beside the verbatim original (`4` total) and refreshes your open gate live via SSE—so you can flip through variations in place (`‹ 2/4 ›`, `[` / `]`), test shared chrome globally across screens, and leave notes on what you like before submitting once. Those notes and picks steer every build that follows.

**Councils are blind and mixed.** Judges score artifacts labeled A, B, C… with no idea who made them. They're calibrated against your picks before the run. With several model families on, each council has seats from every family, and the board shows where they split and how much each family favors its own work.

**Tracks size the loop to the bet.** The intake picks one from where the idea came from and what's at stake:
- **full:** the whole loop;
- **standard:** 8 lenses, short calibration, single-round F0 council, no noise council;
- **quick:** 4 lenses, short calibration, single-round F0 council, no F1.

**Agents are isolated.** A guard hook in each lab stops every lab agent from reading or writing outside the lab and from using a shared browser. Judges, walkers and builders run as agent types with fixed tools. See [Isolation](#isolation).

Each lab is a plain folder with its own `CLAUDE.md`, `RUNBOOK.md`, tools and prompts. It keeps working without the plugin, and you can commit it and share it on its own.

## Philosophy

**Taste decides.** The lab is built for one person with taste, not a committee. People often don't know what they want until you show it to them, so the loop shows you real work and you choose. Nothing synthetic outvotes you.

**Synthetic checks find what's broken, not what's good.** Councils, persona walks and interrogation are good at catching dead ends, numbers that don't add up, data a viewer shouldn't see, and rules the brief set. As proxies for taste they're poor: in the first real run, calibrated judges agreed with the owner's picks about as often as chance. So the loop fixes defects without asking you, and leaves taste to you.

**First principles, from people.** Directions start from the people in the brief, their jobs and their scenarios, never from the current product's screens. Agents in a lab never see the product.

**Assume, then confirm.** Nobody has all the context up front. The intake makes its best call on everything and asks you only what would change the design. Late context is normal: every gate can add facts and decisions to the brief.

**Your attention is the budget.** Reviewing many directions at rising fidelity is hard work. The loop spends agents to save your focus: it fixes defects before you see them, shows hero scenarios first, and puts questions next to the work they're about.

**Taste lives in the work.** Taste is hard to put into words, so the lab keeps it as judgements on real artifacts. These are the screens and parts you kept and dropped, with your words as captions. Builders look at them, and they carry into your next lab.

**Implementation is a separate step.** The lab ends at a prototype that serves as the spec, with an optional `<500-word` high-trust handoff (`node tools/jobs.mjs handoff <id> --from <stage>`) for a coding agent. Production code, accessibility audits and launch come after it.

[PROCESS.md](../plugins/design-lab/engine/template/PROCESS.md) explains each part in depth, and what the first real run taught. [RUNBOOK.md](../plugins/design-lab/engine/template/RUNBOOK.md) is the orchestrator's step-by-step guide.

## What a lab holds

| Path | What it is | Who changes it |
|---|---|---|
| `lab.json` | Name, track and entry point, viewports, hero scenarios, first-class surfaces, edge cases, model families, councils, stage sizes, optional `decisions`, guard | You and the orchestrator |
| `brief/` | The frame (problem, jobs, goals, non-goals, constraints, assumptions, changes), the system context, the spec with reading rules, the people and scenarios, and your decisions from gates | You and the orchestrator |
| `taste.md` | Your notes from every gate, verbatim. Builders read it; judges never do | The orchestrator |
| `taste/` | Your judgements as exemplars: the screens and parts you kept and let go, with your words. `taste/library/` holds those from your other labs | `tools/taste.mjs` |
| `seats/`, `lenses.json` | Judge personas, and the 16 F0 forcing lenses, adapted to the subject | Intake, then calibration |
| `references/` | Screens from other products, per area | Scouts |
| `data/sample-data.json` | The realistic data every artifact uses | Intake |
| `stages/` | Every direction, capture, council, gate record and run file | The loop |
| `log.md` | One row per run; how a new session resumes | The orchestrator |
| `tools/`, `prompts/`, `workflows/`, `board/`, `.claude/settings.json`, `RUNBOOK.md`, … | The engine | `lab.mjs upgrade` |

`node tools/check.mjs` shows what's missing and the next step at any time.

## Cost and time

A full run is a few hundred agent runs: about 16 generators, 5 judges per council round, around 60 persona walks per prototype stage, and the builders. Most wall time is spent waiting on your gates. The quick track is a fraction of that. Jobs for the other families run in the background while Claude runs, and `--family <name>` moves work to another family when Claude usage runs high.

## Model families

Claude always runs: it orchestrates, and it does every step that needs a browser. Turn on other families in `lab.json`:

```json
"families": { "claude": true, "codex": true, "gemini": true }
```

`true` uses the built-in adapter: `codex` runs the Codex CLI, and `gemini` runs Google's Antigravity CLI (`agy`) pinned to a Gemini model. Sign in to agy once by running `agy`. Its sandbox only limits shell commands, so each lab ships `.agents/hooks.json`, which runs the lab's guard before every agy tool call. An object overrides its fields, for example `"gemini": { "model": "<model id>", "concurrency": 2 }`, and `false` turns a family off. Any other CLI that can run one prompt headless can be a family. Give it:
- a `command`;
- the arguments for a read-only `judge` run, and for a `work` run that writes in its folder;
- how it returns its answer.

The adapter notes at the top of `tools/lib.mjs` list the fields. Then check it with `node tools/families.mjs test`.

Work spreads across every family that's on. F0 lenses and F1 builders take turns, and judges sit on the family whose picks agreed with yours at calibration.

## Decision models (optional)

Fast System 1 decision checks (`screen-gate.mjs`, `taste.mjs screen`, `triage.mjs`) are off by default and need no extra packages. To turn them on in a lab:

```json
"decisions": { "enabled": true, "mode": "shadow", "providers": "auto" }
```

Provide `JEV_TOKEN` (TypeSafe Jev) and/or `GEMINI_API_KEY` (Gemini Decision 2) via environment variables or macOS Keychain (`security add-generic-password -a "$USER" -s "JEV_TOKEN" -w "..."`), then run `node tools/decide.mjs status` and `node tools/decide.mjs test`. Start in `shadow` mode and check `node tools/screen-gate.mjs compare <directionDir>` before switching `mode` to `"gate"`. `triage.mjs` is always advisory and never writes `verdicts.json`.

## Isolation

A lab designs from first principles, so its agents must not see the product or each other's work in a shared browser, and must not leave files outside the lab. The prompts ask for this, and two things enforce it:

- **The guard.** `tools/guard.mjs` is a PreToolUse hook in the lab's `.claude/settings.json`. It applies to every subagent and workflow agent, never to the orchestrator. It refuses:
  - reads and writes outside the lab;
  - writes to the brief, taste, seats, prompts and tools;
  - the shared browser, Chrome and computer-use tools;
  - Bash commands that name paths outside the lab;
  - macOS Keychain commands and the orchestrator-only decision scripts (`decide.mjs`, `screen-gate.mjs`, `triage.mjs`, `taste.mjs screen`).

  `lab.json` `guard` can allow extra read paths, or turn the guard off for one step. The guard loads only when Claude Code starts in the lab folder. Codex runs in its own sandbox. agy (the Gemini family) gets the same guard through the lab's `.agents/hooks.json`, and a judge there writes nothing.
- **Agent types.** Judges, walkers and builders run as `design-lab:judge`, `design-lab:walker` and `design-lab:builder` (`plugins/design-lab/agents/`). Their frontmatter sets their tools and model:
  - judges read and write but have no shell;
  - walkers drive prototypes only through the lab's own headless browser;
  - none of them has a browser pane.

## Taste library

The taste library lives in `~/.design-lab/taste` (or `$DESIGN_LAB_TASTE`, or `taste_library` in `lab.json`). It has one folder per lab. `taste.mjs export` writes it after each gate, and `taste.mjs import` reads it when a new lab starts.

## Without the plugin

From a copy of [this repository](https://github.com/cagespence/design-lab):

```bash
git clone https://github.com/cagespence/design-lab
node design-lab/plugins/design-lab/engine/bin/lab.mjs init ~/my-checkout-lab --name "Checkout"
cd ~/my-checkout-lab && npm install && node tools/check.mjs
```

Next:
1. Fill in `lab.json` and `brief/`.
2. Set `"claude_agents": null` in `lab.json`, since the agent types come with the plugin.
3. Ask Claude Code in that folder to follow `RUNBOOK.md`.

## Upgrading a lab

```bash
node <plugin>/engine/bin/lab.mjs upgrade ~/my-checkout-lab --dry-run
node <plugin>/engine/bin/lab.mjs upgrade ~/my-checkout-lab
```

`<plugin>` is the plugin's folder, or your copy of `plugins/design-lab`. Engine files the lab changed are backed up to `.engine-backup/` before they're replaced. Lab-owned files (brief, seats, stages, taste, log) are never touched.

## Repository layout

```
.claude-plugin/marketplace.json      this repo as a plugin marketplace
board-app/                           local gate board source (built into template/board/app/)
plugins/design-lab/
  .claude-plugin/plugin.json
  skills/new|run|report/SKILL.md     intake, orchestrator, flow matrix and best-of
  agents/judge|walker|builder.md     agent types with their tools and model
  engine/
    bin/lab.mjs                      doctor, init and upgrade a lab
    template/                        copied into every lab
    library/                         seats and lenses copied at init
test/smoke.mjs                       end-to-end test of the tools on a throwaway lab
```

Run the tests with `node test/smoke.mjs`. They need Playwright: set `PLAYWRIGHT_FROM` to a `package.json` that depends on it, or run `npm install` in `test/`.
