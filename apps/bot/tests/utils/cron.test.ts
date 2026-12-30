import cron from "node-cron";
import { describe, expect, it } from "vitest";
import { cronWeekdays, toNodeCron } from "../../src/utils/cron.js";

const DAY = 24 * 60 * 60 * 1000;
const SUNDAY = Date.UTC(2027, 0, 3, 9, 0, 0); // 3 January 2027, 9:00 UTC

/** The days of the week (0 is Sunday) on which node-cron itself runs `expression` at 9:00 UTC. */
function daysNodeCronRuns(expression: string): number[] {
  // The matcher that node-cron's own timer asks, which its types leave out
  const { timeMatcher } = cron.createTask(expression, () => undefined, { timezone: "UTC" }) as unknown as {
    timeMatcher: { match(date: Date): boolean };
  };
  return [0, 1, 2, 3, 4, 5, 6].filter((day) => timeMatcher.match(new Date(SUNDAY + day * DAY)));
}

describe("toNodeCron, run by node-cron", () => {
  it.each<[string, number[]]>([
    ["*", [0, 1, 2, 3, 4, 5, 6]],
    ["0", [0]],
    ["7", [0]],
    ["1-5", [1, 2, 3, 4, 5]],
    ["5-7", [0, 5, 6]],
    ["6-7", [0, 6]],
    ["7-7", [0]],
    ["1-7", [0, 1, 2, 3, 4, 5, 6]],
    ["0-7", [0, 1, 2, 3, 4, 5, 6]],
    ["7,5-7", [0, 5, 6]],
    ["1,5-7", [0, 1, 5, 6]],
    ["5-7/2", [0, 5]],
    ["1-5/2", [1, 3, 5]],
    ["*/2", [0, 2, 4, 6]],
    ["3/2", [3]],
  ])("day of week %s runs on %j", (field, days) => {
    const expression = toNodeCron(`0 9 * * ${field}`)!;
    expect(cron.validate(expression)).toBe(true);
    expect(daysNodeCronRuns(expression)).toEqual(days);
    expect(cronWeekdays(field)).toEqual(days);
  });

  it("is needed: node-cron reads 5-7 as Sunday to Friday", () => {
    expect(daysNodeCronRuns("0 9 * * 5-7")).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("writes out a step of 7, which node-cron can't be given", () => {
    expect(toNodeCron("0 9 * * */7")).toBe("0 9 * * 0");
    expect(toNodeCron("0 9 * * 1-5/7")).toBe("0 9 * * 1");
  });
});

describe("toNodeCron", () => {
  it.each(["0 9 * * *", "*/15 * * * *", "0-30/10 9,17 1-7 */3 *", "5/10 9 * * *", "0-59/5,7 9 * * *"])("passes %s on as it is", (expression) => {
    expect(toNodeCron(expression)).toBe(expression);
    expect(cron.validate(expression)).toBe(true);
  });

  it.each([
    "bad", "", "0 9 * *", "0 0 9 * * *", "60 9 * * *", "0 24 * * *", "0 9 0 * *", "0 9 * 13 *", "0 9 * * 8", "0 9 * * 5-8",
    "0 9 * * 5-2", "*/0 9 * * *", "0/5-6/0 9 * * *", "0/0-99 9 * * *", "1--5 9 * * *", "0, 9 * * *", "0 9 * * 1-5/0", "0 9 * * MON",
  ])("refuses %j", (expression) => {
    expect(toNodeCron(expression)).toBeNull();
  });
});
