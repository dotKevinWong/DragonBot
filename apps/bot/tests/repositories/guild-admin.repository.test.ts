import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pg-proxy";
import type { DrizzleClient } from "@dragonbot/db";
import { GuildAdminRepository } from "../../src/repositories/guild-admin.repository.js";

describe("GuildAdminRepository.remove", () => {
  it("deletes one user's row in one server", async () => {
    const queries: { sql: string; params: unknown[] }[] = [];
    const db = drizzle(async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [] };
    });

    expect(await new GuildAdminRepository(db as unknown as DrizzleClient).remove("g1", "u1")).toBe(false);
    expect(queries).toHaveLength(1);
    expect(queries[0]!.sql).toMatch(
      /^delete from "guild_admins" where \("guild_admins"\."guild_id" = \$1 and "guild_admins"\."discord_id" = \$2\) returning/,
    );
    expect(queries[0]!.params).toEqual(["g1", "u1"]);
  });
});
