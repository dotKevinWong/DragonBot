import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { DrizzleClient } from "@dragonbot/db";
import * as schema from "@dragonbot/db/schema";

const migrationsFolder = fileURLToPath(new URL("../../../../packages/db/drizzle", import.meta.url));

export interface TestDb {
  db: DrizzleClient;
  close: () => Promise<void>;
}

/**
 * An empty in-memory Postgres (PGlite) with the bot's tables, made by the committed migrations, which
 * tests/db/migrations.test.ts checks against schema.ts. Slow to start: use one per file.
 */
export async function createTestDb(): Promise<TestDb> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  // Same query builder and schema as the bot's postgres-js client; only the driver differs
  return { db: db as unknown as DrizzleClient, close: () => client.close() };
}
