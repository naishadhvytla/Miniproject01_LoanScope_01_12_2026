import { defineConfig } from "vitest/config";

// Database integration tests (need a migrated Postgres in DATABASE_URL).
export default defineConfig({
  test: { include: ["tests/db/**/*.test.ts"], environment: "node", fileParallelism: false, testTimeout: 30_000 },
});
