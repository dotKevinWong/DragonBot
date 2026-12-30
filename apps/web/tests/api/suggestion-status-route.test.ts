import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

// One stored suggestion, behind a stand-in for the query builder that applies the route's own conditions to it.
const GUILD = "222222222222222222";
const ID = "123e4567-e89b-12d3-a456-426614174000";
const store = vi.hoisted(() => ({ row: {} as Record<string, string> }));
const notifySuggestionStatus = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({ getAuthenticatedUser: vi.fn(async () => "111111111111111111") }));
vi.mock("@/lib/discord", () => ({ checkGuildPermission: vi.fn(async () => true) }));
vi.mock("@/lib/bot-webhook", () => ({ notifySuggestionStatus }));
vi.mock("@/lib/db", () => {
  /** Whether the row meets a condition made of `"column" = $n` and `"column" <> $n`, all joined with "and". */
  const matches = (where: SQL): boolean => {
    const { sql, params } = new PgDialect().sqlToQuery(where);
    const parts = [...sql.matchAll(/"suggestions"\."(\w+)" (=|<>) \$(\d+)/g)];
    if (parts.length !== params.length) throw new Error(`Unexpected condition: ${sql}`);
    return parts.every(([, column, operator, n]) => (store.row[column!] === params[Number(n) - 1]) === (operator === "="));
  };
  return {
    db: {
      update: () => ({
        set: (values: Record<string, string>) => ({
          where: (where: SQL) => ({
            returning: async () => (matches(where) ? [{ ...Object.assign(store.row, values) }] : []),
          }),
        }),
      }),
      select: () => ({ from: () => ({ where: async (where: SQL) => (matches(where) ? [{ ...store.row }] : []) }) }),
    },
  };
});

import { DELETE, PATCH } from "@/app/api/server/[guildId]/suggestions/[suggestionId]/route";

async function call(handler: typeof PATCH, body?: unknown, guildId = GUILD) {
  const request = new Request("http://localhost/x", { method: body ? "PATCH" : "DELETE", ...(body !== undefined && { body: JSON.stringify(body) }) });
  const res = await handler(request, { params: Promise.resolve({ guildId, suggestionId: ID }) });
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  store.row = { id: ID, guild_id: GUILD, status: "pending", suggestion: "More chess" };
  notifySuggestionStatus.mockReset();
});

describe("telling the bot about a suggestion's new status", () => {
  it("sends the two IDs after a change", async () => {
    expect(await call(PATCH, { status: "approved" })).toEqual({ status: 200, body: { ...store.row, status: "approved" } });
    expect(notifySuggestionStatus.mock.calls).toEqual([[GUILD, ID]]);
  });

  it("tells nobody when the status stays the same, and still answers with the suggestion", async () => {
    store.row.status = "approved";
    expect(await call(PATCH, { status: "approved" })).toEqual({ status: 200, body: store.row });
    expect(notifySuggestionStatus).not.toHaveBeenCalled();
  });

  it("tells the bot once when two staff members make the same change together", async () => {
    const answers = await Promise.all([call(PATCH, { status: "rejected" }), call(PATCH, { status: "rejected" })]);
    expect(answers.map((a) => [a.status, a.body.status])).toEqual([[200, "rejected"], [200, "rejected"]]);
    expect(notifySuggestionStatus).toHaveBeenCalledTimes(1);
  });

  it("archiving is a change like any other, and archiving again isn't one", async () => {
    expect((await call(DELETE)).body.status).toBe("archived");
    expect((await call(DELETE)).body.status).toBe("archived");
    expect(notifySuggestionStatus.mock.calls).toEqual([[GUILD, ID]]);
  });

  it("404 for a suggestion of another server, which stays as it is", async () => {
    for (const answer of [await call(PATCH, { status: "approved" }, "444444444444444444"), await call(DELETE, undefined, "444444444444444444")]) {
      expect(answer).toEqual({ status: 404, body: { error: "Not found" } });
    }
    expect(store.row.status).toBe("pending");
    expect(notifySuggestionStatus).not.toHaveBeenCalled();
  });
});
