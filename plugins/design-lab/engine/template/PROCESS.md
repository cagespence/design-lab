# Why the loop has this shape

`design-lab` takes a product problem from rough ideas to a prototype someone can build from. Agents write, draw, build
and check. The owner looks at real screens, says what they think, and makes the calls.

```mermaid
flowchart LR
  B[Brief<br/>+ rough probes] --> F1[First four<br/>30–40 written ideas,<br/>4 drawn]
  F1 --> R[You react]
  R --> F2[Next four<br/>2 build on it, 1 combines,<br/>1 ignores you]
  F2 --> P{{You pick}}
  P --> L[Live rounds<br/>say it, it's heard,<br/>it changes]
  L --> L
  L --> D[Design system<br/>once the flow is approved]
  D --> L
  L --> C[One check<br/>take away, build the rest,<br/>one click-through]
  C --> S{{You sign off}}
  S --> H[Handoff]
```

## What earlier versions got wrong

- **Notes waited for a button.** Feedback was collected at a gate and read after Submit, so a remark made in the first
  minute was answered an hour later, along with fifty others. Most of what a designer says while looking at a screen is
  only useful while they are looking at it.
- **The owner had to repeat themselves.** A remark was filed under the screen it was made on, and the same mistake came
  back on the next one.
- **The lab had favourites, and they were wrong.** Its recommended picks were usually scrapped. Agents
  are good at making things different and at finding what is broken. They are poor at knowing which idea is right.
- **Twelve concepts at once was too many to look at and too few to choose from.** Many shared one idea with a different
  layout.
- **Checks ran on designs that were about to change.** A lot of thoroughness went into things nobody kept.

## Three ways to use many agents

Each part of the loop uses the shape that fits it.

**A fleet**, for difference. Many agents work apart, and none sees the others' work, so they don't drift to the same
answer. Used for writing ideas, drawing concepts and riffing on a doubt. The choice between them is made for distance:
which four are furthest apart, not which four are best.

**A small crew round one builder**, for the live rounds. One agent listens, one builds, and others are called in to offer
an alternative or a pair of fresh eyes. There is only ever one builder, because two people changing one design at once
make a mess. It stays open from round to round, so it knows the prototype and the owner, and a round takes minutes.

**A relay**, for handing over. What passes from one to the next is the record: what was said, what was heard, what
changed, what was turned down, and what must not be undone. It is what lets a new agent, another tool or an engineer
carry on without asking the owner to explain it all again.

## The ideas behind the live rounds

1. **Listen for what was meant.** "This feels heavy" on one card may be about that card, about every card, or about how
   much the product says. One agent does nothing but work that out, writes it down in a sentence the owner can check, and
   sends it the right way: a clear request gets built, a rule is applied everywhere, a doubt becomes two live versions.
2. **Say it once.** A rule takes effect the first time it is said, everywhere it applies, and stays in force for every
   later agent. If the owner has to say something twice, that is the lab's mistake, and it is handled as one.
3. **Ask with designs, not questions.** Nobody knows whether they want tabs until they have used both. When the lab is
   unsure it decides and says so, or shows two versions of the same screen to flip between.
4. **Close every loop.** Beside each note: what the lab heard, what changed, before and after, and a way back. Going back
   is one press, so trying something costs nothing.
5. **Check quietly, and early.** Every version goes through the craft check before the owner sees it, on the screens that
   changed. They never hear about it. The owner's own rules are checked the same way.
6. **Don't finish what isn't settled.** The prototype stays rough while the flow is moving. The design system goes on when
   the owner approves the flow. Empty states, overloaded screens and the rare paths are built once, at the end.
7. **Watch for drift.** Many small good steps can end somewhere nobody meant to go. Every few rounds someone who has read
   only the brief looks at the prototype and says whether it still solves the problem.
8. **One check, then stop.** One click-through by someone who has never seen it. What would change the owner's mind is
   fixed. The rest is a list of bugs that can wait. Polishing past that point is the work of whoever builds it.

## What keeps quality up without a queue

- **The craft floor** (`tools/craft-dom.mjs`, inside `capture.mjs`): unlabelled controls, contrast, overflow, on-screen
  instructions, long labels, too many words, boxes in boxes, and the owner's rules that can be measured. Builders see it
  in their own turn and fix it before anyone else looks.
- **False alarms stay settled.** A finding that was looked at and left alone isn't raised again.
- **Isolation guards** (`tools/guard.mjs`, `.agents/`): agents can't read outside the lab, change the brief, the rules or
  the record, or reach the owner's keys. They fail closed.
- **Several model families**, when you have them. They are most useful where difference matters: ideas, concepts and
  alternatives.

Councils, scores, critics, polish takes and long verification runs are still in the box, as
[extras](runbook/extras.md). None of them run unless there's a reason.
