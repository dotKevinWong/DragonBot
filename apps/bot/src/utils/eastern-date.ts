// Days in Drexel's time zone. A day is a "YYYY-MM-DD" string: it has no time, so no time zone can move it.

const ZONE = "America/New_York";
const DAY_MS = 24 * 60 * 60 * 1000;

const CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

const utc = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** The day and the hour (0 to 23) in Eastern time. */
export function easternClock(at: Date): { date: string; hour: number } {
  const parts = Object.fromEntries(CLOCK.formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function addDays(date: string, days: number): string {
  return new Date(utc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 is Sunday. */
export function weekdayOf(date: string): number {
  return utc(date).getUTCDay();
}

/** "Mon, Jan 4", with the year when it isn't the year of `today`. */
export function formatDay(date: string, today: string): string {
  const year = date.slice(0, 4);
  return `${DAY.format(utc(date))}${year === today.slice(0, 4) ? "" : `, ${year}`}`;
}

/** One day, or "Mon, Dec 14 – Sun, Jan 3" for more. */
export function formatDays(start: string, end: string, today: string): string {
  return start === end ? formatDay(start, today) : `${formatDay(start, today)} – ${formatDay(end, today)}`;
}

/** "5:00 PM" in Eastern time. */
export function easternTime(at: Date): string {
  return TIME.format(at).replace(/\s/g, " ");
}
