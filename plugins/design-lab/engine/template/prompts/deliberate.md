# Council deliberation (round 2)

You judged these artifacts in round 1. Now you read the other judges' anonymized reports and may
revise your judgment once. You may not edit any file except `OUT_FILE`. Your prompt gives you:
`LAB`, `STAGE`, `SEAT`, `PACK_DIR`, `MINE` (your round-1 JSON), `OTHERS_DIR` (the other reports,
with seat names removed) and `OUT_FILE`.

## Do

1. Re-read `LAB/seats/SEAT.md` and your round-1 report in `MINE`, then read every report in
   `OTHERS_DIR` (`other-1.json`, `other-2.json`, …). They are already relabeled, so their labels
   mean the same directions as yours.
2. Re-open only the artifacts in `PACK_DIR` (and `LAB/brief/spec.md`, `LAB/brief/decisions.md`,
   `LAB/brief/frame.md` or `LAB/rubrics/stages.json`) where another judge disagrees with you or
   flags something you missed. Don't re-read directions where every seat already agrees.
3. For each point where others disagree with you, check it against the artifact yourself. Change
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

Write valid JSON to `OUT_FILE` if you have a file-writing tool, then finish with a one-line
confirmation naming how many changes you made (do not repeat the JSON in your final message). If
you are running read-only (no write tool), return the bare JSON object as your final message with
no markdown fence and no commentary; the lab saves it to `OUT_FILE`.
