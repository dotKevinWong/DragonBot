import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The snapshots hold UTC dates. A worker thread can't change the time zone, so it is set here, before any starts.
process.env.TZ = "UTC";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // Faster than the default, which starts a process per file
    pool: "threads",
    include: ["tests/**/*.test.{ts,tsx}"],
    // The files in tests/dom/ ask for a DOM with a "@vitest-environment jsdom" comment
    environment: "node",
    // The accessibility checks in tests/dom/ are slow on CI machines
    testTimeout: 20_000,
  },
});
