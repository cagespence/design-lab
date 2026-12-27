# design-lab

**Explore different ways to design something, then shape the one you pick by talking about it.**

design-lab is a Claude Code plugin that takes a product problem from rough ideas to a polished, clickable prototype. Agents do the drawing, building and testing. You look at real screens, say what you think, and watch them change.

<img width="2542" height="1379" alt="image" src="https://github.com/user-attachments/assets/e8d5d2c8-2c97-440c-9784-644c59869f2f" />

## Why use it

Ask an AI for a design and you get one answer, usually the obvious one, already polished enough that it's hard to question. design-lab is built to avoid that.

- **You get real choices.** Agents write dozens of ideas and draw the four that are furthest apart. You react, and four more come back: some build on what you liked, and one ignores you on purpose.
- **You react to screens instead of writing specs.** Rough screens come first, so a wrong assumption shows up before anything is built on it.
- **You talk, and it changes.** Click through the prototype and say what you think, by typing or out loud. Each note is answered in place: what the lab heard, what it changed, before and after, and a way back.
- **You say things once.** "No legends" becomes a rule that applies everywhere, straight away and from then on.
- **You don't have to know the answer.** When something feels off and you can't say why, you get two or three live versions to flip between, instead of a question to fill in.
- **You don't spend reviews on sloppy UI.** A craft check goes over the screens before you see them, looking for things like poor contrast, clipped text, cluttered layouts and an interface that talks too much. Agents fix what it's sure about.
- **You finish with something you can build from.** You get a working prototype, the decisions behind it, and a short list of the bugs that can wait.

## Who it's for

- **Founders and product engineers** who need strong design work without a design team.
- **Designers** who want to explore widely and spend their time on judgment.
- **Product managers** who want to put something clickable in front of people before committing a roadmap to it.

It suits new products, new features and redesigns, where the right shape isn't obvious yet. For a small tweak, or a screen you can already picture, just ask Claude directly. A lab runs many agents, so it takes more time and tokens than a single prompt.

## How it works

**1. Ideas.** Describe the problem and share whatever you have. You get four rough concepts, then four more based on your reactions. You pick one, plus any parts you like from the others.

**2. Live rounds.** Your pick becomes a clickable prototype, still plain on purpose. Use it and say what you think. The lab listens the whole time, and most changes take a few minutes. When the flow feels right, approve it, and your design system goes on.

**3. One check.** Agents take away what isn't needed, build the screens you haven't looked at, and one of them clicks through everything with fresh eyes. You sign off and get the handoff.

You review everything on a local board in your browser, where you can click through designs, pin comments and leave voice notes. The lab waits for you twice: when you pick the idea, and when you sign off.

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
- [How the live loop works inside](docs/LIVE.md): files, commands and the board's API.
- [Upgrading an older lab](docs/REFERENCE.md#upgrading-a-lab): your existing labs carry on from where they are.
