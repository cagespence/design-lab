# design-lab

A first-principles design loop for Claude Code.

Bring an idea, a feature to redesign, or a problem worth solving, along with whatever material you have: docs, a spec, research, support tickets, the current product's repository. A few days later you have a clickable, high-fidelity prototype of a design you chose from many. It fits the product around it, and it holds up when simulated users try every task.

Many AI agents come up with ideas, build them and test them. You make the calls: at each step you review the work on a local gate board—comparing full-resolution screens, clicking live prototypes, circling parts, and leaving notes in your own words. Your picks and notes shape everything built after them, and they carry over to your next project.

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

You need Claude Code, Node.js 20 or later, and Chromium. `/design-lab:new` checks for them. Optional: Codex or Antigravity (`agy`) for multi-family councils, and TypeSafe Jev or Gemini Decision 2 API keys for fast pre-screening.

## How it works

```mermaid
flowchart TD
  A[You describe what you want to design] --> B[Claude writes up the problem<br/>and checks its guesses with you]
  B --> C[Agents study real references<br/>and sketch about 16 different ideas]
  C --> D{You pick the best few}
  D --> E[Agents turn them into rough storyboards]
  E --> F{You pick again}
  F --> G[Agents build clickable prototypes,<br/>screen them, and simulated users try every task]
  G --> H{You pick one}
  H --> I[Agents polish it into a finished prototype<br/>and optional implementation handoff]
```

Checks run in a fail-fast funnel before anything reaches your gate: automated DOM, contrast and overflow checks catch broken renders first; optional fast decision models (Jev and Gemini Decision 2, shadow mode by default) flag visual defects, taste drift and gate-note triage; simulated users walk the clickable prototypes and catch dead clicks; and blind multi-family reviewers catch broken flows and spec gaps.

Whether a design is *good* stays your call: the loop is built around your taste, not a vote.

The finished prototype is the spec, with an optional concise (`<500-word`) handoff for a coding agent. Building it for real comes next, outside this tool.

## More

- [Reference](docs/REFERENCE.md): the loop in detail, the fail-fast eval funnel, settings, other AI models (Codex, Gemini), optional decision models (Jev, Gemini Decision 2), and how a project folder is laid out.
- [PROCESS.md](plugins/design-lab/engine/template/PROCESS.md): why the loop works this way, and what its first real run taught.
- [RUNBOOK.md](plugins/design-lab/engine/template/RUNBOOK.md): every step, as the orchestrating agent follows it.
