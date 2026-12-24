# Owner decisions

Product decisions the owner made at gates, numbered in order. They bind builders, auditors and
critics as firmly as `spec.md`. A later decision overrides an earlier one and cites which one it
replaces.

- **Left blank, or "you decide" in the owner's words (`decide`):** the orchestrator makes the call, writes it here marked
  `(orchestrator's call)`, and notes it in the next gate's intro so the owner can overrule it.
- **"Explore both" in the owner's words (`both`):** write no decision here; instead add the tension to
  `stages/gates/<gateId>.axes.json` so Phase 2 (`sculpt`) wires it as a live swappable variation
  slot.
