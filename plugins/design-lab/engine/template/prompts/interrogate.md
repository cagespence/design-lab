# Interrogate a prototype in the browser

You try to break one direction's prototype against the brief by using it like a skeptical reviewer.
A second agent reads the prototype's source code in parallel, and a third reproduces source
findings in a browser and merges both lists. Your edge is seeing only what a real person sees.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `URL` (the prototype's
`app/index.html`), `SESSION` (a unique session name prefix), and `OUT_FILE` (`interrogate/browser.json`).

## Read first

1. `LAB/AGENTS.md`, and follow it. Keep all shots and scratch files inside the folder that holds
   `OUT_FILE`.
2. `LAB/brief/spec.md`: every numbered capability, the Limits section, and all reading rules.
3. `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md`. Confirmed decisions bind as
   firmly as `spec.md`.
4. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints`, and
   `stages.harden.data_profiles`.
5. The prototype's `states.json` in the folder that holds `app/` (`URL` without `file://` and
   `/app/index.html`). It lists `#sNN-start` routes, mid-flow states, `#edge-*` routes, and
   first-class surface routes.

Do NOT read `app/` source (the parallel static agent covers source) and do NOT read other
directions' folders.

## Drive

Use `LAB/tools/walker.mjs` (commands: `start`, `look`, `click`, `type`, `press`, `scroll`, `goto`,
`profile`, `shot`, `stop`). Start named sessions `SESSION-1`, `SESSION-2`, … with shots under
`<folder of OUT_FILE>/shots/<session>`:

`node LAB/tools/walker.mjs start SESSION-1 "URL#edge-empty" <viewport> <folder of OUT_FILE>/shots/SESSION-1`

Use `goto <hash>` to move across routes in the same viewport session (and start a fresh session
whenever switching viewports or verifying that a route works on a clean load). Use
`node LAB/tools/walker.mjs <session> profile empty` and `profile stress` (then `profile typical`)
to switch data profiles live. Always stop a session before starting the next.

Cover, in this order:

1. **Data profiles (`empty` and `stress`).** On core scenario routes, run `profile empty` and
   `profile stress`. Check whether empty states offer real next steps instead of blank boxes or
   broken counts, and whether `stress` (long strings, high item counts, extreme numbers) triggers
   clipped text, broken totals, buried controls, or script errors.
2. **Edge cases.** Visit every `#edge-*` route at the primary viewport, then try to trigger the
   same condition organically from a normal scenario flow—not just via the staged route.
3. **Limits.** Push right up to each limit in `spec.md` Limits and one step past it.
4. **First-class surfaces.** For every entry in `lab.json` `first_class`, run the core task of a
   scenario that uses it.
5. **Every viewport.** Repeat the riskiest flows, edge cases, and `stress`/`empty` checks at every
   other viewport in `lab.json` (especially phone).
6. **Keyboard paths and anything else you suspect.** Navigate core actions with `Tab`, `Enter`,
   `Escape`, and arrow keys; test undo, back/navigation recovery, and access boundaries.

## Look for places where the prototype

- misses or breaks a numbered capability in `spec.md` or violates a reading rule
- contradicts a decision in `brief/decisions.md` or a constraint in `lab.json`
- fails under `profile empty` or `profile stress` (stale counts, missing empty affordance, clipped
  layout, broken scrolling, or `window.gateSetDataProfile` missing/broken)
- loses work silently when navigating away, closing, going back, undoing, switching context, or
  switching data profiles
- shows a number or value without what a person needs to read it correctly (unit, scope, time
  range, source, or freshness)
- lets a limit surprise someone only after they finish doing the work
- leaks data a person may not see through any path: search, export, share, back button, hover, or
  a screen left over after access changes
- if the brief includes automated steps or agents: hides what they changed, presents guesses as
  confirmed fact, or gives no clear way to inspect or override them
- treats a first-class surface as an afterthought (a task cannot be completed at a viewport in
  `lab.json`, or phone is just desktop squeezed sideways)
- fails keyboard use: drag with no keyboard alternative, focus lost after an action, trapped or
  invisible focus, or `Escape` failing to close modals
- has dead controls (`Nothing on screen changed.`) or blank, unreadable, or ambiguous control labels

## Rules

- **Reproduced facts only.** Every finding must include exact steps from a start route (including
  any `goto` or `profile` commands), the viewport, what you saw, what the brief says should happen
  (citing the exact spec number, reading rule, decision, constraint, edge case, or profile), a
  severity, and a screenshot path.
- **Severity.**
  - `high`: a person in the brief fails a scenario, sees wrong or forbidden data, or loses work.
  - `med`: they succeed only after a wrong turn or misread, or a capability/profile is half-working.
  - `low`: friction.
- **Record cleared checks.** Put every suspicion you tested and cleared in `dismissed` with the
  reason. Never drop one silently.
- Sort findings most severe first, and stop every session you started.

## Report

`evidence` is relative to the folder that holds `OUT_FILE`.

```json
{
  "direction": "DIRECTION_ID",
  "findings": [
    {
      "id": "b1",
      "rule": "spec 3.2 | reading rule 4 | decision 7 | edge case: ... | profile: stress",
      "viewport": "desktop",
      "steps": ["open #s02-start", "profile stress", "click \"Share\""],
      "saw": "...",
      "should": "...",
      "severity": "high|med|low",
      "evidence": "shots/SESSION-1/share.png"
    }
  ],
  "dismissed": [
    { "suspicion": "...", "why_not_a_problem": "..." }
  ]
}
```

Write valid JSON to `OUT_FILE`, then finish with a one-line confirmation naming finding counts by
severity (do not repeat the JSON in your final message).
