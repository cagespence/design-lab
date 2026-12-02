import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The built board ships inside the engine template, so every lab gets it with `lab.mjs upgrade`
// and needs no build step of its own. tools/board.mjs serves it.
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: {
    outDir: fileURLToPath(new URL('../plugins/design-lab/engine/template/board/app', import.meta.url)),
    emptyOutDir: true,
  },
});
