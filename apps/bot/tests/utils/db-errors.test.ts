import { describe, expect, it } from "vitest";
import { isRefusedValue } from "../../src/utils/db-errors.js";

const withCode = (code: unknown, cause?: unknown) => Object.assign(new Error("x", { cause }), { code });

describe("isRefusedValue", () => {
  it.each([
    ["a number out of range", withCode("22003"), true],
    ["a constraint, wrapped by Drizzle", new Error("Failed query", { cause: withCode("23505") }), true],
    ["a connection closed by postgres-js", withCode("CONNECTION_CLOSED"), false],
    ["a socket error", withCode("EPIPE"), false],
    ["a server shutdown", withCode("57P01"), false],
    ["a missing column", withCode("42703"), false],
    ["a plain error", new Error("x"), false],
    ["a non-error", null, false],
  ])("%s", (_label, err, expected) => {
    expect(isRefusedValue(err)).toBe(expected);
  });
});
