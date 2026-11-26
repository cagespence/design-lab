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

Write this JSON to `OUT_FILE` if you can. Either way, return the same JSON as your final message:
the bare object, with no markdown fence and no commentary. Judges on a command-line model family
run read-only, and the lab saves their final message to `OUT_FILE`.

```json
{ "seat": "SEAT", "picks": [{ "id": "p01", "pick": "a", "why": "…" }] }
```
