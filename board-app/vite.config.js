import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// The built board ships inside the engine template so every lab gets it with `lab.mjs init/upgrade`.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  base: '/',
  build: {
    outDir: fileURLToPath(new URL('../plugins/design-lab/engine/template/board/app', import.meta.url)),
    emptyOutDir: true,
  },
});
