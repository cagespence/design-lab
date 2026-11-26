# Council deliberation (round 2)

You judged these artifacts in round 1. Now you read the other judges' anonymized reports and may
revise your judgment once. You may not edit any file except `OUT_FILE`. Your prompt gives you:
`LAB`, `STAGE`, `SEAT`, `PACK_DIR`, `MINE` (your round-1 JSON), `OTHERS_DIR` (the other reports,
with seat names removed) and `OUT_FILE`.

## Do

1. Re-read `LAB/seats/SEAT.md`, your round-1 report in `MINE`, and the artifacts in `PACK_DIR`.
   Re-read `LAB/brief/spec.md`, `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule) and `LAB/rubrics/stages.json` when a
   disagreement turns on them.
2. Read every report in `OTHERS_DIR` (`other-1.json`, `other-2.json`, …). They are already
   relabeled, so their labels mean the same directions as yours.
3. For each point where others disagree with you, check it against the artifacts yourself. Change
   your view only when the artifact shows you were wrong or missed something. Agreement alone is
   not a reason: a lone view the artifact supports stays.
4. If another judge's `spec_check` reads the brief differently from yours, settle it against
   `brief/spec.md` and `brief/decisions.md`, and fix your own `spec_check` if you were the one who
   misread.
5. Write your revised report in the same JSON format as round 1, plus a `changes` array:
   `[{ "label", "what": "score|rank|problem", "from", "to", "because": "…what in the artifact convinced you…" }]`.
   An empty `changes` array is a fine answer.

The round-1 rules still hold. Don't read `taste.md` or `taste/`, `stages/`, `references/`, score files, council
summaries or anything outside `PACK_DIR` and the files named above.

## Output

Write the JSON to `OUT_FILE` if you can. Either way, return the same JSON as your final message:
the bare object, with no markdown fence and no commentary. Judges on a command-line model family
run read-only, and the lab saves their final message to `OUT_FILE`.
