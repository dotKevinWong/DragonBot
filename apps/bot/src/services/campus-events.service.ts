import { fetchText } from "../utils/fetch-text.js";

/** DragonLink's public events of about the next seven days. Use this file, not the RSS feed, which holds more than is needed. */
export const EVENTS_FEED_URL = "https://dragonlink.drexel.edu/events.ics";
/** The same events as a page. */
export const EVENTS_PAGE_URL = "https://dragonlink.drexel.edu/events";

const CACHE_MS = 60 * 60 * 1000;
/** How long a failed read is remembered. */
const FAILURE_MS = 60 * 1000;
const MAX_FIELD = 1000;

/** The texts are the organisers' own: escape them before they go into a message. */
export interface CampusEvent {
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** Empty when it isn't given, like the host. */
  place: string;
  host: string;
  url: string;
}

/** An iCalendar text as one line, without email addresses. */
function plainText(value = ""): string {
  const text = value.replace(/\\([\\;,nN])/g, (_escape, char: string) => (/n/i.test(char) ? " " : char)).replace(/\s+/g, " ").trim();
  // Cut between words, so that no half of an address is left
  const short = text.length > MAX_FIELD ? text.slice(0, MAX_FIELD).replace(/\S*$/, "") : text;
  return short.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "").replace(/\s+/g, " ").trim();
}

/** Reads "20270104T170000Z". Null for a time that isn't UTC or doesn't exist. */
function parseTime(value = ""): Date | null {
  const match = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(value.trim());
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.000Z`;
  const time = new Date(iso);
  return !Number.isNaN(time.getTime()) && time.toISOString() === iso ? time : null;
}

/** The event these fields describe, or null if one that is needed is missing or can't be trusted. */
function toEvent(fields: Map<string, string>): CampusEvent | null {
  const title = plainText(fields.get("SUMMARY"));
  const startsAt = parseTime(fields.get("DTSTART"));
  const endsAt = parseTime(fields.get("DTEND"));
  const url = fields.get("URL")?.trim() ?? "";
  if (!title || !startsAt || !endsAt || endsAt < startsAt || !/^https:\/\/dragonlink\.drexel\.edu\/event\/\d+$/.test(url)) return null;
  return { title, startsAt, endsAt, place: plainText(fields.get("LOCATION")), host: plainText(fields.get("X-HOSTS")), url };
}

/** Reads the confirmed events of an iCalendar feed, soonest first. Throws when the feed as a whole can't be read. */
export function parseEventsFeed(text: string): CampusEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).filter((line) => line !== "");
  if (lines[0]?.trim() !== "BEGIN:VCALENDAR" || lines.at(-1)?.trim() !== "END:VCALENDAR") throw new Error("The events feed isn't a whole calendar");

  const events: CampusEvent[] = [];
  let skipped = 0;
  let fields: Map<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      fields = new Map();
    } else if (line === "END:VEVENT" && fields) {
      const event = fields.get("STATUS") === "CONFIRMED" ? toEvent(fields) : undefined;
      if (event) events.push(event);
      else if (event === null) skipped++;
      fields = null;
    } else if (fields) {
      // A name, parameters that may hold a quoted colon, and the value
      const match = /^([A-Z-]+)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/i.exec(line);
      const name = match?.[1]!.toUpperCase();
      if (name && !fields.has(name)) fields.set(name, match![2]!);
    }
  }
  if (events.length === 0 && skipped > 0) throw new Error(`None of the ${skipped} events of the feed can be read`);
  return events.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Campus events from DragonLink. In memory only, and read when someone asks for them. */
export class CampusEventsService {
  private cached: { events: CampusEvent[]; readAt: number } | null = null;
  private failed: { err: unknown; at: number } | null = null;
  private reading: Promise<CampusEvent[]> | null = null;

  constructor(private fetchFeed: (url: string) => Promise<string> = fetchText) {}

  /**
   * The events that aren't over, soonest first, from a feed at most an hour old. Throws when it can't be read, and then
   * again for a minute without another try. The weekly post, which comes at most every 4 hours, sets `ignoreRecentFailure`.
   */
  async upcoming({ ignoreRecentFailure = false } = {}): Promise<CampusEvent[]> {
    const events = await this.feed(ignoreRecentFailure);
    return events.filter((event) => event.endsAt.getTime() > Date.now());
  }

  private async feed(ignoreRecentFailure: boolean): Promise<CampusEvent[]> {
    const now = Date.now();
    if (this.cached && now - this.cached.readAt < CACHE_MS) return this.cached.events;
    if (this.failed && !ignoreRecentFailure && now - this.failed.at < FAILURE_MS) throw this.failed.err;
    return (this.reading ??= this.read());
  }

  private async read(): Promise<CampusEvent[]> {
    try {
      const events = parseEventsFeed(await this.fetchFeed(EVENTS_FEED_URL));
      this.cached = { events, readAt: Date.now() };
      this.failed = null;
      return events;
    } catch (err) {
      this.failed = { err, at: Date.now() };
      throw err;
    } finally {
      this.reading = null;
    }
  }
}
