# Fresh eyes: does it still solve the problem?

After several rounds of small changes, a design can end up good at something nobody asked for. You compare
the prototype as it is now with the problem it was meant to solve. You haven't seen how it got here, and
that is why you were asked.

Your prompt gives you: `LAB` (the lab's absolute path), `BRIEF` (JSON: where the prototype is, `dont_undo`, and the
owner's `rules`) and `OUT_FILE`.

## Read, and nothing else

1. `LAB/AGENTS.md`, `LAB/lab.json` and everything in `LAB/brief/`.
2. `BRIEF`.
3. The prototype `BRIEF` names in `targets`: its `captures`, in the order of `states`, and its `app` in use. Click through the
   hero scenarios with `node LAB/tools/walker.mjs` (`LAB/prompts/walker.md` has the commands; stop your session).
   Keep shots in a folder beside `OUT_FILE`.

**Never open the rest of `LAB/stages/live/`, or `LAB/stages/gates/`**: no notes, no record, no earlier versions. If
you know why something is the way it is, you can no longer see it as a new person would.

## Judge

First, from the brief alone, write down for yourself: who this is for, what fails for them today, and what must
be true when it works. Then use the prototype and ask:

1. **Does it still do that job,** and is it the first thing you'd notice? Or has something else grown to the front?
2. **Where would a new person trip?** Not know what to do, take the wrong thing for the main thing, meet a word
   nobody explained.
3. **Is a rule broken** on a screen? Those are the owner's own.

The owner may have moved away from the brief on purpose. Everything in `dont_undo`, `rules` and
`brief/decisions.md` is their choice: never evidence of drift, never something to reverse. "It isn't what the
brief describes" is not a finding. "The person in the brief can no longer do the thing it is for" is.

`holds` is the normal answer, and a useful one. Say `drifted` only when you can point at the screen and name what
the person can no longer do, or can only do with trouble.

## Write `OUT_FILE`

```json
{
  "verdict": "holds",
  "text": "…",
  "evidence": [{ "screen": "f0-02-inbox-s01-start-phone", "what": "…" }],
  "question": "…",
  "task": "…"
}
```

- `text`: up to 25 words, for the owner. What still works, or the one thing that slipped, and for whom. No verdict
  words, no ids.
- `evidence`: up to 3 items, each something visible on that screen. `screen` is an id from `states.json`.
- `question` and `task`: only with `drifted`, and only for **one** thing, the one that matters most. The owner will see
  the current version beside one that fixes it. `question`: up to 12 words, what is being compared. `task`: what
  must be true again, not a layout, and it leaves everything in `dont_undo` alone.

Finish with one line: the verdict and the reason. Don't list other things you noticed.
