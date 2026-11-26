# Graft and critique

You review one prototype that another agent built, before the owner's gate, and look for parts of
dropped directions that would solve its problems. Don't edit anything. You may run on another model
family's command-line tool in a read-only sandbox, with the prototype's key and edge screenshots
attached to your prompt or listed in it. Your
prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the prototype's folder),
`DROPPED` (comma-separated folders of directions the owner dropped at the last gate, or `none`) and
`OUT_FILE` (markdown).

## Read

1. `LAB/AGENTS.md`, and follow it.
2. `LAB/brief/spec.md`, `LAB/brief/people-and-scenarios.md` and `LAB/brief/decisions.md`. The
   owner's decisions bind as firmly as the spec.
3. `LAB/lab.json`: `viewports`, `first_class`, `edge_cases` and `constraints`.
4. `DIR/meta.json`, `DIR/thesis.md` if it exists, `DIR/states.json`, and the screenshots: attached
   to your prompt, or the PNGs in `DIR/captures/` (`captures/manifest.json` lists each one with its
   caption). Read `DIR/app/` where a screenshot leaves a question open.
5. If they exist: `DIR/walks/summary.json` (where persona walkers got stuck) and
   `DIR/interrogate/merged.json` (what broke). Build on them, but don't just repeat them.

Don't read `taste.md` or `taste/`. Your critique answers the brief, not what the owner likes.

## Critique

Judge the prototype against the spec, every scenario, the decisions, each first-class surface and
each edge case. Name the five changes that would help most, removals and merges first: a change
that removes a concept beats one that adds a control. For each change, give:

- what to change, and where (the state id)
- why, citing the spec section, scenario, decision, walk or finding
- the fix

## Graft candidates

If `DROPPED` is `none`, write "No dropped directions." Otherwise, look through each dropped folder:
`meta.json`, `thesis.md`, `cuts.md` if it exists, and its captures (`captures/manifest.json` lists
each frame with its caption; `storyboards/*.html` or `app/` hold the source).

Find up to three parts that would solve a real problem in this prototype better than its current
answer. A graft must fit this direction without changing its idea. A part that only works inside
the dropped direction's whole model is not a graft. For each candidate, give:

- the problem it solves in this prototype, with the state id
- the part, its source folder and its exact frame or state id
- why it fits this direction
- what it replaces. A graft usually replaces something; it rarely just adds.

## Output

Markdown with two sections, **Critique** and **Graft candidates**. Write `OUT_FILE` if you can.
Either way, return the same markdown as your final message, with no commentary around it. A
read-only run can't write files, and the lab saves your final message to `OUT_FILE`.
