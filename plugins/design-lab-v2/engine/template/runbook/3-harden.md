# Phase 3: Harden the ONE winner (automated verification — no owner gate unless blocked)

Part of the v2 runbook. Sections 0 and 1 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

All heavy full-spec work happens ONCE, on the single design the owner locked in at Gate 2.

1. **One dedicated adversarial subtract pass:**
   `node tools/jobs.mjs subtract sculpt gate-2` → run files → writes `stages/sculpt/<winner>/cuts.md`.
2. **Expand to full spec + 3 live data profiles (`typical`, `empty`, `stress`):**
   `node tools/jobs.mjs build-harden gate-2`
   - Applies `cuts.md`, bakes in Gate 2's chosen variation-slot options and grafts, strips slot
     scaffolding, implements ALL scenarios, ALL `#edge-*` routes, ALL first-class surfaces, and
     exposes `window.gateDataProfiles()` / `window.gateSetDataProfile(name)`.
3. **Post-build capture across all data profiles + silent craft floor BEFORE verification:**
   `node tools/pipeline.mjs post-build harden --profiles`
   - Run `jobs.mjs craft-fix harden --round 1` (max 2 rounds) and re-run `pipeline.mjs post-build harden --profiles --round 1`
     until `qa.json` and `craft-check.json` are clean.
   - *(Craft runs BEFORE walks and interrogation so verified prototypes are never mutated afterward.)*
4. **Grouped persona walks + browser & static interrogation (run in parallel):**
   ```bash
   node tools/jobs.mjs walks harden --by-persona
   node tools/jobs.mjs interrogate harden
   ```
   - Grouped persona walks use 1 walker per `(persona × viewport)` running all that persona's
     scenarios sequentially via `walker.mjs goto`, catching cross-scenario state bugs 3–4× faster.
   - After walks finish: `node tools/walks-summary.mjs stages/harden/<winner>`.
   - After interrogate finishes: `node tools/jobs.mjs reproduce harden` → writes
     `stages/harden/<winner>/interrogate/merged.json`.
5. **Mandatory auto `fix-defects` (honor D18: owner never reviews broken flows):**
   `node tools/jobs.mjs fix-defects harden`
   - Fixes all reproduced/code_only `high`/`med` defects, ALL dead clicks and failed walks from
     `walks/summary.json`, and objective contradictions in `screen-gate.json`.
   - Re-run `node tools/pipeline.mjs post-build harden --profiles --no-jev` to verify zero regressions
     across `typical`, `empty`, and `stress` profiles.
6. **Optional Brownfield Reality Check (only when `lab.json` `product_repo` is set):**
   - Temporarily add `product_repo` to `lab.json` `guard.read_allow`.
   - `node tools/jobs.mjs reality-check <winner> --from harden`, run the file, then remove
     `product_repo` from `guard.read_allow` immediately.
   - Read `stages/harden/<winner>/reality-check.md` (never hand-patch `stages/harden/<winner>/app/`):
     - **Bucket 1 — Deliberate north-star bets:** preserve verbatim and keep documented in
       `meta.json` `assumes` (they carry into F3 and `handoff.md`; include any big product trade-offs
       in optional `gate-2b` if the owner should confirm them).
     - **Bucket 2 — Accidental mismatches:** applied automatically by `prompts/build-F3.md` during
       Phase 4b (`port`), with each alignment logged in `changes.md` — no extra harden pass needed.
     - **Bucket 3 — Hard blockers** (or Bucket 1 trade-offs / major Gate 2 flow rewrites needing
       owner confirmation): open an optional confirmation gate (`gate-2b`) before F3 so the owner
       settles those calls:
       ```bash
       node tools/gate.mjs build gate-2b stages/harden --stage harden --only <winner> --intro "…"
       ```
       Open the board, ping the owner, then run `node tools/gate.mjs record gate-2b` after submission
       and record any confirmed calls in `brief/decisions.md`. If there are no hard blockers or
       unresolved Bucket 1 trade-offs, skip `gate-2b` and proceed straight to `runbook/4-finish.md`
       with a one-line FYI ping.
