# Phase 0: Framing probes & light paradigm scout

Part of the v2 runbook. Sections 0 and 1 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

## 0a. Framing probes (skip on `quick` track)

Before burning 12 lenses or deep scouting, put 3–4 ugly 1-screen grayscale probes in front of the
owner so wrong assumptions and hidden domain facts blow up in minutes.

1. `node tools/jobs.mjs probes` (spread across enabled families), then run the batch files and
   `verify`.
2. `node tools/pipeline.mjs post-build probes --no-jev` (captures frames + checks `qa.json` and
   `craft-dom.json`).
3. Publish a fast framing check on the board (zero review ceremony):
   `node tools/gate.mjs build gate-0-probes stages/probes --stage Probes --title "Framing check: do these read the problem right?"`
4. Open the board, ping the owner, and record `gate-0-probes` (or if confirmed in chat, write any
   changed facts into `brief/frame.md` Changes table and touch `stages/probes/.confirmed`).
5. Apply every domain fact or corrected assumption to `brief/` before F0.

## 0b. Light paradigm scout (or reuse cached references)

1. Check the cross-lab reference library first: `node tools/refs-cache.mjs list`.
   - For any area in `references/areas.json` already well-covered in the cache, import it directly:
     `node tools/refs-cache.mjs import <slug> --as <areaId>`.
2. For remaining areas, run a **lightweight paradigm scout** (no deep DOM measurements or WAI-ARIA
   yet—save that for Phase 2 after Gate 1 settles which patterns survive):
   - Mobbin only: create a collection (`create_collection`) and save its id in `lab.json`
     `references.collection_id`.
   - `node tools/jobs.mjs scout --mode paradigm [--areas <uncached>]`, run files and `verify`.
3. Spot-check one `INDEX.md` Synthesis, then send a one-line FYI ping and move to `runbook/1-F0.md`.
