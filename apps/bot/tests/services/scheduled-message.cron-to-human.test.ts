import { describe, it, expect } from "vitest";
import { cronToHuman } from "../../src/services/scheduled-message.service.js";

describe("cronToHuman", () => {
  it.each([
    ["0 9 * * *", "Daily at 9AM"],
    ["30 17 * * 1-5", "Weekdays at 5:30PM"],
    ["0 0 * * 0", "Sundays at 12AM"],
    ["0 12 * * 6", "Saturdays at 12PM"],
    ["5 13 * * *", "Daily at 1:05PM"],
    ["*/15 * * * *", "Every 15 minutes"],
    ["* * * * *", "Every minute"],
    ["0 * * * *", "Every hour"],
    ["0 */2 * * *", "Every 2 hours"],
    ["0 9 * * 7", "Sundays at 9AM"],
    ["0 9 * * 1,3", "Mondays and Wednesdays at 9AM"],
    ["0 9 * * 5,1-2", "Mondays, Tuesdays and Fridays at 9AM"],
    ["0 9 * * 1,2,3,4,5", "Weekdays at 9AM"],
    ["0 9 * * 0,6", "Weekends at 9AM"],
    ["0 9 * * 0-6", "Daily at 9AM"],
    ["*/15 * * * 1-5", "Every 15 minutes on weekdays"],
    ["* * * * 6,7", "Every minute on weekends"],
    ["0 * * * 1,3", "Every hour on Mondays and Wednesdays"],
    ["0 */2 * * 0", "Every 2 hours on Sundays"],
    ["0 9 * * 5-7", "Fridays, Saturdays and Sundays at 9AM"],
    ["0 9 * * 6-7", "Weekends at 9AM"],
    ["0 9 * * 0-7", "Daily at 9AM"],
    ["0 9 * * 1-7", "Daily at 9AM"],
    ["0 9 * *", "0 9 * *"],
    ["0  9 * * *", "0  9 * * *"],
    ["x y * * *", "x y * * *"],
  ])("%s -> %s", (cron, text) => {
    expect(cronToHuman(cron)).toBe(text);
  });

  // The dashboard accepts these. They say more than the short text can, so they are shown as they are
  it.each([
    "0 9 1 * *", "0 9 1 * 1", "0 9 * 12 *", "*/15 * 1 * *", "* * 1 * *", "0 * * 6 *", "0 */2 1 * *",
    "0,30 9 * * *", "0 9,17 * * *", "0 9-17 * * *", "0-30/10 9 * * *", "5/10 9 * * *", "*/15 9 * * *",
    "*/45 * * * *", "0 */5 * * *", "0 9 * * */2", "0 9 * * 1-5/2",
  ])("%s stays as it is", (cron) => {
    expect(cronToHuman(cron)).toBe(cron);
  });
});
