import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiscordAPIError, HTTPError } from "discord.js";
import { DrizzleQueryError } from "drizzle-orm";
import { createLogger, serializeError } from "../../src/lib/logger.js";

const QUERY = 'insert into "verifications" ("discord_id", "email", "code") values ($1, $2, $3)';
const PARAMS = ["100000000000000001", "abc123@drexel.edu", "A1B2C3\nsecond line"];

function queryError(cause: Error = new Error("connection reset")): DrizzleQueryError {
  return new DrizzleQueryError(QUERY, PARAMS, cause);
}

function expectNoValues(text: string): void {
  for (const value of ["abc123@drexel.edu", "A1B2C3", "second line", "100000000000000001"]) expect(text).not.toContain(value);
}

describe("serializeError", () => {
  it("keeps the query, the cause and the stack of a failed query, without its values", () => {
    const out = serializeError(queryError()) as Record<string, string>;
    expectNoValues(JSON.stringify(out));
    expect(out.type).toBe("DrizzleQueryError");
    expect(out.message).toBe(`Failed query: ${QUERY}: connection reset`);
    expect(out.query).toBe(QUERY);
    expect(out.stack).toContain("logger.test.ts");
    expect(out.stack).toContain("caused by: Error: connection reset");
  });

  it("leaves out the row values PostgreSQL reports", () => {
    const pg = Object.assign(new Error("null value in column"), {
      code: "23502",
      detail: "Failing row contains (100000000000000001, abc123@drexel.edu, A1B2C3).",
      parameters: PARAMS,
    });
    const out = serializeError(pg) as Record<string, unknown>;
    expectNoValues(JSON.stringify(out));
    expect(out).toMatchObject({ message: "null value in column", code: "23502" });
  });

  it("cleans a failed query wrapped in other errors", () => {
    const wrapped = new Error("flush failed", { cause: queryError() });
    const several = new AggregateError([queryError()], "two writes failed");
    const nested = Object.assign(new Error("step failed"), { inner: queryError() });
    for (const err of [wrapped, several, nested]) {
      const text = JSON.stringify(serializeError(err));
      expectNoValues(text);
      expect(text).toContain("Failed query");
    }
  });

  it("leaves out what a refused Discord request was sending, and keeps what was refused", () => {
    const body = { files: undefined, body: { embeds: [{ description: "my private suggestion" }] } };
    const url = "https://discord.com/api/v10/channels/1/messages";
    const refused = new DiscordAPIError({ code: 50013, message: "Missing Permissions" }, 50013, 403, "POST", url, body);
    const unavailable = new HTTPError(503, "Service Unavailable", "POST", url, body);
    for (const err of [refused, unavailable, new Error("post failed", { cause: refused }), new AggregateError([unavailable])]) {
      expect(JSON.stringify(serializeError(err))).not.toContain("my private suggestion");
    }
    expect(serializeError(refused)).toMatchObject({ type: "DiscordAPIError", code: 50013, status: 403, method: "POST", url, message: "Missing Permissions" });
    expect(refused.requestBody.json).toBe(body.body);
  });

  it("writes a timeout or an abort, alone and inside other errors", async () => {
    const timeout: unknown = await new Promise((resolve) => {
      const signal = AbortSignal.timeout(1);
      signal.addEventListener("abort", () => resolve(signal.reason));
    });
    const abort = new DOMException("This operation was aborted", "AbortError");
    for (const err of [timeout, abort, new Error("send failed", { cause: abort }), new AggregateError([abort], "all failed")]) {
      let written = "";
      const logger = createLogger({ write: (line: string) => void (written += line) });
      expect(() => logger.error({ err }, "Request failed")).not.toThrow();
      expect(JSON.parse(written)).toMatchObject({ msg: "Request failed", err: { message: expect.any(String) } });
    }
    expect(serializeError(abort)).toMatchObject({ type: "DOMException", message: "This operation was aborted", name: "AbortError" });
  });

  it("never throws, even for an error that can't be read", () => {
    const unreadable = Object.defineProperty(new Error("x"), "message", { get() { throw new TypeError("no"); } });
    expect(serializeError(unreadable)).toEqual({ type: "Error", message: "(this error could not be written to the log)" });
  });

  it("leaves the token out of an interaction's or a webhook's address", () => {
    const base = "https://discord.com/api/v10";
    for (const [url, logged] of [
      [`${base}/interactions/1/secret-token/callback`, `${base}/interactions/1/[token]/callback`],
      [`${base}/webhooks/2/secret-token/messages/@original?x=1`, `${base}/webhooks/2/[token]/messages/@original?x=1`],
    ] as const) {
      const err = new DiscordAPIError({ code: 10062, message: "Unknown interaction" }, 10062, 404, "POST", url, { files: undefined, body: undefined });
      expect(serializeError(err)).toMatchObject({ url: logged });
      expect(JSON.stringify(serializeError(new Error("reply failed", { cause: err })))).not.toContain("secret-token");
    }
  });

  it("copes with a circular cause", () => {
    const err = queryError();
    (err.cause as Error).cause = err;
    expectNoValues(JSON.stringify(serializeError(err)));
  });

  it("leaves other errors and values as pino writes them", () => {
    const err = Object.assign(new TypeError("bad input"), { status: 404 });
    expect(serializeError(err)).toMatchObject({ type: "TypeError", message: "bad input", status: 404, stack: err.stack });
    expect(serializeError("text")).toBe("text");
    expect(serializeError(undefined)).toBeUndefined();
  });

  it("does not change the error itself", () => {
    const err = queryError();
    serializeError(err);
    expect(err.params).toBe(PARAMS);
    expect(err.message).toContain("params:");
  });
});

describe("createLogger", () => {
  let written: string;
  beforeEach(() => {
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("NODE_ENV", "production");
    written = "";
  });
  afterEach(() => void vi.unstubAllEnvs());

  it("uses the default level when LOG_LEVEL is blank", () => {
    vi.stubEnv("LOG_LEVEL", "");
    expect(createLogger({ write: () => {} }).level).toBe("info");
  });

  it("writes failed queries without their values, from child loggers too", () => {
    const logger = createLogger({ write: (line: string) => void (written += line) });
    logger.error({ err: queryError() }, "first");
    logger.child({ command: "verify" }).error({ err: queryError() }, "second");
    // The unhandled rejection handler logs its error as `reason`.
    logger.fatal({ reason: queryError() }, "third");
    expect(written.trim().split("\n")).toHaveLength(3);
    expect(written.split("Failed query").length - 1).toBeGreaterThanOrEqual(3);
    expect(written).toContain("Failed query");
    expectNoValues(written.replace(/"(time|pid)":\d+/g, ""));
  });
});
