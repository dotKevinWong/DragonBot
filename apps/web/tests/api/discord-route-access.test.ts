import { beforeEach, describe, expect, it, vi } from "vitest";

const GUILD = "222222222222222222";
const OTHER_GUILD = "333333333333333333";
const USER = "111111111111111111";

type AdminRow = { guildId: string; discordId: string; permissions: string[] };

const state = vi.hoisted(() => ({
  rows: [] as AdminRow[],
  hasManageServer: false,
  isMember: true,
}));

vi.mock("@/lib/auth", () => ({ getAuthenticatedUser: vi.fn(async () => "111111111111111111") }));
vi.mock("@/lib/env", () => ({ env: { DISCORD_API_TOKEN: "test-token" } }));

// A tiny fake of drizzle's select().from().where().limit() that evaluates the
// where clause against state.rows. drizzle-orm's eq/and are mocked so the
// condition is a plain object we can evaluate.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (col: { name: string }, value: unknown) => ({ kind: "eq", col: col.name, value }),
    and: (...conds: unknown[]) => ({ kind: "and", conds }),
  };
});

vi.mock("@/lib/db", () => {
  type Cond = { kind: "eq"; col: string; value: unknown } | { kind: "and"; conds: Cond[] };
  const colKey: Record<string, keyof AdminRow> = { guild_id: "guildId", discord_id: "discordId" };
  const matches = (row: AdminRow, c: Cond): boolean =>
    c.kind === "and" ? c.conds.every((x) => matches(row, x)) : row[colKey[c.col]] === c.value;
  return {
    db: {
      select: () => ({
        from: () => ({
          where: (cond: Cond) => {
            const filtered = () => state.rows.filter((r) => matches(r, cond));
            const result = Object.assign(Promise.resolve().then(filtered), {
              limit: (n: number) => Promise.resolve().then(() => filtered().slice(0, n)),
            });
            return result;
          },
        }),
      }),
    },
  };
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn(async (url: string) => {
  const path = url.replace(`https://discord.com/api/v10/guilds/${GUILD}`, "");
  if (path === "") return json({ owner_id: "9", icon: null, roles: [{ id: GUILD, permissions: state.hasManageServer ? "32" : "0" }] });
  if (path === `/members/${USER}`) return state.isMember ? json({ user: { id: USER }, roles: [] }) : json({}, 404);
  return json([]);
});
vi.stubGlobal("fetch", fetchMock);
/** Whether the channels and roles were asked for. */
const readServer = () => fetchMock.mock.calls.some(([url]) => /\/(channels|roles)$/.test(url));

import { GET } from "@/app/api/server/[guildId]/discord/route";

function call() {
  return GET(new Request(`http://localhost/api/server/${GUILD}/discord`), {
    params: Promise.resolve({ guildId: GUILD }),
  });
}

beforeEach(() => {
  state.rows = [];
  state.hasManageServer = false;
  state.isMember = true;
  fetchMock.mockClear();
});

async function expectRefused() {
  const res = await call();
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: "Forbidden", code: "UNAUTHORIZED" });
  expect(readServer()).toBe(false);
}

async function expectAllowed() {
  const res = await call();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ channels: [], roles: [] });
}

describe("who may read GET /api/server/[guildId]/discord", () => {
  it("denies a guild_admins row with an empty permission list", async () => {
    state.rows = [{ guildId: GUILD, discordId: USER, permissions: [] }];
    await expectRefused();
  });

  it("accepts a manager of several guilds whose first row is another guild", async () => {
    state.rows = [
      { guildId: OTHER_GUILD, discordId: USER, permissions: ["welcome"] },
      { guildId: GUILD, discordId: USER, permissions: ["schedules"] },
    ];
    await expectAllowed();
  });

  it("denies a manager of another server, or someone else's row in this one", async () => {
    state.rows = [
      { guildId: OTHER_GUILD, discordId: USER, permissions: ["*"] },
      { guildId: GUILD, discordId: "444444444444444444", permissions: ["*"] },
    ];
    await expectRefused();
  });

  it("denies a manager who isn't a member of the server", async () => {
    state.rows = [{ guildId: GUILD, discordId: USER, permissions: ["*"] }];
    state.isMember = false;
    await expectRefused();
  });

  it("accepts a member with Manage Server and no row", async () => {
    state.hasManageServer = true;
    await expectAllowed();
  });

  it("denies a member with neither", async () => {
    await expectRefused();
  });
});
