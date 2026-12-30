import { describe, expect, it } from "vitest";
import { cronExpressionSchema } from "@/lib/validators";
import { cronToHuman, describeCron, formatTime12h } from "@/lib/cron-text";

// The schedules page's cronToHuman and CronBuilder's describeCron give
// different text for the same cron on purpose ("Daily 9AM" vs "At 9 AM, every day"), so they
// stay two functions. Only the 12-hour time formatting is shared. The cases below are spelled out;
// the generated matrix and the clock times are snapshots.

const CRON_TO_HUMAN_CASES: [string, string][] = [
  ["0 9 * * *", "Daily 9AM"],
  ["30 17 * * 1-5", "Weekdays 5:30PM"],
  ["0 12 * * 1", "Mon 12PM"],
  ["0 0 * * 0", "Sun 12AM"],
  ["5 13 * * 6", "Sat 1:05PM"],
  ["*/15 * * * *", "Every 15 min"],
  ["0 * * * *", "Hourly"],
  ["0 */6 * * *", "Every 6h"],
  ["0 9 * * 7", "Sun 9AM"],
  ["0 9 * * 1,3", "Mon, Wed 9AM"],
  ["0 9 * * 5,1-2", "Mon, Tue, Fri 9AM"],
  ["0 9 * * 1,2,3,4,5", "Weekdays 9AM"],
  ["0 9 * * 6,0", "Weekends 9AM"],
  ["0 9 * * 6,7", "Weekends 9AM"],
  ["0 9 * * 0-6", "Daily 9AM"],
  ["0 9 * * 5-7", "Fri, Sat, Sun 9AM"],
  ["0 9 * * 6-7", "Weekends 9AM"],
  ["0 9 * * 0-7", "Daily 9AM"],
  ["0 9 * * 1-7", "Daily 9AM"],
  ["*/15 * * * 1-5", "Every 15 min, weekdays"],
  ["0 * * * 1,3", "Hourly, Mon, Wed"],
  ["0 */6 * * 0", "Every 6h, Sun"],
  ["0  9 * * *", "0  9 * * *"], // split(" ") gives 6 parts
  ["0 9 * * 1-5 ", "0 9 * * 1-5 "],
  ["9abc 9 * * *", "9abc 9 * * *"],
  ["0 25 * * *", "0 25 * * *"],
  ["*/5 9 * * *", "*/5 9 * * *"],
  ["bad", "bad"],
  ["", ""],
];

const DESCRIBE_CRON_CASES: [string, string][] = [
  ["0 9 * * *", "At 9 AM, every day"],
  ["30 17 * * 1-5", "At 5:30 PM, weekdays"],
  ["0 0 * * *", "At 12 AM, every day"],
  ["0 12 * * *", "At 12 PM, every day"],
  ["5 0 * * *", "At 12:05 AM, every day"],
  ["0 9 * * 0,6", "At 9 AM, weekends"],
  ["0 9 * * 6,0", "At 9 AM, weekends"],
  ["0 9 * * 1,3,5", "At 9 AM, Mon, Wed, Fri"],
  ["0 9 * * 0-6", "At 9 AM, every day"],
  ["0 9 * * 1-5,0", "At 9 AM, Mon, Tue, Wed, Thu, Fri, Sun"],
  ["0 9 * * 8", "0 9 * * 8"],
  ["0 9 * * 5-8", "0 9 * * 5-8"],
  ["0 9 * * 5-7", "At 9 AM, Fri, Sat, Sun"],
  ["0 9 * * 6-7", "At 9 AM, weekends"],
  ["0 9 * * 1-7", "At 9 AM, every day"],
  ["0 9 * * 7", "At 9 AM, Sun"],
  ["0 9 * * 1,2,3,4,5", "At 9 AM, weekdays"],
  ["*/15 * * * *", "Every 15 minutes, every day"],
  ["0 * * * 1-5", "Every hour, weekdays"],
  ["0 */6 * * *", "Every 6 hours, every day"],
  ["0 9 1 * *", "0 9 1 * *"],
  ["0 9 * 1 *", "0 9 * 1 *"],
  ["  0  9 * * * ", "At 9 AM, every day"], // trim().split(/\s+/)
  ["0 9 * *", "0 9 * *"],
  ["abc 9 * * *", "abc 9 * * *"],
  ["0 25 * * *", "0 25 * * *"],
];

/**
 * What `format` gives for a generated matrix of five-field (and some malformed) crons. One line per
 * minute, hour, day-of-month and month, with the text for each day-of-week in the order of DOWS;
 * "=" means the cron came back as it was.
 */
const DOWS = ["*", "1-5", "0", "6", "7", "0,6", "6,0", "1,3", "0-6", "1-3,5", "abc", "1-abc", ""];
function cronMatrix(format: (cron: string) => string): string {
  const mins = ["0", "5", "30", "59", "*/15", "*/1", "x", "", "9abc", "-1", "1.5"];
  const hours = ["0", "9", "11", "12", "13", "23", "24", "*", "*/2", "*/abc", "x", "-3", "12.5"];
  const domMonths = ["* *", "1 *", "* 1"];
  const show = (cron: string) => { const text = format(cron); return text === cron ? "=" : text; };
  const out: string[] = [];
  for (const m of mins) for (const h of hours) for (const domMonth of domMonths) {
    const start = `${m} ${h} ${domMonth}`;
    out.push(`${start} => ${DOWS.map((dow) => show(`${start} ${dow}`)).join(" | ")}`);
  }
  for (const cron of ["", " ", "*", "* * * *", "* * * * * *", "\t0 9 * * *", "0\t9 * * *"]) {
    out.push(`${JSON.stringify(cron)} => ${JSON.stringify(format(cron))}`);
  }
  return out.join("\n");
}

/** Accepted by the validator, and shown as they are: they say more than the short texts can. */
const RAW = [
  "0 9 1 * *", "0 9 1 * 1", "0 9 * 12 *", "0 9 1-7 * *", "*/15 * 1 * *", "0 * * 6 *",
  "0,30 9 * * *", "0 9,17 * * *", "0 9-17 * * *", "0-30/10 9 * * *", "5/10 9 * * *",
  "*/45 * * * *", "0 */5 * * *", "30 */2 * * *", "*/15 9 * * *", "* * * * *",
  "0 9 * * */2", "0 9 * * 1-5/2", "0 9 * * 1/2",
];

describe.each([["cronToHuman", cronToHuman], ["describeCron", describeCron]])("%s on what it can't put in words", (_name, format) => {
  it.each(RAW)("%s stays as it is", (cron) => {
    expect(cronExpressionSchema.safeParse(cron).success).toBe(true);
    expect(format(cron)).toBe(cron);
  });
});

describe("schedules page cronToHuman", () => {
  it.each(CRON_TO_HUMAN_CASES)("%j -> %j", (cron, expected) => {
    expect(cronToHuman(cron)).toBe(expected);
  });

  it("matches the snapshot over the generated matrix", () => {
    const text = cronMatrix(cronToHuman);
    expect(text).toMatchSnapshot();
  });
});

describe("CronBuilder describeCron", () => {
  it.each(DESCRIBE_CRON_CASES)("%j -> %j", (cron, expected) => {
    expect(describeCron(cron)).toBe(expected);
  });

  it("matches the snapshot over the generated matrix", () => {
    const text = cronMatrix(describeCron);
    expect(text).toMatchSnapshot();
  });
});

describe("the two formatters are not interchangeable", () => {
  it("give different text for the same cron, so they stay separate functions", () => {
    const differing = ["0 9 * * *", "30 17 * * 1-5", "*/15 * * * *", "0 * * * *", "0 */6 * * *", "0 12 * * 1"];
    for (const cron of differing) expect(cronToHuman(cron)).not.toBe(describeCron(cron));
  });
});

describe("formatTime12h", () => {
  it("matches the snapshot for every hour and a spread of minutes, in range and out", () => {
    const hours = [...Array.from({ length: 24 }, (_, i) => i), 24, 25, -1, -13, 0.5, 12.5, -0];
    const mins = [0, 5, 30, 59, 60, 123, -5, 1.5, -0];
    const table = hours.map((h) => `${h}: ${mins.map((m) => `${formatTime12h(h, m)} / ${formatTime12h(h, m, { spaced: true })}`).join(", ")}`);
    expect(table.join("\n")).toMatchSnapshot();
    for (const h of hours) for (const m of mins) {
      expect(formatTime12h(h, m, {})).toBe(formatTime12h(h, m));
      expect(formatTime12h(h, m, { spaced: false })).toBe(formatTime12h(h, m));
    }
  });

  it.each([
    [0, 0, "12AM", "12 AM"],
    [9, 0, "9AM", "9 AM"],
    [12, 0, "12PM", "12 PM"],
    [13, 5, "1:05PM", "1:05 PM"],
    [17, 30, "5:30PM", "5:30 PM"],
    [23, 59, "11:59PM", "11:59 PM"],
    [25, 0, "13PM", "13 PM"],
  ])("%i:%i -> %s / %s", (h, m, plain, spaced) => {
    expect(formatTime12h(h, m)).toBe(plain);
    expect(formatTime12h(h, m, { spaced: true })).toBe(spaced);
  });
});
