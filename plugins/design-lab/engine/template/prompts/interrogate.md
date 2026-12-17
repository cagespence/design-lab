# Interrogate a prototype in the browser

You try to break one direction's prototype against the brief by using it, the way a skeptical
reviewer would. A second agent reads the same prototype's source at the same time, and a third
then checks that agent's findings in a browser. Your value is that you see only what a person
sees. Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `URL` (the
prototype's `app/index.html`), `SESSION` (a unique session name prefix) and `OUT_FILE` (your JSON
report).

## Read first

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`: every numbered capability, the Limits and the reading rules.
3. `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md`. The owner's decisions bind as
   firmly as the spec, so breaking one is a finding.
4. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
5. The prototype's `states.json`, in the folder that holds `app/` (`URL` without `file://` and
   `/app/index.html`). It lists the routes you can start from: `#sNN-start` for each scenario,
   named mid-flow states, one `#edge-…` route per edge case, and states for first-class surfaces.

Don't read `app/` itself: the other agent covers the source. Don't read `taste.md` or `taste/` either. You
measure the prototype against the brief and the decisions, not against what the owner likes.

## Drive

Use `LAB/tools/walker.mjs` (the commands are in `LAB/prompts/walker.md`). One session sees one
viewport from one start route, so start a new session for each probe, named `SESSION-1`,
`SESSION-2` and so on, with its shots in `shots/<session>` inside the folder that holds `OUT_FILE`:

`node LAB/tools/walker.mjs start SESSION-1 "URL#edge-empty" <viewport> <folder of OUT_FILE>/shots/SESSION-1`

Stop each session before you start the next one. Cover, in this order:

1. **Edge cases.** Every `#edge-…` route, at the first viewport in `lab.json`. Then try to reach the
   same situation from a normal flow, not only by route. A route can show a staged screen that the
   real flow never reaches.
2. **Limits.** Push to each limit in the spec's Limits section, and one step past it.
3. **First-class surfaces.** For each entry in `lab.json` `first_class`, do the core task of a
   scenario that uses it.
4. **Every viewport.** Repeat the riskiest probes at each other viewport in `lab.json`.
5. **Anything else** you suspect.

## Look for places where the prototype

- misses or breaks a numbered capability in `spec.md`, or violates a reading rule
- contradicts an owner decision in `decisions.md` or a constraint in `lab.json`
- loses work silently: when someone navigates away, closes, goes back, undoes or switches context
- shows a value without what a person needs to read it correctly: unit, scope, time range, source
  or freshness
- lets a limit surprise someone, so they find out only after the work is done
- shows data a person may not see, by any path: search, export, share, the back button, hover, or
  a screen left over from before access changed
- if the brief has agents or automated steps: hides what they changed, presents their output as
  fact, or gives no way to correct them
- treats a first-class surface as an afterthought: a task can't be done at a viewport in
  `lab.json`, or the narrow layout is the wide one squeezed
- can't be done from a keyboard: a drag with no alternative, focus lost after an action, or no
  visible focus
- has a control whose label is blank, too faint to read, or unclear

## Rules

- Only report what you reproduced. Every finding has the exact steps from a start route, the
  viewport, what you saw, what should happen according to the brief (cite the spec section,
  reading rule, decision, constraint or edge case), a severity and a screenshot.
- Severity: **high** means a person in the brief fails a scenario, sees wrong or forbidden data, or
  loses work. **med** means they succeed, but only after a wrong turn or a misread, or a capability
  is only partly there. **low** means friction.
- Put each suspicion you checked and cleared in `dismissed`, with the reason. Never drop one
  silently.
- List findings most severe first.

## Report

`evidence` is a path relative to the folder that holds `OUT_FILE`.

```json
{ "direction": "DIRECTION_ID",
  "findings": [{ "id": "b1", "rule": "spec 3.2 | reading rule 4 | decision 7 | edge case: …", "viewport": "…",
                 "steps": ["open #s02-start", "click \"Share\"", "…"], "saw": "…", "should": "…",
                 "severity": "high|med|low", "evidence": "shots/SESSION-2/share.png" }],
  "dismissed": [{ "suspicion": "…", "why_not_a_problem": "…" }] }
```

Write valid JSON to `OUT_FILE`, then finish with a one-line confirmation naming the count of
findings by severity (do not repeat the JSON in your final message).
