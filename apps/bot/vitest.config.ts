import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Files that register module mocks or reset the module registry must keep their own isolated worker:
// without isolation those registrations leak into other files. They are found by scanning, so a new
// mocked test file is isolated without editing this list.
const root = fileURLToPath(new URL(".", import.meta.url));
const NEEDS_ISOLATION = /\bvi\.(mock|doMock|unmock|doUnmock|resetModules|hoisted|stubGlobal|stubEnv)\s*[(<]/;
function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? testFiles(join(dir, e.name)) : e.name.endsWith(".test.ts") ? [join(dir, e.name)] : [],
  );
}
const isolated = testFiles(join(root, "tests"))
  .filter((file) => NEEDS_ISOLATION.test(readFileSync(file, "utf8")))
  .map((file) => relative(root, file));

export default defineConfig({
  test: {
    // Vitest 3 reads `isolate` only at the root, not inside a project.
    poolOptions: { threads: { isolate: false }, forks: { isolate: true } },
    projects: [
      {
        test: {
          name: "shared",
          pool: "threads",
          setupFiles: ["tests/setup-shared.ts"],
          include: ["tests/**/*.test.ts"],
          exclude: isolated,
          // Starting the in-memory Postgres takes about a second, and far longer on a small CI machine.
          hookTimeout: 60_000,
          testTimeout: 20_000,
        },
      },
      { test: { name: "isolated", pool: "forks", include: isolated } },
    ],
  },
});
