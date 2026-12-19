# Gate board (source)

The gate board the owner uses at each gate. React 19 with [ui-sdk](https://ui-sdk.dev/) (`@ui-sdk/react`,
`@ui-sdk/core/web.css` for its tokens and default look), built with Vite.

`npm run build` writes the built files into the engine template at
`plugins/design-lab-v2/engine/template/board/app/`. Labs get them with the engine (`lab.mjs upgrade`) and
need no build step. `tools/board.mjs` in the template serves them, with every gate's data, frames and
prototypes, on one origin at `http://127.0.0.1:4317/`.

- `src/data/` the feedback document (`feedback.js`, pure), the save loop and other windows (`store.js`), the server API
- `src/pick/` element picking on a live prototype through the same-origin iframe
- `src/ui/` the board's parts
- `scripts/fixture-lab.mjs` makes a throwaway lab from a handoff folder's fixture data
- `test/step1.mjs`, `step2.mjs`, `step3.mjs`, `step4.mjs`, `step5.mjs`: one per build step. All of them: `GATE_BOARD_LAB=<lab with handoff/> npm test`

Dependencies are pinned to releases at least two weeks old.
