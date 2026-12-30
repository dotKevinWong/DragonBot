import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Characterization of apps/web/src/lib/discord.ts (D3, D7, P6, X10): the
// permission matrix, Discord call counts and order, the two user fetchers and
// the guild icon URL. Recorded on the pre-refactor code.

const GUILD = "222222222222222222";
const USER = "111111111111111111";
const ROLE = "333333333333333333";
const ADMINISTRATOR = 8;
const MANAGE_GUILD = 32;

const state = vi.hoisted(() => ({
  adminRows: [] as { permissions: string[] }[],
  dbThrows: false,
  dbSelects: 0,
}));

vi.mock("@/lib/env", () => ({ env: { DISCORD_API_TOKEN: "test-token" } }));
vi.mock("@/lib/db", () => ({
  db: {
    select: () => {
      state.dbSelects++;
      return {
        from: () => ({
          where: () => ({
            limit: async () => {
              if (state.dbThrows) throw new Error("db down");
              return state.adminRows;
            },
          }),
        }),
      };
    },
  },
}));

type Responder = (url: string) => Response | Promise<Response>;
const fetchState = { respond: (() => new Response("", { status: 404 })) as Responder };
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => fetchState.respond(url));
vi.stubGlobal("fetch", fetchMock);

import {
  checkGrantableRole,
  checkGuildPermission,
  getUserGuildPermissions,
  getDiscordUser,
  resolveDiscordUser,
  resolveDiscordUsersWithin,
  getGuildIconUrl,
  isGuildMember,
  createDiscordLookupMemo,
} from "@/lib/discord";

/** A budget no lookup here uses up. */
const NO_HURRY = 60_000;

const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface DiscordScenario {
  name: string;
  expected: boolean;
  fetches: number;
  /** Discord answers the member lookup with a member. */
  isMember: boolean;
  respond: Responder;
}

function guildWith(roles: { id: string; permissions: string }[], ownerId = "999999999999999999") {
  return { owner_id: ownerId, icon: null, roles };
}

function scenario(
  name: string,
  expected: boolean,
  opts: { owner?: boolean; everyone?: number; role?: number; timedOut?: boolean; guildStatus?: number; memberStatus?: number; throws?: boolean; badJson?: boolean },
): DiscordScenario {
  const roles = [
    { id: GUILD, permissions: String(opts.everyone ?? 0) },
    { id: ROLE, permissions: String(opts.role ?? 0) },
  ];
  const fetches = opts.owner || opts.guildStatus || opts.throws || opts.badJson ? 1 : 2;
  return {
    name,
    expected,
    fetches,
    isMember: !opts.memberStatus && !opts.throws,
    respond: (url) => {
      if (opts.throws) throw new Error("network");
      if (url.endsWith(`/members/${USER}`)) {
        if (opts.memberStatus) return new Response("", { status: opts.memberStatus });
        return json({
          user: { id: USER },
          roles: [ROLE, "444444444444444444"],
          communication_disabled_until: opts.timedOut ? new Date(Date.now() + 60_000).toISOString() : null,
        });
      }
      if (opts.guildStatus) return new Response("", { status: opts.guildStatus });
      if (opts.badJson) return new Response("not json", { status: 200 });
      return json(guildWith(roles, opts.owner ? USER : undefined));
    },
  };
}

const discordScenarios: DiscordScenario[] = [
  scenario("owner", true, { owner: true }),
  scenario("administrator role", true, { role: ADMINISTRATOR }),
  scenario("manage server role", true, { role: MANAGE_GUILD }),
  scenario("manage server via @everyone", true, { everyone: MANAGE_GUILD }),
  scenario("timed-out manage server", false, { role: MANAGE_GUILD, timedOut: true }),
  scenario("timed-out administrator", true, { role: ADMINISTRATOR, timedOut: true }),
  scenario("no permissions", false, {}),
  { ...scenario("member fetch 404", false, { memberStatus: 404 }), fetches: 2 },
  scenario("guild fetch 403", false, { guildStatus: 403 }),
  scenario("guild fetch 429", false, { guildStatus: 429 }),
  scenario("fetch throws", false, { throws: true }),
  scenario("guild json invalid", false, { badJson: true }),
];

interface DbScenario {
  name: string;
  rows: { permissions: string[] }[];
  throws?: boolean;
}

const dbScenarios: DbScenario[] = [
  { name: "no row", rows: [] },
  { name: "empty grants", rows: [{ permissions: [] }] },
  { name: "wildcard", rows: [{ permissions: ["*"] }] },
  { name: "schedules grant", rows: [{ permissions: ["schedules"] }] },
  { name: "two grants", rows: [{ permissions: ["welcome", "youtube"] }] },
  { name: "db throws", rows: [], throws: true },
];

const scopes: (string | undefined)[] = [undefined, "", "schedules", "youtube", "*"];

/** The rules as documented in docs/permissions-and-auth.md and the audit: the oracle for the matrix. */
function expectedCheck(d: DiscordScenario, db: DbScenario, scope: string | undefined): boolean {
  if (d.expected) return true;
  if (db.throws || !d.isMember) return false;
  const grants = db.rows[0]?.permissions ?? [];
  if (grants.length === 0) return false;
  if (grants.includes("*")) return true;
  if (!scope) return true;
  return grants.includes(scope);
}

function expectedPerms(d: DiscordScenario, db: DbScenario): string[] {
  if (d.expected) return ["*"];
  if (db.throws || !d.isMember) return [];
  return db.rows[0]?.permissions ?? [];
}

/**
 * Grants count only for a member. The member is looked up once more when the first check didn't get one.
 * Together, the guild and the member are always both looked up; one by one, `d.fetches` says how many it takes.
 */
function expectedFetches(d: DiscordScenario, db: DbScenario, oneByOne: boolean): number {
  const fetches = oneByOne ? d.fetches : 2;
  const hasGrants = !d.expected && !db.throws && (db.rows[0]?.permissions.length ?? 0) > 0;
  const memberKnown = d.isMember && fetches === 2;
  return fetches + (hasGrants && !memberKnown ? 1 : 0);
}

beforeEach(() => {
  state.adminRows = [];
  state.dbThrows = false;
  state.dbSelects = 0;
  fetchMock.mockClear();
  errorLog.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  { how: "together", options: undefined },
  { how: "one by one", options: { oneByOne: true } },
])("checkGuildPermission / getUserGuildPermissions matrix, looked up $how", ({ options }) => {
  const oneByOne = options !== undefined;

  for (const d of discordScenarios) {
    for (const dbs of dbScenarios) {
      for (const scope of scopes) {
        it(`${d.name} x ${dbs.name} x scope ${JSON.stringify(scope)}`, async () => {
          fetchState.respond = d.respond;
          state.adminRows = dbs.rows;
          state.dbThrows = !!dbs.throws;
          expect(await checkGuildPermission(GUILD, USER, scope, undefined, options)).toBe(expectedCheck(d, dbs, scope));
          expect(fetchMock).toHaveBeenCalledTimes(expectedFetches(d, dbs, oneByOne));
          // One by one, guild_admins is queried only when Discord says no
          expect(state.dbSelects).toBe(oneByOne && d.expected ? 0 : 1);
        });
      }

      it(`getUserGuildPermissions: ${d.name} x ${dbs.name}`, async () => {
        fetchState.respond = d.respond;
        state.adminRows = dbs.rows;
        state.dbThrows = !!dbs.throws;
        expect(await getUserGuildPermissions(GUILD, USER, undefined, options)).toEqual(expectedPerms(d, dbs));
        expect(fetchMock).toHaveBeenCalledTimes(expectedFetches(d, dbs, oneByOne));
        expect(state.dbSelects).toBe(oneByOne && d.expected ? 0 : 1);
      });
    }
  }
});

describe("checkGuildPermission / getUserGuildPermissions", () => {
  it("starts all three lookups before any has answered, or with oneByOne only the first", async () => {
    const { respond } = scenario("manage", true, { role: MANAGE_GUILD });
    let answer = () => {};
    const started = async (options?: { oneByOne: boolean }) => {
      fetchMock.mockClear();
      state.dbSelects = 0;
      const gate = new Promise<void>((resolve) => { answer = resolve; });
      fetchState.respond = async (url) => { await gate; return respond(url); };
      const check = checkGuildPermission(GUILD, USER, undefined, undefined, options);
      await new Promise((resolve) => setTimeout(resolve));
      const counts = [fetchMock.mock.calls.length, state.dbSelects];
      answer();
      expect(await check).toBe(true);
      return counts;
    };
    expect(await started()).toEqual([2, 1]);
    expect(await started({ oneByOne: true })).toEqual([1, 0]);
  });

  it("returns the raw grants array from the row", async () => {
    fetchState.respond = scenario("none", false, {}).respond;
    const grants = ["welcome", "youtube"];
    state.adminRows = [{ permissions: grants }];
    expect(await getUserGuildPermissions(GUILD, USER)).toBe(grants);
  });

  it("calls Discord with the guild then the member URL and the Bot header", async () => {
    fetchState.respond = scenario("none", false, {}).respond;
    await checkGuildPermission(GUILD, USER);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      `https://discord.com/api/v10/guilds/${GUILD}`,
      `https://discord.com/api/v10/guilds/${GUILD}/members/${USER}`,
    ]);
    for (const c of fetchMock.mock.calls) {
      expect(c[1]).toEqual({ headers: { Authorization: "Bot test-token" } });
    }
  });
});

describe("isGuildMember", () => {
  it("is true on an ok member response, false otherwise", async () => {
    fetchState.respond = () => json({});
    expect(await isGuildMember(GUILD, USER)).toBe(true);
    expect(fetchMock.mock.calls[0]).toEqual([
      `https://discord.com/api/v10/guilds/${GUILD}/members/${USER}`,
      { headers: { Authorization: "Bot test-token" } },
    ]);
    fetchState.respond = () => new Response("", { status: 404 });
    expect(await isGuildMember(GUILD, USER)).toBe(false);
    fetchState.respond = () => {
      throw new Error("network");
    };
    expect(await isGuildMember(GUILD, USER)).toBe(false);
  });
});

describe("getGuildIconUrl", () => {
  it("builds a gif URL for an animated icon, png otherwise, using the guildId argument", async () => {
    fetchState.respond = () => json({ id: "555555555555555555", owner_id: "1", roles: [], icon: "a_abc" });
    expect(await getGuildIconUrl(GUILD)).toBe(`https://cdn.discordapp.com/icons/${GUILD}/a_abc.gif?size=128`);
    fetchState.respond = () => json({ owner_id: "1", roles: [], icon: "abc" });
    expect(await getGuildIconUrl(GUILD)).toBe(`https://cdn.discordapp.com/icons/${GUILD}/abc.png?size=128`);
    expect(fetchMock.mock.calls[0]).toEqual([
      `https://discord.com/api/v10/guilds/${GUILD}`,
      { headers: { Authorization: "Bot test-token" } },
    ]);
  });

  it("is null for no icon, non-ok, a throw and bad json", async () => {
    fetchState.respond = () => json({ owner_id: "1", roles: [], icon: null });
    expect(await getGuildIconUrl(GUILD)).toBeNull();
    fetchState.respond = () => new Response("", { status: 404 });
    expect(await getGuildIconUrl(GUILD)).toBeNull();
    fetchState.respond = () => {
      throw new Error("network");
    };
    expect(await getGuildIconUrl(GUILD)).toBeNull();
    fetchState.respond = () => new Response("nope", { status: 200 });
    expect(await getGuildIconUrl(GUILD)).toBeNull();
  });
});

describe("getDiscordUser", () => {
  const userUrl = (id: string) => `https://discord.com/api/v10/users/${id}`;

  it("animated avatar: gif at size 128, displayName is global_name, avatar uses the response id", async () => {
    fetchState.respond = () => json({ id: "777", username: "kev", global_name: "Kevin", avatar: "a_hash" });
    expect(await getDiscordUser("100")).toEqual({
      username: "kev",
      displayName: "Kevin",
      avatarUrl: "https://cdn.discordapp.com/avatars/777/a_hash.gif?size=128",
    });
    expect(fetchMock.mock.calls[0]).toEqual([userUrl("100"), { headers: { Authorization: "Bot test-token" } }]);
  });

  it("plain avatar png; null global_name stays null; null avatar gives null URL", async () => {
    fetchState.respond = () => json({ id: "777", username: "kev", global_name: null, avatar: "hash" });
    expect(await getDiscordUser("100")).toEqual({
      username: "kev",
      displayName: null,
      avatarUrl: "https://cdn.discordapp.com/avatars/777/hash.png?size=128",
    });
    fetchState.respond = () => json({ id: "777", username: "kev", global_name: "K", avatar: null });
    expect(await getDiscordUser("100")).toEqual({ username: "kev", displayName: "K", avatarUrl: null });
  });

  it("is null on 404, 429, a throw and bad json, and never caches", async () => {
    for (const respond of [
      () => new Response("", { status: 404 }),
      () => new Response("", { status: 429 }),
      () => {
        throw new Error("network");
      },
      () => new Response("nope", { status: 200 }),
    ] as Responder[]) {
      fetchState.respond = respond;
      expect(await getDiscordUser("100")).toBeNull();
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
    fetchState.respond = () => json({ id: "1", username: "a", global_name: null, avatar: null });
    await getDiscordUser("100");
    await getDiscordUser("100");
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
});

describe("resolveDiscordUser", () => {
  let n = 0;
  const freshId = () => `9000000000000${n++}`;

  it("png at size 64 even for an animated hash; displayName falls back to username", async () => {
    const id = freshId();
    fetchState.respond = () => json({ id: "888", username: "kev", global_name: null, avatar: "a_hash" });
    expect(await resolveDiscordUser(id)).toEqual({
      username: "kev",
      displayName: "kev",
      avatarUrl: "https://cdn.discordapp.com/avatars/888/a_hash.png?size=64",
    });
    expect(fetchMock.mock.calls[0]).toEqual([
      `https://discord.com/api/v10/users/${id}`,
      { headers: { Authorization: "Bot test-token" } },
    ]);
  });

  it("caches a success for 10 minutes, refetches after", async () => {
    vi.useFakeTimers();
    const id = freshId();
    fetchState.respond = () => json({ id, username: "kev", global_name: "K", avatar: null });
    const first = await resolveDiscordUser(id);
    expect(first).toEqual({ username: "kev", displayName: "K", avatarUrl: null });
    vi.advanceTimersByTime(10 * 60 * 1000 - 1);
    expect(await resolveDiscordUser(id)).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2);
    await resolveDiscordUser(id);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache a 429, a throw or bad json", async () => {
    for (const respond of [
      () => new Response("", { status: 429 }),
      () => {
        throw new Error("network");
      },
      () => new Response("nope", { status: 200 }),
    ] as Responder[]) {
      const id = freshId();
      fetchState.respond = respond;
      expect(await resolveDiscordUser(id)).toBeNull();
      fetchState.respond = () => json({ id, username: "u", global_name: null, avatar: null });
      expect(await resolveDiscordUser(id)).toEqual({ username: "u", displayName: "u", avatarUrl: null });
    }
  });

  it("caches null on another non-ok status (404, 403)", async () => {
    for (const status of [404, 403, 500]) {
      const id = freshId();
      fetchState.respond = () => new Response("", { status });
      expect(await resolveDiscordUser(id)).toBeNull();
      fetchState.respond = () => json({ id, username: "u", global_name: null, avatar: null });
      expect(await resolveDiscordUser(id)).toBeNull();
    }
  });
});

describe("resolveDiscordUsersWithin", () => {
  it("omits failures, keeps input order in the map, and batches by concurrency", async () => {
    const ids = ["8100000000000001", "8100000000000002", "8100000000000003", "8100000000000004"];
    let inFlight = 0;
    let maxInFlight = 0;
    fetchState.respond = async (url) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      const id = url.split("/").pop()!;
      if (id === ids[1]) return new Response("", { status: 404 });
      return json({ id, username: `u${id}`, global_name: null, avatar: null });
    };
    const map = await resolveDiscordUsersWithin(ids, NO_HURRY, 2);
    expect([...map.keys()]).toEqual([ids[0], ids[2], ids[3]]);
    expect(maxInFlight).toBe(2);
  });
});

describe("request-scoped lookup memo (P6)", () => {
  const manage = () => scenario("manage", true, { role: MANAGE_GUILD });

  it("without a memo nothing is shared between calls", async () => {
    fetchState.respond = manage().respond;
    await checkGuildPermission(GUILD, USER);
    await checkGuildPermission(GUILD, USER);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("with a memo the guild and member are fetched once, same results", async () => {
    for (const d of discordScenarios) {
      fetchMock.mockClear();
      fetchState.respond = d.respond;
      const memo = createDiscordLookupMemo();
      const first = await checkGuildPermission(GUILD, USER, undefined, memo, { oneByOne: true });
      const second = await getUserGuildPermissions(GUILD, USER, memo, { oneByOne: true });
      expect(first).toBe(d.expected);
      expect(second).toEqual(d.expected ? ["*"] : []);
      // successful lookups are not repeated; failed ones are
      const okFetches = d.name === "member fetch 404" ? 1 : d.fetches === 2 || d.name === "owner" ? d.fetches : 0;
      expect(fetchMock).toHaveBeenCalledTimes(2 * d.fetches - okFetches);
    }
  });

  it("a failed guild lookup is retried and its later success used", async () => {
    const memo = createDiscordLookupMemo();
    let calls = 0;
    fetchState.respond = (url) => {
      if (url.endsWith(`/guilds/${GUILD}`) && calls++ === 0) return new Response("", { status: 429 });
      return manage().respond(url);
    };
    expect(await checkGuildPermission(GUILD, USER, undefined, memo)).toBe(false);
    expect(await checkGuildPermission(GUILD, USER, undefined, memo)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("a not-ok guild or member response with a JSON body is refused and never memoised", async () => {
    for (const status of [404, 429]) {
      const memo = createDiscordLookupMemo();
      fetchMock.mockClear();
      fetchState.respond = () => json({ message: "Unknown Guild", code: 10004 }, status);
      expect(await checkGuildPermission(GUILD, USER, undefined, memo, { oneByOne: true })).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(memo.guilds.size).toBe(0);
      expect(memo.members.size).toBe(0);

      const memo2 = createDiscordLookupMemo();
      fetchMock.mockClear();
      fetchState.respond = (url) =>
        url.endsWith(`/guilds/${GUILD}`)
          ? manage().respond(url)
          : json({ roles: [ROLE], communication_disabled_until: null, message: "Unknown Member" }, status);
      expect(await checkGuildPermission(GUILD, USER, undefined, memo2)).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(memo2.members.size).toBe(0);
      expect(await isGuildMember(GUILD, USER, memo2)).toBe(false);
    }
  });

  it("isGuildMember answers true from a memoised member, otherwise fetches", async () => {
    const memo = createDiscordLookupMemo();
    fetchState.respond = scenario("none", false, {}).respond;
    expect(await checkGuildPermission(GUILD, USER, undefined, memo)).toBe(false);
    fetchMock.mockClear();
    expect(await isGuildMember(GUILD, USER, memo)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchState.respond = () => new Response("", { status: 404 });
    expect(await isGuildMember(GUILD, "555555555555555555", memo)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("isGuildMember is not answered from a failed member lookup", async () => {
    const memo = createDiscordLookupMemo();
    fetchState.respond = scenario("member 404", false, { memberStatus: 404 }).respond;
    await checkGuildPermission(GUILD, USER, undefined, memo);
    fetchMock.mockClear();
    expect(await isGuildMember(GUILD, USER, memo)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("getGuildIconUrl reuses a memoised guild", async () => {
    const memo = createDiscordLookupMemo();
    fetchState.respond = (url) =>
      url.endsWith(`/guilds/${GUILD}`) ? json({ ...guildWith([], USER), icon: "a_x" }) : new Response("", { status: 404 });
    expect(await checkGuildPermission(GUILD, USER, undefined, memo)).toBe(true);
    fetchMock.mockClear();
    expect(await getGuildIconUrl(GUILD, memo)).toBe(`https://cdn.discordapp.com/icons/${GUILD}/a_x.gif?size=128`);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a timed-out member stays refused on the memoised path", async () => {
    const memo = createDiscordLookupMemo();
    fetchState.respond = scenario("to", false, { role: MANAGE_GUILD, timedOut: true }).respond;
    expect(await checkGuildPermission(GUILD, USER, undefined, memo)).toBe(false);
    expect(await checkGuildPermission(GUILD, USER, undefined, memo)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("checkGrantableRole", () => {
  const bit = (n: number) => (BigInt(1) << BigInt(n)).toString();
  const guild = (role: string, everyone = "0") => () =>
    json(guildWith([{ id: GUILD, permissions: everyone }, { id: ROLE, permissions: role }]));

  it.each([
    ["Administrator", 3], ["Manage Channels", 4], ["Manage Server", 5], ["Kick Members", 1], ["Ban Members", 2],
    ["Manage Messages", 13], ["Mention Everyone", 17], ["Manage Nicknames", 27], ["Manage Roles", 28],
    ["Manage Webhooks", 29], ["Manage Expressions", 30], ["Manage Events", 33], ["Manage Threads", 34],
    ["Timeout Members", 40], ["View Audit Log", 7], ["Mute Members", 22], ["Deafen Members", 23], ["Move Members", 24],
  ])("a role with %s is elevated", async (_name, n) => {
    fetchState.respond = guild(bit(n));
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("elevated");
  });

  it("a role with only ordinary permissions is fine", async () => {
    // View Channels, Send Messages, Embed Links, Attach Files, Connect, Speak, Change Nickname
    const ordinary = [10, 11, 14, 15, 20, 21, 26].reduce((sum, n) => sum | (BigInt(1) << BigInt(n)), BigInt(0));
    fetchState.respond = guild(ordinary.toString());
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("ok");
  });

  it("ignores a permission every member already has through @everyone", async () => {
    fetchState.respond = guild(bit(17), bit(17));
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("ok");
    fetchState.respond = guild(bit(13), bit(17));
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("elevated");
  });

  it("says when the server has no such role, and when Discord can't tell", async () => {
    fetchState.respond = guild("0");
    expect(await checkGrantableRole(GUILD, "999999999999999998")).toBe("missing");
    fetchState.respond = () => new Response("", { status: 429 });
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("unavailable");
    fetchState.respond = () => {
      throw new Error("network");
    };
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("unavailable");
    fetchState.respond = () => json({});
    expect(await checkGrantableRole(GUILD, ROLE)).toBe("unavailable");
  });

  it("uses the guild the permission check already fetched", async () => {
    const memo = createDiscordLookupMemo();
    fetchState.respond = scenario("none", false, { role: 8 }).respond;
    await getUserGuildPermissions(GUILD, USER, memo);
    fetchMock.mockClear();
    expect(await checkGrantableRole(GUILD, ROLE, memo)).toBe("elevated");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("failure logs", () => {
  const lines = () => errorLog.mock.calls.map((c) => c[0]);
  const G = `Discord guild lookup ${GUILD}`;
  const M = `Discord member lookup ${GUILD}`;

  it("says why a guild or member lookup failed, once per lookup", async () => {
    fetchState.respond = () => new Response("", { status: 401 });
    expect(await checkGuildPermission(GUILD, USER)).toBe(false);
    expect(await getGuildIconUrl(GUILD)).toBeNull();
    expect(await isGuildMember(GUILD, USER)).toBe(false);
    expect(lines()).toEqual([`[${G}] status 401`, `[${M}] status 401`, `[${G}] status 401`, `[${M}] status 401`]);

    errorLog.mockClear();
    fetchState.respond = scenario("member 500", false, { memberStatus: 500 }).respond;
    expect(await checkGuildPermission(GUILD, USER)).toBe(false);
    expect(lines()).toEqual([`[${M}] status 500`]);

    errorLog.mockClear();
    fetchState.respond = () => {
      throw new Error("network");
    };
    expect(await checkGuildPermission(GUILD, USER)).toBe(false);
    expect(await isGuildMember(GUILD, USER)).toBe(false);
    expect(lines()).toEqual([`[Discord permission check ${GUILD}] Error: network`, `[${M}] Error: network`]);
  });

  it("is silent for ordinary answers: DragonBot isn't in the server, or the user isn't a member", async () => {
    for (const status of [403, 404]) {
      fetchState.respond = () => new Response("", { status });
      await checkGuildPermission(GUILD, USER);
    }
    fetchState.respond = scenario("member 404", false, { memberStatus: 404 }).respond;
    await checkGuildPermission(GUILD, USER);
    await isGuildMember(GUILD, USER);
    expect(lines()).toEqual([]);
  });

  it("logs a failed guild_admins lookup", async () => {
    fetchState.respond = scenario("none", false, {}).respond;
    state.dbThrows = true;
    await getUserGuildPermissions(GUILD, USER);
    expect(lines()).toEqual([`[guild_admins lookup ${GUILD}] Error: db down`]);
  });

  it("logs failed user lookups at most once a minute, since one page can make 100", async () => {
    vi.useFakeTimers({ now: Date.now() + 10 * 60_000 });
    fetchState.respond = () => new Response("", { status: 401 });
    await getDiscordUser("1");
    await getDiscordUser("2");
    expect(lines()).toEqual(["[Discord user lookup] status 401"]);
    vi.advanceTimersByTime(60_000);
    fetchState.respond = () => new Response("", { status: 404 });
    await getDiscordUser("3");
    expect(lines()).toHaveLength(1);
    fetchState.respond = () => {
      throw new Error("network");
    };
    await getDiscordUser("4");
    expect(lines()[1]).toBe("[Discord user lookup] Error: network");
  });
});
