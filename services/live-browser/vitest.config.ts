import { defineConfig } from 'vitest/config';

// The service's own tests. They import the portal engine from src/portal-engine and the Suite
// contract from src/lib/live-browser, exactly as the service does.
export default defineConfig({
  // A string stops Vite reading each file's nearest tsconfig, so the tests compile with exactly these
  // options wherever the imported file sits.
  esbuild: { tsconfigRaw: '{"compilerOptions":{"target":"ES2022","useDefineForClassFields":true}}' },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 90_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
