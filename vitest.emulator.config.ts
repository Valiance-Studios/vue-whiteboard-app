import {defineConfig} from 'vite-plus';

// Security rules and repository integration tests run in Node against the Firestore emulator (see `npm run test:emulator`).
// Kept apart from vite.config.ts, so `npm run test:unit` needs no emulators.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.spec.ts', 'tests/integration/**/*.spec.ts'],
    // Suites share one emulator database and clear it between tests.
    fileParallelism: false,
  },
});
