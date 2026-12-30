import { describe, expect, it } from "vitest";
import { CALENDAR_URL, type ListedDate } from "../../src/services/academic-calendar.service.js";
import type { CampusEvent } from "../../src/services/campus-events.service.js";
import { deadlinesEmbed, eventsEmbed, remindersEmbed } from "../../src/lib/campus-embeds.js";
import { EMBED_DESCRIPTION_MAX } from "../../src/utils/embeds.js";

const PAGE = CALENDAR_URL;
const READ = new Date("2027-01-04T15:00:00Z");
const TODAY = "2027-01-04";
const SOURCES = [{ url: PAGE, readAt: READ }];
const SOURCE_LINE = `From [Drexel's academic calendar](${PAGE}), read on Mon, Jan 4. Check it before you rely on a date.`;

const date = (fields: Partial<ListedDate>): ListedDate => ({
  term: "Winter Quarter", startDate: "2027-01-08", endDate: fields.startDate ?? "2027-01-08", partOfTerm: "Full Term", event: "Event", category: "term", sourceUrl: PAGE, ...fields,
});
const event = (fields: Partial<CampusEvent> = {}): CampusEvent => ({
  title: "Bake Sale", startsAt: new Date("2027-01-04T17:00:00Z"), endsAt: new Date("2027-01-04T19:00:00Z"), place: "Korman Quad", host: "Concrete Canoe",
  url: "https://dragonlink.drexel.edu/event/1", ...fields,
});
const text = (embed: { data: { description?: string } }): string => embed.data.description!;

describe("deadlinesEmbed", () => {
  it("groups dates by day, and names the part of term only when it isn't the full one", () => {
    const embed = deadlinesEmbed([
      date({ startDate: "2026-12-14", endDate: "2027-01-10", event: "Break" }),
      date({ event: "Last Day to Drop", partOfTerm: "Full Term, Part of Term A" }),
      date({ event: "First Day", partOfTerm: "Part of Term B" }),
    ], SOURCES, TODAY, true);
    expect(text(embed)).toBe([
      "**Mon, Dec 14, 2026 – Sun, Jan 10**", "- Break", "**Fri, Jan 8**", "- Last Day to Drop", "- First Day (Part of Term B)", "", SOURCE_LINE,
    ].join("\n"));
  });

  it("links every page it used, with the day of the oldest read", () => {
    const sources = [...SOURCES, { url: `${PAGE}2027`, readAt: new Date("2027-01-02T03:00:00Z") }];
    expect(text(deadlinesEmbed([date({})], sources, TODAY, true))).toContain(
      `From [Drexel's academic calendar](${PAGE}) and [next year's](${PAGE}2027), read on Fri, Jan 1.`,
    );
  });

  it("says which dates the page no longer shows, and when those were read", () => {
    const sources = [...SOURCES, { url: `${PAGE}#2025-2026`, readAt: new Date("2026-12-30T15:00:00Z") }];
    expect(text(deadlinesEmbed([date({})], sources, TODAY, true))).toMatch(
      new RegExp(`${SOURCE_LINE.replace(/[[\]().?]/g, "\\$&")} The page no longer shows the dates of 2025-2026, read on Wed, Dec 30, 2026\\.$`),
    );
  });

  it("says when the dates are old", () => {
    expect(text(deadlinesEmbed([date({})], SOURCES, "2027-01-20", false))).toContain("DragonBot hasn't been able to read it recently, so dates may have changed");
  });

  it("links the page when there are no dates", () => {
    expect(text(deadlinesEmbed([], SOURCES, TODAY, true))).toBe(`There are no upcoming dates.\n\n${SOURCE_LINE}`);
    expect(text(deadlinesEmbed([], [{ url: PAGE, readAt: null }], TODAY, false))).toBe(
      `DragonBot hasn't read Drexel's academic calendar yet. See [the calendar](${PAGE}).`,
    );
  });
});

describe("remindersEmbed", () => {
  it("puts tomorrow's last days first, then the week", () => {
    const embed = remindersEmbed({ tomorrow: [date({ startDate: "2027-01-05", event: "Last Day to Drop" })], week: [date({ event: "Holiday" })] }, SOURCES, TODAY);
    expect(embed.data.title).toBe("Drexel dates in the next 7 days");
    expect(text(embed)).toBe(["**Tomorrow (Tue, Jan 5)**", "- Last Day to Drop", "**Fri, Jan 8**", "- Holiday", "", SOURCE_LINE].join("\n"));
  });

  it("says that it is for tomorrow when it is only that", () => {
    expect(remindersEmbed({ tomorrow: [date({ startDate: "2027-01-05" })], week: [] }, SOURCES, TODAY).data.title).toBe("Drexel deadlines tomorrow");
  });

  it("stays within Discord's limit and says how many dates are missing", () => {
    const week = Array.from({ length: 200 }, (_, i) => date({ event: `*${i}* ${"_".repeat(400)}` }));
    const description = text(remindersEmbed({ tomorrow: [], week }, SOURCES, TODAY));
    expect(description.length).toBeLessThanOrEqual(EMBED_DESCRIPTION_MAX);
    const shown = description.match(/^- /gm)!.length;
    expect(shown).toBeGreaterThan(3);
    expect(description).toContain(`And ${200 - shown} more. From [`);
  });
});

describe("eventsEmbed", () => {
  const LINK = "[DragonLink](https://dragonlink.drexel.edu/events)";

  it("groups events by their Eastern day, with title, time, place and host", () => {
    const embed = eventsEmbed("Campus events", [
      event(),
      event({ title: "Late", startsAt: new Date("2027-01-05T03:00:00Z"), endsAt: new Date("2027-01-05T05:00:00Z"), place: "", host: "" }),
      event({ title: "Conference", startsAt: new Date("2027-01-05T15:00:00Z"), endsAt: new Date("2027-01-07T01:00:00Z"), place: "" }),
    ], TODAY);
    expect(embed.data.title).toBe("Campus events");
    expect(text(embed)).toBe([
      "**Mon, Jan 4**",
      "- 12:00 PM – 2:00 PM: [Bake Sale](https://dragonlink.drexel.edu/event/1) · Korman Quad · Concrete Canoe",
      "- 10:00 PM – Tue, Jan 5, 12:00 AM: [Late](https://dragonlink.drexel.edu/event/1)",
      "**Tue, Jan 5**",
      "- 10:00 AM – Wed, Jan 6, 8:00 PM: [Conference](https://dragonlink.drexel.edu/event/1) · Concrete Canoe",
      "",
      `Times are Eastern. All events are on ${LINK}.`,
    ].join("\n"));
  });

  it("shows formatting, links and mentions in someone's text as they were typed", () => {
    const description = text(eventsEmbed("x", [event({ title: "**B** ](https://a.example) <@1>", place: "https://b.example/x @everyone", host: "`c`\n# d" })], TODAY));
    const urls = description.match(/https?:\/\/[^\s)]+/g);
    expect(urls).toEqual(["https://dragonlink.drexel.edu/event/1", "https://dragonlink.drexel.edu/events"]);
    expect(description).toContain("\\*\\*B\\*\\* \\]\\(");
    expect(description).not.toContain("<@1>");
    expect(description).not.toMatch(/^# d/m);
  });

  it("stays within Discord's limit with 200 long events, and counts the rest", () => {
    const description = text(eventsEmbed("x", Array.from({ length: 200 }, () => event({ title: "*".repeat(900), place: "[".repeat(900), host: "😀".repeat(900) })), TODAY));
    expect(description.length).toBeLessThanOrEqual(EMBED_DESCRIPTION_MAX);
    const shown = description.match(/^- /gm)!.length;
    expect(shown).toBeGreaterThan(3);
    expect(description).toMatch(new RegExp(`Times are Eastern\\. And ${200 - shown} more on \\[DragonLink\\]`));
  });
});
