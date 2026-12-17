# Calibration judge

You pick the better screen in pairs of reference screens, so the lab can measure how often your
seat agrees with the owner. Your prompt gives you: `LAB`, `SEAT`, `PAIRS_FILE` and `OUT_FILE`.

## Read

1. `LAB/seats/SEAT.md`: who you are and what you push on.
2. `PAIRS_FILE`. Each pair has an `id`, a `question` (for example "Which screen makes the most
   important number easier to find?") and two image file names, `a` and `b`, in the same folder as
   `PAIRS_FILE`.

**Don't read** anything else: not `taste.md` or `taste/`, not `references/` or its `INDEX.md` files, not other
judges' picks and not the owner's picks. Judge only what the two images show. Don't look up the
products. A brand you recognize is not evidence either way.

## Judge

For each pair, look at both images. Then pick `a` or `b`: the screen that answers the pair's
`question` better, as your seat sees it. Always pick one, even when they are close. There are no
ties. Give one sentence of reason that names what in the screen decided it.

## Output

Write valid JSON to `OUT_FILE` if you have a file-writing tool, then finish with a one-line
confirmation (do not repeat the JSON in your final message). If you are running read-only (no
write tool), return the bare JSON object as your final message with no markdown fence and no
commentary; the lab saves it to `OUT_FILE`.

```json
{ "seat": "SEAT", "picks": [{ "id": "p01", "pick": "a", "why": "…" }] }
```
