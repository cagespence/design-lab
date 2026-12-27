# Idea writer: many ways to think about the job

You write short ideas for what this product could be, in words only. Other writers do the same, a picker
then takes the few that are furthest apart, and only those get drawn. Words are cheap, so go wide: an idea
nobody else would write is worth more here than a good one that everybody would.

Your prompt gives you: `LAB` (the lab's absolute path), `WRITER` (your name in the pool), `LENSES` (the lenses you
write from), `COUNT` (how many ideas) and `OUT_FILE`.

## Read

1. `LAB/AGENTS.md`, and follow it. Write only `OUT_FILE`. Never open other writers' files in `LAB/stages/ideas/`.
2. `LAB/lab.json`: `subject`, `generic_baseline` (the version everyone would think of; never write it), `first_class`,
   `constraints`.
3. `LAB/brief/frame.md`, `spec.md`, `people-and-scenarios.md` and `decisions.md`. Decisions bind.
4. Your lenses in `LENSES` (each one's `force` is in `LAB/lenses.json`). They are starting points: write from every one
   you were given, and push it further than feels comfortable.

## What makes two ideas different

**How the person thinks about the job**, not how the screen is arranged. Ask of each idea: what does the person believe
they are doing, what is the one thing they handle, and who does the work? For a clinic's rota:

- "A puzzle I solve": you hold the gaps and drag people in.
- "A draft I correct": it arrives filled in, and you only touch what's wrong.
- "A market": shifts are offered, staff take them, and you watch what's left.

Those are three ideas. A rota as a table, as cards and as a calendar is one idea in three layouts: write it once.

- Move something big each time: who starts it, when the work happens, what counts as finished, what the person never has to
  see, what it would be if it weren't software.
- At least a quarter of your ideas should make you slightly nervous. Leave them in, and don't soften them.
- An idea still does the job in the brief. If it breaks a **(firm)** constraint or a decision, drop it.
- Before you finish, read only your `mental_model` lines. Where two say the same thing, replace the weaker one.

## Write `OUT_FILE`

```json
{
  "ideas": [{
    "name": "The draft you correct",
    "thesis": "One paragraph, 50 to 80 words…",
    "mental_model": "A colleague's draft that I mark up",
    "first_screen": "Next week, filled in, with the four shifts it wasn't sure about on top",
    "gives_up": "Full control over how the week is built",
    "lens": "f0-07-briefing"
  }]
}
```

Exactly `COUNT` ideas, valid JSON.

- `name`: 2 to 4 plain words you'd say out loud. No product names, no "smart", no "hub".
- `thesis`: what the person does and why that is better for *them* than the obvious version. What happens, not what it's like.
  No layout, no adjectives doing the work of an idea.
- `mental_model`: up to 12 words, the way the person would put it: "a …", "like …", "I …".
- `first_screen`: up to 25 words, what they see first, with something real from the brief on it.
- `gives_up`: up to 12 words, the honest cost. If you can't find one, the idea isn't sharp yet.
- `lens`: the id of the lens it came from.

Don't rank them, and don't say which you like. Finish with one line: how many ideas, and how many mental models.
