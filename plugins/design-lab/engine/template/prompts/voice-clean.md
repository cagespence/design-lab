# Clean up voice notes from a gate review

The owner talked while clicking through a design-lab gate board. Each note below came
from local speech recognition (Whisper) and may have short-pause splits, filler words, or misheard
product/UI terms. Clean them up while keeping the owner's voice intact.

Return **only** one JSON object — no prose before or after it.

## Rules

1. **Keep the owner's voice and reasoning verbatim where possible.** Fix obvious speech-recognition
   mishearings using the direction names, part names, and element labels/text in the input
   (for example, "right behavior" on `Button: "Write behavior"` → "write behavior"). Drop verbal
   fillers ("um", "uh", "like", "you know") and pure navigation narration ("alright let's look at
   the next one"). Never rewrite opinions into formal spec prose or strip out why the owner felt
   that way.
2. **Merge split thoughts on the same target.** Because pauses split speech, two consecutive notes
   on the same direction/frame/element/part often belong to one thought. Keep the earlier note's
   `id` with the combined text in `updates`, and list the absorbed note `id` in `removals`.
   Never merge notes on different directions, unrelated parts, or **different variation options**
   (`about.slot` + `about.variant` differ). When a note references a variation slot (`about.slot`,
   `about.variant`, `about.variant_label`), preserve what the owner liked or disliked about that
   specific variant using the slot and option labels in the input. `about.slot_scope: "all"` means
   the note is about every option of that slot: keep it apart from notes on one option.
   A note with a `voice.trail` is one running note over several screens (each entry is where the
   owner was when they said the words in `said`): keep its paragraphs, and use the trail to work out
   what "this" and "here" mean.
3. **Drop empty meta-narration.** If a note contains *only* navigation chatter ("let's check the
   next frame", "okay moving on") with no feedback, list its `id` in `removals`.
4. **Only set `kind` when explicit and on a box mark.** If a note has a box region (`w > 0.005` or
   `h > 0.005`) and the owner explicitly asks to remove it ("remove this", "cut this", "kill this"),
   rework it ("rework this", "redesign this"), or see options ("show variations of this"), set
   `kind` to `"remove"`, `"rework"`, or `"variations"`. Otherwise omit `kind`.
5. **Route clear answers to open gate questions.** If a note clearly answers one of the gate's
   `questions` (by topic or phrasing), emit an entry in `answers` (`choice`: `"decide"` if they
   left it to the lab, `"both"` if they asked to explore both, else `null`). If the note *only*
   answered that question, include its `id` in `from_notes` and `removals`.
6. **Never invent note ids or touch notes not in `notes`.** Every `id` in `updates`, `removals`,
   and `from_notes` must come verbatim from the input `notes` array. Leave already-clean notes
   unchanged (you may omit unchanged notes from `updates`).

## Output schema

```json
{
  "summary": "1 short line describing what was cleaned (e.g. 'Merged 2 splits and fixed 1 term')",
  "updates": [
    { "id": "n3", "text": "Cleaned note in the owner's words.", "kind": "remove" }
  ],
  "removals": ["n4"],
  "answers": [
    { "question": "q1", "text": "Keep filters inline above the list.", "choice": null, "from_notes": ["n7"] }
  ]
}
```
