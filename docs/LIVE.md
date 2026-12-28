# The live loop: contract

How version 3 of the loop fits together: folders, file formats, commands, the board's API, and who may
write what. Every part of the engine, the prompts and the board is built against this file. Change it
here first.

## 1. The loop

| Step | Gate id | Stage | What the owner does |
|---|---|---|---|
| Framing probes (optional) | `gate-0-probes` | `probes` | Says what the lab got wrong about the problem |
| First four, reactions, next four, pick | `gate-1` | `F0` | Reacts while it is open, asks for four more, picks one (**real gate 1**) |
| Live rounds | `gate-live` | `sculpt` | Talks; each note is heard, built and answered in place. Approves the flow, then the design system goes on |
| One check and sign-off | `gate-final` | `harden` | Signs off (**real gate 2**). Notes here still run as live rounds |
| Handoff | none | `handoff` | |

`gate-1`, `gate-live` and `gate-final` are **live gates**: notes are read as they land, and the lab
answers on the board. A live gate has a live state folder, `stages/live/<gateId>/`.

Older gate ids (`gate-2`, `gate-2b`, `gate-3a-visual`, `gate-3`) are no longer made. A version 2 lab that
has some recorded carries on from the furthest point reached: `gate-1` recorded means "picked" (the
backbone is built if `stages/sculpt/<id>` is missing); `gate-2` recorded means "picked and shaped" (its
kept direction goes into live rounds); `gate-3` recorded means done.

## 2. Folders

```
stages/ideas/<writer>.json          the fleet's text ideas (one file per writer)
stages/ideas/pool.json              all of them, ids given            (tools/ideas.mjs)
stages/ideas/chosen.json            the picker's grouping and choice  (one agent)
stages/F0/<f0-NN-slug>/             a drawn concept (as in version 2)
stages/sculpt/<id>/                 the prototype in live rounds: app/ states.json meta.json captures/
stages/harden/<id>/                 the full prototype for the one check: the same shape
stages/rules.json                   the owner's rules, lab-wide
stages/live/<gateId>/
  live.json                         the state of the live loop. Only live-core.mjs writes it
  listening.json                    heartbeat of `live.mjs wait`: { pid, at, until }
  record.md                         the record in words, written from live.json (for agents and handoff)
  heard/<n>.json                    a listener's output, before it is applied
  briefs/<n>.json                   what a listener or builder is handed: listen-<n>.json, r03.json, o1.json
  work/<targetId>/                  the builder's working copy. The owner never sees it
  rounds/r00/<targetId>/            a full snapshot after each round (r00: before the first)
  options/o1/<key>/                 a complete alternative copy (key: a, b, c)
  fresh/f1.json                     a fresh-eyes answer
```

A **target** is something the owner sees that rounds may change: `{ "id", "name", "dir" }`. At `gate-1`
the targets are the drawn concepts (`stages/F0/<id>`); at `gate-live` the one prototype
(`stages/sculpt/<id>`); at `gate-final` the full prototype (`stages/harden/<id>`).

**Who writes what.** The builder writes only in `work/<targetId>/`. A riffer writes only in its own
`options/<oid>/<key>/`. The listener writes only `heard/<n>.json`, fresh eyes only `fresh/<n>.json`.
Everything else under `stages/live/`, and `stages/rules.json`, belongs to the tools; `guard.mjs` refuses
agents. Targets' own folders are changed only by `live.mjs commit`, `undo`, `restore` and `choose`.

## 3. `stages/live/<gateId>/live.json`

```jsonc
{
  "format": 1,
  "gate": "gate-live",
  "mode": "ideas" | "rounds" | "final",
  "phase": "flow" | "look",           // rounds: "look" once the design system is on
  "flow_approved_at": null,           // the owner approved the flow
  "finish_asked_at": null,            // the owner pressed Finish: go to the one check
  "more_ideas": null,                 // ideas: { "asked_at", "done_at" } once the next four are asked for
  "revision": 12,                     // +1 on every write
  "status": { "doing": "idle" | "reading" | "building" | "checking" | "options" | "drawing", "text": "Rebuilding the approval row", "round": "r04" | null, "since": iso },
  "targets": [{ "id": "f0-02-inbox", "name": "Inbox first", "dir": "stages/sculpt/f0-02-inbox" }],   // the board also gets "round", see §7
  "entries": [Entry], "rounds": [Round], "options": [OptionSet],
  "open_round": null | { "id": "r04", "base": "r03", "kind": "change", "entries": ["e7"], "targets": ["…"], "fixes": 0, "started_at": iso, "stale": false },
  "dont_undo": [{ "id": "d1", "text": "Undo stays next to the amount", "entry": "e4", "round": "r02" }],
  "stop_asking": [{ "kind": "layout detail", "since": iso, "entry": "e9" }],
  "heard": { "n4": { "updated_at": iso, "hash": "…", "batch": 3 } },  // notes already read, and at what words
  "reading": { "n6": { "batch": 4, "updated_at": iso, "hash": "…", "at": iso } },  // handed to a listener, not back yet
  "actions": [Action],
  "fresh": { "last_round": 3, "runs": [{ "id": "f1", "at": iso, "round": "r03", "verdict": "holds" | "drifted", "text": "…" }] },
  "counters": { "entry": 9, "round": 4, "option": 2, "batch": 4, "action": 5, "dont": 3, "fresh": 1 }
}
```

### Entry: one thing the owner asked for or said

```jsonc
{
  "id": "e7",
  "notes": ["n6"],                    // note ids in the gate's feedback. Empty when the lab raised it
  "source": "owner" | "fresh_eyes" | "check" | "undo" | "lab" | "tool:antigravity",
  "said": "the approve button feels clunky",       // the owner's words, verbatim (the part this entry is about)
  "heard": "Approving takes too much effort for something you do 40 times a day",  // ≤25 words, plain; the owner reads it
  "intent": "change" | "doubt" | "rule" | "keep" | "question" | "answer" | "fact" | "approve" | "undo" | "stop_asking" | "other",
  "reach": "here" | "everywhere",
  "sure": true,
  "route": "build" | "options" | "rule" | "answer" | "record",
  "task": "…",                        // for the builder or riffers: what to achieve, not how. Lab-facing
  "target": "f0-02-inbox" | null,     // null: every target
  "screens": ["s01-start"],           // state ids it is about, when known
  "answer": "…",                      // route answer/record: what the lab says back (≤40 words)
  "assumed": "…" | null,              // a call the lab made instead of asking (≤20 words; the owner reads it)
  "rule": "rule-2" | null,
  "repeat_of": "e3" | "rule-1" | null,             // the owner has said this before: the lab's mistake
  "replaces": "d1" | "e3" | "rule-1" | null,       // the newest word wins: what this one takes the place of
  "status": "queued" | "building" | "done" | "choose" | "answered" | "undone" | "blocked",
  "round": "r04" | null, "option": "o1" | null,
  "changed": ["Approve is one tap; undo shows for 6 seconds"],   // what changed, from the builder (each ≤15 words)
  "places": 4,                        // everywhere: how many screens it was applied to
  "why_blocked": null,
  "undoes": "r03", "brings_back": "r03", "goes_to": "r03",   // at most one, on what an undo or restore queued: take that round out, put only that round back on top, or go back to that version
  "at": iso, "done_at": iso | null
}
```
The entry `rule_off` queues has `source: "undo"` and `rule` set to the rule it puts back. It names the rule; it doesn't ask for it.

`status` flow: route `build`/`rule` → `queued` → `building` → `done`; route `options` → `queued` →
`choose` (options are ready, the owner's turn) → `done`; route `answer`/`record` → `answered` at once.
An entry a newer one `replaces` before it was built becomes `undone`, with the reason in `why_blocked`. If the newer one
turns out to be misheard, what it replaced comes back. Entries carried over from an earlier gate have ids like `gate-1:e3`,
and notes nobody had read there are copied to the next gate as `chat-N`. At `gate-final`, what was built, taken out or brought
back in the live rounds comes along only if it landed after the full prototype took its copy: `made` in the newest
`stages/runs/build-harden.*.json`, or the start of the one check when there is none.

### Round

```jsonc
{ "id": "r04", "n": 4, "at": iso, "kind": "start" | "change" | "options" | "restore" | "undo" | "look" | "ideas" | "outside",
  "title": "One-tap approve",         // 2–6 words
  "entries": ["e7"], "targets": ["f0-02-inbox"],
  "changed": ["…"],                   // short lines, for the owner
  "screens": { "f0-02-inbox": ["s01-start"] },     // state ids that changed
  "before": "r03",                    // the round it was built on
  "turned_down": ["Swipe to approve"],
  "undid": "r03",                     // kind undo: the round it took out, made at once or by the builder
  "restored": "r03",                  // kind restore: the round it went back to, or brought back
  "brought_back": "r03",              // only when that round had been taken out: it came back, and what was made since stayed
  "same": { "f0-02-inbox": "r01" },   // targets that are an exact copy of an older round's version. Not there when the builder put it together
  "undone": false, "by": "lab" | "antigravity" }
```
Ids can skip (a round that was given up); `n` never does, and it is what the owner sees.

Snapshots: `rounds/<id>/<targetId>/…` is a full copy of each target's `app/`, `states.json`, `meta.json`,
`captures/` (F0: `frames/`, `thesis.md`, `meta.json`, `captures/`). Only targets a round changed are
copied; a target's version at round N is the newest snapshot at or before N.

### OptionSet: two or three live versions to flip between

```jsonc
{ "id": "o1", "entry": "e8", "target": "f0-02-inbox", "base": "r04",
  "question": "How should approving feel?",      // ≤12 words
  "state": "s01-start",                           // open here
  "options": [{ "key": "a", "name": "Swipe the row", "gives_up": "Harder to find", "dir": "stages/live/gate-live/options/o1/a", "by": "claude" }],
  "status": "building" | "ready" | "chosen" | "dropped" | "merging",
  "choice": "now" | "a" | null, "words": "…" | null, "at": iso, "done_at": iso | null }
```
"Now" (the version as it is) is always one of the choices and is not listed. When the owner chooses an
option and its `base` is still the current version, the copy becomes the current version at once (a new
round, no agent). If the base has moved, or the owner also wrote words ("this, but with the counter from
the other"), the builder merges it: an entry is queued and the set is `merging`.

### Action: a button the owner pressed

`{ "id": "a5", "type": …, "at": iso, "status": "pending" | "done" | "failed", "by_server": true, "error": null, …fields }`

| `type` | Fields | Who carries it out |
|---|---|---|
| `undo` | `round` | The server at once if it is the newest round not undone and no round is open; else it queues an entry for the builder ("Take out what that round changed") |
| `restore` | `round` | A round that stands: go back to that version, which takes out what was made since. The server, unless a round is open (then queued as `goes_to`). A round that is `undone`: only that round comes back, with its rules. The server at once when nothing that stands was made without it; else queued as `brings_back` for the builder, who gets how it was before and after that round. Undone rounds its own version was built on come back with it, if they still stood when it went |
| `choose` | `option`, `choice` (`now`/key), `words?` | The server when the rule above allows; else queued for the builder |
| `rule_off` | `rule` | The server turns the rule off and queues an entry to put its changes back. Works for rules older than the gate too |
| `not_that` | `entry`, `words?` | "That's not what I meant": the note goes back to the listener with what was heard wrongly; the entry's round is taken out if it is done |
| `more_ideas` | none | The lab: the next four (ideas mode) |
| `approve_flow` | none | The lab: puts the design system on |
| `finish` | none | The lab: the one check. During the flow phase it also approves the flow and skips the design system (`skip_look`) |

## 4. `stages/rules.json`

```jsonc
{ "format": 1, "rules": [{
  "id": "rule-1", "text": "No legends on charts", "why": "…" | null,        // text ≤12 words, plain
  "said": "stop putting legends everywhere", "from": { "gate": "gate-1", "note": "n3", "entry": "e2" },
  "check": null | { "never_selector": ".legend" } | { "never_text": "\\blegend\\b" } | { "max_words_per_screen": 60 },
  "on": true, "at": iso, "off_at": null, "repeats": 0, "applied": [{ "gate": "gate-1", "round": "r02", "places": 7 }] }] }
```
A rule about the look, said before the design system is on (route `record`), gets its `applied` from the look round, with
`places: null`.

A rule is in force from the first time the owner says it. Every builder, riffer and drawing agent reads
the rules that are on. A rule with a `check` is also enforced by `craft-dom.mjs` (check id `owner_rule`)
on every screen, always acted on. Rules without one are looked at by the builder and by fresh eyes.

## 5. `tools/live.mjs` (orchestrator only)

| Command | Does |
|---|---|
| `start <gateId> --mode ideas\|rounds\|final --dir <stageDir> [--only id,id]` | Makes the folder and `live.json`, snapshots `r00`, copies each target to `work/`. Safe to run again: adds new targets, keeps history |
| `wait <gateId> [--settle 4] [--max 1700]` | Blocks until there is something to do, then prints the same JSON as `next` and exits 0. Keeps `listening.json` fresh every 5 s. A note counts once it has words and hasn't changed for `--settle` seconds. Started beside the commands for the last steps, it gives them 10 s to finish (`--settle` × 2.5) before it hands the same step out again; a new note always wakes it. Run it in the background, always |
| `next <gateId> [--json]` | Prints what to do now, in order: `{ "gate", "steps": [{ "do", "why", "run"?, "brief"?, "prompt"?, "agent"?, "entries"? }] }` |
| `listen <gateId>` | Collects unread and edited notes (and `not_that` returns) into `briefs/listen-<n>.json`, marks them as being read, prints the brief's path |
| `heard <gateId> <file>` | Checks a listener's output and applies it: entries, rules, repeats, stop_asking. Exits 1 with every problem listed if it doesn't fit |
| `open <gateId> [--entries e7,e8] [--kind change\|look]` | Opens a round with the queued build entries, syncs `work/` with the current version, writes `briefs/r04.json`, prints its path |
| `check <gateId>` | Captures only the changed screens in `work/` and runs the free craft checks on them. Prints `clean`, or the findings to send back to the builder (once: the second time it says to commit anyway) |
| `commit <gateId>` | Reads `work/<target>/round.json`, copies `work/` over the targets, snapshots, marks entries done, refreshes the gate, rewrites `record.md`. If the owner undid or chose something meanwhile, the round is stale: it moves the round to the current version, prints what to tell the builder, and exits 3 |
| `abandon <gateId> [--why "…"]` | Drops the open round, puts `work/` back, entries return to `queued` (or `blocked` after two tries) |
| `options <gateId> <entryId>\|look [--count 2]` | Opens an option set: copies the current version to each `options/<oid>/<key>/`, writes `briefs/<oid>.json`. `jobs.mjs riffs <gateId> <oid>` makes the run files |
| `options-ready <gateId> <oid> [--partial]` | Captures the options' changed screens, reads each `option.json`, publishes the set |
| `undo\|restore\|choose\|rule-off …` | The same functions the server uses, by hand |
| `fresh <gateId> [<file>]` | Without a file: writes the brief (`briefs/f1.json`) and prints it. With one: applies the answer |
| `submit <gateId> --from <folder> --by <tool> [--as option\|round]` | Takes in a version made elsewhere (see 8). Default: an option set, "theirs" against now |
| `baton <gateId> --out <folder>` | Writes the hand-over folder for another tool (see 8) |
| `say <gateId> "<words>"` | The owner said it in chat: adds it as a note, so it goes through the same loop |
| `rule "<text>" [--said "…"] [--check '<json>']` | Adds an owner rule outside a live gate |
| `doing <gateId> more-ideas\|design-system\|one-check` | That step has been started, so `wait` stops waking for it |
| `record <gateId>` | Rewrites `record.md` |
| `status <gateId>` | One screen of text |

`next` steps, in this order when they apply: `listen` (unread notes) · `apply-heard` (a listener's file is
waiting) · `build` (queued work, no round open) · `check` / `commit` (the builder has finished: every target
in the open round has a `round.json` newer than the round) · `options` (queued doubts) · `options-ready` ·
`more-ideas` · `design-system` (flow approved, phase still `flow`, nothing queued) · `fresh-eyes` (3 rounds of
kind change/options/look since the last) · `one-check` (finish asked, nothing queued or open) · `record-gate`
(submitted) · `wait` (always last while the gate is open).
Listening, options and one build run side by side: `wait` never stops for a build.

All reads and writes of `live.json` go through `tools/live-core.mjs`, which takes the lab folder as its
first argument, writes atomically and holds a lock (`stages/live/<gateId>/.lock`), because the board server
and the orchestrator both write.

`live-core.mjs` exports at least: `liveDir(lab, gate)`, `readLive(lab, gate)` (null when none),
`update(lab, gate, fn)`, `readRules(lab)`, `updateRules(lab, fn)`, `activeRules(lab)`,
`act(lab, gate, action)` (validates, stores, carries out what the server may; returns the action),
`undoRound`, `restoreRound`, `chooseOption`, `ruleOff`, `publicLive(lab, gate)`, `unreadNotes(lab, gate, settleSeconds)`.

## 6. Briefs and outputs

**`briefs/listen-<n>.json`** `{ batch, gate, mode, phase, out_file, notes: [{ id, text, kind, about, crop, was_heard?: { heard, words } }], targets, screens: [{ target, id, caption, scenario }], rules, record: last 40 entries (id, said, heard, status), dont_undo, stop_asking, options (ready ones) }`

**`heard/<n>.json`** (listener) `{ "batch": 4, "entries": [Entry fields: notes, said, heard, intent, reach, sure, route, task, target, screens, answer, assumed, repeat_of, question?], "rules": [{ "entry": 0, "text", "why", "check" }], "keep": [{ "entry": 0, "text" }], "stop_asking": [{ "entry": 0, "kind" }], "choose": [{ "option": "o1", "choice": "a", "words": null }], "undo": [{ "round": "r03" }] }`.
Every note in the brief must appear in at least one entry. `entry` is an index into `entries`. A `rule` entry
must have a matching `rules` item unless `repeat_of` names a rule.

**`briefs/r04.json`** `{ round, kind, gate, mode, phase, base, targets: [{ id, name, work_dir }], entries: [{ id, said, heard, task, target, screens, reach, rule, repeat_of, snapshots?: { "<targetId>": { before, after } } (to take a round out, or bring it back) }], rules, dont_undo, turned_down, leftovers: [craft findings left from last round], option: { dir, name, words }?, ds_dir? }`

**`work/<targetId>/round.json`** (builder, one per target it changed) `{ "round": "r04", "title": "One-tap approve", "changed_screens": ["s01-start"], "entries": [{ "id": "e7", "done": true, "changed": ["…"], "places": 4, "why_missed": "…"?, "why_not": "…"? }], "choices": [{ "question": "…", "state": "s01-start", "between": ["…", "…"] }]? }`

**`briefs/o1.json`** `{ option, gate, target, question, entry: {…}, state, rules, dont_undo, turned_down, options: [{ key, dir, angle }] }`; each riffer writes `options/o1/<key>/option.json` `{ "key", "name", "gives_up", "changed_screens": [], "question": "…"? }`.

**`fresh/f1.json`** `{ "verdict": "holds" | "drifted", "text": "≤25 words, for the owner", "evidence": [{ "screen", "what" }], "question": "≤12 words"?, "task": "…"? }`. `drifted` with a `task` becomes an entry (source `fresh_eyes`, route `options`): the owner compares now with a version closer to the brief.

Prompts: `live-listen.md`, `live-build.md`, `live-riff.md`, `live-fresh.md`, `ideas.md`, `pick-different.md`,
`draw-idea.md` (first and next four), `one-check.md`.

## 7. The board

The server (`tools/board.mjs`):
- `GET /api/gates/<g>/live` → `publicLive`: `live.json` without `heard`, `reading`, `counters`, plus `rules` (all of them, on and off), `listening` (`true` when `listening.json` is under 60 s old), and for every round `snapshots: { "<targetId>": { "prototype": "stages/live/…/app/index.html" | null, "images": { "<stateId>": "stages/live/…/captures/x.png" } } }`, for every option `prototype`, and for every target `round`: the id of the round its current version was really made in (undoing and going back only show an older one again). `404` when the gate has no live state.
- `POST /api/gates/<g>/live/action` with `{ type, …fields }` → the action, `400` with a reason when it can't be done, `409` when `<g>` isn't the live gate.
- SSE event `live` on the gate's stream (`/feedback/events`), the same body as the GET, whenever `live.json`, `rules.json` or the listening state changes.
- Served files stay `stages/` and `board/`. `work/`, `briefs/` and `heard/` are refused (404).

The gate (`gate.json`) gains: `live: { mode }`, and per item `set: 1 | 2` and `role: "builds_on" | "combines" | "ignores" | null` (next four), `gives_up` (= `tradeoff`), `parts` with regions. `recommended` is always `false` for new gates.

The owner's pick at `gate-1` is saved in the feedback's `picks` as `{ "pair": "direction", "pick": "<id>" }` (the format already allows it). `gate.mjs record` keeps that one and scraps the rest; parts marked `keep` on others become grafts.

Never shown to the owner: the craft checks, `task`, lab ids, "agent", "round" numbers with an `r`. Say "Round 4".

## 8. Working with other tools (the relay)

`baton` writes: `app/` (the current version), `states.json`, `screens/*.png`, `RECORD.md`, `RULES.md`, `HOW.md`
(how to hand it back) and `record.json` `{ gate, base, by: null, title: "", changed: [], said: [], turned_down: [], dont_undo: [] }`.
The other tool changes `app/`, fills in `by`, `title`, `changed`, `said` (decisions the owner made there) and
hands the folder back; `submit --from <folder>` takes it in. `said` lines become entries (source `tool:<name>`),
so the lab knows them and never asks again.

## 9. Craft checks

Silent, always before the owner sees anything, never mentioned to them.

| When | Screens | Fix rounds |
|---|---|---|
| Drawn concepts, both sets | every frame | up to 2 |
| Each live round | only the changed screens | 1; leftovers go in the next round's brief |
| Design system goes on (`--kind look`) | every screen, light and dark | up to 2 |
| Options | changed screens | 1, by the riffer itself |
| The one check | every screen, every data profile | up to 2; leftovers go on the bug list |

`capture.mjs states <dir> --only id,id` recaptures just those states and keeps the rest of the manifest.
`craft.mjs check <dir> --screens id,id --no-jev` checks just those. The paid Jev checks stay off unless
`lab.json` turns decisions on, and never run inside a live round.
