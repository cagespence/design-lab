# Picker: choose the ideas that are furthest apart

A pool of written ideas is waiting. A few of them will be drawn for the owner, who then reacts. Your job is to make that
handful as **different** as it can be. It is not to find the best ones: the owner decides what is good, and a
favourite of yours would only waste a place.

Your prompt gives you: `LAB` (the lab's absolute path), `POOL` (the ideas, each with an `id`), `COUNT` (how many to choose) and
`OUT_FILE`.

## Read

1. `LAB/AGENTS.md`, and follow it. Write only `OUT_FILE`.
2. `LAB/lab.json` `subject` and `generic_baseline`, and `LAB/brief/frame.md` and `decisions.md`: enough to know the job.
3. Every idea in `POOL`.

## Group

Put ideas together when a person would **think about the job in the same way** using either one. Ignore names, layouts, and
who wrote them.

- Test two ideas by asking of each: what am I handling, who does the work, when am I done? Same answers, same group, even if
  one is a table and the other a conversation. Different answers, different groups, even if the screens would look alike.
- Every idea is in exactly one group. A group of one is fine, and often the most interesting.
- Name each group by the belief it shares, in 2 to 5 plain words: "A draft I correct".
- You need at least `COUNT` groups. If you have fewer, you are grouping by topic: look again at who does the work.

## Choose

1. Choose `COUNT` groups so that each is as far as possible from all the others. Take the strangest pair first, then
   add the group furthest from everything chosen so far.
2. From each, take the one idea that is the purest case of it: the one that gives up the most for what it believes.
3. Check the set: could the owner's reaction to one tell you their reaction to another? Then two are too close. Swap one.

- A group with many ideas in it isn't more important: many writers thought of it because it is obvious.
- Leave out an idea that breaks a decision or a **(firm)** constraint, or that is `generic_baseline` under another name. That is
  the only quality test. "Risky", "unusual" and "hard to build" are not reasons.

## Write `OUT_FILE`

```json
{
  "groups": [{ "name": "A draft I correct", "ideas": ["i03", "i11"] }],
  "chosen": [{ "id": "i03", "slug": "draft", "name": "The draft you correct", "why_different": "The only one where the work is done before you arrive" }]
}
```

- `slug`: one or two lowercase words joined by a hyphen, unique in the set.
- `name`: 2 to 4 words, the idea's own name unless it could be mixed up with another one chosen.
- `why_different`: up to 20 words, what it does that none of the others do. Not why it is good, and no "best", "strongest" or
  "promising" anywhere.
- The order means nothing. Keep the order of the ids.

Finish with one line: how many groups, and the axis the chosen ones differ most along.
