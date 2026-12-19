# design-lab-v2

An AI-native, first-principles design loop for Claude Code (with optional Codex & Gemini via `agy`).

Bring a problem, feature, redesign or product idea plus whatever context you have. `design-lab-v2`
gets concrete UI in front of you fast, replaces static wireframes and noisy scoring councils with
clickable backbones, swappable design axes, automated craft/verification floors, and parallel hi-fi
polish—ending with a verified clickable prototype and a `<500-word` handoff for engineering.

## What changed in v2

- **Framing probes in Phase 0:** 3–4 ugly 1-screen grayscale probes test problem framing visually
  before running 12 lenses or deep scouting.
- **No static F1 storyboards:** Jumps straight from concise F0 sketches (~350–500 word theses) to
  **Phase 2 (`sculpt`)**—1–2 thin, **clickable** grayscale/neutral-kit prototypes on hero scenarios
  with pre-wired **swappable design axes** (`data-var-slot`, flip `‹ 1/3 ›` live with `[` / `]`).
- **No calibration, no noise floor, no numeric 1–10 scoring councils:** Replaced with deterministic
  prevent-at-build DOM craft checks (`craft-dom.json` inside `capture.mjs`), silent `craft.mjs`
  heuristics, binary Spec Audits, 2–3 unscored opinionated Critics, and a Gate Synthesizer that
  clusters mental models and extracts clickable parts.
- **Harden the ONE winner (Phase 3):** All 14 scenarios, all `#edge-*` routes, **3 live switchable
  data profiles** (`typical`, `empty`, `stress`), grouped per-persona walks, browser + static
  interrogation, mandatory auto `fix-defects`, and an optional read-only Brownfield Reality Check
  run ONCE on the locked winner.
- **Visual Direction micro-gate → Parallel hi-fi takes (Phase 4):** Pick tone/density on 1 hero
  screen before porting, then compare 2–3 parallel hi-fi polish takes across model families instead
  of 4 blind sequential hill-climb rounds.
- **Multi-family everywhere + cached references:** Codex and Gemini build across every stage via
  orchestrator-side `tools/pipeline.mjs`, and `tools/refs-cache.mjs` reuses pattern research across
  labs.

## Install

In Claude Code (from a local clone or marketplace):

```
/plugin marketplace add /path/to/design-lab-v2
/plugin install design-lab-v2@design-lab-v2
```

Start a project:

```
/design-lab-v2:new
```

Open Claude Code **inside the new lab folder** (so the fail-closed isolation guard loads) and run:

```
/design-lab-v2:run
```

## How the loop runs

```mermaid
flowchart TD
  P0[Phase 0: Frame + 3–4 Ugly Probes<br/>+ Light Paradigm Scout / Cache] --> P1
  P1[Phase 1: F0 Concepts 4–12 lenses<br/>DOM Craft Floor + Audit + Synthesize] --> G1{Gate 1:<br/>Pick 1–2 Backbones}
  G1 --> P2[Phase 2: Deep Scout + Sculpt<br/>Clickable Hero Prototypes + Swappable Axes]
  P2 --> G2{Gate 2:<br/>Click, Flip Axes & Lock 1}
  G2 --> P3[Phase 3: Harden ONE Winner<br/>Subtract · Full Spec · 3 Data Profiles<br/>Grouped Walks · Interrogate · Auto Fix-Defects]
  P3 --> P4[Phase 4: Visual Micro-Gate → Port<br/>+ 2–3 Parallel Hi-Fi Polish Takes]
  P4 --> G3{Gate 3:<br/>Pick Final Prototype}
  G3 --> HO[<500-word Engineering Handoff]
```

## More

- [Reference](docs/REFERENCE.md): every tool, stage, track, guard, board feature, and `lab.json` setting.
- [PROCESS.md](plugins/design-lab-v2/engine/template/PROCESS.md): why v2 is shaped this way.
- [RUNBOOK.md](plugins/design-lab-v2/engine/template/RUNBOOK.md): orchestrator guide, split per phase in [runbook/](plugins/design-lab-v2/engine/template/runbook/).
