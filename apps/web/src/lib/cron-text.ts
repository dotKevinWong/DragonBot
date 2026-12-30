// Cron-to-text for the dashboard. Two formatters on purpose: the schedules list uses the short
// form ("Daily 9AM", "Every 15 min") and CronBuilder the long form ("At 9 AM, every day",
// "Every 15 minutes, every day"). They share how a field is read and the 12-hour time. A cron
// neither can describe for certain comes back as it is, never as a guess. The bot's cronToHuman
// (apps/bot/src/services/scheduled-message.service.ts) is a third, separate copy.
// Pinned by tests/lib/cron-text.test.ts with snapshots. No imports.

/**
 * 12-hour clock time: "9AM", "5:30PM" ("9 AM", "5:30 PM" when spaced). Midnight is 12AM and
 * noon 12PM. Takes already-parsed numbers and does no range check: 25 gives "13PM".
 */
export function formatTime12h(h: number, m: number, opts?: { spaced?: boolean }): string {
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  const sep = opts?.spaced ? " " : "";
  return m === 0 ? `${h12}${sep}${period}` : `${h12}:${String(m).padStart(2, "0")}${sep}${period}`;
}

/** A field that is one whole number from 0 to `max`, or null. */
function exactNumber(field: string, max: number): number | null {
  if (!/^\d+$/.test(field)) return null;
  const n = Number(field);
  return n <= max ? n : null;
}

/** N for a field like "*\/N" that divides the hour or day evenly, or null: "*\/45" fires at :00 and :45, not every 45 minutes. */
function evenStep(field: string, whole: number): number | null {
  const step = /^\*\/(\d+)$/.exec(field);
  const n = Number(step?.[1] ?? 0);
  return n > 0 && whole % n === 0 ? n : null;
}

/**
 * The days a day-of-week field stands for, from Monday (1) to Sunday (0), or null for a form it doesn't
 * read, such as a step. 7 is Sunday, also at the end of a range, as in the bot's scheduler (cronWeekdays in
 * apps/bot/src/utils/cron.ts).
 */
export function cronDays(field: string): number[] | null {
  const days = new Set<number>();
  for (const part of (field === "*" ? "0-6" : field).split(",")) {
    const range = /^([0-7])-([0-7])$/.exec(part);
    if (range) {
      const [first, last] = [Number(range[1]), Number(range[2])];
      if (first > last) return null;
      for (let d = first; d <= last; d++) days.add(d % 7);
    } else if (/^[0-7]$/.test(part)) {
      days.add(Number(part) % 7);
    } else {
      return null;
    }
  }
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.has(d));
}

/** "every day", "weekdays", "weekends" or the days' short names; null when the field can't be read. */
function describeDays(field: string): string | null {
  const days = cronDays(field);
  if (!days) return null;
  const key = days.join("");
  if (key === "1234560") return "every day";
  if (key === "12345") return "weekdays";
  if (key === "60") return "weekends";
  return days.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ");
}

/** The schedules list's short description of a cron; returns the cron itself when it cannot describe it. */
export function cronToHuman(cron: string): string {
  const parts = cron.split(" ");
  if (parts.length !== 5) return cron;
  const [min, hour, dom, month, dow] = parts as [string, string, string, string, string];
  const days = describeDays(dow);
  if (dom !== "*" || month !== "*" || !days) return cron;

  const interval = (text: string): string => (days === "every day" ? text : `${text}, ${days}`);
  const minutes = evenStep(min, 60);
  if (minutes && hour === "*") return interval(`Every ${minutes} min`);
  if (min === "0" && hour === "*") return interval("Hourly");
  const hours = evenStep(hour, 24);
  if (min === "0" && hours) return interval(`Every ${hours}h`);

  const h = exactNumber(hour, 23);
  const m = exactNumber(min, 59);
  if (h === null || m === null) return cron;
  const when = days === "every day" ? "Daily" : days.charAt(0).toUpperCase() + days.slice(1);
  return `${when} ${formatTime12h(h, m)}`;
}

/** CronBuilder's plain-English description of a cron; returns the cron itself when it cannot describe it. */
export function describeCron(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  const [min, hour, dom, month, dow] = parts as [string, string, string, string, string];
  const days = describeDays(dow);
  if (dom !== "*" || month !== "*" || !days) return cron;

  const minutes = evenStep(min, 60);
  if (minutes && hour === "*") return `Every ${minutes} minutes, ${days}`;
  if (min === "0" && hour === "*") return `Every hour, ${days}`;
  const hours = evenStep(hour, 24);
  if (min === "0" && hours) return `Every ${hours} hours, ${days}`;

  const h = exactNumber(hour, 23);
  const m = exactNumber(min, 59);
  if (h === null || m === null) return cron;
  return `At ${formatTime12h(h, m, { spaced: true })}, ${days}`;
}
