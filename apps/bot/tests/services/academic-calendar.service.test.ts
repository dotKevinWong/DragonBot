import { describe, expect, it, vi } from "vitest";
import type { Logger } from "pino";
import type { AcademicDatesRepository, StoredAcademicDate } from "../../src/repositories/academic-dates.repository.js";
import { AcademicCalendarService, CALENDAR_URL } from "../../src/services/academic-calendar.service.js";
import { parseCalendarPage, type AcademicDate } from "../../src/utils/academic-calendar-page.js";
import { fixture } from "../helpers/fixtures.js";

const NEXT_URL = `${CALENDAR_URL}2027-2028-academic-calendar`;
const THIS_YEAR = fixture("academic-calendar-2026.html");
const NEXT_YEAR = fixture("academic-calendar-2027.html");
const DAY_1 = new Date("2027-01-04T15:00:00Z");
const DAY_2 = new Date("2027-01-05T15:00:00Z");
const ALL = ["registration", "term", "coop", "graduation"] as const;

/** A service over an in-memory repository. `pages` is what each address answers; a missing one fails. */
function setup(pages: Record<string, string>, stored: StoredAcademicDate[] = []) {
  const rows = new Map<string, StoredAcademicDate[]>();
  for (const row of stored) rows.set(row.sourceUrl, [...(rows.get(row.sourceUrl) ?? []), row]);
  const repo = {
    findAll: vi.fn(async () => [...rows.values()].flat()),
    replaceSource: vi.fn(async (sourceUrl: string, dates: AcademicDate[], readAt = DAY_1) => {
      rows.set(sourceUrl, dates.map((date) => ({ ...date, sourceUrl, createdAt: readAt })));
    }),
  };
  const fetchPage = vi.fn(async (url: string) => {
    const html = pages[url];
    if (html === undefined) throw new Error("HTTP 503");
    return html;
  });
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const create = () => new AcademicCalendarService(repo as unknown as AcademicDatesRepository, logger as unknown as Logger, fetchPage);
  return { service: create(), create, repo, fetchPage, logger, pages, rows };
}

const date = (fields: Partial<AcademicDate>): AcademicDate => ({
  term: "Winter Quarter", startDate: "2027-01-08", endDate: fields.startDate ?? "2027-01-08", partOfTerm: "Full Term", event: "Event", category: "term", ...fields,
});
const storedDate = (fields: Partial<StoredAcademicDate>): StoredAcademicDate => ({ ...date(fields), sourceUrl: CALENDAR_URL, createdAt: DAY_1, ...fields });

describe("refresh", () => {
  it("reads this year's page and the next one it links to, and stores both", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR, [NEXT_URL]: NEXT_YEAR });
    await s.service.refresh(DAY_1);
    expect(s.repo.replaceSource.mock.calls.map(([url, dates]) => [url, dates.length])).toEqual([[CALENDAR_URL, 22], [NEXT_URL, 20]]);
    expect(s.service.upcoming("2027-08-01")).toHaveLength(20);
    expect(s.logger.warn).not.toHaveBeenCalled();
    expect(s.logger.error).not.toHaveBeenCalled();
  });

  it("logs which rows of a page it left out", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR, [NEXT_URL]: NEXT_YEAR.replace("TBD", "Soon") });
    await s.service.refresh(DAY_1);
    expect(s.logger.warn).toHaveBeenCalledWith({ url: NEXT_URL, rejected: { "unreadable date": 1 } }, expect.any(String));
  });

  it("reads once a day, and writes nothing when a page hasn't changed", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR, [NEXT_URL]: NEXT_YEAR });
    await s.service.refresh(DAY_1);
    await s.service.refresh(new Date("2027-01-04T23:00:00Z"));
    expect(s.fetchPage).toHaveBeenCalledTimes(2);
    await s.service.refresh(DAY_2);
    expect(s.fetchPage).toHaveBeenCalledTimes(4);
    expect(s.repo.replaceSource).toHaveBeenCalledTimes(2);

    // Nor after a restart, when the rows come from the database, in any order
    s.rows.get(CALENDAR_URL)!.reverse();
    await s.create().refresh(DAY_2);
    expect(s.fetchPage).toHaveBeenCalledTimes(6);
    expect(s.repo.replaceSource).toHaveBeenCalledTimes(2);
  });

  it("stores a page again when a date moved", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR, [NEXT_URL]: NEXT_YEAR });
    await s.service.refresh(DAY_1);
    s.pages[CALENDAR_URL] = THIS_YEAR.replace("Friday, January 22, 2027", "Monday, January 25, 2027");
    await s.service.refresh(DAY_2);
    expect(s.repo.replaceSource).toHaveBeenCalledTimes(3);
    expect(s.service.upcoming("2027-01-20").map((d) => d.startDate)).toContain("2027-01-25");
  });

  it.each([
    ["can't be reached", undefined],
    ["is refused", "<html></html>"],
  ])("keeps the stored dates and logs an error when this year's page %s, and tries again at the next check", async (_name, html) => {
    const s = setup({ [NEXT_URL]: NEXT_YEAR }, [storedDate({ event: "Kept", createdAt: new Date("2026-12-01T12:00:00Z") })]);
    if (html !== undefined) s.pages[CALENDAR_URL] = html;
    await s.service.refresh(DAY_1);
    expect(s.service.upcoming("2027-01-04").map((d) => d.event)).toEqual(["Kept"]);
    expect(s.repo.replaceSource).not.toHaveBeenCalled();
    expect(s.logger.error).toHaveBeenCalledTimes(1);

    s.pages[CALENDAR_URL] = THIS_YEAR;
    await s.service.refresh(DAY_1);
    expect(s.repo.replaceSource).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["can't be reached", undefined],
    ["is refused", "<html></html>"],
    ["shows another year", THIS_YEAR],
  ])("updates this year's dates when next year's page %s", async (_name, html) => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR }, [storedDate({ sourceUrl: NEXT_URL, startDate: "2027-09-01", event: "Kept" })]);
    if (html !== undefined) s.pages[NEXT_URL] = html;
    await s.service.refresh(DAY_1);
    expect(s.repo.replaceSource.mock.calls.map(([url]) => url)).toEqual([CALENDAR_URL]);
    expect(s.service.upcoming("2027-08-01").map((d) => d.event)).toEqual(["Kept"]);
    expect(s.logger.error).toHaveBeenCalledTimes(1);
  });

  it("drops the page of a year that has become this year's", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR, [NEXT_URL]: NEXT_YEAR });
    await s.service.refresh(DAY_1);
    const before = s.service.upcoming("2027-08-01");
    s.pages[CALENDAR_URL] = NEXT_YEAR;
    await s.service.refresh(DAY_2);
    expect(s.repo.replaceSource).toHaveBeenLastCalledWith(NEXT_URL, []);
    expect(s.service.upcoming("2027-08-01")).toEqual(before.map((d) => ({ ...d, sourceUrl: CALENDAR_URL })));
  });

  it("logs a database that can't be read or written, and starts over at the next check", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR, [NEXT_URL]: NEXT_YEAR });
    s.repo.findAll.mockRejectedValueOnce(new Error("down"));
    await s.service.refresh(DAY_1);
    s.repo.replaceSource.mockRejectedValueOnce(new Error("down"));
    await s.service.refresh(DAY_1);
    expect(s.logger.error).toHaveBeenCalledTimes(2);
    await s.service.refresh(DAY_1);
    expect(s.service.upcoming("2027-01-04").length).toBeGreaterThan(0);
  });
});

describe("when the main page moves on to the next year", () => {
  const PAST_URL = `${CALENDAR_URL}#2026-2027`;
  const SWITCH = new Date("2027-07-01T15:00:00Z");
  const YESTERDAY = new Date("2027-06-30T15:00:00Z");
  const old = (startDate: string, event: string, fields: Partial<StoredAcademicDate> = {}) => storedDate({ startDate, event, createdAt: YESTERDAY, ...fields });
  const STORED = [
    old("2027-01-08", "Middle"),
    old("2027-06-25", "Over"),
    old("2027-07-05", "Independence Day"),
    old("2027-08-06", "Last Day to Withdraw"),
  ];
  const listed = (service: AcademicCalendarService, today: string) => service.upcoming(today).filter((d) => d.startDate < "2027-08-10").map((d) => [d.event, d.sourceUrl]);

  it("keeps the dates of the year before that aren't over, also after a restart, and deletes each once it is", async () => {
    const s = setup({ [CALENDAR_URL]: NEXT_YEAR }, STORED);
    await s.service.refresh(SWITCH);
    const both = [["Independence Day", PAST_URL], ["Last Day to Withdraw", PAST_URL]];
    expect(listed(s.service, "2027-07-01")).toEqual(both);
    expect(s.rows.get(PAST_URL)).toHaveLength(2);

    const restarted = s.create();
    await restarted.refresh(new Date("2027-07-02T15:00:00Z"));
    expect(listed(restarted, "2027-07-02")).toEqual(both);
    await restarted.refresh(new Date("2027-07-06T15:00:00Z"));
    expect(s.rows.get(PAST_URL)!.map((d) => d.event)).toEqual(["Last Day to Withdraw"]);
    await restarted.refresh(new Date("2027-08-07T15:00:00Z"));
    expect(s.rows.get(PAST_URL)).toEqual([]);
    expect(listed(restarted, "2027-07-01")).toEqual([]);
  });

  it("posts them however long ago they were read, and knows when that was", async () => {
    const s = setup({ [CALENDAR_URL]: NEXT_YEAR }, STORED);
    await s.service.refresh(SWITCH);
    const now = new Date("2027-08-05T15:00:00Z");
    for (const service of [s.service, s.create()]) {
      await service.refresh(now);
      const { tomorrow } = service.remindersFor("2027-08-05", ALL, false, now);
      expect(tomorrow.map((d) => d.event)).toEqual(["Last Day to Withdraw"]);
      expect(service.isFresh(tomorrow, now)).toBe(true);
      expect(service.sourcesOf(tomorrow)).toEqual([{ url: CALENDAR_URL, readAt: now }, { url: PAST_URL, readAt: YESTERDAY }]);
    }
  });

  it("shows a date that both years have once, as the page has it now", async () => {
    const [shared] = parseCalendarPage(NEXT_YEAR, CALENDAR_URL).dates;
    const s = setup({ [CALENDAR_URL]: NEXT_YEAR }, [...STORED, old(shared!.startDate, shared!.event, shared)]);
    await s.service.refresh(SWITCH);
    expect(s.service.upcoming("2027-07-01").filter((d) => d.event === shared!.event && d.startDate === shared!.startDate)).toEqual([{ ...shared, sourceUrl: CALENDAR_URL }]);
    expect(s.rows.get(PAST_URL)!.map((d) => d.event)).not.toContain(shared!.event);
  });

  it("loses nothing when storing the new year fails the first time", async () => {
    const s = setup({ [CALENDAR_URL]: NEXT_YEAR }, STORED);
    const write = s.repo.replaceSource.getMockImplementation()!;
    s.repo.replaceSource.mockImplementation(async (url, dates, readAt) => {
      if (url === CALENDAR_URL) throw new Error("down");
      return write(url, dates, readAt);
    });
    await s.service.refresh(SWITCH);
    s.repo.replaceSource.mockImplementation(write);
    const restarted = s.create();
    await restarted.refresh(SWITCH);
    expect(listed(restarted, "2027-07-01").map(([event]) => event)).toEqual(["Independence Day", "Last Day to Withdraw"]);
    expect(restarted.upcoming("2027-08-10").length).toBeGreaterThan(0);
  });

  it("drops the kept dates when the page goes back to their year", async () => {
    const s = setup({ [CALENDAR_URL]: NEXT_YEAR }, STORED);
    await s.service.refresh(SWITCH);
    s.pages[CALENDAR_URL] = THIS_YEAR;
    await s.service.refresh(new Date("2027-07-02T15:00:00Z"));
    expect(s.rows.get(PAST_URL)).toEqual([]);
  });

  it("isn't mistaken for a page of the same year with fewer or moved dates", async () => {
    const s = setup({ [CALENDAR_URL]: THIS_YEAR }, [...STORED, old("2026-09-21", "First Day"), old("2028-05-01", "A year too late")]);
    await s.service.refresh(DAY_1);
    expect(s.rows.has(PAST_URL)).toBe(false);
  });
});

describe("the dates", () => {
  it("come soonest first from today on, with what is still running, and once each", async () => {
    const s = setup({}, [
      storedDate({ startDate: "2027-01-09", event: "Later" }),
      storedDate({ startDate: "2027-01-03", event: "Over" }),
      storedDate({ startDate: "2026-12-14", endDate: "2027-01-04", event: "Running" }),
      storedDate({ startDate: "2027-01-08", event: "Both" }),
      storedDate({ startDate: "2027-01-08", event: "Both", sourceUrl: NEXT_URL }),
    ]);
    await s.service.load();
    const upcoming = s.service.upcoming("2027-01-04");
    expect(upcoming.map((d) => d.event)).toEqual(["Running", "Both", "Later"]);
    expect(upcoming[1]!.sourceUrl).toBe(CALENDAR_URL);
  });

  it("know which pages they came from and when those were read", async () => {
    const s = setup({}, [storedDate({}), storedDate({ sourceUrl: NEXT_URL, startDate: "2027-09-01", createdAt: DAY_2 })]);
    expect(s.service.sourcesOf([])).toEqual([{ url: CALENDAR_URL, readAt: null }]);
    await s.service.load();
    expect(s.service.sourcesOf([])).toEqual([{ url: CALENDAR_URL, readAt: DAY_1 }]);
    expect(s.service.sourcesOf(s.service.upcoming("2027-01-01"))).toEqual([{ url: CALENDAR_URL, readAt: DAY_1 }, { url: NEXT_URL, readAt: DAY_2 }]);
  });

  it("name this year's page first, also when next year's date comes first", async () => {
    const s = setup({}, [storedDate({ sourceUrl: NEXT_URL, startDate: "2027-08-16", event: "A" }), storedDate({ startDate: "2027-08-17", event: "B" })]);
    await s.service.load();
    expect(s.service.sourcesOf(s.service.upcoming("2027-08-01")).map(({ url }) => url)).toEqual([CALENDAR_URL, NEXT_URL]);
  });

  it("are out of date seven days after a page was last read", async () => {
    const s = setup({}, [storedDate({}), storedDate({ sourceUrl: NEXT_URL, startDate: "2027-09-01", createdAt: new Date("2027-01-01T15:00:00Z") })]);
    expect(s.service.isFresh([], DAY_1)).toBe(false);
    await s.service.load();
    const dates = s.service.upcoming("2027-01-01");
    expect(s.service.isFresh(dates, new Date("2027-01-08T15:00:00Z"))).toBe(true);
    expect(s.service.isFresh(dates, new Date("2027-01-08T15:00:01Z"))).toBe(false);
    expect(s.service.isFresh([dates[0]!], new Date("2027-01-11T15:00:00Z"))).toBe(true);
    expect(s.service.isFresh([], new Date("2027-01-11T15:00:01Z"))).toBe(false);
  });
});

describe("reminders", () => {
  it("leave out next year's dates when only its page wasn't read for over seven days", async () => {
    const now = new Date("2027-08-16T15:00:00Z");
    const s = setup({}, [
      storedDate({ startDate: "2027-08-17", event: "Last Day of Summer", createdAt: now }),
      storedDate({ startDate: "2027-08-17", event: "Last Day to Enroll", sourceUrl: NEXT_URL }),
      storedDate({ startDate: "2027-08-18", event: "Both", createdAt: now, partOfTerm: "Part of Term A" }),
      storedDate({ startDate: "2027-08-18", event: "Both", sourceUrl: NEXT_URL, partOfTerm: "Part of Term B" }),
    ]);
    await s.service.load();
    const { tomorrow, week } = s.service.remindersFor("2027-08-16", ALL, true, now);
    expect([...tomorrow, ...week].map((d) => [d.event, d.partOfTerm])).toEqual([["Last Day of Summer", "Full Term"], ["Both", "Part of Term A"]]);
    expect(s.service.isFresh([], now)).toBe(true);
    const listed = s.service.upcoming("2027-08-16");
    expect(listed).toHaveLength(3);
    expect(s.service.isFresh(listed, now)).toBe(false);
  });

  const events = (r: { tomorrow: AcademicDate[]; week: AcademicDate[] }) => ({ tomorrow: r.tomorrow.map((d) => d.event), week: r.week.map((d) => d.event) });
  async function service() {
    const s = setup({}, [
      storedDate({ startDate: "2026-12-28", endDate: "2027-01-04", event: "Break" }),
      storedDate({ startDate: "2027-01-05", event: "Last Day to Drop", category: "registration" }),
      storedDate({ startDate: "2027-01-05", event: "First Day of Classes" }),
      storedDate({ startDate: "2027-01-10", event: "Last Day of Something", category: "coop" }),
      storedDate({ startDate: "2027-01-11", event: "Next Monday" }),
    ]);
    await s.service.load();
    return s.service;
  }

  it("has the dates of the seven days from today once a week, and tomorrow's last days apart", async () => {
    expect(events((await service()).remindersFor("2027-01-04", ALL, true))).toEqual({
      tomorrow: ["Last Day to Drop"], week: ["Break", "First Day of Classes", "Last Day of Something"],
    });
  });

  it("has only tomorrow's last days on other days", async () => {
    const calendar = await service();
    expect(events(calendar.remindersFor("2027-01-04", ALL, false))).toEqual({ tomorrow: ["Last Day to Drop"], week: [] });
    expect(events(calendar.remindersFor("2027-01-05", ALL, false))).toEqual({ tomorrow: [], week: [] });
    expect(events(calendar.remindersFor("2027-01-09", ALL, false))).toEqual({ tomorrow: ["Last Day of Something"], week: [] });
  });

  it("has only the chosen kinds of dates", async () => {
    expect(events((await service()).remindersFor("2027-01-04", ["coop"], true))).toEqual({ tomorrow: [], week: ["Last Day of Something"] });
  });

  it("looks over the end of a year", async () => {
    const s = setup({}, [storedDate({ startDate: "2027-01-01", event: "Last Day to Pay" })]);
    await s.service.load();
    expect(events(s.service.remindersFor("2026-12-31", ALL, false))).toEqual({ tomorrow: ["Last Day to Pay"], week: [] });
  });
});
