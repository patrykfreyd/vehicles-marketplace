import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    // Integration tests initialize Nest and connect to shared CI services.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
