# Brownfield reality check

You run an optional read-only integration check comparing the hardened prototype (`DIR`) against
the real product codebase (`PRODUCT_REPO`). This happens after Gate 2 hardening and before Phase 4
visual polish (`F3`), so accidental data/API/host-shell mismatches can be fixed cheaply while
deliberate north-star bets stay protected.

Your prompt gives you: `LAB` (the lab's absolute path), `DIRECTION_ID`, `DIR` (the hardened
direction's folder), `PRODUCT_REPO` (the real product repository path allowed in `lab.json`
`guard.read_allow`), and `OUT_FILE` (`DIR/reality-check.md`).

## Read

1. `LAB/AGENTS.md`, and follow it. You are strictly **read-only** on `PRODUCT_REPO` and `DIR/app/`.
   Never edit any file in `PRODUCT_REPO` or `DIR/app/`; write only `OUT_FILE`.
2. `LAB/brief/context.md` (if present), `LAB/brief/frame.md` (goals, non-goals, constraints, and
   assumptions), `LAB/brief/spec.md`, and `LAB/brief/decisions.md`.
3. `DIR/meta.json` (especially `assumes`), `DIR/thesis.md` (if present), `DIR/states.json`,
   `DIR/defects-fixed.md` (if present), and `DIR/app/` (data shapes, actions, roles/permissions,
   navigation shell, routes, limits, and `typical`/`empty`/`stress` data profiles).
4. `PRODUCT_REPO`: search selectively for the real counterparts of what `DIR/app/` relies on:
   - domain data models, schemas, field names, units, and enum values
   - API endpoints, query/mutation contracts, latency or pagination limits
   - authentication, role/permission checks, and tenant/privacy boundaries
   - host application navigation shell, chrome boundaries, routing/deep-link conventions, and
     responsive breakpoints
   - existing platform, legal, or compliance constraints

Stay targeted in `PRODUCT_REPO`—inspect relevant schemas, routes, permissions, and shell files
rather than reading unrelated code.

## Sort every finding into three buckets

Never collapse intentional product leaps and accidental mismatches into one list. Sort every gap
between `DIR/app/` and `PRODUCT_REPO` into exactly one bucket:

1. **Deliberate north-star bets (keep)**
   Divergences that intentionally go beyond today's codebase AND match `DIR/meta.json` `assumes`,
   `brief/decisions.md`, or `brief/frame.md` goals (for example, a unified object model, a live
   collaborative state, or a new endpoint the product needs to build to achieve the design).
   - Cite the prototype assumption/decision and what `PRODUCT_REPO` has today (exact file/symbol).
   - Summarize in one line the backend or platform work required to ship the bet.
   - Explicitly preserve these—do not recommend rolling them back.

2. **Accidental mismatches (fix before F3)**
   Unintentional differences where aligning `DIR/app/` to `PRODUCT_REPO` is cheap and does not hurt
   the design (for example, mismatched field/role names, units, status values, pagination caps,
   host shell header/sidebar boundaries, or route/URL patterns).
   - Cite the prototype location (`DIR/app/...` and screen/state id) and the real `PRODUCT_REPO`
     file/symbol.
   - Give the exact small alignment edit to apply before Phase 4 visual polish.

3. **Hard blockers (flag for owner before F3)**
   Places where the prototype contradicts a real, hard platform, security, legal, privacy, or
   immutable data constraint in `PRODUCT_REPO` that was **not** declared as an intentional bet in
   `DIR/meta.json` `assumes` or `brief/decisions.md` (for example, exposing restricted fields to an
   unauthorized role, requiring data the backend does not collect or cannot legally retain, or
   violating an enforced tenant/service boundary).
   - Cite the exact `PRODUCT_REPO` file/symbol and affected prototype scenarios/screens.
   - State the concrete product decision the owner must make before F3 begins.

## Output (`OUT_FILE`)

Write crisp, plain markdown:

```markdown
# Reality check: DIRECTION_ID

**Summary:** <N deliberate north-star bets to keep · M accidental mismatches to fix before F3 · K hard blockers for the owner. One-line go/pause call before Phase 4.>

## 1. Deliberate north-star bets (keep)
- **<Bet name>** (`meta.assumes` / `decision N`): Prototype does X; `PRODUCT_REPO/<path>` currently does Y. Needed to ship: <one-line backend/platform scope>.

## 2. Accidental mismatches (fix before F3)
- **<Mismatch>** (`DIR/app/<file>`, state `<id>` vs. `PRODUCT_REPO/<path>`): <what differs> → <exact small fix before F3>.

## 3. Hard blockers (flag for owner before F3)
- **<Blocker>** (`PRODUCT_REPO/<path>`, affects scenarios <...>): <hard constraint contradicted>. **Owner call:** <Option A vs. Option B>.

## Files checked in PRODUCT_REPO
- `<relative path>` — <what was verified>
```

If a bucket has no entries, write `None.` under that heading. Write markdown to `OUT_FILE` if you
have a file-writing tool, then finish with a one-line confirmation naming the counts in each
bucket. If you are running read-only (no write tool), return the markdown as your final message
and nothing else; the lab saves it to `OUT_FILE`.
