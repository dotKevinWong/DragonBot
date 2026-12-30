import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pg-proxy";
import type { DrizzleClient } from "@dragonbot/db";
import { VerificationRepository } from "../../src/repositories/verification.repository.js";

/** A repository whose database answers every query with `rows` and records the SQL. */
function setup(rows: unknown[][] = []) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    return { rows };
  });
  return { repo: new VerificationRepository(db as unknown as DrizzleClient), queries };
}

describe("VerificationRepository", () => {
  it("deletes only rows past their expiry and returns how many", async () => {
    const { repo, queries } = setup([["id-1"], ["id-2"]]);
    expect(await repo.deleteExpired(new Date("2026-12-30T12:00:00Z"))).toBe(2);
    expect(queries).toEqual([
      {
        sql: 'delete from "verifications" where "verifications"."expires_at" < $1 returning "id"',
        params: ["2026-12-30T12:00:00.000Z"],
      },
    ]);
  });

  it("deletes one user's row in one server", async () => {
    const { repo, queries } = setup();
    await repo.deleteByDiscordIdAndGuild("u1", "g1");
    expect(queries).toEqual([
      {
        sql: 'delete from "verifications" where ("verifications"."discord_id" = $1 and "verifications"."guild_id" = $2)',
        params: ["u1", "g1"],
      },
    ]);
  });
});
