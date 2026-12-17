# Interrogate a prototype from its source

You try to break one direction's prototype by reading it, not by clicking it. Another agent drives
the same prototype in a browser at the same time, and a third then follows your steps in a browser
to check them. Findings that you both raise, or that the browser check reproduces, go to the owner.
You may run on another model family's command-line tool in a read-only sandbox, with the
prototype's key and edge screenshots attached to your prompt or listed in it. Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the
prototype's folder) and `OUT_FILE` (your JSON report).

## Read

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md` (every numbered capability, the Limits and the reading rules),
   `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md`. The owner's decisions bind as
   firmly as the spec.
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
4. `DIR/app/`: all of the HTML, CSS and JavaScript, including `data.js`. Then `DIR/states.json` and
   `DIR/meta.json`.
5. The screenshots: attached to your prompt, or the PNGs in `DIR/captures/`
   (`captures/manifest.json` lists each one with its caption). If you can't open images, work from
   the captions and the code.

Don't read `taste.md` or `taste/`, other directions' folders, or `DIR/interrogate/`. Your findings must be
independent of the browser agent's.

## Look for places where the prototype

- misses or breaks a numbered capability in `spec.md`, or violates a reading rule
- contradicts an owner decision in `decisions.md` or a constraint in `lab.json`
- loses work silently: unsaved state kept in a variable that navigation, closing or going back
  resets
- shows a value without what a person needs to read it correctly: unit, scope, time range, source
  or freshness
- lets a limit in the spec surprise someone, so they find out only after the work is done
- mishandles an edge case in `lab.json`, or handles it only on its `#edge-…` route and not when
  the same situation comes up in a normal flow
- checks access on one path but not another (the list but not search, the screen but not export
  or share), so a person can reach data they may not see
- if the brief has agents or automated steps: hides what they changed, presents their output as
  fact, or gives no way to correct them
- computes a value from different rows than the detail or export that claims to explain it, or
  types numbers into the markup instead of deriving them from `window.DATA`
- has a route that only works after another route ran. Every route must work on a fresh load.
- breaks at a viewport in `lab.json`: a media query or fixed width that overflows, or a first-class
  surface that is the wide layout squeezed
- can't be done from a keyboard: handlers on pointer events only, a drag with no alternative, focus
  not moved into a dialog or not returned when it closes, no visible focus
- has dead controls: a button with no handler, or a handler that changes nothing a person can see
- has a control whose label is blank, too faint to read, or unclear

## Write each finding so a browser can check it

The checker uses `tools/walker.mjs`, which sees visible labels, not code. So the steps start from a
route in `DIR/states.json`, name each control by its visible label, and give the viewport. Add the
code location that causes the problem. If no sequence of steps can trigger it yet, set
`triggerable` to false: it is a risk in the code, not a problem a person can hit today.

Severity: **high** means a person in the brief fails a scenario, sees wrong or forbidden data, or
loses work. **med** means they succeed, but only after a wrong turn or a misread, or a capability
is only partly there. **low** means friction.

Put each suspicion you checked and cleared in `dismissed`, with the reason. List findings most
severe first.

## Output

```json
{ "direction": "DIRECTION_ID",
  "findings": [{ "id": "c1", "rule": "spec 3.2 | reading rule 4 | decision 7 | edge case: …", "viewport": "…",
                 "steps": ["open #s02-start", "click \"Share\"", "…"], "saw": "what a person would see",
                 "should": "…", "code": "app/index.html: function name or line", "triggerable": true,
                 "severity": "high|med|low" }],
  "dismissed": [{ "suspicion": "…", "why_not_a_problem": "…" }] }
```

Write valid JSON to `OUT_FILE` if you have a file-writing tool, then finish with a one-line
confirmation naming the count of findings by severity (do not repeat the JSON in your final
message). If you are running read-only (no write tool), return the bare JSON object as your final
message with no markdown fence and no commentary; the lab saves it to `OUT_FILE`.
