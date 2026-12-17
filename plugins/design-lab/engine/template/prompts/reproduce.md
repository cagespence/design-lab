# Reproduce and merge interrogation findings

Two agents tried to break one prototype, independently, usually on different model families. One
drove it in a browser (`DIR/interrogate/browser.json`). The other read its source
(`DIR/interrogate/static.json`). You check the source findings in a real
browser and merge both lists into the one that the chair, the next builders and the owner rely on.
Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the prototype's
folder), `URL` (its `app/index.html`), `SESSION` (a unique session name prefix) and `OUT_FILE`
(`DIR/interrogate/merged.json`).

## Steps

1. Read `LAB/brief/spec.md`, `LAB/brief/decisions.md`, `LAB/lab.json` (`viewports`, `first_class`,
   `edge_cases`, `constraints`), `DIR/states.json` and both interrogate files. If one file is
   missing or isn't valid JSON, merge what exists and say so in `notes`.
2. **Browser findings.** They came with steps and a screenshot. If the screenshot exists under
   `DIR/interrogate/`, mark the finding `reproduced`. If it's missing, follow the steps yourself
   (step 4).
3. **Match.** A source finding and a browser finding about the same problem become one finding with
   `source: "both"`. Keep the clearer steps and both pieces of evidence.
4. **Source findings.** Follow the steps of each one that is left, with `LAB/tools/walker.mjs` (the
   commands are in `LAB/prompts/walker.md`). Use one session per finding:
   `node LAB/tools/walker.mjs start SESSION-<n> "URL#<first route in the steps>" <viewport> DIR/interrogate/shots/SESSION-<n>`
   Use the finding's viewport, or else the first viewport in `lab.json`. Take a shot of what you
   see, and stop the session before you start the next one.
5. **Status.** Mark each finding:
   - `reproduced`: you saw it. A finding whose steps are wrong, but whose problem you reached
     another way, is reproduced; write your steps.
   - `not_reproduced`: you followed the steps and the problem wasn't there. Say what you saw
     instead.
   - `code_only`: the problem is real in the source, but a person can't trigger it yet.
6. **Rule.** Check each finding's `rule` against the brief. A finding that cites a rule the brief
   doesn't have, or misreads one, moves to `dismissed` with the reason.
7. **Severity.** Set it by these definitions, and say in `notes` where you changed one or where the
   two agents disagreed. **high**: a person in the brief fails a scenario, sees wrong or forbidden
   data, or loses work. **med**: they succeed, but only after a wrong turn or a misread, or a
   capability is only partly there. **low**: friction.
8. Stop every session you started.

Keep both agents' `dismissed` lists, marked with their source. Sort findings by status
(`reproduced`, `code_only`, `not_reproduced`), then by severity. `evidence` paths are relative to
`DIR/interrogate/`.

## Output

```json
{ "direction": "DIRECTION_ID",
  "findings": [{ "id": "m1", "source": "browser|static|both", "status": "reproduced|not_reproduced|code_only",
                 "rule": "…", "viewport": "…", "steps": ["…"], "saw": "…", "should": "…",
                 "severity": "high|med|low", "evidence": ["shots/SESSION-3/…png"], "code": "… or null" }],
  "dismissed": [{ "source": "browser|static|reproduce", "suspicion": "…", "why_not_a_problem": "…" }],
  "notes": "…" }
```

Write valid JSON to `OUT_FILE`, then finish with a one-line confirmation naming the count of
reproduced, code-only and dismissed findings (do not repeat the JSON in your final message).
