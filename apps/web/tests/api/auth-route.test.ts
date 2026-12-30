import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const USER = "111111111111111111";
const TOKEN = "a".repeat(64);

interface Query {
  sql: string;
  params: unknown[];
}

const state = vi.hoisted(() => ({
  queries: [] as { sql: string; params: unknown[] }[],
  /** Rows for a query, or an error to throw. Called in order of the queries. */
  answer: (_sql: string): unknown[][] | Error => [],
}));

vi.mock("@/lib/env", () => ({
  env: { JWT_SECRET: "x".repeat(40), DATABASE_URL: "postgres://unused", DISCORD_API_TOKEN: "test-token", BOT_OWNER_IDS: ["999999999999999999"] },
}));
// The real query builder, so the tests see the SQL and values the database would get.
vi.mock("@/lib/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return {
    db: drizzle(async (sql, params) => {
      state.queries.push({ sql, params });
      const rows = state.answer(sql);
      if (rows instanceof Error) throw rows;
      return { rows };
    }),
  };
});

const fetchMock = vi.fn(async (_url: string) => new Response("", { status: 404 }));
vi.stubGlobal("fetch", fetchMock);

import { DELETE, GET, POST } from "@/app/api/auth/route";
import { signJwt, verifyJwt } from "@/lib/auth";

const url = "http://localhost/api/auth";
const post = (body: unknown) => POST(new Request(url, { method: "POST", body: JSON.stringify(body) }));
const withCookie = async (method: string) =>
  new Request(url, { method, headers: { cookie: `dragonbot_session=${await signJwt(USER)}` } });
const queriesTo = (start: string): Query[] => state.queries.filter((q) => q.sql.startsWith(start));

/** An auth_tokens row in column order. */
const tokenRow = ["row-id", USER, TOKEN, null, true, "2026-12-30T12:00:00Z", "2026-12-30T12:05:00Z"];

let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ now: new Date("2026-12-30T12:00:00Z") });
  state.queries = [];
  state.answer = () => [];
  fetchMock.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/auth", () => {
  it.each([
    ["no token", {}],
    ["a number", { token: 1 }],
    ["63 characters", { token: "a".repeat(63) }],
    ["65 characters", { token: "a".repeat(65) }],
    ["upper case", { token: "A".repeat(64) }],
    ["not hex", { token: "g".repeat(64) }],
  ])("refuses %s before any query", async (_name, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid token format", code: "VALIDATION_ERROR" });
    expect(state.queries).toEqual([]);
  });

  it.each([["an empty body", ""], ["text that isn't JSON", "{bad"], ["null", "null"], ["a list", "[]"]])("refuses %s like a bad token, without a log line", async (_name, body) => {
    const res = await POST(new Request(url, { method: "POST", body }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid token format", code: "VALIDATION_ERROR" });
    expect(state.queries).toEqual([]);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("marks the token used in the query that looks it up, and only if it's unused and unexpired", async () => {
    state.answer = (sql) => (sql.startsWith("update") ? [tokenRow] : []);
    await post({ token: TOKEN });
    const [exchange] = queriesTo("update");
    expect(exchange!.sql).toMatch(
      /^update "auth_tokens" set "used" = \$1 where \("auth_tokens"\."token" = \$2 and "auth_tokens"\."used" = \$3 and "auth_tokens"\."expires_at" > \$4\) returning/,
    );
    expect(exchange!.params).toEqual([true, TOKEN, false, "2026-12-30T12:00:00.000Z"]);
  });

  it("answers an unknown, used or expired token with one 401 and no cookie", async () => {
    const res = await post({ token: TOKEN });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "Invalid or expired token. Please use /login in Discord to get a new link.",
      code: "INVALID_TOKEN",
    });
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(queriesTo("delete")).toEqual([]);
  });

  it("sets a session cookie for the token's owner that scripts can't read, and keeps the session out of the body", async () => {
    state.answer = (sql) => (sql.startsWith("update") ? [tokenRow] : []);
    const res = await post({ token: TOKEN });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ discord_id: USER });
    const [session, ...attributes] = res.headers.get("set-cookie")!.split("; ");
    expect(attributes).toEqual(["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=86400"]);
    expect(await verifyJwt(session!.replace("dragonbot_session=", ""))).toMatchObject({ discord_id: USER });
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    state.answer = (sql) => (sql.startsWith("update") ? [tokenRow] : []);
    const res = await post({ token: TOKEN });
    expect(res.headers.get("set-cookie")!.split("; ")).toContain("Secure");
  });

  it("deletes expired tokens after a sign-in, and a failure there doesn't matter", async () => {
    state.answer = (sql) => (sql.startsWith("update") ? [tokenRow] : new Error("database down"));
    const res = await post({ token: TOKEN });
    expect(res.status).toBe(200);
    expect(queriesTo("delete")).toEqual([
      { sql: 'delete from "auth_tokens" where "auth_tokens"."expires_at" < $1', params: ["2026-12-30T12:00:00.000Z"] },
    ]);
  });

  it("gives a generic 500 when the database fails, and logs why without the token", async () => {
    state.answer = () => new Error("database down");
    const res = await post({ token: TOKEN });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal error", code: "INTERNAL_ERROR" });
    expect(errorLog).toHaveBeenCalledTimes(1);
    const line = errorLog.mock.calls[0]![0] as string;
    expect(line).toMatch(/^\[sign-in\] .*caused by Error: database down$/);
    expect(line).not.toContain(TOKEN);
  });
});

describe("POST /api/auth with preview", () => {
  it("says whose link it is, without using the token or setting a cookie", async () => {
    state.answer = (sql) => (sql.startsWith("select") ? [[USER]] : []);
    fetchMock.mockImplementationOnce(async () => Response.json({ id: USER, username: "sam", global_name: "Sam", avatar: null }));
    const res = await post({ token: TOKEN, preview: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ discord_id: USER, username: "sam", display_name: "Sam" });
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(state.queries).toHaveLength(1);
    expect(state.queries[0]!.sql).toMatch(/^select "discord_id" from "auth_tokens" where \("auth_tokens"\."token" = \$1 and "auth_tokens"\."used" = \$2 and "auth_tokens"\."expires_at" > \$3\)/);
    expect(state.queries[0]!.params.slice(0, 3)).toEqual([TOKEN, false, "2026-12-30T12:00:00.000Z"]);
  });

  it("answers an unknown, used or expired token as the sign-in does", async () => {
    const res = await post({ token: TOKEN, preview: true });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "INVALID_TOKEN" });
  });

  it("still names the account by its ID when Discord doesn't answer", async () => {
    state.answer = () => [["333333333333333333"]];
    const res = await post({ token: TOKEN, preview: true });
    expect(await res.json()).toEqual({ discord_id: "333333333333333333", username: null, display_name: null, avatar_url: null });
  });
});

describe("GET /api/auth", () => {
  it("is 401 without a session", async () => {
    const res = await GET(new Request(url));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
  });

  it("returns the user, with nulls when Discord doesn't answer", async () => {
    state.answer = () => [[null]];
    const res = await GET(await withCookie("GET"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ discord_id: USER, username: null, display_name: null, avatar_url: null });
  });
});

describe("GET /api/auth for the bot's owner", () => {
  it("says so, which it leaves out for anyone else", async () => {
    state.answer = () => [[null]];
    const request = new Request(url, { headers: { cookie: `dragonbot_session=${await signJwt("999999999999999999")}` } });
    expect(await (await GET(request)).json()).toMatchObject({ is_bot_owner: true });
    expect(await (await GET(await withCookie("GET"))).json()).not.toHaveProperty("is_bot_owner");
  });
});

describe("DELETE /api/auth", () => {
  const cleared = "dragonbot_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";

  it("is 401 without a session", async () => {
    const res = await DELETE(new Request(url, { method: "DELETE" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Not authenticated" });
    expect(state.queries).toEqual([]);
  });

  it("clears the cookie and ends every session issued to the user so far", async () => {
    const request = await withCookie("DELETE");
    vi.setSystemTime(new Date("2026-12-30T12:30:00.500Z"));
    const res = await DELETE(request);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(res.headers.get("set-cookie")).toBe(cleared);

    const now = "2026-12-30T12:30:00.500Z";
    const issuedAt = "2026-12-30T12:00:00.000Z";
    expect(state.queries).toEqual([
      {
        // Only while this session is itself still valid: one that has already ended can't end a newer one.
        sql:
          'update "users" set "jwt_invalid_before" = $1, "updated_at" = $2 where ("users"."discord_id" = $3 and ' +
          '("users"."jwt_invalid_before" is null or "users"."jwt_invalid_before" <= $4))',
        params: [now, now, USER, issuedAt],
      },
    ]);
  });

  it("refuses the old session afterwards and accepts one from a later sign-in", async () => {
    const old = await withCookie("GET");
    state.answer = () => [["2026-12-30 12:30:00.5+00"]];
    expect((await GET(old)).status).toBe(401);
    vi.setSystemTime(new Date("2026-12-30T12:31:00Z"));
    expect((await GET(await withCookie("GET"))).status).toBe(200);
  });

  it("still clears the cookie when the database fails, and says the sign-out didn't finish", async () => {
    state.answer = () => new Error("database down");
    const res = await DELETE(await withCookie("DELETE"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal error", code: "INTERNAL_ERROR" });
    expect(res.headers.get("set-cookie")).toBe(cleared);
    expect(errorLog.mock.calls).toEqual([[expect.stringMatching(/^\[logout\] .*database down$/)]]);
  });
});
