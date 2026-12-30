/**
 * Prints the SQL that records migrations as applied without running them, for a database that already has their
 * tables. It connects to nothing: paste the output into the database's SQL editor.
 *
 *   pnpm --silent --filter @dragonbot/db db:mark-applied-sql                  # the baseline only
 *   pnpm --silent --filter @dragonbot/db db:mark-applied-sql 0001_some_name   # every migration up to that one
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const folder = new URL("../drizzle/", import.meta.url);
const { entries } = JSON.parse(readFileSync(new URL("meta/_journal.json", folder), "utf8"));
const upTo = process.argv[2] ?? entries[0].tag;
const last = entries.findIndex((entry) => entry.tag === upTo);
if (last === -1) {
  console.error(`No migration named ${upTo}. Known: ${entries.map((entry) => entry.tag).join(", ")}`);
  process.exit(1);
}

// The table and values drizzle-kit migrate reads: the file's SHA-256 and the journal's time
console.log(`CREATE SCHEMA IF NOT EXISTS "drizzle";
CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);`);
for (const { tag, when } of entries.slice(0, last + 1)) {
  const hash = createHash("sha256").update(readFileSync(new URL(`${tag}.sql`, folder), "utf8")).digest("hex");
  console.log(`-- ${tag}
INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at)
SELECT '${hash}', ${when} WHERE NOT EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE created_at = ${when});`);
}
