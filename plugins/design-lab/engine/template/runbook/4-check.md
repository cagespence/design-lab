# Phase 4: One check, then sign-off

Part of the runbook. Sections 0 to 2 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

The design is settled. Take away what it doesn't need, build the screens nobody has looked at yet, and have one
person who has never seen it click through. Then the owner signs off.

Keep `node tools/live.mjs wait gate-live` running until step 6: the owner can still leave notes there, and what they
say carries over to the sign-off.

1. **Take away first.** `node tools/jobs.mjs subtract sculpt gate-live`, run, `verify`. It can't cut anything on the
   don't-undo list.
2. **Build the rest.** `node tools/jobs.mjs build-harden gate-live`, run, `verify`. It adds the remaining scenarios, the
   empty, overloaded and error screens, and the `typical`, `empty` and `stress` data.
3. `node tools/pipeline.mjs post-build harden --profiles` (add `--dark` when the design system is on), and the
   craft-fix loop, at most 2 rounds.
4. **One click-through.** `node tools/jobs.mjs one-check harden`, run, `verify`. One agent, every scenario, desktop and phone.
5. **Fix only what would change the owner's mind** about the design: `node tools/jobs.mjs fix-defects harden`, run, then
   step 3 again without another click-through. Everything else goes on the list of bugs that can wait:
   `node tools/jobs.mjs bugs harden`. Don't keep polishing.
6. **Sign-off.**
   ```bash
   node tools/gate.mjs build gate-final stages/harden --stage harden --only <id> --live final
   node tools/live.mjs start gate-final --mode final --dir stages/harden --only <id>
   ```
   Ping the owner and run the loop in [3-live.md](3-live.md) with `gate-final`: notes here are still heard, built and
   answered in place. Fixes from the notes don't need another check.
7. When they sign off: `node tools/gate.mjs record gate-final`, and go to [5-handoff.md](5-handoff.md).

Optional, only when `lab.json` `product_repo` is set or the owner asks: the reality check in [extras.md](extras.md).
