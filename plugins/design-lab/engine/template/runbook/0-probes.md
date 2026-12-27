# Phase 0: Framing probes and a light scout

Part of the runbook. Sections 0 to 2 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

## 0a. Framing probes (skipped on the `quick` track)

Put 3 or 4 ugly one-screen probes in front of the owner first, so wrong assumptions blow up in minutes.

1. `node tools/jobs.mjs probes`, run the files, `verify`.
2. `node tools/pipeline.mjs post-build probes --no-jev`.
3. `node tools/gate.mjs build gate-0-probes stages/probes --stage Probes --title "Framing check: do these read the problem right?"`
4. Open the board, ping the owner, wait for Submit, then `node tools/gate.mjs record gate-0-probes`. (If they
   confirm in chat instead, write what changed into `brief/` and touch `stages/probes/.confirmed`.)
5. Put every fact and corrected assumption into `brief/` before going on. A rule in the notes ("never show a
   score") is in force from now on: `node tools/live.mjs rule "Never show a score" --said "their words"`.

## 0b. Light scout

1. `node tools/refs-cache.mjs list`, and import what already covers an area:
   `node tools/refs-cache.mjs import <slug> --as <areaId>`.
2. For the rest: `node tools/jobs.mjs scout --mode paradigm [--areas <uncached>]`, run, `verify`. (Mobbin only:
   make a collection first and save its id in `lab.json` `references.collection_id`.)
3. Read one `INDEX.md` synthesis to check it is real, then go to [1-ideas.md](1-ideas.md). Don't wait for the
   scout to start writing ideas: they need the brief, not the references.
