# Gate board (source)

The gate board the owner uses at each gate. React 19 with [ui-sdk](https://ui-sdk.dev/) (`@ui-sdk/react`,
`@ui-sdk/core/web.css` for its tokens and default look), built with Vite.

`npm run build` writes the built files into the engine template at
`plugins/design-lab/engine/template/board/app/`. Labs get them with the engine (`lab.mjs upgrade`) and
need no build step. `tools/board.mjs` in the template serves them, with every gate's data, frames and
prototypes, on one origin at `http://127.0.0.1:4317/`.

- `src/data/` the feedback document (`feedback.js`, pure), the save loop and other windows (`store.js`), the server API
- `src/pick/` element picking on a live prototype through the same-origin iframe, keeping marks on what they're about
- `src/model/` what the board shows: the gate, the view, marks, and the agents' notes
- `src/model/live.js` the live loop's record (`docs/LIVE.md`), read for the owner: what the lab is doing, what became of
  each note, which version to show. `view.flip` is the one place that says another version is showing (a round's before
  or after, or an option). Pressing one that is no different on the screen in view goes to a screen where it is; nothing else moves the owner
- `src/voice/` talking: `timeline.js` decides which note words belong to, by what was open when they were said (never by the mouse)
- `src/ui/` the board's parts. `Dock.jsx` holds the floating groups along the top and bottom; a view puts its own
  controls in one with `<InDock to="left|right|place">`. `Display.jsx` is the View menu
- `src/ui/icons.jsx`: Microsoft's Fluent icons (MIT), only the ones the board uses, at the size each was drawn for. A
  control that is on shows the filled one
- A tooltip is a name and its keys, a few words on one line (`Tip` in `src/ui/IconButton.jsx`). It never explains how
  something works; `test/tools.mjs` checks the length
- `src/board.css`: controls sit in floating groups (`.isl`) on a neutral surface, clear of the window's edge, and the
  design lies between them. One group height, one control height, one corner. A choice of view goes in the View menu,
  not in another switch. Something used now and then goes in the menu of the thing it belongs to, not in the bar
- `src/ui/Loop.jsx` says what the lab is doing, says so when a round lands and goes on to the next step. `LoopRecord.jsx`
  has the notes' outcomes, rounds and rules; `Flip.jsx` the row under the design that flips versions. A gate without live
  state gets none of these
- `LiveStage` in `src/ui/Card.jsx` loads a new version behind the one on show, puts it on the same screen, data and scroll,
  then swaps. It waits while a note is being written, a sentence said or options compared
- `src/ui/Pop.jsx`: a menu or panel that is a popover or side panel on a computer and a drawer on a phone. Use it instead
  of the library's popover, so both keep working
- `src/ui/Canvas.jsx`: each picture is a layer of its own, drawn once and only scaled. Don't put `will-change` on the whole
  canvas or change a picture's file while it moves: both show black for a moment. The full-size file goes on top, once
  it's ready, and only for what is open or zoomed in on
- `scripts/fixture-lab.mjs` makes a throwaway lab from a handoff folder's fixture data
- `test/step1.mjs`, `step2.mjs`, `step3.mjs`, `step4.mjs`, `step5.mjs`: one per build step. All of them: `GATE_BOARD_LAB=<lab with handoff/> npm test`
- `test/canvas.mjs`, `tools.mjs`, `variations.mjs`, `voice.mjs`, `v2.mjs`: one per feature, each on its own throwaway lab. `npm run test:canvas` and so on
- `test/live.mjs`: the live loop on the real server, with the lab's part played by the test. `npm run test:live`
- `test/phone.mjs`: the board on a phone, with real touches, and the shared link's lock. `npm run test:phone`
- `look/` judges how the board looks, on an invented lab. `npm run look -- shoot <round>` photographs eight states and
  counts the control styles; `npm run look -- judge <round> --vs <round>` has Jev compare two rounds (it sends those
  pictures to TypeSafe). Jev tells a clear mismatch from a match, but not two good versions apart: look at the pictures
- `npm run look:find -- <round> [--app <build>]` asks whether someone new can find things. Jev gets 20 goals and only
  sees pictures, and the board really presses what it picks. Compare rounds, not single picks: it can miss what a person
  would find. Showing two of the pictures to an agent that hasn't seen the code, with the same goals, catches more

Dependencies are pinned to releases at least two weeks old.
