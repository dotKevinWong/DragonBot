import { beforeEach, describe, expect, it, vi } from "vitest";

// Characterization of the API routes that use the shared contracts (D4, P17):
// suggestion statuses, the UUID path check and the YouTube channel-id check.
// Pins status codes and JSON bodies so moving the constants changes nothing.

const state = vi.hoisted(() => ({ grants: ["*"] as string[], rows: [] as unknown[] }));

const { checkGuildPermission } = vi.hoisted(() => ({
  checkGuildPermission: vi.fn(async (_guildId: string, _userId: string, scope?: string) => {
    if (state.grants.length === 0) return false;
    if (state.grants.includes("*")) return true;
    if (!scope) return true;
    return state.grants.includes(scope);
  }),
}));

vi.mock("@/lib/auth", () => ({ getAuthenticatedUser: vi.fn(async () => "111111111111111111") }));
vi.mock("@/lib/discord", () => ({ checkGuildPermission }));
vi.mock("@/lib/bot-webhook", () => ({ notifyBotReload: vi.fn(async () => undefined) }));

vi.mock("@/lib/db", () => {
  // Any chain of query-builder calls resolves to state.rows, empty unless a test sets it.
  const fn = () => proxy;
  const proxy: unknown = new Proxy(fn, {
    get(_t, prop) {
      if (prop === "then") return (resolve: (v: unknown) => void) => resolve(state.rows);
      return () => proxy;
    },
    apply() {
      return proxy;
    },
  });
  return { db: proxy };
});

const fetchMock = vi.fn(async () => new Response("", { status: 404 }));
vi.stubGlobal("fetch", fetchMock);

import * as schedule from "@/app/api/server/[guildId]/schedules/[scheduleId]/route";
import * as schedules from "@/app/api/server/[guildId]/schedules/route";
import * as youtube from "@/app/api/server/[guildId]/youtube/route";
import * as youtubeResolve from "@/app/api/server/[guildId]/youtube/resolve/route";
import * as subscription from "@/app/api/server/[guildId]/youtube/[subscriptionId]/route";
import * as suggestion from "@/app/api/server/[guildId]/suggestions/[suggestionId]/route";
import { TIMEZONES } from "@/lib/timezones";

const GUILD = "222222222222222222";
const UUID = "123e4567-e89b-12d3-a456-426614174000";
const STATUSES = ["pending", "approved", "rejected", "completed", "archived"];

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(handler: unknown, method: string, params: Record<string, string>, body?: unknown) {
  const req = new Request(`http://localhost/api/server/${GUILD}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve({ guildId: GUILD, ...params }) });
  return { status: res.status, body: await res.json().catch(() => "<no json>") };
}

beforeEach(() => {
  state.grants = ["*"];
  state.rows = [];
  fetchMock.mockClear();
});

describe("suggestion PATCH status enum", () => {
  for (const s of STATUSES) {
    it(`accepts "${s}" (reaches the db, which finds nothing)`, async () => {
      expect(await call(suggestion.PATCH, "PATCH", { suggestionId: UUID }, { status: s })).toEqual({
        status: 404,
        body: { error: "Not found" },
      });
    });
  }

  it("rejects an unknown status with the pinned 400 body", async () => {
    expect(await call(suggestion.PATCH, "PATCH", { suggestionId: UUID }, { status: "bogus" })).toEqual({
      status: 400,
      body: {
        error: "Invalid data",
        details: [
          {
            received: "bogus",
            code: "invalid_enum_value",
            options: STATUSES,
            path: ["status"],
            message: `Invalid enum value. Expected ${STATUSES.map((s) => `'${s}'`).join(" | ")}, received 'bogus'`,
          },
        ],
      },
    });
  });
});

const uuidRoutes: [string, unknown, string, string][] = [
  ["schedules/[id] DELETE", schedule.DELETE, "DELETE", "scheduleId"],
  ["youtube/[id] DELETE", subscription.DELETE, "DELETE", "subscriptionId"],
  ["suggestions/[id] DELETE", suggestion.DELETE, "DELETE", "suggestionId"],
];

describe("UUID path check", () => {
  for (const [name, handler, method, key] of uuidRoutes) {
    it(`${name}: a malformed id gets 404 with code NOT_FOUND`, async () => {
      for (const bad of ["not-a-uuid", `${UUID}0`, UUID.replace(/-/g, ""), ` ${UUID}`]) {
        expect(await call(handler, method, { [key]: bad })).toEqual({
          status: 404,
          body: { error: "Not found", code: "NOT_FOUND" },
        });
      }
    });

    it(`${name}: lower- and upper-case UUIDs pass the check`, async () => {
      for (const ok of [UUID, UUID.toUpperCase()]) {
        expect(await call(handler, method, { [key]: ok })).toEqual({ status: 404, body: { error: "Not found" } });
      }
    });

    it(`${name}: repeated calls give the same answer (no regex state)`, async () => {
      for (let i = 0; i < 3; i++) {
        expect((await call(handler, method, { [key]: UUID })).body).toEqual({ error: "Not found" });
      }
    });
  }
});

describe("youtube POST channel id", () => {
  const notify = "333333333333333333";
  const invalid = (id: string) => ({
    status: 400,
    body: {
      error: "Invalid data",
      details: [
        {
          validation: "regex",
          code: "invalid_string",
          message: "Invalid YouTube channel ID (must start with UC)",
          path: ["youtubeChannelId"],
        },
      ],
    },
    id,
  });

  for (const bad of [`UC${"a".repeat(21)}`, `UC${"a".repeat(23)}`, `UX${"a".repeat(22)}`, `uc${"a".repeat(22)}`, `UC${"a".repeat(21)}!`]) {
    it(`rejects ${bad}`, async () => {
      const { id: _id, ...expected } = invalid(bad);
      expect(await call(youtube.POST, "POST", {}, { youtubeChannelId: bad, notifyChannelId: notify })).toEqual(expected);
    });
  }

  it("accepts UC plus 22 word or dash characters (passes validation)", async () => {
    // The mocked insert returns no row, which the route takes as an existing subscription
    expect(
      await call(youtube.POST, "POST", {}, { youtubeChannelId: `UC${"a_-".repeat(7)}z`, notifyChannelId: notify }),
    ).toEqual({ status: 409, body: { error: "This YouTube channel is already subscribed in this server" } });
  });
});

describe("youtube/resolve POST with a bare channel id", () => {
  it("treats UC plus 22 characters as a channel id", async () => {
    const id = `UC${"x".repeat(22)}`;
    expect(await call(youtubeResolve.POST, "POST", {}, { query: id })).toEqual({
      status: 200,
      body: { channelId: id, channelName: id },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe(`https://www.youtube.com/channel/${id}`);
  });

  it("does not treat UC plus 21 characters as a channel id", async () => {
    const id = `UC${"x".repeat(21)}`;
    const res = await call(youtubeResolve.POST, "POST", {}, { query: id });
    expect(res).toEqual({
      status: 404,
      body: { error: "Could not find a YouTube channel. Try pasting the full channel URL." },
    });
    expect((fetchMock.mock.calls[0] as unknown[])[0]).not.toBe(`https://www.youtube.com/channel/${id}`);
  });
});

describe("schedule timezone", () => {
  const body = { channelId: "333333333333333333", message: "hi", cronExpression: "0 9 * * *" };
  const rejected = {
    status: 400,
    body: { error: "Invalid data", details: [expect.objectContaining({ message: "Invalid IANA timezone", path: ["timezone"] })] },
  };

  it.each(["Nope/Zone", "", "America/New_York; x"])("POST and PATCH reject %j", async (timezone) => {
    expect(await call(schedules.POST, "POST", {}, { ...body, timezone })).toEqual(rejected);
    expect(await call(schedule.PATCH, "PATCH", { scheduleId: UUID }, { timezone })).toEqual(rejected);
  });

  it.each(TIMEZONES)("POST and PATCH accept %s from the dropdown", async (timezone) => {
    state.rows = [{ id: UUID }];
    expect((await call(schedules.POST, "POST", {}, { ...body, timezone })).status).toBe(201);
    expect((await call(schedule.PATCH, "PATCH", { scheduleId: UUID }, { timezone })).status).toBe(200);
  });

  it("POST still works without a timezone", async () => {
    state.rows = [{ id: UUID }];
    expect((await call(schedules.POST, "POST", {}, body)).status).toBe(201);
  });
});

describe("schedule message length", () => {
  const body = { channelId: "333333333333333333", cronExpression: "0 9 * * *" };
  const [LONGEST_PLAIN, LONGER, LONGEST_EMBED] = [2000, 2001, 4000].map((n) => "x".repeat(n)) as [string, string, string];
  const post = async (fields: object) => (await call(schedules.POST, "POST", {}, { ...body, ...fields })).status;
  /** PATCHes a schedule that is stored as `stored`. */
  const patch = async (stored: object, fields: object) => {
    state.rows = [{ id: UUID, ...stored }];
    return (await call(schedule.PATCH, "PATCH", { scheduleId: UUID }, fields)).status;
  };

  it("POST: 2000 characters for a plain message, 4000 for an embed", async () => {
    state.rows = [{ id: UUID }];
    expect(await post({ message: LONGEST_PLAIN })).toBe(201);
    expect(await post({ message: LONGER })).toBe(400);
    expect(await post({ message: LONGER, isEmbed: false })).toBe(400);
    expect(await post({ message: LONGEST_EMBED, isEmbed: true })).toBe(201);
    expect(await post({ message: `${LONGEST_EMBED}x`, isEmbed: true })).toBe(400);
  });

  it("PATCH: checks a new message against the stored kind, and a new kind against the stored message", async () => {
    expect(await patch({ isEmbed: false, message: "hi" }, { message: LONGER })).toBe(400);
    expect(await patch({ isEmbed: true, message: "hi" }, { message: LONGER })).toBe(200);
    expect(await patch({ isEmbed: true, message: LONGER }, { isEmbed: false })).toBe(400);
    expect(await patch({ isEmbed: true, message: LONGEST_PLAIN }, { isEmbed: false })).toBe(200);
    expect(await patch({ isEmbed: true, message: LONGER }, { isEmbed: false, message: "short" })).toBe(200);
    expect(await patch({ isEmbed: false, message: "hi" }, { isEmbed: true, message: LONGER })).toBe(200);
    expect(await patch({ isEmbed: true, message: "hi" }, { isEmbed: false, message: LONGER })).toBe(400);
  });

  it("PATCH: leaves the other fields of a stored message that is too long editable, and still answers 404", async () => {
    expect(await patch({ isEmbed: false, message: LONGER }, { isEnabled: false })).toBe(200);
    state.rows = [];
    expect((await call(schedule.PATCH, "PATCH", { scheduleId: UUID }, { message: LONGER })).status).toBe(404);
  });
});
