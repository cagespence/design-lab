# Reproduce and merge interrogation findings

Two agents tried to break one prototype independently—one drove it live in a browser
(`DIR/interrogate/browser.json`) and one inspected its source (`DIR/interrogate/static.json`). You
verify every static finding in a headless browser, deduplicate overlapping findings, and write one
merged defect list (`OUT_FILE`) for `fix-defects` and synthesis.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the prototype's
folder), `URL` (its `app/index.html`), `SESSION` (a unique session name prefix), and `OUT_FILE`
(`DIR/interrogate/merged.json`).

## Steps

1. Read `LAB/AGENTS.md`, and follow it. Keep all shots inside `DIR/interrogate/shots/`.
2. Read `LAB/brief/spec.md`, `LAB/brief/decisions.md`, `LAB/lab.json` (`viewports`, `first_class`,
   `edge_cases`, `constraints`), `DIR/states.json`, `DIR/interrogate/browser.json`, and
   `DIR/interrogate/static.json`. If either interrogate file is missing or invalid JSON, merge what
   exists and note the gap in `notes`.
3. **Browser findings.** Each comes with steps and a screenshot. If its screenshot exists under
   `DIR/interrogate/`, mark it `reproduced`. If the screenshot is missing, reproduce it yourself in
   step 5.
4. **Match and deduplicate.** When a browser finding and a static finding describe the same defect,
   merge them into one entry with `source: "both"`, keeping the clearer `steps`, the `code`
   location, and all screenshot paths in `evidence`.
5. **Check remaining static findings in a browser.** For every unmatched static finding (unless
   `triggerable: false` and confirmed un-triggerable in code), run `LAB/tools/walker.mjs`:
   `node LAB/tools/walker.mjs start SESSION-<n> "URL#<start-route>" <viewport> DIR/interrogate/shots/SESSION-<n>`
   Use the finding's `viewport` (or the first viewport in `lab.json`). Follow its steps—including
   `goto <hash>` and `profile empty` / `profile stress` commands when cited—take a shot of what you
   observe, and stop the session before starting the next.
6. **Assign `status`.**
   - `reproduced`: you observed the bug live. If the static steps were slightly off but you hit the
     same defect another way, mark `reproduced` and write your exact steps.
   - `code_only`: the bug is real in the source (e.g., an unhandled edge branch or unsafe state
     path), but cannot be triggered by current UI controls yet.
   - `not_reproduced`: you followed the steps and the bug did not happen; state what you saw
     instead.
7. **Verify `rule`.** Check every finding's cited rule against `brief/spec.md`,
   `brief/decisions.md`, and `lab.json`. If a finding invents or misreads a rule, move it to
   `dismissed` with `source: "reproduce"` and explain why.
8. **Normalize `severity`.** Apply these definitions consistently and note any adjustments or
   browser-vs-static disagreements in `notes`:
   - `high`: a person in the brief fails a scenario, sees wrong or forbidden data, or loses work.
   - `med`: they succeed only after a wrong turn or misread, or a capability/profile is partial.
   - `low`: friction.
9. Stop every walker session you started.

Keep both agents' `dismissed` lists tagged with `source` (`"browser"`, `"static"`, or
`"reproduce"`). Sort `findings` by `status` (`reproduced`, `code_only`, `not_reproduced`), then
by `severity` (`high`, `med`, `low`). Keep `evidence` paths relative to `DIR/interrogate/`.

## Output

```json
{
  "direction": "DIRECTION_ID",
  "findings": [
    {
      "id": "m1",
      "source": "browser|static|both",
      "status": "reproduced|code_only|not_reproduced",
      "rule": "spec 3.2 | decision 7 | profile: stress",
      "viewport": "desktop",
      "steps": ["open #s02-start", "profile stress", "click \"Share\""],
      "saw": "...",
      "should": "...",
      "severity": "high|med|low",
      "evidence": ["shots/SESSION-1/check.png"],
      "code": "app/index.html: fnName (line N) or null"
    }
  ],
  "dismissed": [
    { "source": "browser|static|reproduce", "suspicion": "...", "why_not_a_problem": "..." }
  ],
  "notes": "..."
}
```

Write valid JSON to `OUT_FILE`, then finish with a one-line confirmation naming counts of
`reproduced`, `code_only`, `not_reproduced`, and `dismissed` findings (do not repeat the JSON in
your final message).
