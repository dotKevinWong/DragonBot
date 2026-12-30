import type { EmbedBuilder } from "discord.js";
import { CALENDAR_URL, pastYearsOf, type CalendarSource, type ListedDate, type Reminders } from "../services/academic-calendar.service.js";
import { EVENTS_PAGE_URL, type CampusEvent } from "../services/campus-events.service.js";
import { easternClock, easternTime, formatDay, formatDays } from "../utils/eastern-date.js";
import { EMBED_DESCRIPTION_MAX, infoEmbed, truncate } from "../utils/embeds.js";
import { escapeText } from "../utils/markdown.js";

// The lists of academic dates and campus events, for the commands and for the posts.

const EVENT_TEXT_MAX = 300;
const FIELD_MAX = 100;

/** One line of a list, under the heading of its day. */
interface Entry {
  day: string;
  line: string;
}

/** Another website's text as it was typed: no formatting, no mention, and no link either. */
function outsideText(text: string, max: number): string {
  // The invisible space keeps Discord from making a link of an address
  return escapeText(truncate(text, max).replaceAll("://", ":\u200b//"));
}

/**
 * The entries under their days, as many as fit in an embed, and the footer. The footer gets the number of entries that
 * don't fit.
 */
function describe(entries: Entry[], footer: (hidden: number) => string): string {
  const max = EMBED_DESCRIPTION_MAX - footer(entries.length).length - 2;
  let text = "";
  let shown = 0;
  let day: string | null = null;
  for (const entry of entries) {
    const heading: string = entry.day === day ? "" : `**${entry.day}**\n`;
    const next = `${text}${heading}- ${entry.line}\n`;
    if (next.length > max) break;
    text = next;
    day = entry.day;
    shown++;
  }
  return `${text}\n${footer(entries.length - shown)}`;
}

function dateEntry(date: ListedDate, today: string, day = formatDays(date.startDate, date.endDate, today)): Entry {
  const parts = date.partOfTerm.split(", ").includes("Full Term") ? "" : ` (${outsideText(date.partOfTerm, FIELD_MAX)})`;
  return { day, line: `${outsideText(date.event, EVENT_TEXT_MAX)}${parts}` };
}

/**
 * Where the dates come from, and when they were read. Of the pages that still show their dates, the oldest read counts.
 * "Read" and not "last read": after a restart the time of the last read isn't known.
 */
function sourceText(sources: CalendarSource[], today: string): string {
  const dayOf = (from: CalendarSource[]): string =>
    formatDay(easternClock(new Date(Math.min(...from.map(({ readAt }) => readAt?.getTime() ?? 0)))).date, today);
  const pages = sources.filter(({ url }) => !pastYearsOf(url));
  const links = pages.map(({ url }) => `[${url === CALENDAR_URL || pages.length === 1 ? "Drexel's academic calendar" : "next year's"}](${url})`);
  const past = sources.flatMap((source) => {
    const years = pastYearsOf(source.url);
    return years ? [` The page no longer shows the dates of ${years}, read on ${dayOf([source])}.`] : [];
  });
  return `From ${links.join(" and ")}, read on ${dayOf(pages)}. Check it before you rely on a date.${past.join("")}`;
}

/** The answer of /deadlines. `isFresh` is false when the dates may be out of date. */
export function deadlinesEmbed(dates: ListedDate[], sources: CalendarSource[], today: string, isFresh: boolean): EmbedBuilder {
  const title = "Upcoming Drexel dates";
  if (sources.some(({ readAt }) => readAt === null)) {
    return infoEmbed(`DragonBot hasn't read Drexel's academic calendar yet. See [the calendar](${sources[0]!.url}).`).setTitle(title);
  }
  const warning = isFresh ? "" : " DragonBot hasn't been able to read it recently, so dates may have changed.";
  const source = `${sourceText(sources, today)}${warning}`;
  if (dates.length === 0) return infoEmbed(`There are no upcoming dates.\n\n${source}`).setTitle(title);
  return infoEmbed(describe(dates.map((date) => dateEntry(date, today)), (hidden) => `${moreText(hidden)}${source}`)).setTitle(title);
}

/** The post with the dates of the week, tomorrow's last days or both. */
export function remindersEmbed({ tomorrow, week }: Reminders, sources: CalendarSource[], today: string): EmbedBuilder {
  const entries = [
    ...tomorrow.map((date) => dateEntry(date, today, `Tomorrow (${formatDay(date.startDate, today)})`)),
    ...week.map((date) => dateEntry(date, today)),
  ];
  return infoEmbed(describe(entries, (hidden) => `${moreText(hidden)}${sourceText(sources, today)}`)).setTitle(
    week.length > 0 ? "Drexel dates in the next 7 days" : "Drexel deadlines tomorrow",
  );
}

const moreText = (hidden: number): string => (hidden > 0 ? `And ${hidden} more. ` : "");

/** Campus events under their days, for /events and the weekly post. */
export function eventsEmbed(title: string, events: CampusEvent[], today: string): EmbedBuilder {
  const entries = events.map((event): Entry => {
    const start = easternClock(event.startsAt).date;
    const end = easternClock(event.endsAt).date;
    const endDay = end === start ? "" : `${formatDay(end, today)}, `;
    const name = `[${outsideText(event.title, FIELD_MAX)}](${event.url})`;
    const details = [name, ...[event.place, event.host].filter(Boolean).map((text) => outsideText(text, FIELD_MAX))];
    return {
      day: formatDay(start, today),
      line: `${easternTime(event.startsAt)} – ${endDay}${easternTime(event.endsAt)}: ${details.join(" · ")}`,
    };
  });
  const link = `[DragonLink](${EVENTS_PAGE_URL})`;
  return infoEmbed(
    describe(entries, (hidden) => (hidden > 0 ? `Times are Eastern. And ${hidden} more on ${link}.` : `Times are Eastern. All events are on ${link}.`)),
  ).setTitle(title);
}
