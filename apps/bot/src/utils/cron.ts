/** The lowest and highest value of each field: minute, hour, day of the month, month, day of the week (0 and 7 are Sunday). */
const FIELD_LIMITS = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const;

/** One part of a field: "*", a number or a range, each with an optional step. */
const PART_RE = /^(?:\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,3}))?$/;

/**
 * The days (0 to 6, Sunday first) that a day-of-week field stands for, or null when it can't be read. 7 is Sunday, also
 * at the end of a range: "5-7" is Friday, Saturday and Sunday.
 */
export function cronWeekdays(field: string): number[] | null {
  const days = new Set<number>();
  for (const part of field.split(",")) {
    const match = PART_RE.exec(part);
    if (!match) return null;
    const step = Number(match[3] ?? 1);
    // Without a range, node-cron ignores the step of a single day, and so does this
    const first = match[1] === undefined ? 0 : Number(match[1]);
    const last = match[1] === undefined ? 6 : Number(match[2] ?? first);
    if (step < 1 || first > last || last > 7) return null;
    for (let day = first; day <= last; day += step) days.add(day % 7);
  }
  return [...days].sort((a, b) => a - b);
}

/**
 * A five-field cron expression as node-cron has to be given it, or null when it isn't valid. node-cron turns the first 7
 * of the day-of-week field into a 0 before it reads ranges and steps, so "5-7" would be 0 to 5. The days are therefore
 * written out. The other fields are checked and passed on as they are.
 */
export function toNodeCron(expression: string): string | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== FIELD_LIMITS.length) return null;
  const valid = fields.every((field, i) => {
    const [min, max] = FIELD_LIMITS[i]!;
    return field.split(",").every((part) => {
      const match = PART_RE.exec(part);
      if (!match || Number(match[3] ?? 1) < 1) return false;
      const first = Number(match[1] ?? min);
      const last = Number(match[2] ?? match[1] ?? max);
      return first >= min && last <= max && first <= last;
    });
  });
  if (!valid) return null;

  const weekday = fields.pop()!;
  return [...fields, weekday === "*" ? "*" : cronWeekdays(weekday)!.join(",")].join(" ");
}
