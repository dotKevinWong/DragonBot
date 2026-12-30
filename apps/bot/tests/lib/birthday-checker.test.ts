import { describe, it, expect, vi, afterEach } from "vitest";
import { Collection, type Client } from "discord.js";
import type { Logger } from "pino";
import { BirthdayChecker } from "../../src/lib/birthday-checker.js";
import type { BirthdayService } from "../../src/services/birthday.service.js";
import type { LoggingService } from "../../src/services/logging.service.js";
import type { GuildService } from "../../src/services/guild.service.js";

const fakeLogging = () => ({ sendPostFailure: vi.fn(async () => undefined) }) as unknown as LoggingService;

/** Member u1 of server g1 has a birthday today. g1's birthday channel c1 resolves to a text channel in `channelGuildId`. */
function setup(channelGuildId: string) {
  const send = vi.fn(async (_content: unknown) => ({}));
  const fetch = vi.fn(async (_channelId: string) => ({
    id: "c1",
    guildId: channelGuildId,
    isDMBased: () => false,
    isTextBased: () => true,
    send,
  }));
  const member = { id: "u1", roles: { add: vi.fn(async () => undefined) } };
  const discordGuild = { id: "g1", members: { fetch: vi.fn(async () => new Collection([["u1", member]])) } };
  const client = {
    channels: { fetch },
    guilds: { cache: new Collection([["g1", discordGuild]]) },
  } as unknown as Client;
  const birthdayService = {
    getTodaysBirthdays: vi.fn(async () => [{ discordId: "u1", birthYear: null }]),
    buildAnnouncementMessage: vi.fn(() => "Happy birthday <@u1>!"),
  };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const logger = { ...log, child: vi.fn(() => log) } as unknown as Logger;
  const checker = new BirthdayChecker(
    client,
    birthdayService as unknown as BirthdayService,
    {} as GuildService,
    fakeLogging(),
    logger,
  );
  return { checker, send, log, logger };
}

describe("BirthdayChecker.announceForGuild", () => {
  it("never announces in a birthday channel in another server", async () => {
    const { checker, send, log, logger } = setup("g2");

    await checker["announceForGuild"]("g1", "c1", null, null, 2026, 10, 30, logger);

    expect(send).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: "g1", channelId: "c1", channelGuildId: "g2" }),
      expect.any(String),
    );
    expect(log.error).not.toHaveBeenCalled();
  });

  it("pings the birthday member, and the roles the template itself mentions, but not @everyone", async () => {
    const { checker, send, log, logger } = setup("g1");

    await checker["announceForGuild"]("g1", "c1", null, "@everyone <@&55> {user}", 2026, 10, 30, logger);

    expect(send).toHaveBeenCalledWith({ content: "Happy birthday <@u1>!", allowedMentions: { parse: [], roles: ["55"], users: ["u1"] } });
    expect(log.error).not.toHaveBeenCalled();
  });
});

interface CheckGuild {
  guildId: string;
  isBirthdayEnabled: boolean;
  birthdayChannelId: string | null;
  birthdayRoleId: string | null;
  birthdayMessage: string | null;
  birthdayTimezone: string | null;
  lastBirthdayCheckDate: string | null;
}

function checkGuild(guildId: string, overrides: Partial<CheckGuild> = {}): CheckGuild {
  return {
    guildId,
    isBirthdayEnabled: true,
    birthdayChannelId: `c-${guildId}`,
    birthdayRoleId: null,
    birthdayMessage: null,
    birthdayTimezone: "America/New_York",
    lastBirthdayCheckDate: null,
    ...overrides,
  };
}

/**
 * Every listed guild is in Discord's cache, with members u1 and u2 and a text birthday channel `c-<guildId>`.
 * `events` records the side effects in order.
 */
function setupCheck(guilds: CheckGuild[], birthdays: Array<{ discordId: string; birthYear: number | null }>) {
  const events: string[] = [];
  const sends: Array<[string, unknown]> = [];
  const discordGuilds = new Collection(
    guilds.map((g) => {
      const members = new Collection(
        ["u1", "u2"].map((id) => [id, { id, roles: { add: vi.fn(async () => undefined) } }] as const),
      );
      return [
        g.guildId,
        {
          id: g.guildId,
          members: {
            cache: new Collection<string, unknown>(),
            fetch: vi.fn(async () => {
              events.push(`members.fetch ${g.guildId}`);
              return members;
            }),
          },
        },
      ] as const;
    }),
  );
  const client = {
    channels: {
      fetch: vi.fn(async (channelId: string) => ({
        id: channelId,
        guildId: channelId.slice(2),
        isDMBased: () => false,
        isTextBased: () => true,
        send: vi.fn(async ({ content }: { content: string }) => {
          sends.push([channelId, content]);
          return {};
        }),
      })),
    },
    guilds: { cache: discordGuilds },
  } as unknown as Client;
  const birthdayService = {
    getTodaysBirthdays: vi.fn(async (month: number, day: number) => {
      events.push(`getTodaysBirthdays ${month}-${day}`);
      return birthdays;
    }),
    buildAnnouncementMessage: vi.fn((userId: string) => `Happy birthday <@${userId}>!`),
  };
  const guildService = {
    getAllCached: vi.fn(() => guilds),
    updateSettings: vi.fn(async (guildId: string, settings: unknown) => {
      events.push(`updateSettings ${guildId} ${JSON.stringify(settings)}`);
      return null;
    }),
  };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: vi.fn() };
  log.child.mockReturnValue(log);
  const logging = fakeLogging();
  const checker = new BirthdayChecker(
    client,
    birthdayService as unknown as BirthdayService,
    guildService as unknown as GuildService,
    logging,
    log as unknown as Logger,
  );
  const channelFetch = (client as unknown as { channels: { fetch: ReturnType<typeof vi.fn> } }).channels.fetch;
  return { checker, birthdayService, guildService, logging, log, events, sends, discordGuilds, channelFetch };
}

describe("BirthdayChecker.check", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads today's birthdays once for guilds on the same date, and announces in each in order", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T15:00:00Z")); // 11 AM in New York
    const { checker, birthdayService, events, sends, log } = setupCheck(
      [checkGuild("g1"), checkGuild("g2")],
      [{ discordId: "u1", birthYear: null }, { discordId: "u2", birthYear: 2000 }],
    );

    await checker.check();

    expect(birthdayService.getTodaysBirthdays).toHaveBeenCalledTimes(1);
    expect(birthdayService.getTodaysBirthdays).toHaveBeenCalledWith(6, 15, 2026);
    expect(events).toEqual([
      "getTodaysBirthdays 6-15",
      "members.fetch g1",
      'updateSettings g1 {"lastBirthdayCheckDate":"6-15"}',
      "members.fetch g2",
      'updateSettings g2 {"lastBirthdayCheckDate":"6-15"}',
    ]);
    expect(sends).toEqual([
      ["c-g1", "Happy birthday <@u1>!"],
      ["c-g1", "Happy birthday <@u2>!"],
      ["c-g2", "Happy birthday <@u1>!"],
      ["c-g2", "Happy birthday <@u2>!"],
    ]);
    expect(log.error).not.toHaveBeenCalled();
  });

  it("reads once per distinct date when guilds' time zones are on different dates", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T20:00:00Z")); // 4 PM June 15 in New York, 10 AM June 16 in Kiritimati
    const { checker, birthdayService } = setupCheck(
      [
        checkGuild("g1"),
        checkGuild("g2", { birthdayTimezone: "Pacific/Kiritimati" }),
        checkGuild("g3", { birthdayTimezone: null }),
        checkGuild("g4", { birthdayTimezone: "Pacific/Kiritimati" }),
      ],
      [{ discordId: "u1", birthYear: null }],
    );

    await checker.check();

    expect(birthdayService.getTodaysBirthdays.mock.calls).toEqual([
      [6, 15, 2026],
      [6, 16, 2026],
    ]);
  });

  it("logs a failed read, leaves the day open for the next check, and retries the read for the next guild", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T15:00:00Z"));
    const { checker, birthdayService, guildService, log, sends } = setupCheck(
      [checkGuild("g1"), checkGuild("g2")],
      [{ discordId: "u1", birthYear: null }],
    );
    birthdayService.getTodaysBirthdays.mockRejectedValueOnce(new Error("db down"));

    await checker.check();

    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledWith({ err: expect.any(Error) }, "Failed to announce birthdays for guild");
    expect(guildService.updateSettings.mock.calls.map(([guildId]) => guildId)).toEqual(["g2"]);
    expect(birthdayService.getTodaysBirthdays).toHaveBeenCalledTimes(2);
    expect(sends).toEqual([["c-g2", "Happy birthday <@u1>!"]]);
  });

  it("doesn't read birthdays for a guild before 9 AM, one already checked today, or one turned off", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T11:00:00Z")); // 7 AM in New York
    const { checker, birthdayService, guildService } = setupCheck(
      [
        checkGuild("g1"),
        checkGuild("g2", { birthdayTimezone: "UTC", lastBirthdayCheckDate: "6-15" }),
        checkGuild("g3", { birthdayTimezone: "UTC", isBirthdayEnabled: false }),
        checkGuild("g4", { birthdayTimezone: "UTC", birthdayChannelId: null }),
      ],
      [{ discordId: "u1", birthYear: null }],
    );

    await checker.check();

    expect(birthdayService.getTodaysBirthdays).not.toHaveBeenCalled();
    expect(guildService.updateSettings).not.toHaveBeenCalled();
  });

  it("records the check without fetching members when nobody has a birthday", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T15:00:00Z"));
    const { checker, events } = setupCheck([checkGuild("g1"), checkGuild("g2")], []);

    await checker.check();

    expect(events).toEqual([
      "getTodaysBirthdays 6-15",
      'updateSettings g1 {"lastBirthdayCheckDate":"6-15"}',
      'updateSettings g2 {"lastBirthdayCheckDate":"6-15"}',
    ]);
  });

  describe("when an announcement fails", () => {
    const NOON = new Date("2026-06-15T16:00:00Z"); // in New York
    const BOTH = [{ discordId: "u1", birthYear: null }, { discordId: "u2", birthYear: null }];

    it("goes on with the other members, and announces only the missing one at the next check", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(NOON);
      const { checker, guildService, logging, channelFetch, sends, log } = setupCheck([checkGuild("g1")], BOTH);
      let isBroken = true;
      channelFetch.mockImplementation(async (id: string) => ({
        id, guildId: "g1", isDMBased: () => false, isTextBased: () => true,
        send: async ({ content }: { content: string }) => {
          if (isBroken && content.includes("u1")) throw new Error("discord down");
          sends.push([id, content]);
        },
      }));

      await checker.check();
      expect(sends).toEqual([["c-g1", "Happy birthday <@u2>!"]]);
      expect(guildService.updateSettings).not.toHaveBeenCalled();
      expect(log.error).toHaveBeenCalledWith({ err: expect.any(Error), memberId: "u1" }, "Failed to announce a birthday");
      expect(logging.sendPostFailure).toHaveBeenCalledTimes(1);
      expect(logging.sendPostFailure).toHaveBeenCalledWith(
        "g1", "birthdays", "Not every birthday of today was announced in <#c-g1>. DragonBot tries again within 4 hours, if it is still today.",
        "Discord couldn't be reached, or refused the message.", expect.anything(), log,
      );

      isBroken = false;
      await checker.check();
      expect(sends.slice(1)).toEqual([["c-g1", "Happy birthday <@u1>!"]]);
      expect(guildService.updateSettings).toHaveBeenCalledTimes(1);
    });

    it("tries again when the members or the channel can't be fetched", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(NOON);
      const { checker, guildService, logging, discordGuilds, channelFetch, sends } = setupCheck([checkGuild("g1")], BOTH);
      discordGuilds.get("g1")!.members.fetch.mockRejectedValueOnce(new Error("rate limited"));
      await checker.check();
      channelFetch.mockRejectedValueOnce(new Error("Missing Access"));
      await checker.check();
      expect(sends).toEqual([]);
      expect(guildService.updateSettings).not.toHaveBeenCalled();
      expect(logging.sendPostFailure).toHaveBeenCalledTimes(1); // for the channel; the members are Discord's trouble

      await checker.check();
      expect(sends).toHaveLength(2);
      expect(guildService.updateSettings).toHaveBeenCalledTimes(1);
    });

    it("doesn't announce again when only recording the day failed", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(NOON);
      const { checker, guildService, sends } = setupCheck([checkGuild("g1")], BOTH);
      guildService.updateSettings.mockRejectedValueOnce(new Error("db down"));
      await checker.check();
      await checker.check();
      expect(sends).toHaveLength(2);
      expect(guildService.updateSettings).toHaveBeenCalledTimes(2);
    });
  });

  it("takes yesterday's birthday role from a member who isn't cached yet, and leaves it on today's", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T16:00:00Z"));
    const { checker, discordGuilds } = setupCheck([checkGuild("g1", { birthdayRoleId: "r1" })], [{ discordId: "u1", birthYear: null }]);
    const members = discordGuilds.get("g1")!.members;
    const holder = (id: string) => ({ id, roles: { cache: new Set(["r1"]), remove: vi.fn(async () => undefined), add: vi.fn(async () => undefined) } });
    const [today, yesterday] = [holder("u1"), holder("u9")];
    // After a restart the cache is empty until the members are requested
    members.fetch.mockImplementation((async (options?: unknown) => {
      if (options) return new Collection([["u1", today]]);
      members.cache.set("u1", today).set("u9", yesterday);
      return members.cache;
    }) as never);

    await checker.check();

    expect(yesterday.roles.remove).toHaveBeenCalledWith("r1");
    expect(today.roles.remove).not.toHaveBeenCalled();
    expect(today.roles.add).toHaveBeenCalledWith("r1");
  });

  it("doesn't take the hour after midnight for 24 o'clock, as some Node versions write it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T04:30:00Z")); // 0:30 in New York
    const RealFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locale?: string | string[], options?: Intl.DateTimeFormatOptions) {
      const { hour12, ...rest } = options ?? {};
      return new RealFormat(locale, hour12 === false ? { ...rest, hourCycle: "h24" } : options);
    } as never);
    const { checker, birthdayService } = setupCheck([checkGuild("g1")], [{ discordId: "u1", birthYear: null }]);
    await checker.check();
    vi.mocked(Intl.DateTimeFormat).mockRestore();
    expect(birthdayService.getTodaysBirthdays).not.toHaveBeenCalled();
  });
});
