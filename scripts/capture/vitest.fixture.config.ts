// Runs only the capture fixture builder (not part of `npm test`).
import { defineConfig } from "vitest/config";

process.env.TZ = "Australia/Sydney";

export default defineConfig({
  test: {
    include: ["scripts/capture/build-fixture.ts"],
    setupFiles: ["tests/setup.ts"],
    environment: "node",
  },
});
