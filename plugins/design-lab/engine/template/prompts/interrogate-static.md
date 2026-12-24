# Interrogate a prototype from its source

You try to break one direction's prototype by inspecting its source code and captured screens,
without opening a browser. A second agent probes the same prototype live in a browser at the same
time, and a third checks your findings in a browser and merges both lists.

You may run on another model family's CLI in a read-only sandbox, with key and edge screenshots
attached to or listed in your prompt. Your prompt gives you: `LAB` (the lab's absolute path),
`DIRECTION_ID`, `DIR` (the prototype's folder), and `OUT_FILE` (`interrogate/static.json`).

## Read

1. `LAB/AGENTS.md`, and follow it. You are read-only on `LAB` and `DIR`.
2. `LAB/brief/spec.md` (every numbered capability, Limits, and reading rules),
   `LAB/brief/people-and-scenarios.md`, `LAB/brief/decisions.md`, and `LAB/brief/frame.md`
   (goals, non-goals, and firm constraints). Confirmed decisions bind as firmly as `spec.md`.
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases`, `constraints`, and
   `stages.harden.data_profiles`.
4. `DIR/app/`: all HTML, CSS, and JavaScript (including data files), plus `DIR/states.json` and
   `DIR/meta.json`.
5. Screenshots attached to your prompt or in `DIR/captures/` (`captures/manifest.json` lists each
   with its caption). If you cannot view images, work from the captions and code.

Do NOT read other directions' folders or `DIR/interrogate/`. Keep your findings independent of the
browser interrogator.

## Look for places where the prototype

- misses or breaks a numbered capability in `spec.md`, or violates a reading rule
- contradicts a decision in `brief/decisions.md` or a constraint in `lab.json`
- loses work silently: unsaved input held only in transient variables reset by hash navigation,
  modal close, back, profile switch, or re-render
- shows a computed value without required reading context (unit, scope, time range, source, or
  freshness)
- lets a limit in `spec.md` surprise someone only after they finish working
- mishandles an edge case in `lab.json`, or fakes it only on its `#edge-*` route instead of
  handling it when the same state happens in normal flows
- **breaks data-profile switching:** missing or buggy `window.gateDataProfiles()` /
  `window.gateSetDataProfile(name)`, hardcoded counts/strings in HTML that ignore `empty` or
  `stress` datasets, uncaught null/undefined access on `empty`, or layout/scroll failure on `stress`
- leaks restricted data across paths (checked in list rendering, but skipped in search, detail,
  export, share, or cached state)
- has data inconsistency: summary counts/totals hardcoded in markup or derived from different rows
  than the detail/export view
- depends on prior route execution: a hash route fails or leaves stale overlays when loaded fresh
  or entered via `goto` after another scenario
- breaks at a viewport in `lab.json`: fixed widths or media queries that cause horizontal overflow,
  or a first-class surface that merely squeezes the wide layout
- breaks keyboard access: pointer-only handlers, drag without keyboard equivalent, dialog focus not
  moved inside or restored on close, missing visible focus ring
- has dead controls: buttons/links with missing handlers, broken selectors, or handlers that change
  nothing visible
- has controls with blank, unreadable, or ambiguous labels

## Write each finding so a browser can check it

The reproduction agent drives `tools/walker.mjs`, which sees visible labels and supports `goto` and
`profile <name>`, not internal code symbols. Write `steps` starting from a route in
`DIR/states.json`, naming controls by their visible label, and specifying `viewport`. Include the
exact `code` location causing the bug. If no user steps can trigger the bug yet, set
`triggerable: false`.

- **Severity.**
  - `high`: a person in the brief fails a scenario, sees wrong or forbidden data, or loses work.
  - `med`: they succeed only after a wrong turn or misread, or a capability/profile is partial.
  - `low`: friction.
- Put every suspicion you checked and cleared in `dismissed` with the reason.
- List findings most severe first.

## Output

```json
{
  "direction": "DIRECTION_ID",
  "findings": [
    {
      "id": "c1",
      "rule": "spec 3.2 | reading rule 4 | decision 7 | edge case: ... | profile: empty",
      "viewport": "desktop",
      "steps": ["open #s02-start", "profile empty", "click \"Export\""],
      "saw": "what a person would see",
      "should": "...",
      "code": "app/index.html: exportRows (line 412)",
      "triggerable": true,
      "severity": "high|med|low"
    }
  ],
  "dismissed": [
    { "suspicion": "...", "why_not_a_problem": "..." }
  ]
}
```

Write valid JSON to `OUT_FILE` if you have a file-writing tool, then finish with a one-line
confirmation naming finding counts by severity (do not repeat the JSON in your final message). If
you are running read-only (no write tool), return the bare JSON object as your final message with
no markdown fence and no commentary; the lab saves it to `OUT_FILE`.
