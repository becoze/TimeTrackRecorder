// Test runner (V3.3 T31). Pure logic + DB modules on in-memory SQLite (tests/support/sqlPlugin.ts).
import { defineConfig } from "vitest/config";

// Local-date maths depends on the zone. Pin the developer's zone (it has DST) so results
// match on every machine. Set before workers start; tests/env.test.ts guards it.
process.env.TZ = "Australia/Sydney";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "src/composables/**/*.ts"],
      reporter: ["text-summary"],
      // Ratchet: autoUpdate raises these floors when coverage improves; they never drop.
      thresholds: {
        autoUpdate: true,
        lines: 42.82,
        functions: 50.57,
        branches: 43.78,
        statements: 42.76,
      },
    },
  },
});
