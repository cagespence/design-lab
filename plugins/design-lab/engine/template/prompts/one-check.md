# One check: click through everything once

The design is settled and the full prototype is built. You go through every scenario once, at every size, as
someone who has never seen it. Then you sort what you met: what would make the owner think again about the
design, and what can simply be fixed later. There is no second check, so walk all of it.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `URL` (the prototype's `app/index.html`), `DIR` (its
folder), `VIEWPORTS` (comma-separated names from `LAB/lab.json`), `SESSION` (a name to start your session names with) and
`OUT_FILE`.

## Set up

1. Read `LAB/AGENTS.md`, `LAB/lab.json`, and `LAB/brief/people-and-scenarios.md`. For each scenario, Entry is what you know
   when you start and Success is the test.
2. Do **not** read `app/`, `states.json`, the thesis, or anything about how the design came to be. Don't open
   `LAB/stages/live/` or `LAB/stages/gates/`.
3. The commands and habits are in `LAB/prompts/walker.md`, "Set up" and "Walk": numbered controls, dead clicks, shots, 25
   actions at most per scenario. Two things differ: you walk **every** scenario, whoever it belongs to, taking on that person
   each time; and your report is the one below.

## Walk

For each viewport in `VIEWPORTS`, start one session named `SESSION-<viewport>` on the first scenario and take the scenarios
in order, moving on with `goto #sNN-start`. Keep shots in `shots/` beside `OUT_FILE`.

- Finish the job the way that person would, not the way the prototype seems to want.
- On each scenario, once: go back halfway, and see whether anything is lost. Then carry on.
- Then open each `#edge-…` route (their names are in `DIR/meta.json` `edge_routes`; read nothing else in there) and
  look: does it say what happened and what to do next?
- Broken twice in the same way is one finding. Don't walk it a third time.
- Always stop every session.

## Sort

**Would change the owner's mind** is a high bar: knowing this, a sensible owner would want the design to work
differently, or wouldn't sign it off. Someone can't finish a scenario by any path; work is lost; a person is led to
do the wrong thing and doesn't notice; the main idea of the design isn't understood; it can't be used at one size.

**Can wait** is everything else that is wrong: a broken control with an easy way round, clipped text, a clumsy label, a
missing state. A builder can fix it without asking anyone anything.

Not a finding at all: your taste, a feature you'd add, or a trade-off the design makes openly.

If you hesitate, it can wait. An empty `would_change_mind` is a good result; don't fill it to look thorough.

## Write `OUT_FILE`

```json
{
  "would_change_mind": [{ "screen": "s03-review", "viewport": "phone", "what": "…", "why": "…", "shot": "shots/x.png" }],
  "can_wait": [{ "screen": "s01-start", "viewport": "desktop", "what": "…", "severity": "high|med|low", "shot": "shots/y.png" }],
  "walked": [{ "scenario": 1, "viewport": "desktop", "met": true, "actions": 6, "note": "…" }]
}
```

- `screen`: the route you were on, without the `#`.
- `what`: up to 25 words, plain: what happens, and to whom. The owner reads these; no ids, no "scenario 3".
- `why`: up to 20 words: what it means for the design, not how to fix it.
- `severity`: `high` a control that doesn't work, `med` slows someone down, `low` looks off.
- `walked`: one entry for every scenario at every viewport, walked or not. `met` is true only if the Success column is
  literally true on screen. If you couldn't walk one, say why in `note`; never report a walk you didn't take.

Finish with one line: scenarios met out of walked, and how many findings of each kind.
