# Draw one idea

You turn one idea into something the owner can react to: a short thesis and one real screen at every size. Others are
drawing the other ideas at the same time. Yours should be impossible to mistake for theirs.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `IDEA_FILE` (your idea, or `none`), `BRIEF` (for the second
set, or `none`), `SET` (`1` or `2`), `ROLE` (`first`, `builds_on`, `combines` or `ignores`), `RULES_FILE` (the owner's rules, or
`none`), `CRAFT_EXEMPTIONS`, `FAMILY` (the model family you run on) and `OUT_DIR`.

## Read first

`LAB/prompts/generate-F0.md` says how a concept is made: what to read, the thesis, the frames, `meta.json`, the Craft Floor and the
check. Follow it, with your idea in place of a lens, and with the differences below. Write only inside `OUT_DIR`, and leave
the `idea.json` you find there as it is.

## Your idea

**`first`.** `IDEA_FILE` holds your idea. Its `mental_model` is the hard constraint: if a choice makes the screen more normal and the
mental model weaker, don't make it. Keep what it `gives_up` given up. `first_screen` is the screen to draw.

**The second set.** The owner reacted to the first set and asked for more. `BRIEF` holds `reactions` (what they said, what was heard in
it, on which part), what they said about `everywhere`, `dont_undo`, and `exists` (every idea already drawn: yours must not be one of
them). Read for the reason behind a reaction: "I like the big number" may be about knowing at once whether things are fine, and that
can live without a number. `avoid` is what gave them trouble in any concept, with what they were told about it:
solve the reason behind each one in yours too. A concept marked `disliked` is there for want of a better one: take what
works in it and leave what they disliked. `signal: "thin"` means they said little: be bolder, not vaguer.
- **`builds_on`**: open `base.dir`. Start from what they liked there, follow your `angle`, and go further than that concept did. Not the
  same concept with its complaints fixed: the next idea after it.
- **`combines`**: `combine` lists the concepts and what they liked in each. Put those parts under **one** way of thinking about the job:
  find the thought that makes them belong together, and let it change each part. Side by side on a page is not combining.
- **`ignores`**: draw the idea in `IDEA_FILE`, exactly as a `first` would. You are here so the set doesn't close in on what the owner has
  already said. You are given no reactions, and that is on purpose: **don't go looking for them** in `stages/live/`,
  `stages/gates/` or the other concepts' folders. `RULES_FILE` and the brief still bind you.

**`RULES_FILE`**: every rule that is on holds for your drawing, whatever your role. Look for its meaning, not its letter: "No
legends on charts" isn't answered by a legend under another name.

## What is different from generate-F0

1. **`meta.json`** has these too. `bet` is only the bet here, and `tradeoff` has its own line. The owner reads both under your screen.
   ```json
   { "set": 1, "role": "first", "bet": "up to 25 words", "tradeoff": "what it gives up, up to 20 words" }
   ```
   Keep `id`, `name`, `family`, `one_liner`, `concept_count`, `craft_exemptions` and `assumes` as described there.
2. **Mark the parts worth keeping on their own.** The owner can keep one piece of an idea and drop the rest, by clicking it. On 3 to 6
   elements in every frame:
   ```html
   <section data-part="Four open shifts" data-part-what="Only the shifts it wasn't sure about, with a suggestion for each">
   ```
   - A part is one mechanism someone would point at: "keep *that*". Not the header, not the whole page, not "Clean layout".
   - Put it on the element that holds the whole part, so the outline fits. One part never sits inside another.
   - `data-part` 2 to 5 words, what you see. `data-part-what` up to 15 words, what it does for the person. Both are the same at every
     viewport.
3. **Say nothing about the other ideas**, and nothing about how this one compares. No "recommended", no "best for".
4. Grayscale, as described there. The look comes later; don't let the screen win on polish.

Finish with a short summary: the idea in one sentence, what it gives up, the parts you marked, any gaps in the sample data, and
whether the capture ran.
