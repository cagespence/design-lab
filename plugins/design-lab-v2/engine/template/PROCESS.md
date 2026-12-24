# Why the v2 loop has this shape

`design-lab-v2` is a first-principles, AI-native product design loop. It keeps the owner as the sole
decision-maker while retiring five pieces of legacy ceremony that v1 runs proved slow or low-signal:

1. **No static F1 storyboards.** In Figma, coding interactivity used to be 10× slower than drawing
   static frames. With coding agents, a thin clickable grayscale prototype covering the hero scenarios
   costs roughly the same as 50 static HTML frames—and lets you actually *feel* the flow while still
   avoiding the visual-polish fidelity trap.
2. **Backbone + swappable design axes instead of siloed tournament brackets.** Owners think in parts
   and compose winners rather than crowning one untouched silo. After Gate 1 picks 1–2 backbones,
   Phase 2 (`sculpt`) wires the biggest open product/UI tensions directly into live, switchable
   variation slots (`data-var-slot` / `window.gateSlots()`), so you flip combinations in real time
   while clicking through the hero flows.
3. **Verification + sharp critics instead of blind scoring councils.** Empirical v1 runs showed
   calibrated 1–10 judge councils agreed with the owner's picks only ~51% of the time (about chance),
   while averaging away spiky, bold ideas and burning ~40% of total runs on calibration, Round-2
   deliberation, noise-floor councils and bias math. v2 drops numeric scoring, judge calibration and
   noise floors completely. In their place:
   - **Pass/fail automated floors & spec auditors** catch broken renders, craft violations, spec
     gaps, dead clicks and bugs—and fix them without bothering you.
   - **2–3 unscored, opinionated critics** (*Simplifier*, *Skeptical Power User*, *First-Time User*)
     write crisp 3-bullet challenges per direction.
   - **A Gate Synthesizer** clusters similar mental models, names each direction's core bet and
     trade-off, extracts clickable `parts`, and asks only genuine product-fork questions.
4. **Fast first contact (Framing Probes + two-stage cached scouting).** People don't know what they
   really want—or which framing assumptions are wrong—until they see concrete UI. Phase 0 generates
   3–4 ugly 1-screen grayscale probes during intake before burning runs on deep scouting or 12 F0
   lenses. Deep DOM-measured scouting (`--measure`, open-source components, WAI-ARIA) waits until
   *after* Gate 1 when you know which patterns actually survived, and caches across labs in
   `~/.design-lab-v2/references`.
5. **Harden the ONE winner, then pick visual direction before polishing in parallel.** Instead of
   building 14 scenarios and running 60 walks across 3 prototypes only to throw 2 away, Phase 3
   hardens the *one* locked design—adding all scenarios, all edge cases, 3 live switchable data
   profiles (`typical`, `empty`, `stress`), grouped per-persona walks, browser+static interrogation,
   mandatory `fix-defects`, and an optional read-only Brownfield Reality Check against the real
   product repo. Phase 4 then runs a fast 1-screen Visual Direction micro-gate (when no strict design
   system exists) before porting and generating 2–3 parallel polish takes across model families.

## The shape

```mermaid
flowchart LR
  IN[Phase 0: Frame + 3–4 Ugly Probes<br/>+ Light Paradigm Scout / Cache] --> F0
  F0[Phase 1: F0 Concepts 4–12 lenses<br/>DOM Craft Floor + Audit + Synthesize] --> G1{{Gate 1:<br/>Pick 1–2 Backbones}}
  G1 --> DS[Deep Decision Scout<br/>on surviving patterns]
  DS --> SC[Phase 2: Sculpt<br/>Clickable Hero Backbones + Swappable Axes]
  SC --> G2{{Gate 2:<br/>Click, Flip Axes & Lock 1}}
  G2 --> HD[Phase 3: Harden Winner<br/>Subtract · Full Spec · 3 Data Profiles<br/>Grouped Walks · Interrogate · Auto Fix-Defects<br/>Optional Reality Check]
  HD --> VD[Phase 4a: Visual Direction<br/>1-Screen Micro-Gate if no DS]
  VD --> F3[Phase 4b: Port + 2–3 Parallel<br/>Hi-Fi Polish Takes]
  F3 --> G3{{Gate 3:<br/>Pick Final Prototype}}
  G3 --> HO[<500-word Handoff]
```

## Heuristics & guards instead of taste notes

For now, `design-lab-v2` omits cross-lab `taste.md` / `taste/` exemplar loops. Per-gate feedback
(`stages/gates/<gateId>.json`) and `brief/decisions.md` steer the current lab directly, while general
craft quality is enforced automatically by:
- **Prevent-at-build DOM Craft Floor (`tools/craft-dom.mjs` inside `capture.mjs`):** Builders see
  `captures/qa.json` and `captures/craft-dom.json` inside their build turn and fix unlabeled controls,
  contrast, overflow, on-screen instructions, long labels, word budgets, nested boxes and mixed
  heights on pass 1.
- **Silent Craft Check + Fix (`tools/craft.mjs` + `prompts/craft-fix.md`):** Adds optional System 1
  Jev element checks (`decisions.enabled: true`) and enforces standing rules (`no_system_talk`,
  `no_history_on_work_surface`, `no_scores_shown`), respecting per-lens `craft_exemptions` so lenses
  like Exception Queue or Branchable Trail never fight standing filters.
- **Deduplicated Whole-Screen Coherence (`tools/screen-gate.mjs`):** Checks only screen-level issues
  element crops cannot see (preview/control contradictions, misplaced section fields, hidden delete,
  unclear hierarchy).
- **Hard isolation guards (`tools/guard.mjs` + `.agents/agy-guard.mjs`):** Fail-closed PreToolUse
  hooks keep every Claude and Gemini/Codex agent inside the lab and protect orchestrator files and
  provider keys.

## True multi-family execution

Because `tools/pipeline.mjs` runs `capture.mjs`, `qa.json`, `craft-dom.json` and `craft.mjs` outside
CLI sandboxes, Codex and Gemini (`agy`) participate across **all** design stages—not just F0—building
clickable `sculpt` prototypes, variation slots, visual directions and parallel F3 polish takes
alongside Claude.
