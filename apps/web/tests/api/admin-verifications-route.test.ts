import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "111111111111111111";
const OTHER = "222222222222222222";
const A = "300000000000000001";
const B = "300000000000000002";
const C = "300000000000000003";
const D = "300000000000000004";

const state = vi.hoisted(() => ({
  env: { JWT_SECRET: "x".repeat(40), DISCORD_API_TOKEN: "test-token" } as { BOT_OWNER_IDS?: string[] },
  queries: [] as { sql: string; params: unknown[] }[],
  verified: [] as unknown[][],
  names: [] as unknown[][],
}));

vi.mock("@/lib/env", () => ({ env: state.env }));
// The real query builder, so the tests see the SQL the database would get.
vi.mock("@/lib/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (sql, params) => {
      state.queries.push({ sql, params });
      if (sql.includes('"jwt_invalid_before"')) return { rows: [[null]] };
      return { rows: sql.includes('from "discord_user_cache"') ? state.names : state.verified };
    }),
  };
});
const fetchMock = vi.fn(async (_url: string) => Response.json({ owner_id: "222222222222222222", roles: [] }));
vi.stubGlobal("fetch", fetchMock);

import { GET } from "@/app/api/admin/verifications/route";
import { signJwt } from "@/lib/auth";

const url = "http://localhost/api/admin/verifications";
const getAs = async (discordId: string) =>
  GET(new Request(url, { headers: { cookie: `dragonbot_session=${await signJwt(discordId)}` } }));
const dataQueries = () => state.queries.filter((q) => !q.sql.includes('"jwt_invalid_before"'));

beforeEach(() => {
  state.env.BOT_OWNER_IDS = [OWNER];
  state.queries = [];
  state.verified = [];
  state.names = [];
  fetchMock.mockClear();
});

describe("GET /api/admin/verifications: who may read it", () => {
  it("is 401 without a session", async () => {
    const res = await GET(new Request(url));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(state.queries).toEqual([]);
  });

  it.each([
    ["a server's owner or admin, without asking Discord for their server roles", [OWNER]],
    ["everyone when no owner is set", undefined],
    ["everyone when the list is empty", []],
  ])("is 404 for %s", async (_name, owners) => {
    state.env.BOT_OWNER_IDS = owners;
    const res = await getAs(OTHER);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found", code: "NOT_FOUND" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(dataQueries()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/verifications: what it returns", () => {
  it("groups accounts by mailbox whatever the +tag and case, most accounts first, with only the listed fields", async () => {
    state.verified = [
      [A, "two@drexel.edu", "2026-03-01T00:00:00Z"],
      [B, "Three+b@Drexel.edu", "2026-02-02T00:00:00Z"],
      [C, "three@drexel.edu", null],
      [D, "three+a+b@drexel.edu", "2026-01-01T00:00:00Z"],
      ["300000000000000005", "two+x@drexel.edu", "2026-04-01T00:00:00Z"],
      ["300000000000000006", "one@drexel.edu", "2026-01-01T00:00:00Z"],
      ["300000000000000007", "one@dragons.drexel.edu", "2026-01-01T00:00:00Z"], // another domain is another mailbox
      ["300000000000000008", null, "2026-01-01T00:00:00Z"],
    ];
    state.names = [[A, "Ana", "ana"], [B, "", "bo"]];
    const res = await getAs(OWNER);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      verifiedAccounts: 8,
      mailboxes: 4,
      reused: [
        {
          mailbox: "three@drexel.edu",
          accounts: [
            { discordId: D, name: null, address: "three+a+b@drexel.edu", verifiedAt: "2026-01-01T00:00:00.000Z" },
            { discordId: B, name: "bo", address: "Three+b@Drexel.edu", verifiedAt: "2026-02-02T00:00:00.000Z" },
            { discordId: C, name: null, address: "three@drexel.edu", verifiedAt: null },
          ],
        },
        {
          mailbox: "two@drexel.edu",
          accounts: [
            { discordId: A, name: "Ana", address: "two@drexel.edu", verifiedAt: "2026-03-01T00:00:00.000Z" },
            { discordId: "300000000000000005", name: null, address: "two+x@drexel.edu", verifiedAt: "2026-04-01T00:00:00.000Z" },
          ],
        },
      ],
    });
    expect(fetchMock).not.toHaveBeenCalled(); // names only as stored
  });

  it("reads three columns of verified accounts, and names only for reused mailboxes", async () => {
    state.verified = [[A, "a@drexel.edu", null], [B, "a@drexel.edu", null], [C, "c@drexel.edu", null]];
    await getAs(OWNER);
    const [accounts, names] = dataQueries();
    expect(accounts).toEqual({ sql: 'select "discord_id", "email", "verified_at" from "users" where "users"."is_verified" = $1', params: [true] });
    expect(names!.sql).toMatch(/^select "discord_id", "display_name", "username" from "discord_user_cache" where/);
    expect(names!.params).toEqual([A, B]);
  });

  it("answers with nothing reused without looking for names", async () => {
    state.verified = [[A, "a@drexel.edu", null]];
    expect(await (await getAs(OWNER)).json()).toEqual({ verifiedAccounts: 1, mailboxes: 1, reused: [] });
    expect(dataQueries()).toHaveLength(1);
  });
});
