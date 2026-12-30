import { describe, expect, it } from "vitest";
import { birthdayInYear, nextBirthdayYear } from "../../src/utils/birthday.js";

describe("birthdayInYear", () => {
  it("is 28 February for 29 February outside leap years", () => {
    expect(birthdayInYear(2, 29, 2027)).toEqual({ month: 2, day: 28 });
    expect(birthdayInYear(2, 29, 2100)).toEqual({ month: 2, day: 28 });
    expect(birthdayInYear(2, 29, 2028)).toEqual({ month: 2, day: 29 });
    expect(birthdayInYear(2, 29, 2000)).toEqual({ month: 2, day: 29 });
  });

  it("is the date itself for every other date", () => {
    expect(birthdayInYear(2, 28, 2027)).toEqual({ month: 2, day: 28 });
    expect(birthdayInYear(12, 31, 2027)).toEqual({ month: 12, day: 31 });
  });
});

describe("nextBirthdayYear for 29 February", () => {
  it.each([
    [new Date(2027, 1, 28), 2027],
    [new Date(2027, 2, 1), 2028],
    [new Date(2028, 1, 29), 2028],
    [new Date(2028, 2, 1), 2029],
  ])("on %s gives %i", (now, year) => {
    expect(nextBirthdayYear(2, 29, now)).toBe(year);
  });
});
