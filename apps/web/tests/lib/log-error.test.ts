import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { logError } from "@/lib/log-error";

const TOKEN = "a1".repeat(32);
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJkaXNjb3JkX2lkIjoiMSJ9.c2lnbmF0dXJl-_x";

let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

function logged(err: unknown): string {
  logError("sign-in", err);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0]).toHaveLength(1);
  return error.mock.calls[0]![0] as string;
}

describe("logError", () => {
  it("writes one line with the context, the error's type, code and message, and its causes", () => {
    const cause = Object.assign(new Error("connect refused"), { code: "ECONNREFUSED" });
    expect(logged(new TypeError("fetch failed", { cause }))).toBe(
      "[sign-in] TypeError: fetch failed; caused by Error ECONNREFUSED: connect refused",
    );
  });

  it("leaves out the values a failed query was given", () => {
    const cause = Object.assign(new Error("relation does not exist"), { detail: `Key (token)=(${TOKEN})` });
    const line = logged(new DrizzleQueryError("update auth_tokens set used = $1\nwhere token = $2", [true, "kw123"], cause));
    expect(line).toBe(
      "[sign-in] Error: Failed query: update auth_tokens set used = $1 where token = $2; caused by Error: relation does not exist",
    );
  });

  it.each([
    ["a sign-in token", `no row for ${TOKEN}`, "no row for [redacted]"],
    ["a session", `bad session ${JWT} given`, "bad session [redacted] given"],
    ["an email address", "duplicate jd123@drexel.edu", "duplicate [redacted]"],
    ["an Authorization header", 'Headers.append: "Bot abc.DEF-1" is an invalid header value.', 'Headers.append: "[redacted] is an invalid header value.'],
    ["a database address", "cannot reach postgresql://me:secret@host/db now", "cannot reach [redacted] now"],
    ["an unusable database address", "not a valid URL. Connection string: me:secret@host", "not a valid URL. [redacted]"],
  ])("removes %s from a message", (_name, message, expected) => {
    expect(logged(new Error(message))).toBe(`[sign-in] Error: ${expected}`);
    expect(error.mock.calls[0]![0]).not.toMatch(/secret|abc\.DEF/);
  });

  it("gives only the type of a JSON error, whose message quotes the text", () => {
    let err: unknown;
    try {
      JSON.parse('{"token":"abc');
    } catch (e) {
      err = e;
    }
    expect(logged(err)).toBe("[sign-in] SyntaxError");
  });

  it("takes a plain message, and stops at a cause that repeats", () => {
    expect(logged("status 401")).toBe("[sign-in] status 401");
    error.mockClear();
    const loop = new Error("loop");
    loop.cause = loop;
    expect(logged(loop).length).toBeLessThan(200);
  });
});
