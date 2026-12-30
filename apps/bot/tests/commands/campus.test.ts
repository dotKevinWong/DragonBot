import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction } from "discord.js";
import deadlines from "../../src/commands/deadlines.js";
import events from "../../src/commands/events.js";
import type { AcademicDatesRepository, StoredAcademicDate } from "../../src/repositories/academic-dates.repository.js";
import { AcademicCalendarService, CALENDAR_URL } from "../../src/services/academic-calendar.service.js";
import { CampusEventsService } from "../../src/services/campus-events.service.js";
import type { BotCommand } from "../../src/types/commands.js";
import type { BotContext } from "../../src/types/context.js";
import { fixture } from "../helpers/fixtures.js";

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

/** The embed a command answers with. */
async function run(command: BotCommand, services: object, category: string | null = null): Promise<{ title?: string; description: string }> {
  const editReply = vi.fn(async (_reply: { embeds: { data: { title?: string; description: string } }[] }) => undefined);
  // No server: neither command needs one
  const interaction = { guildId: null, options: { getString: () => category }, editReply } as unknown as ChatInputCommandInteraction;
  await command.execute(interaction, { logger, services } as unknown as BotContext);
  expect(editReply).toHaveBeenCalledTimes(1);
  return editReply.mock.calls[0]![0].embeds[0]!.data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  // 10 PM on 7 January in Philadelphia
  vi.setSystemTime(new Date("2027-01-08T03:00:00Z"));
});
afterEach(() => void vi.useRealTimers());

describe("/deadlines", () => {
  const date = (startDate: string, event: string, fields: Partial<StoredAcademicDate> = {}): StoredAcademicDate => ({
    sourceUrl: CALENDAR_URL, term: "T", startDate, endDate: startDate, partOfTerm: "Full Term", event, category: "term", createdAt: new Date("2027-01-07T12:00:00Z"), ...fields,
  });
  async function calendar(rows: StoredAcademicDate[]) {
    const findAll = vi.fn(async () => rows);
    const service = new AcademicCalendarService({ findAll } as unknown as AcademicDatesRepository, logger as never, async () => "");
    await service.load();
    return { services: { academicCalendar: service }, findAll };
  }

  it("lists the next 15 dates from today on, without a database read", async () => {
    const { services, findAll } = await calendar([
      date("2027-01-06", "Over"),
      date("2027-01-01", "Running", { endDate: "2027-01-07" }),
      ...Array.from({ length: 20 }, (_, i) => date(`2027-02-${String(i + 1).padStart(2, "0")}`, `Date ${i + 1}`)),
    ]);
    const { title, description } = await run(deadlines, services);
    expect(title).toBe("Upcoming Drexel dates");
    expect(description).toContain("**Fri, Jan 1 – Thu, Jan 7**\n- Running");
    expect(description.match(/^- /gm)).toHaveLength(15);
    expect(description).toContain("Date 14\n");
    expect(description).not.toContain("Over");
    expect(description).toContain(`(${CALENDAR_URL}), read on Thu, Jan 7.`);
    expect(findAll).toHaveBeenCalledTimes(1);
  });

  it("lists one kind of date", async () => {
    const { services } = await calendar([date("2027-01-08", "A"), date("2027-01-09", "B", { category: "coop" })]);
    const { description } = await run(deadlines, services, "coop");
    expect(description).toMatch(/^\*\*Sat, Jan 9\*\*\n- B\n\n/);
    expect((await run(deadlines, services, "graduation")).description).toMatch(/^There are no upcoming dates\./);
  });

  it("says so when the dates are old, and when there are none", async () => {
    const old = await calendar([date("2027-02-01", "A", { createdAt: new Date("2026-12-01T12:00:00Z") })]);
    expect((await run(deadlines, old.services)).description).toContain("hasn't been able to read it recently");
    const none = await calendar([]);
    expect((await run(deadlines, none.services)).description).toContain(`hasn't read Drexel's academic calendar yet. See [the calendar](${CALENDAR_URL})`);
  });

  it("offers every kind of date", () => {
    const [option] = deadlines.data.toJSON().options as { name: string; required?: boolean; choices: { value: string }[] }[];
    expect(option).toMatchObject({ name: "category", required: false });
    expect(option!.choices.map((c) => c.value)).toEqual(["registration", "term", "coop", "graduation"]);
  });
});

describe("/events", () => {
  const services = (fetchFeed: () => Promise<string>) => ({ campusEvents: new CampusEventsService(fetchFeed) });

  it("lists the events that aren't over", async () => {
    vi.setSystemTime(new Date("2027-01-04T15:00:00Z"));
    const { title, description } = await run(events, services(async () => fixture("dragonlink-events.ics")));
    expect(title).toBe("Campus events");
    expect(description).toContain("**Mon, Jan 4**\n- 12:00 PM – 2:00 PM: [Concrete Canoe Bake Sale](https://dragonlink.drexel.edu/event/13028132) · Korman Quad · American");
    expect(description.match(/^- /gm)).toHaveLength(5);
  });

  it("links DragonLink when there are none", async () => {
    vi.setSystemTime(new Date("2027-02-04T15:00:00Z"));
    const { description } = await run(events, services(async () => fixture("dragonlink-events.ics")));
    expect(description).toBe("There are no public events in the next days. See [DragonLink](https://dragonlink.drexel.edu/events).");
  });

  it("links DragonLink when it can't be read, and logs why", async () => {
    const err = new Error("HTTP 503");
    const { description } = await run(events, services(async () => Promise.reject(err)));
    expect(description).toBe("DragonBot can't read the events right now. See [DragonLink](https://dragonlink.drexel.edu/events).");
    expect(logger.error).toHaveBeenCalledWith({ err }, "Error in /events");
  });
});
