import { describe, expect, it } from "vitest";
import { addDays, easternClock, easternTime, formatDay, formatDays, weekdayOf } from "../../src/utils/eastern-date.js";

describe("easternClock", () => {
  it.each([
    ["2027-01-04T04:59:59Z", "2027-01-03", 23],
    ["2027-01-04T05:00:00Z", "2027-01-04", 0],
    ["2027-01-01T03:00:00Z", "2026-12-31", 22],
    // Clocks go forward on 14 March 2027 and back on 7 November
    ["2027-03-13T14:00:00Z", "2027-03-13", 9],
    ["2027-03-14T13:00:00Z", "2027-03-14", 9],
    ["2027-11-06T13:00:00Z", "2027-11-06", 9],
    ["2027-11-07T14:00:00Z", "2027-11-07", 9],
  ])("reads %s as %s, hour %i", (iso, date, hour) => {
    expect(easternClock(new Date(iso))).toEqual({ date, hour });
  });
});

describe("dates without a time", () => {
  it("counts days over the end of a year, a leap day and a clock change", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-03-13", 2)).toBe("2027-03-15");
    expect(addDays("2027-11-08", -2)).toBe("2027-11-06");
  });

  it("knows the day of the week", () => {
    expect(weekdayOf("2027-01-03")).toBe(0);
    expect(weekdayOf("2027-01-04")).toBe(1);
  });

  it("writes a year only when it isn't this year's", () => {
    expect(formatDay("2027-01-04", "2027-06-01")).toBe("Mon, Jan 4");
    expect(formatDay("2027-01-04", "2026-12-30")).toBe("Mon, Jan 4, 2027");
    expect(formatDays("2027-01-04", "2027-01-04", "2027-01-01")).toBe("Mon, Jan 4");
    expect(formatDays("2026-12-14", "2027-01-03", "2026-12-30")).toBe("Mon, Dec 14 – Sun, Jan 3, 2027");
  });
});

it("writes a time in Eastern, in winter and in summer", () => {
  expect(easternTime(new Date("2027-01-04T17:00:00Z"))).toBe("12:00 PM");
  expect(easternTime(new Date("2027-07-04T17:05:00Z"))).toBe("1:05 PM");
});
