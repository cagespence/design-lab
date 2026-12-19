# Phase 2: Deep decision scout + Sculpt (interactive backbones + swappable axes)

Part of the v2 runbook. Sections 0 and 1 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

This phase replaces static F1 storyboards and bloated multi-app F2 builds. Instead of 60+ static
HTML frames across all 14 scenarios, we build **1–2 thin clickable grayscale/neutral-kit prototypes**
covering **`owner_scenarios` (hero scenarios)** only, pre-wired with **live swappable design axes**
(`data-var-slot` / `window.gateSlots()`).

## 2a. Deep decision-driven scout (targeted at surviving patterns)

Now that Gate 1 picked the surviving backbone(s) and `gate-1.axes.json` named the hard UI tensions:
1. Update `references/areas.json` if Gate 1 surfaced new UI tensions to resolve.
2. Check cache (`node tools/refs-cache.mjs search <term>`) and import anything reusable.
3. Run deep scouting with live DOM measurements (`--measure`), open-source component inspection,
   WAI-ARIA APG, and dark-mode screenshots where available:
   `node tools/jobs.mjs scout --mode deep`
4. Export new syntheses to the cross-lab cache for future labs:
   `node tools/refs-cache.mjs export`

## 2b. Build interactive sculpt backbones + swappable axes

1. `node tools/jobs.mjs build-sculpt gate-1`
   - Conceptual cuts from Gate 1 are folded into the builder's upfront plan (no separate subtract
     round-trip needed here).
   - Builds spread across ALL enabled families (`claude`, `codex`, `gemini`). Non-Claude builders
     write `app/` + `states.json` without needing Chromium.
2. Run `node tools/pipeline.mjs post-build sculpt` (captures every state + every variation-slot
   option crop, clears `qa.json`, runs `craft.mjs` + optional whole-screen `screen-gate.mjs`).
   - Run `jobs.mjs craft-fix sculpt --round 1` (max 2 rounds) if `craft-check.json` has `to_fix`.
3. **Binary spec audit, unscored opinionated critics & synthesis:**
   ```bash
   node tools/pack.mjs sculpt stages/sculpt/review stages/sculpt/<dir-1> stages/sculpt/<dir-2> [--scenarios <hero numbers>]
   node tools/jobs.mjs audit sculpt stages/sculpt/review
   node tools/jobs.mjs critic stages/sculpt/review
   node tools/jobs.mjs synthesize stages/sculpt/review
   ```
   - Pass explicit direction folders (e.g. `stages/sculpt/f0-*`) rather than `stages/sculpt/*` so
     re-packs never grab `stages/sculpt/review` (`pack.mjs` also skips utility folders like `review/`).
   - Run `audit` (spec/decision coverage on hero scenarios) and `critic` (active track critics) in
     parallel across families, then `synthesize` (defaults `--keep` to `1` on `sculpt` across all
     tracks; pass `--keep N` only to override).
4. **Gate 2 (click live, flip axes, request extra variations if desired, lock in ONE design):**
   `node tools/gate.mjs build gate-2 stages/sculpt/review --keep 1 --intro "…"`
   - Remember to serve any mid-gate **Request variations** live via `jobs.mjs variations sculpt gate-2`
     → `pipeline.mjs post-build sculpt --only <ids> --no-jev` → `gate.mjs refresh gate-2`.
   - Record `gate-2`, write `stages/gates/gate-2.verdicts.json` (`<dir>` keep/scrap, `<dir>::<part>`,
     `<dir>::slot:<slotId>` winning variant or synthesis), and re-run `gate.mjs record gate-2` so
     slot calls are persisted in `slot_verdicts` inside `stages/gates/gate-2.json`. Update
     `brief/decisions.md` and `stages/gates/parked.md`, and write `stages/gates/gate-2.grafts.json`.
