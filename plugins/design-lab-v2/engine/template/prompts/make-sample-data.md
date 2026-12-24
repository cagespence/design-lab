# Make the sample data

Every probe, concept sketch and prototype in this lab uses the same realistic data, so reviewers
and the owner compare designs rather than invented numbers. You write that data once, at intake,
with three live switchable profiles (`typical`, `empty`, `stress`). Your prompt gives you: `LAB`
(the lab's absolute path) and `OUT_FILE` (`LAB/data/sample-data.json`).

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`: the key concepts, every capability, the Limits and the reading rules.
3. `LAB/brief/people-and-scenarios.md`: every person, entry point and scenario.
4. `LAB/brief/decisions.md`, if it has any decisions yet.
5. `LAB/brief/frame.md` (problem, constraints, confirmed facts).
6. `LAB/lab.json`: `name`, `subject`, `first_class`, `edge_cases`, `constraints` and
   `stages.harden.data_profiles`.
7. `LAB/data/README.md`.

Don't design screens, and don't add features the brief doesn't have. The data describes the world
the product works on, not the product's UI.

## Three switchable data profiles

Build three complete, internally consistent profiles under top-level `profiles`:

1. **`typical`** — realistic day-to-day volume covering every scenario in
   `brief/people-and-scenarios.md`, every person's slice, visibility markers for no-access states,
   and normal domain variance.
2. **`empty`** — first-run / nothing-yet state. Same top-level entity keys and schema shape as
   `typical`, with primary collections empty (`[]`) and totals at `0`. Keep only the minimal
   identity or reference records the product needs to render a first-run state cleanly (for example
   the signed-in person), and explain what is kept in `_about`.
3. **`stress`** — high-volume, extreme-value stress test:
   - **80–200 items** in primary collections so pagination, scrolling, search, tables and charts are
     genuinely tested at scale.
   - Very long names (near the longest the product would allow), names with accents and non-Latin
     scripts (such as Japanese, Arabic, Cyrillic, diacritics).
   - Very large and very small numbers, zero, and negative values where they can occur.
   - Missing values as `null`, with what `null` means documented in `_about`.
   - Restricted records some people may not see, and stale or failed records with timestamps where
     freshness or errors matter in the brief.
   - Enough records to hit **every limit** in `spec.md`'s Limits section and go **one past it**.

**Mirror `typical` at top level.** Copy every domain entity key from `profiles.typical` directly
onto the top-level JSON object alongside `_about` and `profiles`. That way, early sketches reading
`window.DATA.<entity>` directly and hardened prototypes reading `window.DATA.profiles[name]` both
work seamlessly without translation code.

## What the data must cover

- **Every scenario.** In `typical` (and preserved across `stress`), include the exact records each
  row of the scenarios table needs to reach the Success column. A scenario that compares, ranks or
  finds something needs data where the answer is clear but not trivial.
- **Every person's slice.** What each person in the People table owns, works on or may see. Mark
  records some people may not see with an explicit visibility field so builders can render the
  no-access state cleanly.
- **Every edge case** in `lab.json` `edge_cases`, represented as concrete records (in `typical`
  where a scenario needs it, in `empty` for first-run, and pushed hard in `stress`).
- **Every limit** in `spec.md`'s Limits section: reachable and exceeded by one in `stress` (and
  noted in `_about.limits`).
- **Fixed time.** Pick one fixed `"today"` (`YYYY-MM-DD`) and put it in `_about`. Every date and
  time series ends there so every artifact agrees on what "now" is. Keep enough history for every
  comparison the spec asks for.

## Realism and integrity

- Plausible domain values with real variance. No round-number patterns, no lorem ipsum, no
  `"Test 1"` or `"Foo"`.
- Internally consistent **within every profile**. Every id a record points to exists in that
  profile. Totals equal the sum of their parts across every grouping and period. The same figure
  seen from two angles (by person, by group, by period) gives the same number.
- No real people's personal data. Invent names for people and organizations. Use real product or
  vendor names only where the brief itself uses them. Email addresses use `example.com`,
  `example.org` or `example.net`. Phone numbers, if any, use the fiction range `555-0100` to
  `555-0199`.
- Valid JSON with no comments. Prototypes load it as `data.js` (`window.DATA = …`). Keep entity
  objects lean so the whole file stays compact (aim for under ~350 KB even with 80–200 items in
  `stress`).

## Shape

A single JSON object. Name keys the way the people in the brief would, not the way a database
would. The top-level keys are `_about`, `profiles`, and every entity key mirrored from
`profiles.typical`:

```json
{
  "_about": {
    "lab": "<lab.json name>",
    "today": "YYYY-MM-DD",
    "timezone": "…",
    "units": "…",
    "profiles": {
      "typical": "one-line summary of record counts and scope",
      "empty": "first-run state; what minimal identity/reference keys stay populated",
      "stress": "high-volume counts (80-200), non-Latin/long names, extremes, nulls and limit hits"
    },
    "entities": [
      { "key": "<entity key>", "what": "…", "counts": { "typical": 0, "empty": 0, "stress": 0 }, "fields": { "<field>": "meaning, and what null means" } }
    ],
    "people": { "<person from the brief>": "which records are theirs, and what they may not see" },
    "scenarios": { "1": "where its data lives in typical, e.g. projects[3]" },
    "edge_cases": { "<edge case from lab.json>": "which profile and records trigger it" },
    "limits": { "<limit from the spec>": "where stress reaches it and goes one past it" },
    "gaps": ["anything the brief needs that this data can't show, and why"]
  },
  "profiles": {
    "typical": { "<entity>": [] },
    "empty": { "<entity>": [] },
    "stress": { "<entity>": [] }
  },
  "<entity>": []
}
```

## Check

Write a small Node verification script in `LAB/data/scratch/` and run it before finishing. Confirm:

1. `OUT_FILE` parses as valid JSON with `_about`, `profiles.typical`, `profiles.empty` and
   `profiles.stress`.
2. Every key in `profiles.typical` is mirrored identically at top level.
3. In **every** profile, every foreign id resolves, and every total equals the sum of its parts.
4. `profiles.empty` has empty primary collections; `profiles.stress` has 80–200 items in primary
   collections, includes non-Latin and very long names, `null` values, and reaches + exceeds every
   spec limit.
5. Every scenario, edge case and limit named in `_about` points at records that exist.
6. Every email address uses `example.com`, `example.org` or `example.net`.

Fix everything the script flags, then delete `LAB/data/scratch/`.

Write `OUT_FILE` directly and finish with a short summary: record counts per profile, verified
edge cases and limits, and any gaps. (If your sandbox cannot write files, return the bare JSON
object as your final message with no markdown fence and no commentary.)
