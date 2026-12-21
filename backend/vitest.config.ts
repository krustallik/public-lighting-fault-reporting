import { coverageConfigDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // One-shot operator CLIs (migrations, seeding, admin bootstrap, geodata generation).
      // They call process.exit and read the environment; CI exercises them through the
      // smoke and database-operation steps instead of unit coverage.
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
