import { afterEach, describe, expect, it, vi } from "vitest";
import { CampusEventsService, EVENTS_FEED_URL, parseEventsFeed } from "../../src/services/campus-events.service.js";
import { fixture } from "../helpers/fixtures.js";

const FEED = fixture("dragonlink-events.ics");
const EVENT_URL = "https://dragonlink.drexel.edu/event/1";

type Fields = Record<string, string | null>;
const DEFAULTS: Fields = {
  "DTSTART": "20270104T170000Z", "DTEND": "20270104T190000Z", "LOCATION": "Quad", "STATUS": "CONFIRMED", "SUMMARY": "Title", "URL": EVENT_URL, "X-HOSTS": "Club",
};
/** A calendar with one event. A field set to null is left out. */
function feed(fields: Fields = {}, rest = ""): string {
  const lines = Object.entries({ ...DEFAULTS, ...fields }).flatMap(([name, value]) => (value === null ? [] : [`${name}:${value}`]));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", ...lines, "END:VEVENT", ...(rest ? [rest] : []), "END:VCALENDAR", ""].join("\r\n");
}
/** An event that is always good, so that a feed with a bad one isn't refused as a whole. */
const GOOD = feed({ URL: `${EVENT_URL}0`, SUMMARY: "Good" }).split("\r\n").slice(2, -2).join("\r\n");
const only = (fields: Fields) => parseEventsFeed(feed(fields, GOOD)).filter((e) => e.title !== "Good");

describe("parseEventsFeed", () => {
  it("reads DragonLink's feed, soonest first, with folded and escaped text", () => {
    const events = parseEventsFeed(FEED);
    expect(events.map((e) => e.title)).toEqual([
      "Ottawa WUDC", "Concrete Canoe Bake Sale", "SASE Winter Term Meetings", "P2: Pizza & Prayer", "Barrio Dance Practice: Maglalatik, Boys Mod, and Coed Mod",
    ]);
    expect(events[1]).toEqual({
      title: "Concrete Canoe Bake Sale", startsAt: new Date("2027-01-04T17:00:00Z"), endsAt: new Date("2027-01-04T19:00:00Z"), place: "Korman Quad",
      host: "American Society of Civil Engineers - Drexel University Student Chapter", url: "https://dragonlink.drexel.edu/event/13028132",
    });
    expect(events[3]!.place).toBe("Academic Building (212 - Chapel, 211 - Office)");
  });

  it("reads lines that end in LF alone", () => {
    expect(parseEventsFeed(FEED.replaceAll("\r\n", "\n"))).toEqual(parseEventsFeed(FEED));
  });

  it("unfolds lines with a space or a tab, and unescapes once", () => {
    expect(only({ SUMMARY: "One\r\n  two\r\n\tthree\\, four\\; five\\\\nsix\\nseven\\Neight" })[0]!.title).toBe("One twothree, four; five\\nsix seven eight");
  });

  it("reads a field with parameters, and only the first of a repeated one", () => {
    expect(only({ "SUMMARY;LANGUAGE=en;ALTREP=\"cid:a:b\"": "Named: this", SUMMARY: null })[0]!.title).toBe("Named: this");
    expect(only({ SUMMARY: "First\r\nSUMMARY:Second" })[0]!.title).toBe("First");
  });

  it("leaves a place or a host empty that isn't given", () => {
    expect(only({ LOCATION: null, "X-HOSTS": null })[0]).toMatchObject({ place: "", host: "" });
  });

  it.each([
    ["john.doe@drexel.edu", ""],
    ["Room 5, write to john.doe+x@mail.drexel.edu for the key", "Room 5, write to for the key"],
    ["<mailto:a@b.co>", ""],
    ["Meet @ Creese", "Meet @ Creese"],
  ])("drops an email address from %s", (location, place) => {
    expect(only({ LOCATION: location })[0]!.place).toBe(place);
  });

  it("drops an address at the point where a long text is cut", () => {
    expect(only({ LOCATION: `${"x ".repeat(495)}john.doe@drexel.edu` })[0]!.place).not.toContain("john");
  });

  it.each<[string, Fields]>([
    ["cancelled", { STATUS: "CANCELLED" }],
    ["without a status", { STATUS: null }],
    ["on another site", { URL: "https://example.com/event/1" }],
    ["on a similar address", { URL: "https://dragonlink.drexel.edu.example.com/event/1" }],
    ["with more than a number in its address", { URL: `${EVENT_URL}?next=https://example.com` }],
    ["with a bracket in its address", { URL: `${EVENT_URL})[x` }],
    ["over http", { URL: "http://dragonlink.drexel.edu/event/1" }],
    ["without an address", { URL: null }],
    ["without a title", { SUMMARY: " " }],
    ["without a start", { DTSTART: null }],
    ["with a start in no time zone", { DTSTART: "20270104T170000" }],
    ["with a start in another time zone", { DTSTART: null, "DTSTART;TZID=America/New_York": "20270104T170000" }],
    ["with a start that doesn't exist", { DTSTART: "20270230T170000Z" }],
    ["that ends before it starts", { DTEND: "20270104T160000Z" }],
    ["without an end", { DTEND: null }],
  ])("skips an event %s", (_name, fields) => {
    expect(only(fields)).toEqual([]);
  });

  it("has no events in an empty calendar, or when all are cancelled", () => {
    expect(parseEventsFeed("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n")).toEqual([]);
    expect(parseEventsFeed(feed({ STATUS: "CANCELLED" }))).toEqual([]);
  });

  it.each([
    ["isn't a calendar", "<html>Sign in</html>"],
    ["is cut off", FEED.slice(0, 2000)],
    ["has only events that can't be read", feed({ DTSTART: "tomorrow" })],
  ])("refuses a feed that %s", (_name, text) => {
    expect(() => parseEventsFeed(text)).toThrow();
  });
});

describe("CampusEventsService", () => {
  afterEach(() => void vi.useRealTimers());
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  it("leaves out what is over and keeps what is still running", async () => {
    vi.useFakeTimers();
    at("2027-01-04T19:00:00Z");
    const events = await new CampusEventsService(async () => FEED).upcoming();
    expect(events.map((e) => e.title)).toEqual([
      "Ottawa WUDC", "SASE Winter Term Meetings", "P2: Pizza & Prayer", "Barrio Dance Practice: Maglalatik, Boys Mod, and Coed Mod",
    ]);
  });

  it("reads the feed at most once an hour, and once for calls at the same time", async () => {
    vi.useFakeTimers();
    at("2027-01-01T12:00:00Z");
    const fetchFeed = vi.fn(async () => FEED);
    const service = new CampusEventsService(fetchFeed);
    await Promise.all([service.upcoming(), service.upcoming()]);
    at("2027-01-01T12:59:59Z");
    await service.upcoming();
    expect(fetchFeed.mock.calls).toEqual([[EVENTS_FEED_URL]]);
    at("2027-01-01T13:00:00Z");
    await service.upcoming();
    expect(fetchFeed).toHaveBeenCalledTimes(2);
  });

  it("waits a minute after a failure before it reads again, and counts that from the end of the read", async () => {
    vi.useFakeTimers();
    at("2027-01-01T12:00:00Z");
    const fetchFeed = vi.fn(async () => FEED).mockImplementationOnce(async () => {
      at("2027-01-01T12:00:10Z");
      throw new Error("HTTP 503");
    });
    const service = new CampusEventsService(fetchFeed);
    const both = await Promise.allSettled([service.upcoming(), service.upcoming()]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    at("2027-01-01T12:01:09Z");
    await expect(service.upcoming()).rejects.toThrow("HTTP 503");
    expect(fetchFeed).toHaveBeenCalledTimes(1);
    at("2027-01-01T12:01:10Z");
    await expect(service.upcoming()).resolves.toBeInstanceOf(Array);
    expect(fetchFeed).toHaveBeenCalledTimes(2);
  });

  it("reads again at once for the weekly post", async () => {
    const fetchFeed = vi.fn(async () => FEED).mockRejectedValueOnce(new Error("HTTP 503"));
    const service = new CampusEventsService(fetchFeed);
    await expect(service.upcoming()).rejects.toThrow("HTTP 503");
    await expect(service.upcoming({ ignoreRecentFailure: true })).resolves.toBeInstanceOf(Array);
    await expect(service.upcoming()).resolves.toBeInstanceOf(Array);
    expect(fetchFeed).toHaveBeenCalledTimes(2);
  });
});
