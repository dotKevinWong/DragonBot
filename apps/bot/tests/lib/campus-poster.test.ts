import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Collection, type Client } from "discord.js";
import type { Logger } from "pino";
import { CampusPoster } from "../../src/lib/campus-poster.js";
import type { AcademicDatesRepository, StoredAcademicDate } from "../../src/repositories/academic-dates.repository.js";
import { AcademicCalendarService, CALENDAR_URL } from "../../src/services/academic-calendar.service.js";
import { CampusEventsService } from "../../src/services/campus-events.service.js";
import type { GuildService } from "../../src/services/guild.service.js";
import type { LoggingService } from "../../src/services/logging.service.js";
import { fixture } from "../helpers/fixtures.js";

type Settings = Record<string, unknown>;
const DEADLINES: Settings = { isDeadlinesEnabled: true, deadlinesChannelId: "deadlines", deadlineCategories: ["registration", "term"], lastDeadlinesCheckDate: null };
const EVENTS: Settings = { isEventsEnabled: true, eventsChannelId: "events", eventsDay: 1, lastEventsPostDate: null };

const date = (startDate: string, event: string, fields: Partial<StoredAcademicDate> = {}): StoredAcademicDate => ({
  sourceUrl: CALENDAR_URL, term: "T", startDate, endDate: startDate, partOfTerm: "Full Term", event, category: "term", createdAt: new Date("2027-01-01T12:00:00Z"), ...fields,
});
const DATES = [
  date("2027-01-04", "First Day of Classes"),
  date("2027-01-08", "Last Day to Drop", { category: "registration" }),
  date("2027-01-08", "Last Day to Leave", { category: "coop" }),
  date("2027-01-12", "Next week"),
];

const MON_9AM = "2027-01-04T14:00:00Z";
const FEED = fixture("dragonlink-events.ics");

function setup(guilds: Record<string, Settings>, options: { dates?: StoredAcademicDate[]; feed?: () => Promise<string> } = {}) {
  const settings = new Map(Object.entries(guilds).map(([guildId, row]) => [guildId, { guildId, ...row }]));
  const posts: { channelId: string; title: string; text: string }[] = [];
  const failing = new Set<string>();
  const client = {
    guilds: { cache: new Collection(Object.keys(guilds).map((id) => [id, { id }])) },
    channels: {
      fetch: vi.fn(async (channelId: string) => ({
        id: channelId, guildId: Object.keys(guilds).find((id) => channelId.endsWith(id)) ?? "g1", isDMBased: () => false, isTextBased: () => true,
        send: vi.fn(async ({ embeds: [embed] }: { embeds: { data: { title: string; description: string } }[] }) => {
          if (failing.has(channelId)) throw new Error("Discord is down");
          posts.push({ channelId, title: embed!.data.title, text: embed!.data.description });
        }),
      })),
    },
  } as unknown as Client;
  const guildService = {
    getSettings: vi.fn(async (guildId: string) => settings.get(guildId) ?? null),
    updateSettings: vi.fn(async (guildId: string, patch: Settings) => void settings.set(guildId, { ...settings.get(guildId)!, ...patch })),
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: () => logger } as unknown as Logger & { error: ReturnType<typeof vi.fn> };
  const fetchFeed = vi.fn(options.feed ?? (async () => FEED));
  const fetchPage = vi.fn(async (): Promise<string> => Promise.reject(new Error("HTTP 503")));
  const logging = { sendPostFailure: vi.fn(async (..._args: unknown[]) => undefined) };
  const campusEvents = new CampusEventsService(fetchFeed);
  const create = () =>
    new CampusPoster(
      client,
      guildService as unknown as GuildService,
      new AcademicCalendarService({ findAll: async () => options.dates ?? DATES } as unknown as AcademicDatesRepository, logger, fetchPage),
      campusEvents,
      logging as unknown as LoggingService,
      logger,
    );
  const poster = create();
  const checkAt = async (iso: string, by = poster) => {
    vi.setSystemTime(new Date(iso));
    await by.check();
  };
  return { posts, settings, guildService, logging, logger, failing, fetchFeed, fetchPage, client, create, checkAt, campusEvents };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("deadline reminders", () => {
  it("posts the week on Monday at the first check from 9 AM Eastern on", async () => {
    const s = setup({ g1: DEADLINES });
    await s.checkAt("2027-01-04T13:59:00Z");
    expect(s.posts).toEqual([]);
    expect(s.guildService.updateSettings).not.toHaveBeenCalled();
    await s.checkAt(MON_9AM);
    expect(s.posts).toEqual([{ channelId: "deadlines", title: "Drexel dates in the next 7 days", text: expect.stringContaining("- First Day of Classes\n**Fri, Jan 8**\n- Last Day to Drop\n") }]);
    expect(s.posts[0]!.text).not.toMatch(/Leave|Next week/);
    expect(s.posts[0]!.text).toContain(`(${CALENDAR_URL})`);
    expect(s.guildService.updateSettings.mock.calls).toEqual([["g1", { lastDeadlinesCheckDate: "2027-01-04" }]]);
  });

  it("keeps to 9 AM Eastern in summer time", async () => {
    const s = setup({ g1: DEADLINES }, { dates: [date("2027-03-15", "Exams", { createdAt: new Date("2027-03-15T04:00:00Z") })] });
    await s.checkAt("2027-03-15T12:59:00Z");
    expect(s.posts).toHaveLength(0);
    await s.checkAt("2027-03-15T13:00:00Z");
    expect(s.posts).toHaveLength(1);
  });

  it("posts once a day, also after a restart", async () => {
    const s = setup({ g1: DEADLINES });
    await s.checkAt(MON_9AM);
    await s.checkAt("2027-01-04T18:00:00Z");
    await s.checkAt("2027-01-04T22:00:00Z", s.create());
    expect(s.posts).toHaveLength(1);
  });

  it("posts the week later when Monday was missed, and not again that week", async () => {
    const s = setup({ g1: { ...DEADLINES, lastDeadlinesCheckDate: "2027-01-03" } });
    await s.checkAt("2027-01-05T15:00:00Z");
    expect(s.posts).toHaveLength(1);
    expect(s.posts[0]!.text).toContain("Last Day to Drop");
    await s.checkAt("2027-01-06T15:00:00Z");
    expect(s.posts).toHaveLength(1);
    expect(s.settings.get("g1")).toMatchObject({ lastDeadlinesCheckDate: "2027-01-06" });
  });

  it("reminds of tomorrow's last days in the chosen categories on any day", async () => {
    const s = setup({ g1: { ...DEADLINES, lastDeadlinesCheckDate: "2027-01-06" } });
    await s.checkAt("2027-01-07T15:00:00Z");
    expect(s.posts).toEqual([{ channelId: "deadlines", title: "Drexel deadlines tomorrow", text: expect.stringMatching(/^\*\*Tomorrow \(Fri, Jan 8\)\*\*\n- Last Day to Drop\n\n/) }]);
  });

  it("puts tomorrow and the week in one post", async () => {
    const s = setup({ g1: DEADLINES }, { dates: [date("2027-01-05", "Last Day to Pay"), date("2027-01-06", "Holiday")] });
    await s.checkAt(MON_9AM);
    expect(s.posts).toHaveLength(1);
    expect(s.posts[0]!.text).toMatch(/^\*\*Tomorrow \(Tue, Jan 5\)\*\*\n- Last Day to Pay\n\*\*Wed, Jan 6\*\*\n- Holiday\n\n/);
  });

  it("posts over the end of a year", async () => {
    const s = setup({ g1: { ...DEADLINES, lastDeadlinesCheckDate: "2026-12-30" } }, { dates: [date("2027-01-01", "Last Day to Pay", { createdAt: new Date("2026-12-31T14:00:00Z") })] });
    await s.checkAt("2026-12-31T15:00:00Z");
    expect(s.posts[0]!.text).toContain("**Tomorrow (Fri, Jan 1, 2027)**");
    expect(s.settings.get("g1")).toMatchObject({ lastDeadlinesCheckDate: "2026-12-31" });
  });

  it("posts nothing when there is nothing to say, and records the day", async () => {
    const s = setup({ g1: DEADLINES }, { dates: [date("2027-03-01", "Later")] });
    await s.checkAt(MON_9AM);
    expect(s.posts).toEqual([]);
    expect(s.settings.get("g1")).toMatchObject({ lastDeadlinesCheckDate: "2027-01-04" });
    expect(s.logging.sendPostFailure).not.toHaveBeenCalled();
  });

  it.each([
    ["the reminders are off", { isDeadlinesEnabled: false }],
    ["there is no channel", { deadlinesChannelId: null }],
    ["no kind of date is chosen", { deadlineCategories: [] }],
  ])("does nothing when %s", async (_name, patch) => {
    const s = setup({ g1: { ...DEADLINES, ...patch } });
    await s.checkAt(MON_9AM);
    expect(s.posts).toEqual([]);
    expect(s.guildService.updateSettings).not.toHaveBeenCalled();
  });

  describe("when the calendar wasn't read for over 7 days", () => {
    const old = { createdAt: new Date("2026-12-20T12:00:00Z") };

    it("posts nothing, tells the staff and keeps the day open", async () => {
      const s = setup({ g1: DEADLINES }, { dates: [date("2027-01-05", "Last Day to Pay", old)] });
      await s.checkAt(MON_9AM);
      expect(s.posts).toEqual([]);
      expect(s.logging.sendPostFailure).toHaveBeenCalledTimes(1);
      expect(s.logging.sendPostFailure).toHaveBeenCalledWith(
        "g1", "deadlines", expect.stringContaining("<#deadlines>"),
        "DragonBot hasn't been able to read Drexel's academic calendar recently, so its dates may be out of date.", s.client, s.logger,
      );
      expect(s.guildService.updateSettings).not.toHaveBeenCalled();
    });

    it("still posts this year's dates when only next year's page is old", async () => {
      const next = { sourceUrl: `${CALENDAR_URL}2027-2028-academic-calendar`, ...old };
      const s = setup({ g1: DEADLINES }, { dates: [date("2027-01-05", "Last Day to Pay"), date("2027-01-06", "Next year's", next)] });
      await s.checkAt(MON_9AM);
      expect(s.posts).toHaveLength(1);
      expect(s.posts[0]!.text).toContain("Last Day to Pay");
      expect(s.posts[0]!.text).not.toContain("Next year's");
      expect(s.logging.sendPostFailure).not.toHaveBeenCalled();
    });

    it("says so on Monday even if no date is known, and on other days only if there was something to post", async () => {
      const s = setup({ g1: { ...DEADLINES, lastDeadlinesCheckDate: "2027-01-04" }, g2: { ...DEADLINES, deadlinesChannelId: "deadlines-g2" } }, { dates: [] });
      await s.checkAt("2027-01-05T15:00:00Z");
      expect(s.logging.sendPostFailure.mock.calls.map((c) => c[0])).toEqual(["g2"]);
    });
  });
});

describe("the weekly events", () => {
  it("are posted on the chosen day from 9 AM Eastern on, once", async () => {
    const s = setup({ g1: EVENTS });
    await s.checkAt("2027-01-03T15:00:00Z"); // Sunday
    await s.checkAt("2027-01-04T13:59:00Z");
    expect(s.posts).toEqual([]);
    expect(s.fetchFeed).not.toHaveBeenCalled();
    await s.checkAt(MON_9AM);
    await s.checkAt("2027-01-04T18:00:00Z");
    await s.checkAt("2027-01-04T22:00:00Z", s.create());
    expect(s.posts).toEqual([{ channelId: "events", title: "Campus events in the next 7 days", text: expect.stringContaining("[Concrete Canoe Bake Sale]") }]);
    expect(s.guildService.updateSettings.mock.calls).toEqual([["g1", { lastEventsPostDate: "2027-01-04" }]]);
  });

  it("counts Sunday as day 0, and leaves out what starts after 7 days", async () => {
    const s = setup({ g1: { ...EVENTS, eventsDay: 0 } });
    await s.checkAt("2026-12-27T15:00:00Z");
    expect(s.posts[0]!.text.match(/^- /gm)).toHaveLength(1);
    expect(s.posts[0]!.text).toContain("Ottawa WUDC");
  });

  it("aren't posted when there are none", async () => {
    const s = setup({ g1: EVENTS }, { feed: async () => "BEGIN:VCALENDAR\nEND:VCALENDAR\n" });
    await s.checkAt(MON_9AM);
    expect(s.posts).toEqual([]);
    expect(s.settings.get("g1")).toMatchObject({ lastEventsPostDate: "2027-01-04" });
  });

  it("are tried again the same day when the feed fails, which is read once per check", async () => {
    let isDown = true;
    const s = setup({ g1: EVENTS, g2: { ...EVENTS, eventsChannelId: "events-g2" } }, { feed: async () => (isDown ? Promise.reject(new Error("HTTP 503")) : FEED) });
    await s.checkAt(MON_9AM);
    expect(s.posts).toEqual([]);
    expect(s.fetchFeed).toHaveBeenCalledTimes(1);
    expect(s.logging.sendPostFailure.mock.calls.map((c) => c.slice(0, 2))).toEqual([["g1", "events"], ["g2", "events"]]);
    isDown = false;
    await s.checkAt("2027-01-04T18:00:00Z");
    expect(s.posts.map((p) => p.channelId)).toEqual(["events", "events-g2"]);
  });
});

it("posts the events also right after /events couldn't read them", async () => {
  const s = setup({ g1: EVENTS });
  s.fetchFeed.mockRejectedValueOnce(new Error("HTTP 503"));
  vi.setSystemTime(new Date(MON_9AM));
  await expect(s.campusEvents.upcoming()).rejects.toThrow("HTTP 503");
  await s.checkAt(MON_9AM);
  expect(s.posts.map((p) => p.channelId)).toEqual(["events"]);
});

describe("a post that fails", () => {
  it("is reported and tried again at the next check that day", async () => {
    const s = setup({ g1: { ...DEADLINES, ...EVENTS } });
    s.failing.add("deadlines");
    await s.checkAt(MON_9AM);
    expect(s.posts.map((p) => p.channelId)).toEqual(["events"]);
    expect(s.logging.sendPostFailure).toHaveBeenCalledTimes(1);
    s.failing.clear();
    await s.checkAt("2027-01-04T18:00:00Z");
    expect(s.posts.map((p) => p.channelId)).toEqual(["events", "deadlines"]);
  });

  it("isn't sent to a channel of another server", async () => {
    const s = setup({ g1: DEADLINES, g2: { ...DEADLINES, deadlinesChannelId: "deadlines-g1" } });
    await s.checkAt(MON_9AM);
    expect(s.posts.map((p) => p.channelId)).toEqual(["deadlines"]);
    expect(s.logging.sendPostFailure.mock.calls.map((c) => c[0])).toEqual(["g2"]);
  });

  it("isn't sent twice when only recording the day failed", async () => {
    const s = setup({ g1: DEADLINES });
    s.guildService.updateSettings.mockRejectedValueOnce(new Error("database is down"));
    await s.checkAt(MON_9AM);
    await s.checkAt("2027-01-04T18:00:00Z");
    expect(s.posts).toHaveLength(1);
    expect(s.settings.get("g1")).toMatchObject({ lastDeadlinesCheckDate: "2027-01-04" });
  });

  it("doesn't stop the other servers or the other feature", async () => {
    const s = setup({ g0: DEADLINES, g1: { ...DEADLINES, ...EVENTS } });
    s.guildService.getSettings.mockRejectedValueOnce(new Error("database is down"));
    s.guildService.updateSettings.mockRejectedValueOnce(new Error("database is down"));
    await expect(s.checkAt(MON_9AM)).resolves.toBeUndefined();
    expect(s.posts.map((p) => p.channelId)).toEqual(["deadlines", "events"]);
  });
});

it("reads the calendar at every hour, for /deadlines", async () => {
  const s = setup({});
  await s.checkAt("2027-01-04T07:00:00Z");
  expect(s.fetchPage).toHaveBeenCalledTimes(1);
});
