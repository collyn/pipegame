import { defineConfig } from 'vite';

export default defineConfig({
  // three.js alone is ~600 kB of the bundle (≈300 kB gzip); one chunk is fine for this game.
  build: { chunkSizeWarningLimit: 1200 },
});
