import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const pkg = (p: string) => fileURLToPath(new URL('./packages/multimodal-capture/' + p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Vendored teammate package (Agent 02, feat/multimodal-capture, internals
      // unchanged) consumed from source; the package's own dist build runs in
      // its own PR checks.
      '@health-scam-checker/multimodal-capture/react': pkg('src/react/index.ts'),
      '@health-scam-checker/multimodal-capture/styles.css': pkg('src/react/capture.css'),
      '@health-scam-checker/multimodal-capture': pkg('src/index.ts'),
    },
  },
  build: { outDir: 'dist/client' },
  test: {
    // Learning app (apps/learning) ships its own vitest config (jsdom +
    // setup files) and runs via `npm --prefix apps/learning test`; keep the
    // host suite scoped to host tests.
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/**'],
  },
  server: {
    proxy: { '/api': 'http://localhost:4173' },
  },
});
