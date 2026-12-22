import { coverageConfigDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      // The database suites share one database.
      {
        extends: true,
        test: { name: 'database', include: ['tests/integration/**/*.test.ts'], fileParallelism: false },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // Commands run by hand or by the release script; the release job of CI runs them for real.
      exclude: [...coverageConfigDefaults.exclude, 'src/scripts/**'],
      reporter: ['text', 'lcov', 'html'],
      reportsDirectory: 'coverage',
      thresholds: {
        lines: 85,
        branches: 85,
      },
    },
  },
});
