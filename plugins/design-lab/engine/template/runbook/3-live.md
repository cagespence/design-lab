# Phase 3: Live rounds

Part of the runbook. Sections 0 to 2 of [RUNBOOK.md](../RUNBOOK.md) apply here too. The formats are in the plugin's
`docs/LIVE.md`; you don't need them, the commands check everything.

The owner uses the prototype and talks. Each note is read for what it means, built, checked and shown in place,
with what the lab heard beside it. This is the main part of the loop: there is no gate in the middle of it, and
no set number of rounds.

## The crew

| Agent | Started as | Kept open? | Job |
|---|---|---|---|
| Listener | `design-lab:listener`, name `listener` | yes | Reads notes for intent. The only one who interprets them |
| Builder | `design-lab:builder`, name `builder` | yes | The only one who changes the prototype |
| Riffers | run files from `jobs.mjs riffs` | no | Each builds one alternative on a copy |
| Fresh eyes | `design-lab:walker` | no, a new one each time | Compares the prototype with the brief, without the record |

**Keep the listener and the builder open.** Start each once with the `Agent` tool, in the background, with the
message `next` gives you. After that send the next brief to the same agent with `SendMessage`. They keep the whole
prototype and the owner's way of talking in mind, so a round takes minutes and not tens of minutes. If one stops
answering, or its context has run out, start a new one with the same message: the record has everything it needs.
Without `SendMessage`, start a new one each time.

## The loop

1. Start `node tools/live.mjs wait <gate>` with Bash, `run_in_background: true` and `timeout: 1800000`. **It must be
   running whenever the gate is open, also while agents build.** The board tells the owner whether anyone is listening.
2. It exits when there is something to do, and prints the steps. Do each one, and start `wait` again **straight
   away**, in the same message as those commands. Never put a `sleep` before it: the board would say nobody is
   listening, and `wait` already gives the steps you have in hand time to finish.
3. Whenever an agent finishes, run `node tools/live.mjs next <gate>` and do what it says.

| Step | What to do |
|---|---|
| `listen` | `live.mjs listen <gate>`, then send its brief to the listener |
| `apply-heard` | `live.mjs heard <gate> <file>`. If it lists problems, send them to the listener word for word |
| `build` | `live.mjs open <gate>`, then send its brief to the builder |
| `check` | `live.mjs check <gate>`. Clean: commit. Findings: send them to the builder once, check again, commit |
| `commit` | `live.mjs commit <gate>`. The owner sees the round the moment this ends. Exit 3 means they undid or chose something meanwhile: the round has been moved to the current version, so send the builder the message it prints |
| `options` | `live.mjs options <gate> <entry>`, `jobs.mjs riffs <gate> <option>`, run the files, then `options-ready` |
| `fresh-eyes` | `live.mjs fresh <gate>`, start a new agent with its brief, then `live.mjs fresh <gate> <file>` |
| `more-ideas`, `design-system`, `one-check` | Longer steps, described below and in the other phase files. Say you've started with `live.mjs doing <gate> <step>`, or `wait` keeps waking you for it |
| `wait` | Start `wait` in the background if it isn't running, and end your turn |

Ending your turn is fine only while `wait` is running: it wakes you. **Never end your turn with a live gate open and
no `wait`.** If `wait` ends with only `wait` to do, nothing has happened for half an hour: start it again. After three
hours of that, ping the owner once that you've stopped listening and how to start again (`/design-lab:run`), and stop.

## What the owner should never have to do

- **Say it twice.** One mention is enough for a rule, and it is applied everywhere in the same round. If the listener
  marks a repeat, that is the lab's mistake: every place is fixed and the builder says why it was missed. If the
  reason is in a prompt or a rule's wording, fix that too and log it.
- **Answer a questionnaire.** When something is unsure, they get two live versions. When the reach of a note is
  unclear, the lab decides and says what it assumed. "Why are you asking me this?" ends that kind of question.
- **Wonder whether they were heard.** Every note gets its "Heard" line within a minute or so, also while a build
  is running. Don't batch notes to save work, and don't wait for a round to end before listening.
- **Hear about the lab's housekeeping.** No craft checks, no agents, no rounds of fixing.

If the owner talks to you in the chat instead of on the board, treat it the same: add it as a note with
`node tools/live.mjs say <gate> "their exact words"`, and go on with the loop.

## The design system

Not while the flow is still moving. It goes on when the owner approves the flow (the button, or saying so).
`next` then says `design-system`:

- **`lab.json` `design_system.source` is set:** copy only its tokens (light and dark), type, spacing and primitive
  components into `stages/F3/ds/`, with a `README.md`. No screens or feature code. Then
  `live.mjs open <gate> --kind look`, and the round runs as usual, over every screen, with up to 2 rounds of fixes.
- **No design system:** the owner gets three looks to flip between on their own prototype. The one they choose goes on.

Rounds carry on afterwards. When they press Finish, `next` says `one-check`: go to [4-check.md](4-check.md).

## Working in another tool

If the owner wants to carry on in another tool (Antigravity, a canvas, their own editor):
`node tools/live.mjs baton <gate> --out <folder>` writes the prototype, its pictures, the record, the rules and how to
hand it back. When it comes back: `node tools/live.mjs submit <gate> --from <folder> --by <tool>`. It appears beside the
current version, and decisions made there are in the record like any other. Take turns: don't build on the prototype
while it is out, unless the owner asks you to.
