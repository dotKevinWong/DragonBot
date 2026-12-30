import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// A small set: likely bugs, and the rules in AGENTS.md that a linter can check. No formatting rules.

/** Paths of the layers, for no-restricted-imports. Bot imports end in ".js". */
const REPOSITORIES = { regex: "/repositories/", message: "Go through a service.", allowTypeImports: true };
const DISCORD_JS = { name: "discord.js", message: "Services don't use discord.js.", allowTypeImports: true };
const layer = (files, options) => ({
  files,
  rules: { "@typescript-eslint/no-restricted-imports": ["error", options] },
});

export default defineConfig(
  {
    ignores: ["**/node_modules/", "**/.next/", "**/dist/", "**/next-env.d.ts", ".claude/", ".agents/", "scripts/", "apps/bot/src/scripts/"],
  },
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    plugins: { "@typescript-eslint": tseslint.plugin, "react-hooks": reactHooks },
    languageOptions: { parser: tseslint.parser },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-dupe-else-if": "error",
      "no-eval": "error",
      "no-fallthrough": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-self-assign": "error",
      "no-unsafe-finally": "error",
      "no-unsafe-optional-chaining": "error",
      "no-var": "error",
      "prefer-const": "error",
    },
  },
  {
    // Code that ships, with type information
    files: ["apps/*/src/**/*.{ts,tsx}", "packages/db/src/**/*.ts"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: false }],
      "@typescript-eslint/no-require-imports": "error",
    },
  },
  { files: ["apps/bot/src/**/*.ts"], ignores: ["apps/bot/src/config.ts", "apps/bot/src/index.ts"], rules: { "no-console": "error" } },
  layer(["apps/bot/src/{commands,events}/**/*.ts"], { patterns: [REPOSITORIES] }),
  // logging.service and moderation.service are the two exceptions AGENTS.md names
  {
    ...layer(["apps/bot/src/services/**/*.ts"], { paths: [DISCORD_JS] }),
    ignores: ["apps/bot/src/services/{logging,moderation}.service.ts"],
  },
  layer(["apps/bot/src/utils/**/*.ts"], {
    patterns: [{ regex: "/(services|lib|repositories)/", message: "utils/ holds stateless helpers.", allowTypeImports: true }],
  }),
  layer(["apps/web/src/**/*.{ts,tsx}"], {
    paths: [{ name: "@dragonbot/db", message: "Import a subpath: the root loads the bot's database client." }],
  }),
  // Known and intended: the exit handlers start async work and don't wait for it
  { files: ["apps/bot/src/bootstrap/process-handlers.ts"], rules: { "@typescript-eslint/no-floating-promises": "warn" } },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
);
