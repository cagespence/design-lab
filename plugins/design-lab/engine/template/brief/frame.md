# TODO: name — frame

The first diamond: what problem this lab solves, for whom, and what would count as solving it.
`spec.md` says what must be possible; this file says why. The intake drafts all of it from what it
can read and infer, then the owner confirms or corrects each assumption. It is never finished: new
context arrives at every gate, and the Changes section records what it changed.

Ids are stable (P1, J2, G1, NG3, C2, A7, Q1), so decisions, gate notes and later changes can cite
them. Status of an assumption: `assumed` (the intake's call, not yet seen by the owner),
`confirmed` (the owner said yes to this item), `corrected` (the owner changed it; the new text is
theirs), `invalidated` (no longer true), `deferred` (left open on purpose, with a revisit point).
A "looks good" on a whole list confirms nothing: only items the owner answered change status.

## Problem

P1. TODO: one concrete story of today failing: a person, a moment, what they do now instead, and
what it costs them. Then the problem in one sentence. It must have more than one possible
solution; if it names a solution, it isn't the problem yet.

**If we do nothing:** TODO: what keeps happening, to whom, how often.

**How might we:** TODO: the problem reframed as an opportunity, in one line.

## People and their jobs

The people table and scenarios are in `people-and-scenarios.md`. Here, the jobs they hire this for:

| Id | When… (situation) | I want to… (motivation) | So I can… (outcome) | Who |
|---|---|---|---|---|
| J1 | TODO | TODO | TODO | TODO |

## Goals

What is true when this works, as outcomes a person could notice, not features.

- G1. TODO
- **Anti-goal:** TODO: what "technically works but failed" would look like.

## Non-goals

What this lab won't design, so it can't creep back.

- NG1. TODO

## Constraints

Hard limits a direction must respect: platform, data that exists or doesn't, plans and permissions,
legal, the system around it (see `context.md`). Build cost is not a constraint here: directions may
be north stars. A constraint marked **(firm)** can't be broken; the others can be, if a direction
says so in its `assumes` list.

- C1. TODO

## Assumptions

Everything the frame rests on that nobody has checked. Kind: desirable (people want it), usable
(people can use it), viable (it works for the business), feasible (it can be built and the data
exists), ethical (it is fair and safe). Evidence, strongest first: observed (seen in data or use) >
stated (someone said so) > document (written down somewhere) > inferred (the intake's guess).

| Id | Assumption (a claim that could be false) | Kind | Matters | Evidence | Status | Source |
|---|---|---|---|---|---|---|
| A1 | TODO | desirable | high | inferred | assumed | intake |

## Open questions

Decisions nobody can make yet. Each says when to revisit it: at a gate, by exploring both options
across directions, or when someone outside the lab answers.

- Q1. TODO — revisit: TODO

## Changes

Append-only. One line per change: date, where it came from (intake, gate id, stage), type (fact,
decision, change, assumption), what changed with ids, and what it affects downstream.

| Date | From | Type | What changed | Affects |
|---|---|---|---|---|
