---
name: new
description: Start a new design lab. Reads what the owner already has (docs, a repo, research), drafts the problem frame with its assumptions, has the owner confirm or correct them, picks a track from where the idea came from and what's at stake, then creates the lab folder with its brief (frame, capabilities, people, scenarios, decisions), lab.json, judge seats, F0 lenses, reference areas and sample data, ready for the design-lab run skill. Use when someone wants to design a product experience from first principles with a multi-agent loop, or says "new design lab".
---

# New design lab

You set up one design lab with the owner. A lab is a self-contained folder where many agents
design one product experience from first principles (see the engine's PROCESS.md). Your job is the
first diamond: understand the problem well enough that a hundred agents who never see the product
can design from it, and set the loop's size to fit the bet.

The engine lives at `${CLAUDE_PLUGIN_ROOT}/engine`. Read `${CLAUDE_PLUGIN_ROOT}/engine/template/PROCESS.md`
and `${CLAUDE_PLUGIN_ROOT}/engine/template/AGENTS.md` before you start, so you know what the brief
is for.

**How you work with the owner: assume, then confirm.** Don't interview with open questions. Read
everything first, draft the whole frame yourself, and fill every gap with your best call. Then put
your calls to the owner as statements they can accept with a "yes" or correct in a few words. Facts
are yours to find; decisions are the owner's to make. Nobody has all the context up front, and
that's fine: what you can't settle now becomes an open question, and the brief keeps changing at
every gate (RUNBOOK "Late context").

## 0. Check the machine

Run `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" doctor`. It checks Node 20 or later and a
Chromium that Playwright can launch. Playwright itself comes with the lab (`npm install` in it), so
"later" next to it is fine. If Node or Chromium is missing, tell the owner the fix it prints and
carry on with the frame: nothing before section 6 needs them.

## 1. Create the folder

1. In one message, ask what the lab designs (a sentence), where to create it, and what material
   exists: a spec, docs, a PRD, research, support tickets, screenshots, or the current product's
   repository. Default folder: `<short-name>-lab` next to the current repository, never inside a
   product repository, because agents in the lab must not see the product's code.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" init <dir> --name "<name>"`.
3. Work inside that folder from now on. Write only there, except for reading the owner's material.

## 2. Look before you ask

1. Read everything the owner pointed to. Their first message counts as answers already given:
   never ask again what it says.
2. **If the subject exists today** (a feature being redesigned, a product with a repository or
   docs), run the context extraction: one agent (the Agent tool) with
   `<lab>/prompts/extract-context.md`, `LAB` = the lab, `SOURCES` = what the owner pointed to,
   `SUBJECT`, and `OUT_DIR` = `<lab>/brief`. It writes `brief/context.md` (the system around the
   subject: what it touches, data, rules, vocabulary, history) and `brief/capabilities-draft.md`
   (what it is, its concepts defined, and what it can do, with no screen words). This is how the lab designs past today's screens while
   still fitting the system. Read both when it finishes.
3. **The owner's taste from earlier labs:** run `node tools/taste.mjs import`. If it finds other
   labs in the taste library, their exemplars go to `taste/library/`, and calibration can reuse
   the owner's earlier picks.
4. Look up any fact you need yourself, with subagents if it's slow. Only decisions go to the owner.

## 3. Draft the whole frame

Write every file below in one pass before asking anything. Where you don't know, decide, and mark
it as an assumption.

- **`brief/frame.md`** (the template explains every section):
  - the problem as one concrete story of today failing, plus "if we do nothing";
  - job stories ("When…, I want to…, so I can…");
  - goals and one anti-goal;
  - non-goals;
  - constraints, with build cost left out: directions may be north stars;
  - the assumptions table;
  - open questions.

  Each assumption is a claim that could be false, with its kind, how much it matters, its evidence
  and status `assumed`. Check the problem: if it names a solution ("add a dashboard"), ask what
  that solution is evidence of, and write that instead.
- **Entry point and stakes**, in `lab.json` `entry`:
  - The trigger: new product, new feature, an insider's insight, user feedback, a metric, a
    mandate, a competitor, new technology, or a redesign.
  - The stakes: how much it matters, and how hard it is to reverse.

  Pick the `track` from them:

  | Track | When to pick it |
  |---|---|
  | `full` | A new product, or a hard-to-reverse change to something core. |
  | `standard` | A new feature in a known area. |
  | `quick` | A focused change, a single insight, or one piece of feedback. |

  The trigger shapes the frame too:
  - **Feedback and insider insights:** a symptom, not a spec. Write the need behind the request
    as the problem, and the requested solution as one assumption.
  - **A mandate or a competitor:** turn the mandated solution into the outcome it is meant to
    reach.
  - **New technology:** start from a person's problem the technology could now solve.
- **Drafts of everything else** (section 5): people and scenarios, the spec from
  `capabilities-draft.md` if there is one, `lab.json`, and hero scenarios.

## 4. Confirm with the owner

1. **Play it back.** Send about 200 words: what you think the lab is for, who it serves, the
   problem, the track you picked and why. Name what the material told you, anything that
   conflicts, and any cheaper path you see. End with one line inviting corrections.
2. **Confirm in rounds.** Ask with AskUserQuestion, up to 4 items per round.
   - **What each item is.** A numbered assumption: "A3: I'm assuming X, because <source>. If
     wrong: <what changes>." The recommended option comes first, so "yes" accepts it. Add one or
     two real alternatives; the owner can always write their own.
   - **Which items to ask.** Only what would change what gets designed. Order them by
     importance × uncertainty.
   - **Rounds follow the dependency order.** Ask nothing whose prerequisite is still open:
     1. Problem and people first.
     2. Then goals, non-goals and constraints.
     3. Then scenarios, first-class surfaces and hero scenarios.
     4. Then setup.
   - **Blockers.** At most 3 items can block: ones that change scope or a no-go, where readings
     really differ and no sane default exists.
3. **After every answer,** update the file it touches at once:
   - **Status:** set `confirmed`, `corrected` or `invalidated`. Corrected text is in the owner's
     words.
   - **Stale text:** remove anything the answer contradicts.
   - **Changes log:** add a line to the Changes table.
4. **No blanket acceptance.** "Looks good" on a list confirms nothing. Say which items stay
   `assumed`; they stay visible in `frame.md`, where judges and builders treat them as calls,
   not rules.
5. **Match depth to the stakes.**
   - **Quick track:** one round, one line per section.
   - **Full track:** ask rather than default on anything high-importance with weak evidence.
   - **Never invent** regulations, metrics or research findings.
6. **Stop** when any of these is true:
   - no high-importance assumption is still unconfirmed;
   - every section is filled or holds a named open question;
   - the next question wouldn't change the frame;
   - the owner says "done".

   Leftovers go to Open questions, each with a revisit point. "Explore both at F0" is a fine one.
7. **Cold read.** Before handing over, give the brief to one fresh agent (the Agent tool, no
   context but the lab folder): "Could you design from this? What's ambiguous or missing?" Sort
   what it raises into three piles:
   - already answered: point to where;
   - your call: decide it, and mark it as an assumption;
   - the owner's: ask in one batched message.

## 5. Write the lab

Write these from the confirmed frame, in plain language. Keep the owner's words wherever you can.

### The brief

- **`brief/spec.md`.** Lay it out in this order:
  1. key concepts;
  2. numbered capability sections and lines ("3.2");
  3. limits;
  4. reading rules.

  Describe what must be possible, never what screens look like:
  - **No UI words:** tabs, banners, sidebars, modals, wizards, chips.
  - **No current layout:** don't describe how today's product is laid out. Directions must invent
    the structure.
  - **From `capabilities-draft.md`:** its Concepts become the Key concepts and its capability lines
    the starting point, then delete that file.
  - **Reading rules:** add one for everything a judge could read two ways.
- **`brief/people-and-scenarios.md`.** It holds the first-class surfaces, the people table, entry
  points, and the scenario table, in exactly the template's columns
  (`| # | Person | Entry | Goal | Success |`).
  - **How many scenarios:** 8 to 14 tasks, each traceable to a job story in `frame.md`.
  - **Each scenario:** a person, an entry point, a goal in their words, and a success condition
    someone could check on a screen.
  - **Coverage:** every person, every entry point and every first-class surface at least once,
    plus the hard ones.
  - **First-class surfaces:** what must be designed in from the start, never bolted on. Often the
    phone, an agent (inside the product, and from other clients through an API or MCP), a second
    language or offline use. Each gets an id, a name and a one-sentence definition a judge can
    score.
- **`brief/decisions.md`.** Keep the template. Add a numbered decision for anything the owner
  settled that a builder might otherwise get wrong.

### `lab.json`

Fill every key (see RUNBOOK.md section 10) and remove every TODO.

- **`track`, `entry`:** from section 3.
- **`stages`:** start from the track's numbers in `tools/lib.mjs` (`TRACKS`).
- **`owner_scenarios`:** the 3 or 4 hero scenarios the owner will review closely at every gate.
  These are the flows that carry the idea, plus the one the owner worries about most. The
  councils, walks and taste check cover the rest.
- **`viewports`:** default desktop 1440×900 and phone 390×844. Ask only if the subject suggests
  something else.
- **`references`:**
  - Use Mobbin if its tools are available.
  - Otherwise use public web pages (`web`), or a folder of the owner's screenshots (`folder`).
  - Agree 4 to 8 areas in `references/areas.json`. Frame each `question` as a concrete design
    decision to settle (not a topic or moodboard, e.g. "Should filters sit inline above the list
    or in a drawer, and how do shipped products handle zero matches?"), paired with a
    `calibration_question` ("Which screen settles … better?").
- **`design_system`:** a path to the product's tokens and primitive components, or `null`.
- **`families`:**
  - Claude always runs.
  - Check `codex --version` and `agy --version`, and ask whether the owner uses another agent
    CLI that runs one prompt headless. The Gemini family runs through Google's Antigravity CLI
    (`agy`), not the Gemini CLI. agy needs one interactive sign-in (run `agy` and log in with
    Google); until then headless runs fail with "Authentication required".
  - agy also serves Claude and GPT models, so the `gemini` family is pinned to a Gemini model
    (`gemini-4-neon` by default, with per-task `--effort`; `agy models` lists them). Keep it a
    `gemini-…` model, or the family quietly stops being Gemini.
  - Recommend turning on every one they have and are signed in to, and ask which model each uses.
  - A CLI without a built-in adapter needs `command`, `judge` and `work` (see `tools/lib.mjs`).
  - With Claude alone, councils can't measure own-family preference. Say so.
- **`decisions` (optional):** off by default (`"enabled": false`). Turns on Tier 1 System 1
  decision checks (`tools/decide.mjs`, `screen-gate.mjs`, `triage.mjs`, `taste.mjs screen`), run
  only by the orchestrator. Always start in `"mode": "shadow"` until `screen-gate.mjs compare`
  confirms agreement with council and owner gates; leave off unless provider credentials are
  configured (`node tools/decide.mjs status`).
- **Budget:** a full-track run is a few hundred agent runs over several days of wall time, mostly
  waiting on gates. The quick track is a fraction of that.

### Lenses, seats and data

- **`lenses.json`:**
  - **Rewrite each `force`** in the words of this subject, so a generator can act on it.
  - **Swap or turn off lenses:** replace a lens that can't apply with another of the same kind, or
    set `"off": true`.
  - **Keep pairs together:** the two lenses of each kind stay side by side. The standard and quick
    tracks take one of each kind first, and `jobs.mjs` gives lenses to the families in turn.
- **`seats/`:** the library ships eight seats plus a persona template:
  - **Always keep** `interface-designer`, `complexity-critic` and `content-designer`.
  - **Keep if they apply:**
    - `ai-native` when agents are in scope;
    - `trust` when people share, publish, see restricted data or rely on automation;
    - `viability` when the design affects what people pay for;
    - `accessibility` for F2. Accessibility mostly lands in implementation, but F2 should leave
      room for it.
  - **Rename or replace** `power-user` and `glance-reader` for this domain, and rewrite their sore
    spots.
  - **Add** one seat per important person the library doesn't cover, from
    `seats/_persona-template.md`.
  - **Delete** the seats you don't seat. Every seat file gets calibrated.
  - **Councils** in `lab.json`: 4 to 6 seats per stage (6 with three families, so each keeps two),
    with the domain seats at every stage.
- **`data/sample-data.json`:** follow `prompts/make-sample-data.md` yourself, or hand it to one
  agent with LAB and OUT_FILE. Check that it covers every scenario and edge case.
- **`taste.md`:** anything the owner said about what they like or dislike, verbatim.

## 6. Check and hand over

1. In the lab, run `npm install` (ask first if the owner hasn't approved installs), then
   `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/lab.mjs" doctor <lab>`.
   - If Chromium is missing for the lab's Playwright, run `npx playwright install chromium` there.
   - If the owner already has Playwright in another project, `lab.json` `playwright_from` can
     point to that project's `package.json` instead of installing.
2. Run `node tools/rubrics.mjs`, then `node tools/check.mjs`. Fix everything it lists.
3. Show the owner a short summary:
   - the problem (P1) and the track;
   - the assumptions still `assumed`, and the open questions;
   - the scenarios, with the hero ones marked;
   - the first-class surfaces and the councils;
   - what runs first.

   Ask them to read `brief/frame.md` and `brief/people-and-scenarios.md`: every judge scores
   against them.
4. Offer to commit the lab (it's its own git repository) and to start the loop with the
   `design-lab:run` skill. Recommend starting the loop in a new Claude Code session opened in the
   lab folder, so the lab's own CLAUDE.md is loaded.
