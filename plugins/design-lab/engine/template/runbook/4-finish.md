# Phase 4: Visual direction micro-gate → Port + Parallel hi-fi polish → Gate 3 & Handoff

Part of the v2 runbook. Sections 0 and 1 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

## 4a. Visual direction micro-gate (when `design_system.source` is `null`; skip on `quick` track)

Never polish 4 blind hi-fi rounds before the owner approves the aesthetic tone.

1. `node tools/jobs.mjs visual-directions <winner> --from harden` (3–4 fast 1-screen visual takes
   across enabled families: calm/airy, crisp/dense, warm/editorial, bold/high-contrast).
2. `node tools/pipeline.mjs post-build visual --no-jev`
3. `node tools/gate.mjs build gate-3a-visual stages/visual --stage visual --title "Pick the visual direction"`
4. Open the board, ping the owner, and record `gate-3a-visual` (note the chosen visual direction and
   any tweaks in `gate-3a-visual.json` and `brief/decisions.md`).

## 4b. Design system + Port (`r0`)

1. If `lab.json` `design_system.source` is set, copy ONLY its tokens (light + dark), type scale,
   spacing and primitive components into `stages/F3/ds/` and write `stages/F3/ds/README.md` (copy no
   screens or feature code). Otherwise leave `stages/F3/ds/` empty so `port` creates a focused token
   system guided by `gate-3a-visual`.
2. `node tools/jobs.mjs port <winner> --from harden [--visual gate-3a-visual]`
3. `node tools/pipeline.mjs post-build stages/F3/<winner>/r0 --dark --profiles`
   Fix any `qa.json` or `craft-check.json` issues (`jobs.mjs craft-fix F3/<winner> --only r0 --round 1`).

## 4c. Parallel hi-fi polish takes (replaces 4 sequential noisy rival councils)

1. Optional rival visual yardsticks (light + dark screenshots from `references/`):
   `node tools/rivals.mjs`
2. Launch **parallel focused polish takes** across enabled model families (`take-1`, `take-2`, …),
   each working from `r0` with a focused polish lens, parked notes from `stages/gates/parked.md`,
   and `stages/F3/rivals/` as a visual quality bar:
   `node tools/jobs.mjs polish-parallel <winner> --rivals`
   - `polish-parallel` defaults take count from the active track (`3` on `full`, `2` on `standard`
     and `quick`); pass `--takes N` only to override, omit `--rivals` if step 4c.1 was skipped, or
     skip step 4c entirely if shipping `r0` directly.
3. Capture & check only the new takes (pass `--only take-1,take-2,...` matching the generated takes
   so already-checked `r0` is not re-captured or reset to `round: 0`):
   `node tools/pipeline.mjs post-build stages/F3/<winner> --only take-1,take-2,... --dark --profiles`
   Run `node tools/jobs.mjs craft-fix stages/F3/<winner> --only <flagged takes> --round 1` (max 2
   rounds) and re-run `pipeline.mjs post-build stages/F3/<winner> --only <fixed takes> --dark --profiles --round 1`
   if any take has `craft-check.json` `to_fix`.
4. Optional quick critic pass on the parallel takes:
   ```bash
   node tools/pack.mjs F3 stages/F3/final stages/F3/<winner>/r0 stages/F3/<winner>/take-*
   node tools/jobs.mjs critic stages/F3/final --critics simplifier,accessibility
   node tools/jobs.mjs synthesize stages/F3/final
   ```
   *(Defaults `--keep` to `1` on `F3`.)*

## 4d. Final Gate (`gate-3`) & High-Trust Implementation Handoff

1. Publish the final gate (compare `r0` and the parallel `take-*` builds — owners can toggle data
   profiles `typical`/`empty`/`stress` live on the board!):
   `node tools/gate.mjs build gate-3 stages/F3/final --stage F3 --keep 1 --intro "…"`
   (Or directly from `stages/F3/<winner>` if you skipped step 4c.4.)
2. Open the board, ping the owner, and record `gate-3`.
   - If the owner requests mid-gate variations at Gate 3, run `jobs.mjs variations F3 gate-3`, then
     `node tools/pipeline.mjs post-build stages/F3/<winner> --only <affected take folders> --dark --profiles --no-jev`,
     then `node tools/gate.mjs refresh gate-3`.
3. **Merge winning take's design-system additions into `stages/F3/ds/` (before handoff):**
   Inspect the chosen take's `app/ds/additions.css` and `"Design system additions"` in `changes.md`.
   Because parallel takes never edit shared `stages/F3/ds/`, copy any winning additions into
   `stages/F3/ds/additions.css` (or `tokens.css`/`components.css`) and list them under `"Added by
   the lab"` in `stages/F3/ds/README.md` so `stages/F3/ds/` is complete for engineering.
4. **Implementation handoff (<500 words):**
   `node tools/jobs.mjs handoff <take-or-id> --from F3/<winner>`
   *(Pass the chosen take folder such as `take-1` or `r0` — or its `gate-3.json` id such as
   `<winner>-take-1` — or use `node tools/jobs.mjs handoff <winner> --from harden` if skipping F3.)*
   Writes `stages/handoff/<slug>-handoff.md` citing exact tokens (including merged `stages/F3/ds/`
   additions), decisions, measured reference synthesis, data-profile handling, and
   `stages/harden/<winner>/reality-check.md` notes for a coding agent.
