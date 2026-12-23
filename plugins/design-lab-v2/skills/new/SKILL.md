---
name: new
description: Start a new design-lab-v2 project. Reads existing material, drafts the problem frame and assumptions (assume then confirm), sets the track, creates multi-profile sample data (typical, empty, stress), configures craft rules and lenses with craft_exemptions, and readies Phase 0 framing probes so the owner sees concrete UI within minutes. Use when someone says "new design lab v2" or wants to design a product experience from first principles with the v2 loop.
---

# New design lab (v2)

You set up one `design-lab-v2` lab with the owner. Your job is the first diamond: frame the problem
so agents who never see today's product can design past it, configure the standing craft floor and
guards, and get to concrete UI probes fast.

The engine lives at `${CLAUDE_PLUGIN_ROOT}/engine`. Read `${CLAUDE_PLUGIN_ROOT}/engine/template/PROCESS.md`
and `${CLAUDE_PLUGIN_ROOT}/engine/template/AGENTS.md` first.

**Assume, then confirm.** Read everything first, draft the whole frame yourself, and present your
best calls as numbered assumptions the owner can accept with "yes" or correct in a few words. Facts
are yours to find; decisions are the owner's.

## 0. Check the machine

Run `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" doctor`. Node 20+ and Chromium are required
before captures run; Playwright installs inside the lab (`npm install`).

## 1. Create or reuse the folder

1. Check first whether the current working directory is **already an initialized lab** (both
   `lab.json` and `tools/check.mjs` exist here).
   - **If already inside an initialized lab:** skip `lab.mjs init` (do not run `init` on a non-empty
     lab folder). In one message, ask what the lab designs (if `lab.json` still has `TODO`s) and
     what existing material (`SOURCES`: spec, PRD, docs, tickets, screenshots, or the current
     product's repo path) to read, then work inside this folder.
   - **Otherwise:** in one message, ask what the lab designs (one sentence), where to create it
     (default: `<short-name>-lab-v2` next to the current repository, never inside a product repo),
     and what material exists (spec, PRD, docs, tickets, screenshots, or the current product's repo
     path). Then run `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" init <dir> --name "<name>"`
     and work inside that folder from now on.

## 2. Look before you ask

1. Read everything the owner pointed to. Never ask again what their message already states.
2. **If the subject exists today**, execute `prompts/extract-context.md` (`LAB`, `SOURCES`,
   `SUBJECT`, `OUT_DIR=<lab>/brief`) **directly in the main orchestrator turn — never delegate it to
   a subagent**. Inside an initialized lab session, `.claude/settings.json` loads `tools/guard.mjs`,
   which allows the main orchestrator turn while blocking subagents from reading external `SOURCES`
   outside the lab and from writing to `brief/`. Running extraction directly in the main turn writes
   `brief/context.md` and `brief/capabilities-draft.md` (capabilities & system constraints with zero
   UI/layout words). Also note the repo path for `lab.json` `product_repo` (used ONLY if the owner
   wants the optional Phase 3 Brownfield Reality Check after divergence).
3. Check the cross-lab reference cache: `node tools/refs-cache.mjs list`.

## 3. Draft the whole frame & pick the track

Write drafts of `brief/frame.md`, `brief/spec.md`, `brief/people-and-scenarios.md`, and `lab.json`
before asking questions:

| Track | When to pick it | Shape |
|---|---|---|
| `full` | New product or hard-to-reverse core change | Framing probes + 12 F0 lenses → 1–2 clickable sculpt backbones w/ axes → Harden 1 winner → Visual gate → 3 parallel hi-fi takes |
| `standard` | New feature in a known area | Framing probes + 8 F0 lenses → 1–2 clickable sculpt backbones w/ axes → Harden 1 winner → Visual gate → 2 parallel hi-fi takes |
| `quick` | Focused change or single insight | Skip probes, 4 F0 lenses → 1 sculpt backbone → Harden (hero walks) → Direct F3 port + 2 takes |

## 4. Confirm with the owner

1. **Play it back** (~200 words): problem (P1), people, track + why, conflicts found, and invite
   corrections.
2. **Confirm in rounds** (AskUserQuestion, up to 4 numbered assumptions per round, recommended option
   first, dependency order: problem/people → goals/non-goals/constraints → scenarios/first-class/hero
   scenarios → setup including `craft.content_note`, active `craft.rules`, model families, and
   `product_repo`).
3. Update files immediately after each answer (status `confirmed`/`corrected`/`invalidated`, remove
   stale text, append to `frame.md` Changes table). No blanket "looks good" acceptance.
4. **Cold read:** hand the lab folder to one fresh subagent: "Could you design from this? What's
   ambiguous, contradictory, or accidentally describing a screen layout?" Fix or batch any owner
   questions.

## 5. Finalize lab files

- **`brief/spec.md`**: Key concepts, numbered capabilities (`1.1`, `2.1`…), Limits, Reading rules.
  Zero UI words (no tabs, sidebars, modals, wizards, chips). Delete `capabilities-draft.md` once
  absorbed.
- **`brief/people-and-scenarios.md`**: First-class surfaces, People table, Entry points, 8–14
  numbered scenarios (`| # | Person | Entry | Goal | Success | Title |`). The title is what the owner
  sees on the board: 2–5 words, the job, starting with a verb. See "Words the owner reads" in
  `AGENTS.md`.
- **`lab.json`**: Remove every `TODO`. Set `track`, `owner_scenarios` (3–4 hero scenarios),
  `first_class`, `edge_cases`, `constraints`, `viewports`, `families` (check `codex --version` and
  `agy --version`; pin `gemini` to a `gemini-*` model), `references`, `design_system`,
  `product_repo`, `critics` (leave `[]` to use the track default), `stages.F3.polish_takes` (leave
  `null` to use the track default), `decisions` (off by default unless credentials ready), and
  `craft` (`product`, `audience`, `content_note`, standing `rules` switched off only when the brief
  needs them).
- **`lenses.json`**: Rewrite each `force` in this subject's words; verify `craft_exemptions` so no
  lens fights standing craft rules.
- **`references/areas.json`**: 3–6 concrete design decisions to settle (not moodboards).
- **`data/sample-data.json`**: Generate via `prompts/make-sample-data.md` — MUST include `profiles`
  (`typical`, `empty`, `stress`) plus mirrored top-level `typical` keys!

## 6. Check and hand over

1. Run `npm install` (with owner approval) and `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" doctor <lab>`.
2. Run `node tools/check.mjs` and fix every blocking item.
3. Show a crisp summary (P1, track, remaining `assumed` items, hero scenarios, enabled families, and
   Phase 0 next step). Offer to commit the lab repo. If this session was not started inside the lab
   folder, instruct the owner to start a new Claude Code session **inside the lab folder** (so
   `.claude/settings.json` loads the fail-closed guard) and run `/design-lab-v2:run`; if already
   started inside the lab folder with the guard active, they can run `/design-lab-v2:run` directly.
