import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The built board ships inside the v2 engine template so every lab gets it with `lab.mjs init/upgrade`.
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: {
    outDir: fileURLToPath(new URL('../plugins/design-lab-v2/engine/template/board/app', import.meta.url)),
    emptyOutDir: true,
  },
});
