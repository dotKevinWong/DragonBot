import { describe, expect, it } from "vitest";
import { normalizeDrexelEmail } from "../../src/utils/drexel-email.js";

describe("normalizeDrexelEmail", () => {
  it.each([
    ["abc123@drexel.edu", "abc123@drexel.edu"],
    ["abc123@dragons.drexel.edu", "abc123@dragons.drexel.edu"],
    ["  First.Last+tag@DREXEL.edu ", "first.last+tag@drexel.edu"],
  ])("accepts %j", (input, expected) => {
    expect(normalizeDrexelEmail(input)).toBe(expected);
  });

  it.each([
    ["another domain", "abc123@example.com"],
    ["another subdomain", "abc123@sub.drexel.edu"],
    ["a longer domain", "abc123@drexel.edu.example.com"],
    ["a domain that only ends the same", "abc123@notdrexel.edu"],
    ["a trailing dot", "abc123@drexel.edu."],
    ["a display name", "Name <abc123@drexel.edu>"],
    ["a quoted display name", '"Name" <abc123@drexel.edu>'],
    ["a quoted local part", '"abc 123"@drexel.edu'],
    ["two at signs", "abc123@example.com@drexel.edu"],
    ["two addresses", "abc123@drexel.edu,def456@drexel.edu"],
    ["a space inside", "abc 123@drexel.edu"],
    ["a line break", "abc123@drexel.edu\nx@drexel.edu"],
    ["no local part", "@drexel.edu"],
    ["no at sign", "drexel.edu"],
    ["nothing", ""],
    ["more than 254 characters", `${"a".repeat(244)}@drexel.edu`],
  ])("refuses %s", (_name, input) => {
    expect(normalizeDrexelEmail(input)).toBeNull();
  });
});
