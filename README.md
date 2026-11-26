# design-lab

A first-principles design loop for Claude Code.

Bring an idea, a feature to redesign, or a problem worth solving, along with whatever material you have: docs, a spec, research, support tickets, the current product's repository. A few days later you have a clickable, high-fidelity prototype of a design you chose from many. It fits the product around it, and it holds up when simulated users try every task.

Many AI agents come up with ideas, build them and test them. You make the calls: at each step you pick which ideas move forward, from a page that works on your phone. Your picks and notes shape everything built after them, and they carry over to your next project.

## Install

In Claude Code:

```
/plugin marketplace add cagespence/design-lab
/plugin install design-lab@design-lab
```

Then start a project:

```
/design-lab:new
```

It asks what you're designing, reads what you have, and sets up a project folder. Open Claude Code in that folder and run `/design-lab:run`. Run it again whenever you come back.

You need Node.js 20 or later, Chromium, and a claude.ai account. `/design-lab:new` checks for them.

## How it works

```mermaid
flowchart TD
  A[You describe what you want to design] --> B[Claude writes up the problem<br/>and checks its guesses with you]
  B --> C[Agents sketch about 16 very different ideas]
  C --> D{You pick the best few}
  D --> E[Agents turn them into rough storyboards]
  E --> F{You pick again}
  F --> G[Agents build clickable prototypes,<br/>and simulated users try every task]
  G --> H{You pick one}
  H --> I[Agents polish it into a finished prototype]
```

At every step, AI reviewers check the work for broken flows and mistakes, so what reaches you is worth your time. Whether a design is *good* is your call: the loop is built around your taste, not a vote.

The finished prototype is the spec. Building it for real comes next, outside this tool.

## More

- [Reference](docs/REFERENCE.md): the loop in detail, the thinking behind it, settings, other AI models (Codex, Gemini), and how a project folder is laid out.
- [PROCESS.md](plugins/design-lab/engine/template/PROCESS.md): why the loop works this way, and what its first real run taught.
- [RUNBOOK.md](plugins/design-lab/engine/template/RUNBOOK.md): every step, as the orchestrating agent follows it.
