# design-lab

**Explore a dozen ways to design something before you commit to one.**

design-lab is a Claude Code plugin that takes a product problem from rough ideas to a polished, clickable prototype. Agents do the drawing, building and testing. You look at real screens, say what you think, and make the calls.

<img width="2542" height="1379" alt="image" src="https://github.com/user-attachments/assets/e8d5d2c8-2c97-440c-9784-644c59869f2f" />

## Why use it

Ask an AI for a design and you get one answer, usually the obvious one, already polished enough that it's hard to question. design-lab is built to avoid that.

- **You get real choices.** Each idea starts from a different angle: a document, a table, a queue, a phone-first flow. You compare up to 12 of them side by side.
- **You react to screens instead of writing specs.** Rough screens come first, so a wrong assumption shows up before anything is built on it.
- **You can mix ideas.** Keep one direction, pull in a part from another, and flip between variations while you click through the prototype.
- **You don't spend reviews on sloppy UI.** A craft check goes over the screens before you see them, looking for things like poor contrast, clipped text, cluttered layouts and an interface that talks too much. Agents fix what it's sure about.
- **You see it under real conditions.** The design you pick is tested with typical, empty and overloaded data. Agents walk through it as your users and fix what breaks.
- **You finish with something you can build from.** You get a working prototype and a handoff of under 500 words for your engineer or coding agent.

## Who it's for

- **Founders and product engineers** who need strong design work without a design team.
- **Designers** who want to explore widely and spend their time on judgment.
- **Product managers** who want to put something clickable in front of people before committing a roadmap to it.

It suits new products, new features and redesigns, where the right shape isn't obvious yet. For a small tweak, or a screen you can already picture, just ask Claude directly. A lab runs many agents, so it takes more time and tokens than a single prompt.

## How it works

**1. Lo-fi: find the right idea.** Describe the problem and share whatever you have. You get rough grayscale concepts that take different approaches, and you pick the one or two worth pursuing.

**2. Prototypes: find the right flow.** Your picks become clickable prototypes, still plain on purpose. Try them, swap variations and choose one. Agents then build out the rest of it, test it and fix what they find.

**3. Hi-fi: make it feel finished.** Choose a visual direction or bring your design system. You get two or three polished versions to compare, and you pick the final one.

You review everything on a local board in your browser, where you can click through designs, pin comments and leave voice notes. Nothing moves to the next stage until you've made your pick.

## Get started

You need [Claude Code](https://claude.com/claude-code) and Node 20 or later. Setup checks for anything else.

Install the plugin in Claude Code:

```
/plugin marketplace add cagespence/design-lab
/plugin install design-lab@design-lab
```

Set up a lab. It reads your material, drafts the brief and asks you to confirm it:

```
/design-lab:new
```

Then open Claude Code **inside the new lab folder** and start:

```
/design-lab:run
```

Three optional extras:

- **Codex and Gemini** can join in as extra designers if you have their CLIs.
- **[Jev](https://typesafe.ai)** sharpens the craft check. The built-in rules catch what can be measured. Jev reads each piece of the interface and catches what needs judgment, like jargon your users wouldn't know or a status message nobody needs. It's off by default and needs a TypeSafe API key.
- **Voice notes** need a Mac with Apple Silicon and a small local install.

## Learn more

- [Why it works this way](plugins/design-lab/engine/template/PROCESS.md): the thinking behind the process.
- [Reference](docs/REFERENCE.md): every stage, setting and tool.
- [Upgrading a version 1 lab](docs/REFERENCE.md#upgrading-a-lab): your existing labs keep working as they are.
