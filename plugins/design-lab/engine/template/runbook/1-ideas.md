# Phase 1: Ideas (first four, reactions, next four, pick)

Part of the runbook. Sections 0 to 2 of [RUNBOOK.md](../RUNBOOK.md) apply here too.

Words are cheap and pictures aren't, so the fleet writes many ideas and draws only four. They are chosen
for how different they are, never for how good the lab thinks they are.

## 1a. Write many, choose four

1. `node tools/jobs.mjs ideas`, run the files, `verify`.
2. `node tools/ideas.mjs collect`. It lists writers whose file didn't parse: run those again.
3. `node tools/jobs.mjs pick-different`, run, then `node tools/ideas.mjs chosen`. If it lists problems, run the
   picker again with them; don't choose by hand.

## 1b. Draw the first four

1. `node tools/jobs.mjs draw-ideas`, run, `verify`. Each idea is drawn by an agent that has never seen the others.
2. `node tools/pipeline.mjs post-build F0`, and the craft-fix loop in RUNBOOK section 1 (at most 2 rounds).
3. Publish, and start listening:
   ```bash
   node tools/gate.mjs build gate-1 stages/F0 --stage F0 --live ideas
   node tools/live.mjs start gate-1 --mode ideas --dir stages/F0
   ```
4. Open the board and ping the owner. Say what is there, never which one you like.

## 1c. While the owner reacts

Run the live loop in [3-live.md](3-live.md) ("The loop"), with gate `gate-1`. A reaction to one concept changes
that concept. Anything that holds more widely is a rule and changes all of them, in one round.
Small changes only: a concept is a sketch to choose from, not a prototype to finish. If a note asks for a
different idea altogether, record it for the next four and tell the owner that's what you did.

## 1d. The next four

When `next` says `more-ideas` (the owner pressed "Show me four more"):

1. `node tools/jobs.mjs next-four gate-1`, run, `verify`. Two build on what they liked, one combines the parts they
   kept, and one ignores the reactions on purpose. Don't "fix" that last one to fit.
2. `node tools/pipeline.mjs post-build F0 --only <the four ids>`, craft-fix as above.
3. `node tools/gate.mjs add gate-1 --only <ids> --set 2`, then
   `node tools/live.mjs start gate-1 --mode ideas --dir stages/F0` again. The open board shows them at once.
4. Ping the owner and carry on with the loop. On `quick` there is no next four unless they ask.

## 1e. The pick

Submit carries one pick. `next` says `record-gate`:

1. `node tools/gate.mjs record gate-1`. If `unsorted` isn't empty, sort it from the owner's own words.
2. Parts they kept from other concepts are in `stages/gates/gate-1.grafts.json`. Add any the record shows and the
   file misses.
3. Facts and decisions go into `brief/` (RUNBOOK section 3). Go to [2-prototype.md](2-prototype.md).
