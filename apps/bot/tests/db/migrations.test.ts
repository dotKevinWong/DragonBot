import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@dragonbot/db/schema";

const DB_PACKAGE = fileURLToPath(new URL("../../../../packages/db/", import.meta.url));
const migrationsFolder = `${DB_PACKAGE}drizzle`;
const journal = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8")) as { entries: { idx: number; tag: string }[] };
const markAppliedSql = (...args: string[]) =>
  execFileSync(process.execPath, [`${DB_PACKAGE}scripts/mark-applied-sql.mjs`, ...args], { encoding: "utf8", stdio: "pipe" });

// One database made from schema.ts without migrations, as `db:push` leaves it, and one made by the migrations
const pushed = new PGlite();
const migrated = new PGlite();
beforeAll(async () => {
  await pushed.exec((await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))).join("\n"));
  await migrate(drizzle(migrated), { migrationsFolder });
});
afterAll(() => Promise.all([pushed.close(), migrated.close()]));

const COLUMNS = `select table_name, column_name, data_type, character_maximum_length, is_nullable, column_default
  from information_schema.columns where table_schema = 'public' order by 1, 2`;
const INDEXES = `select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`;

describe("committed migrations", () => {
  it("cover schema.ts: run `pnpm --filter @dragonbot/db db:generate --name <change>` if this fails", async () => {
    const latest = String(journal.entries.at(-1)!.idx).padStart(4, "0");
    const snapshot = JSON.parse(readFileSync(`${migrationsFolder}/meta/${latest}_snapshot.json`, "utf8"));
    expect(await generateMigration(snapshot, generateDrizzleJson(schema, snapshot.id))).toEqual([]);
  });

  it("build the same tables and indexes as schema.ts", async () => {
    for (const query of [COLUMNS, INDEXES]) {
      const { rows } = await migrated.query(query);
      expect(rows.length).toBeGreaterThan(10);
      expect(rows).toEqual((await pushed.query(query)).rows);
    }
  });
});

describe("db:mark-applied-sql", () => {
  it("lets migrate skip migrations whose tables already exist, keeping the data", async () => {
    const db = drizzle(pushed);
    await pushed.exec("insert into user_xp (guild_id, discord_id, total_xp) values ('g1', 'u1', 42)");
    // Without the record, migrate stops at the first table and changes nothing
    await expect(migrate(db, { migrationsFolder })).rejects.toThrow();

    const marking = markAppliedSql(journal.entries.at(-1)!.tag);
    await pushed.exec(marking);
    await pushed.exec(marking); // repeating it adds no second record
    await migrate(db, { migrationsFolder });
    expect((await pushed.query("select total_xp from user_xp")).rows).toEqual([{ total_xp: 42 }]);
    const { rows } = await pushed.query("select id from drizzle.__drizzle_migrations");
    expect(rows).toHaveLength(journal.entries.length);
  });

  it("marks only the first migration by default, and refuses an unknown name", () => {
    expect(markAppliedSql().match(/^INSERT/gm)).toHaveLength(1);
    expect(markAppliedSql()).toContain("-- 0000_baseline\n");
    expect(() => markAppliedSql("0099_missing")).toThrow(/No migration named 0099_missing/);
  });
});
