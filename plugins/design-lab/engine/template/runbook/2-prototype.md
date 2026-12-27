# Phase 2: The first prototype

Part of the runbook. Sections 0 to 2 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

One rough, clickable prototype of the picked idea, covering the hero scenarios. Get it in front of the owner
quickly: the live rounds are where it becomes good.

1. `node tools/jobs.mjs build-sculpt gate-1`, run, `verify`.
2. `node tools/pipeline.mjs post-build sculpt`, and the craft-fix loop (at most 2 rounds).
3. Publish, and start listening:
   ```bash
   node tools/gate.mjs build gate-live stages/sculpt --stage sculpt --only <id> --live rounds
   node tools/live.mjs start gate-live --mode rounds --dir stages/sculpt --only <id>
   ```
4. Ping the owner, and go to [3-live.md](3-live.md) in the same turn. The board must be listening when they open it.

In parallel, only if `references/areas.json` still has open questions about details of this idea:
`node tools/jobs.mjs scout --mode deep --areas <ids>`. The builder reads the results in a later round. Never hold
the owner up for it.
