import { ScheduledMessageRepository } from "../repositories/scheduled-message.repository.js";
import { cronWeekdays } from "../utils/cron.js";

const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/**
 * The days a day-of-week field stands for, from Monday to Sunday: "Daily", "Weekdays", "Weekends" or
 * their names. Null for a form it doesn't put in words, such as a step.
 */
function describeDays(field: string): string | null {
  const days = field.includes("/") ? null : cronWeekdays(field);
  if (!days) return null;
  const sorted = [1, 2, 3, 4, 5, 6, 0].filter((day) => days.includes(day));
  const key = sorted.join("");
  if (key === "1234560") return "Daily";
  if (key === "12345") return "Weekdays";
  if (key === "60") return "Weekends";
  const names = sorted.map((day) => DAY_NAMES[day]!);
  const last = names.pop()!;
  return names.length > 0 ? `${names.join(", ")} and ${last}` : last;
}

/** Convert a cron expression to a human-readable description. One it can't describe for certain comes back as it is. */
export function cronToHuman(cron: string): string {
  const parts = cron.split(" ");
  if (parts.length !== 5) return cron;
  const [min, hour, dayOfMonth, month, dow] = parts as [string, string, string, string, string];
  const days = describeDays(dow);
  if (dayOfMonth !== "*" || month !== "*" || !days) return cron;

  const onDays = days === "Daily" ? "" : ` on ${days.replace("Week", "week")}`;
  // Only a step that divides the hour or the day evenly: "*/45" runs at :00 and :45, not every 45 minutes
  const step = (field: string, whole: number): number | null => {
    const n = Number(/^\*\/(\d+)$/.exec(field)?.[1] ?? 0);
    return n > 0 && whole % n === 0 ? n : null;
  };
  const minutes = step(min, 60);
  if (minutes && hour === "*") return `Every ${minutes} minutes${onDays}`;
  if (min === "*" && hour === "*") return `Every minute${onDays}`;
  if (min === "0" && hour === "*") return `Every hour${onDays}`;
  const hours = step(hour, 24);
  if (min === "0" && hours) return `Every ${hours} hours${onDays}`;

  if (!/^\d+$/.test(min) || !/^\d+$/.test(hour)) return cron;
  const h = Number(hour);
  const m = Number(min);
  if (h > 23 || m > 59) return cron;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${days} at ${m === 0 ? `${h12}${period}` : `${h12}:${m.toString().padStart(2, "0")}${period}`}`;
}

export class ScheduledMessageService {
  constructor(private repo: ScheduledMessageRepository) {}

  async listByGuild(guildId: string) {
    return this.repo.findAllByGuild(guildId);
  }

  async getAllEnabled() {
    return this.repo.findAllEnabled();
  }

  async getById(id: string) {
    return this.repo.findById(id);
  }

  async updateLastRun(id: string, lastRunAt: Date) {
    await this.repo.updateLastRun(id, lastRunAt);
  }
}
