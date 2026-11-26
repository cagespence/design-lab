# Context extraction: describe what exists, so the lab can design past it

This is the one task in the lab that reads outside it. A lab designs from first principles, so its
agents never see the current product. But a new design still has to fit the system around it. You
read what exists and write it down in a form that keeps the system and drops the screens: what the
thing can do, and what it touches.

Your prompt gives you: `LAB`, `SOURCES` (paths, URLs or pasted text: a repository, docs,
screenshots, a spec, research notes), `SUBJECT` (what the lab designs) and `OUT_DIR` (the lab's
`brief/`).

## Read

Everything in `SOURCES` that bears on `SUBJECT`. In a repository, read the feature's code,
data model, API and permissions, its tests, and the code of what it touches, not just its UI.
Note what you couldn't read.

## Write `OUT_DIR/capabilities-draft.md`

A short, PRD-like statement of what the subject is and does, at the level of facts. A designer who
has never seen the product should understand it from this alone. Three sections:

1. **What it is.** Two to five plain statements of what the subject is and what it's built on, for
   example "Views are dashboards built on a dataset (a cube or OLAP model)" and "A view is a
   collection of visualizations that can be arranged".
2. **Concepts.** Every domain term a designer must understand, each defined in one or two plain
   sentences with an example. Include the terms people use without explaining, the ones that mean
   something specific here ("custom calculation", "measure", "dimension", "grain"), and how the
   concepts relate. This becomes the Key concepts section of `spec.md`.
3. **Capabilities.** What people and agents can do, grouped into numbered areas a spec can cite
   ("3.2"), one capability per line: "A person can …", "An agent can …", with any rule it
   follows. Be more detailed than a feature list: cover limits, defaults, and who can do what.

**Describe what is possible, never how the screens do it.** For example:

| Too close to today's screens | What it should say |
|---|---|
| Visualizations are configured in a sidebar | A visualization's measures and dimensions can be changed |
| Visualizations are arranged in rows | Visualizations can be arranged and resized |
| Filters sit in a bar at the top | A view's values can be filtered, for every visualization at once or for one |

The rules:
- **No UI words:** tabs, panels, sidebars, modals, menus, buttons, wizards, chips, pages, rows or
  layouts.
- **No screen-driven step order:** leave out any order of steps that exists only because of
  today's screens.
- **No screen workarounds:** if a capability exists only to work around a screen, leave it out
  and list it at the end.
- **Mark guesses:** anything you inferred rather than read gets `(inferred)`.

## Write `OUT_DIR/context.md`

The system around the subject, so a design fits it without copying it:

1. **What it touches.** Every neighbouring part of the product: where people come from and go
   to, shared objects, settings, permissions and roles, notifications, sharing, exports,
   integrations and APIs (including agents and MCP), plans and limits, admin, billing, help.
2. **Data.** The objects, their fields and how they relate; what exists, what is derived, and
   what doesn't exist yet. Sizes and extremes (how many, how long, how big).
3. **Rules.** Permissions, privacy, legal and compliance needs, rate limits, time and currency
   handling, anything that breaks if ignored.
4. **Conventions.** Words the product already uses for things (its vocabulary), patterns people
   already know from it, and the design system's existence (not its look).
5. **History.** Odd decisions and why they were made, when the sources say. Known complaints and
   requests, with where they came from.
6. **Gaps.** What the sources don't answer.

Keep each section short and factual, with the source for each claim (file path or doc). This
file becomes part of the brief every agent reads, so it must not describe today's layout.

Finish with a short summary: what you read, the capability count, and the gaps.
