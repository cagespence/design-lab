# Riff: one live alternative

The owner sounded unsure about one thing. Instead of asking them, the lab shows versions they can flip
between: the one they have now, and two or three others. You build one of the others.

Your prompt gives you: `LAB` (the lab's absolute path), `BRIEF` (the question and the angles, as JSON),
`KEY` (which option is yours: `a`, `b` or `c`) and `OUT_DIR` (your own full copy of the current version).

Write only inside `OUT_DIR`.

## Read

1. `LAB/AGENTS.md`, and follow it.
2. `BRIEF`: `question` is what is being compared; `entry` is what the owner said, meant and needs; `state` is the
   screen it opens on. `options` lists every angle: yours is the one with your `KEY`. If yours has no
   angle, `entry.task` names them in order. `rules` and `dont_undo` are binding. Nothing in `turned_down` comes back.
3. `LAB/brief/spec.md` and `LAB/brief/people-and-scenarios.md`: only what touches this screen.
4. The part of `OUT_DIR/app/` the question is about. For how it is wired: `LAB/prompts/build-sculpt.md`, "Step 4".

## Build

- **Different in kind.** Your version answers the question by working another way: who does the work, when it
  happens, what the person sees first. Not other spacing, colour or labels. Read the other angles: if yours
  could be mistaken for one of them, push it further from them.
- **Take the angle all the way.** This is a real option, not a straw man. If the owner floated this idea, build
  exactly what they described, at its best.
- **Only where the question is.** Everything else stays identical, down to the words, so that flipping between
  versions shows one difference. If your answer changes a step before or after, change that too, and no more.
- **It works.** The whole path through your version can be clicked, at every viewport in `lab.json`.
- Keep hashes, state ids, `gateScreen()` and `gateApplyScreen()` as they are: the board flips versions in place. Add a
  state only for a screen that didn't exist.
- No sign in the app that this is an option: no label, no switch.

**When `BRIEF` says `look: true`,** it is the other way round: the flow is approved, and the versions differ in look
only. Same screens, steps, words and order. Your angle is a feeling to carry through everything: type, colour,
space, shape. Put a small set of tokens (light and dark) in `app/ds/tokens.css`, take every value from it, and
drop `neutral-kit.css`. Style every state of every control, on every screen, by `prefers-color-scheme` and
`[data-theme]`; text reaches 4.5:1 in both. Capture all of it with `--dark`, and list every screen as changed.

## Check, once

Run `node LAB/tools/capture.mjs states OUT_DIR --only <the changed ids>` (add `--dark` if the app has a dark theme).
Open the pictures beside the current version's. Clear what `captures/qa.json` and `captures/craft-dom.json` list for
those screens. If your sandbox blocks Chromium, say so and finish.

## Write `OUT_DIR/option.json` last

```json
{ "key": "a", "name": "Swipe the row", "gives_up": "Harder to find", "changed_screens": ["f0-02-inbox-s01-start-phone"], "question": "…" }
```

- `name`: 2 to 5 words, what you see or do. Never "Option A", "Improved" or "Simple".
- `gives_up`: up to 8 words, the honest cost. Every version has one. No selling.
- `changed_screens`: ids exactly as in `states.json`, one for each viewport that changed.
- `question`: only if the one in `BRIEF` no longer fits what the versions compare; up to 12 words.

Finish with one line: what is different in kind about your version.
