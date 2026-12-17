# Subtract pass

One kept direction gets leaner before it is built at the next fidelity. Your prompt gives you:
`LAB`, `DIRECTION_ID`, `DIR` (its folder at the stage just judged) and `GATE_FILE` (the owner's
decisions at that gate).

## Read

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/lab.json`: `first_class`, `edge_cases`, `constraints` and `viewports`.
3. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md` (and `LAB/brief/frame.md`: goals, non-goals and constraints; an assumption still marked `assumed` or `open` is not a rule). The
   owner's decisions bind as firmly as the spec.
4. `LAB/taste.md`, and `LAB/taste/README.md` if it exists: the owner's kept and let-go screens and parts. Open the images; they show what the words in `taste.md` are about. Parts the owner dropped at the gate (`parts` in the gate file, verdict `drop`) are the first cuts.
5. Everything in `DIR`: the thesis, storyboards or prototype, `meta.json` and the captures.
6. `GATE_FILE`: this direction's entry (under `kept` or `nudged`) and its note, the owner's overall
   `note`, and `answers` to the council's questions.

## Ask

What can this direction lose and still meet every capability in the spec, every scenario, every
first-class surface and every edge case? Look for:

- duplicate paths to the same outcome
- concepts that could merge
- modes that could be one mode
- controls that only exist for rare cases
- settings a sensible default could replace
- anything the owner's note or `brief/decisions.md` pushes against

When `DIR` holds F1, F2 or F3 artifacts, also check **micro-UI chrome** across the screens:

- redundant inner borders or dividers inside modals, drawers or panels already separated by space
  or surface;
- dynamic count badges or counters that repeat what the visible preview or list already shows;
- floating external status chips (such as "From View") that belong inside the control they
  describe;
- exposed plumbing toggles (such as "Auto-run") that should just work by default;
- non-default compact sizes or density tweaks with no scenario or constraint justifying them.

Before cutting anything—concept or chrome—ask **why it might be there**. If it carries a real
domain need, **fold** that job into an existing control or surface instead of silently deleting it.
A real cut moves a job into something that already exists. Hiding a common action behind a menu,
sheet or second screen is not a cut: it adds a step, and often a mode.

Never cut a first-class surface, the handling of an edge case or constraint, or anything a decision
in `brief/decisions.md` requires. If the owner's note asks to keep something, it stays.

## Write `DIR/cuts.md`

1. **Cuts.** For each cut: what goes, *why it might be there*, what absorbs or folds its job, and
   which spec capability (by number, for example "spec 3.2") or scenario (by number) proves
   nothing is lost.
2. **Rejected cuts.** The cuts you considered and rejected, each with the reason.
3. **Result.** `Concept count: before N, after M`, and the new list of nouns.

Write nothing else. Don't edit the artifacts or any other file in `DIR`: the next stage's builder
applies `cuts.md`. Return a one-paragraph summary.
