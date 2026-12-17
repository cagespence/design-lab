---
name: report
description: Compare a design lab's prototypes flow by flow and optionally build one best-of prototype. Writes a flow matrix (every scenario, capability, first-class surface and edge case, the prototype that does each best, the agents' ranking and the owner's inferred ranking), then on request builds a combined prototype from the best picks and publishes it for review. Use when the owner asks which prototype does what best, wants a feature-by-feature comparison, or wants the best parts combined.
---

# Flow matrix and best-of

Use this in a design lab (a folder with `lab.json` and `RUNBOOK.md`) after a stage with
prototypes (F2, a combine round, or F3) has a council. It's RUNBOOK.md section 7, "Flow matrix
and best-of". It doesn't change the gate or the docs unless the owner asks.

The owner opted into multi-agent orchestration by invoking this skill, so run agents through the
Workflow tool as RUNBOOK.md section 1 says.

## Steps

1. **Find the lab and the stage.** Run `node tools/check.mjs`. Pick the latest stage with
   prototypes and a council (`stages/<stage>/council/summary.json`), or the one the owner names.
2. **Matrix.** `node tools/jobs.mjs matrix <stage> stages/<stage>/council`, then run the run file
   as RUNBOOK section 1 says. It writes `stages/<stage>/flow-matrix.md` and `.json`.
3. **Check it.** Every scenario, every numbered capability area of `brief/spec.md`, every
   first-class surface and every edge case in `lab.json` must have a row. Run it again if not.
4. **Show the owner** the matrix: a short table in your reply (flow, best prototype, agent rank,
   owner's inferred rank, disagreements), and the file path. Ask where their ranking differs, and
   whether to build a best-of prototype. Record their answers in `taste.md` (verbatim) and in the
   matrix JSON (`owner_rank`, `owner_basis: "owner said"`).
5. **Best-of, on a yes.** Pick the base: the prototype that wins the most flows, unless the owner
   names one. `node tools/jobs.mjs best-of <stage> stages/<stage>/council --base <id>`, run it,
   then `node tools/capture.mjs states stages/best-of/best-of-<stage>` and fix `qa.json` problems by
   running the builder again.
6. **Publish it for review** as its own artifact: first read every file in
   `stages/best-of/best-of-<stage>/app/` (lab sample data only, no keys), then publish `app/index.html`
   with its files (`root` = that `app` folder). Write the URL to
   `stages/best-of/best-of-<stage>/artifact.json`, log it, and give the owner the link with a short list of
   what came from where and what was dropped.
7. **Implementation handoff, optional (after Gate 4 or best-of).** When the owner is ready to hand
   the finished prototype to a coding agent, run `node tools/jobs.mjs handoff <id> --from <stage>`
   (uses `prompts/handoff.md`; for example `--from F3` or `--from best-of`), then run the run file
   as RUNBOOK section 1 says. It writes a concise (<500-word) high-trust handoff spec pointing at
   the prototype, tokens, decisions with exact values, research synthesis, and open engineering
   choices.
