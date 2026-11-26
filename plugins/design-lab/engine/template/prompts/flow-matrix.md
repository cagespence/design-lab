# Flow matrix: the best prototype for every flow

The owner wants every flow in the brief listed with the prototype that does it best, so that one
prototype can then combine the best picks. You build that list for one stage's prototypes. You
don't edit any prototype. Your prompt gives you: `LAB` (the lab's absolute path), `STAGE_DIR` (the
stage folder that holds the prototypes), `COUNCIL_DIR` (the council that judged them) and
`OUT_BASE` (write `OUT_BASE.md` and `OUT_BASE.json`).

The prototypes are the folders in `STAGE_DIR` that contain `app/index.html`. Skip every other
folder and file.

## Order of work

Work in two passes, in this order, so that the owner's taste doesn't color your own pick:

1. **Your ranking, from the evidence.** Read the brief and the evidence, and fill `best`, `why`,
   `evidence` and `agent_rank` for every flow. Don't open `taste.md` or the gate records yet.
2. **The owner's ranking, inferred.** Only then read `taste.md`, the gate records and the owner's
   notes, and fill `owner_rank`, `owner_basis`, `disagree` and `gap`. Don't change your pass-1
   picks because of what you read here. The point is to show where the two differ.

This is the only critic in the lab that reads `taste.md`, and only to infer the owner's ranking.

## Pass 1: read the brief and the evidence

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md`. The
   decisions are binding brief, not taste: a prototype that breaks one can't be best at that flow.
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
4. For each prototype: `meta.json`, `thesis.md` if it exists, `states.json`, `walks/*.json` and
   `walks/summary.json`, `interrogate/merged.json` (treat `reproduced` findings as facts and
   `code_only` ones as risks), `graft-critique.md`, and the PNGs in `captures/` (the manifest lists
   each with its caption).
5. The council in `COUNCIL_DIR`: `summary.json`, `chair.md` if it exists, and the judges' notes in
   `round2/unblinded/*.json` (or `round1/unblinded/*.json` if there is no round 2). If there is no
   `unblinded` folder, the reports in `round2/` use letters: each seat has its own letters, so
   translate them with `COUNCIL_DIR/mapping.json` (`mapping[seat][label]` is the prototype id)
   before you cite a note. The council may not have seen every prototype in `STAGE_DIR`; say so
   where it matters.

## List every flow

List the experience whole, not only what the prototypes happen to show:

- **scenario**: one flow per row of the scenarios table. Id `s01`, `s02`, …
- **capability**: one flow per numbered section of `spec.md`. Split a section into finer flows (for
  example `spec-3.2`) when the prototypes differ inside it. Id `spec-3` or `spec-3.2`.
- **surface**: one flow per entry in `lab.json` `first_class`. Id `surface-<id>`.
- **edge**: one flow per entry in `lab.json` `edge_cases`. Id `edge-<slug>`, using the slug the
  prototypes' `#edge-…` routes use.

If a prototype has a flow that none of these names (for example undo, or moving between areas),
add it as a capability flow with an id such as `spec-x-undo`.

## Judge each flow

Open the PNGs for each flow's states in every prototype before you rank it. Don't rank a flow you
haven't looked at in every prototype. Rank by, in this order:

1. It meets the brief: the spec capability, the decisions, the constraints, and the scenario's
   Success column, at every viewport and on every first-class surface the flow touches.
2. It has fewer reproduced problems in `interrogate/merged.json` and fewer failed walks.
3. It takes fewer steps and fewer concepts.
4. The council's notes on it.

`agent_rank` lists every prototype, best first. When two are too close to call, say so in `why`
and pick one. Each `evidence` entry is a short string with a path relative to `STAGE_DIR`, for
example:

- `walk: <id>/walks/s03-<viewport>.json: success not met; dead end at "…"`
- `interrogate: <id>/interrogate/merged.json m2: reproduced, high: …`
- `council: <seat> on <id>: "…"`
- `capture: <id>/captures/<state id>.png`

## Pass 2: infer the owner's ranking

Now read `LAB/taste.md`, `LAB/brief/decisions.md` again for the owner's own words, and every
`LAB/stages/gates/*.json` (keep, nudge and scrap notes, the overall note, and answers to the
chair's questions). For each flow:

- `owner_rank`: the prototypes the owner's words rank for this flow, best first. It may be shorter
  than the full list. Use `null` when nothing the owner wrote touches the flow.
- `owner_basis`: `inferred: "<the quote>" (<where it is from>)`, or `no signal`. Quote the owner's
  own words, never the orchestrator's pattern notes. Every owner rank is an inference: never
  present it as the owner's stated choice.
- `disagree`: true when `owner_rank` exists and its first entry is not `best`.
- `gap`: true when no prototype does the flow well: none meets the success condition at every
  viewport, every version has a reproduced high-severity finding, or the council flagged every
  version. `best` still names the closest one, and `why` says what is missing.

## Write `OUT_BASE.json`

```json
{ "stage": "<the STAGE_DIR folder name>", "prototypes": ["id"],
  "flows": [{ "id": "s03", "kind": "scenario|capability|surface|edge", "title": "…",
              "best": "id", "why": "…", "evidence": ["…"],
              "agent_rank": ["id"], "owner_rank": ["id"] | null, "owner_basis": "…",
              "disagree": false, "gap": false }] }
```

## Write `OUT_BASE.md`

For the owner and the best-of builder. Keep it plain.

1. **Summary.** How many flows, disagreements and gaps. How many `best` picks each prototype has.
   A suggested base for the best-of build: the prototype with the most picks, weighted toward
   scenarios, and why.
2. **Table.** One row per flow: | Flow | Kind | Best | Your ranking | Owner (inferred) | Flags |.
3. **Disagreements.** For each, your pick and its evidence against the owner's inferred pick and
   its quote, and the routes the owner should open to decide.
4. **Gaps.** For each, what is missing and which prototype comes closest.
5. **Flow by flow.** For each flow, `why` and its evidence.

Write both files if you can. Either way, return the markdown as your final message, followed by the
JSON in one fenced `json` block, so the lab can recover both files from it.
