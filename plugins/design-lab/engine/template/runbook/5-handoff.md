# Phase 5: Handoff

Part of the runbook.

1. `node tools/jobs.mjs handoff <id> --from harden`, run, `verify`. It writes `stages/handoff/<id>-handoff.md`: under 500
   words, plus the decisions with the owner's reasons, what was turned down, and the bugs that can wait.
2. Read it against `stages/live/gate-live/record.md`. Every decision a coding agent would get wrong without being told
   must be in it. If one is missing, run it again with what's missing named.
3. If a design system was used, check that what the lab added is in `stages/F3/ds/README.md`.
4. Tell the owner where the prototype and the handoff are, how many bugs wait, and the one worth fixing first.
5. Log it. The loop is done.
