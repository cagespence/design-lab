# design-lab

A first-principles design loop for Claude Code. Many agents, from as many model families as you have
(Claude, plus Codex, Gemini or any other agent CLI), design one product experience in parallel.
Blind councils of judges score their work. You decide at every gate, from a board you can use on
your phone. Fidelity rises one stage at a time, so effort goes only to directions you kept.

```
frame (assume → confirm) → brief → scout references → calibrate judges → F0 theses (16) → gate
      → F1 lo-fi storyboards (~6) → taste check → gate
      → F2 clickable prototypes (~3) + persona walks + interrogation → taste check → gate
      → [combine round · flow matrix · best-of] → F3 hi-fi, polished against rival products → final gate
```

The owner's taste decides; the agents generate, test and check. The intake reads what you already
have, drafts the problem frame and its assumptions, and asks you to confirm or correct them. It
also picks a track from where the idea came from and what's at stake:
- **full:** the whole loop above;
- **standard:** 8 lenses, no noise council;
- **quick:** 4 lenses, no F1.

At each gate you see your hero scenarios first, keep or drop parts, and answer only what needs
you. A taste check holds every build to what you already said, and your judgements carry into
your next lab through a taste library.

It's packaged two ways:

- **A Claude Code plugin** (`plugins/design-lab/`) with three skills: `new` (intake interview and
  lab setup), `run` (the orchestrator) and `report` (flow matrix and best-of prototype).
- **An engine** (`plugins/design-lab/engine/`) that `new` copies into each lab. A lab is a plain
  folder with its own `CLAUDE.md`, `RUNBOOK.md`, tools and prompts, so it keeps working without the
  plugin, and can be committed and shared on its own.

[PROCESS.md](plugins/design-lab/engine/template/PROCESS.md) explains why the loop has this shape
and what its first real run taught. [RUNBOOK.md](plugins/design-lab/engine/template/RUNBOOK.md) is
the orchestrator's step-by-step guide.

## Requirements

| Need | Why |
|---|---|
| Claude Code with the Workflow tool | Runs up to 10 Claude agents per step. |
| Node.js 20 or later | Every lab tool is a Node script with no dependencies except Playwright. |
| Chromium | Captures frames, drives prototypes for persona walks, builds contact sheets. Playwright comes with the lab's `npm install`; if Chromium is missing, `npx playwright install chromium` in the lab. |
| A claude.ai account with Artifacts | The gate board is a private artifact with a small database for your decisions. |
| macOS `sips`, or ImageMagick `convert` | Re-encodes board images as JPEG. |
| Optional: other model CLIs, signed in | Each one is another model family: the Codex CLI (`codex`) and the Gemini CLI (`gemini`) have built-in adapters, and any CLI that runs one prompt headless can be added in `lab.json`. Without one, every task runs on Claude, and you lose the cross-family checks. |
| Optional: the Mobbin connector | A reference source. Without it, scouts screenshot public pages or index your own screenshots. |
| Optional: push notifications (Remote Control) | Gate pings reach your phone. |

## Install

In Claude Code, add this repository as a plugin marketplace and install the plugin. Nothing to clone:

```
/plugin marketplace add <owner>/design-lab
/plugin install design-lab@design-lab
```

The machine needs Node 20 or later and Chromium. `/design-lab:new` checks both first
(`lab.mjs doctor`); Playwright comes with each lab's `npm install`.

Start a lab with `/design-lab:new`. It reads what you already have, drafts the frame, asks you to
confirm it, creates the lab folder, and checks it. Then open Claude Code in the lab folder and run
`/design-lab:run`. Run it again after each gate, or whenever you come back. Opening it in the lab
folder matters: the lab's `.claude/settings.json` holds the isolation guard (see "Isolation").

Without the plugin, from a copy of this repository:

```bash
node design-lab/plugins/design-lab/engine/bin/lab.mjs init ~/my-checkout-lab --name "Checkout"
cd ~/my-checkout-lab && npm install && node tools/check.mjs
```

Fill in `lab.json` and `brief/`, set `"claude_agents": null` in `lab.json` (the judge, walker and
builder agent types come with the plugin), then ask Claude Code in that folder to follow
`RUNBOOK.md`.

## What a lab holds

| Path | What it is | Who changes it |
|---|---|---|
| `lab.json` | Name, track and entry point, viewports, hero scenarios, first-class surfaces, edge cases, model families, councils, stage sizes | You and the orchestrator |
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

## Upgrading a lab

```bash
node ~/design-lab/plugins/design-lab/engine/bin/lab.mjs upgrade ~/my-checkout-lab --dry-run
node ~/design-lab/plugins/design-lab/engine/bin/lab.mjs upgrade ~/my-checkout-lab
```

Engine files the lab changed are backed up to `.engine-backup/` before they're replaced. Lab-owned
files (brief, seats, stages, taste, log) are never touched.

## Cost and time

A full run is a few hundred agent runs: about 16 generators, 5 judges per council round, ~60
persona walks per prototype stage, and the builders. Most wall time is waiting on your gates. Each
step's jobs for the other families run in the background while Claude runs, and `--family <name>`
moves work to another family when Claude usage runs high.

## Model families

Claude always runs: it orchestrates, and it does every step that needs a browser. Turn on other
families in `lab.json`:

```json
"families": { "claude": true, "codex": true, "gemini": true }
```

`true` uses the built-in adapter (`codex`, `gemini`), an object overrides its fields, for example
`"gemini": { "model": "<model id>", "concurrency": 2 }`, and `false` turns a family off. Any other CLI that can
run one prompt headless can be a family: give it a `command`, the arguments for a read-only `judge`
run and for a `work` run that writes in its folder, and how it returns its answer. The adapter
notes at the top of `tools/lib.mjs` list the fields. Then check it:

```bash
node tools/families.mjs test
```

Work spreads across every family that's on: F0 lenses and F1 builders take turns, judges sit on the
family whose picks agreed with yours at calibration, and councils keep seats from every family so
the board can show each family's scores, where they split, and how much each favors its own work.

## Isolation

A lab designs from first principles, so its agents must not see the product, each other's work in a
shared browser, or leave files outside the lab. Two things enforce that, not just the prompts:

- **The guard.** `tools/guard.mjs` is a PreToolUse hook in the lab's `.claude/settings.json`. For
  every subagent and workflow agent (never the orchestrator) it refuses reads and writes outside
  the lab, writes to the brief, taste, seats, prompts and tools, and the shared browser, Chrome and
  computer-use tools. Bash commands are checked for paths outside the lab. `lab.json` `guard` can
  allow extra read paths or turn it off for one step. It loads only when Claude Code starts in the
  lab folder. The other families' CLIs run in their own sandboxes instead.
- **Agent types.** Judges, walkers and builders run as `design-lab:judge`, `design-lab:walker` and
  `design-lab:builder` (`plugins/design-lab/agents/`). Their frontmatter sets their tools and model:
  judges read and write but have no shell; walkers drive prototypes only through the lab's own
  headless browser; none has a browser pane.

## Repository layout

```
.claude-plugin/marketplace.json      this repo as a plugin marketplace
plugins/design-lab/
  .claude-plugin/plugin.json
  skills/new|run|report/SKILL.md
  agents/judge|walker|builder.md     agent types with their tools and model
  engine/
    bin/lab.mjs                      doctor, init and upgrade a lab
    template/                        copied into every lab
    library/                         seats and lenses copied at init
test/smoke.mjs                       end-to-end test of the tools on a throwaway lab
```

The taste library lives in `~/.design-lab/taste` (or `$DESIGN_LAB_TASTE`, or `taste_library` in
`lab.json`): one folder per lab, written by `taste.mjs export` after each gate and read by
`taste.mjs import` when a new lab starts.

Run the tests with `node test/smoke.mjs`. It needs Playwright; set `PLAYWRIGHT_FROM` to a
`package.json` that depends on it, or run `npm install` in `test/`.
