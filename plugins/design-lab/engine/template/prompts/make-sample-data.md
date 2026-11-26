# Make the sample data

Every sketch, storyboard and prototype in this lab uses the same realistic data, so that judges
compare designs and not made-up numbers. You write that data once, at intake. Your prompt gives
you: `LAB` (the lab's absolute path) and `OUT_FILE` (`LAB/data/sample-data.json`).

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`: the key concepts, every capability, the Limits and the reading rules.
3. `LAB/brief/people-and-scenarios.md`: every person, entry point and scenario.
4. `LAB/brief/decisions.md`, if it has any decisions yet.
5. `LAB/lab.json`: `name`, `subject`, `first_class`, `edge_cases` and `constraints`.
6. `LAB/data/README.md`.

Don't design screens, and don't add features the brief doesn't have. The data describes the world
the product works on, not the product.

## What the data must cover

- **Every scenario.** For each row of the scenarios table, the records that person needs to reach
  the Success column. A scenario that compares, ranks or finds something needs data where the
  answer is clear but not trivial.
- **Every person's slice.** What each person in the People table owns, works on or may see. Mark
  records some people may not see with a field that says who can see them, so builders can show
  the no-access state.
- **Every edge case** in `lab.json` `edge_cases`, as data that triggers it. At least:
  - empty sets: a person, group or period with nothing in it yet
  - very long names, near the longest the product would allow, and names with accents and
    non-Latin scripts
  - very large and very small numbers, zero, and negative values where they can occur
  - missing values, as `null`, with what `null` means said in `_about`
  - data some people may not see
  - stale or failed data, with timestamps, if errors or freshness matter in the brief
- **Every limit** in the spec's Limits section: enough records to reach each limit and go one past
  it.
- **Time.** Pick one fixed "today" and put it in `_about`. Every date and time series ends there, so
  every artifact agrees on what "now" is. Keep enough history for every comparison the spec asks
  for.

## Realism

- Plausible values for the domain, with the variance real data has. No round-number patterns, no
  lorem ipsum, no "Test 1" or "Foo".
- Internally consistent. Every id a record points to exists. Totals equal the sum of their parts,
  in every grouping and every period the data offers. The same figure seen from two angles (by
  person, by group, by period) gives the same number.
- No real people's personal data. Invent names for people and organizations. Use real product or
  vendor names only where the brief itself uses them. Email addresses use `example.com`,
  `example.org` or `example.net`. Phone numbers, if any, use a range reserved for fiction, such as
  555-0100 to 555-0199.
- Valid JSON with no comments. Prototypes load it as `data.js` (`window.DATA = …`). Keep it under
  about 200 KB: enough rows to look real, not a database.

## Shape

A top-level object. Name keys the way the people in the brief would, not the way a database would.
The first key is `_about`:

```json
{ "_about": {
    "lab": "<lab.json name>", "today": "YYYY-MM-DD", "timezone": "…", "units": "…",
    "entities": [{ "key": "<top-level key>", "what": "…", "count": 0, "fields": { "<field>": "meaning, and what null means" } }],
    "people": { "<person from the brief>": "which records are theirs, and what they may not see" },
    "scenarios": { "1": "where its data lives, e.g. projects[3], tasks where owner = …" },
    "edge_cases": { "<edge case from lab.json>": "where it lives" },
    "limits": { "<limit from the spec>": "where the data reaches it and goes past it" },
    "gaps": ["anything the brief needs that this data can't show, and why"] },
  "…": [] }
```

## Check

Write a small script that checks the file: every reference resolves, every total equals the sum of
its parts, every scenario, edge case and limit listed in `_about` points at records that exist, and
no email address uses a domain other than the example ones. Keep the script in `LAB/data/scratch/`,
run it, fix what it finds, then delete the folder.

Write `OUT_FILE` if you can. Either way, return the same JSON as your final message: the bare
object, with no markdown fence and no commentary.
