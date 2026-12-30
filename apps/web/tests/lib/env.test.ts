import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real env module, reset for each test because it validates once and keeps the result.

const REQUIRED = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  JWT_SECRET: "x".repeat(40),
  DISCORD_API_TOKEN: "token",
};
const NAMES = [...Object.keys(REQUIRED), "BOT_WEBHOOK_URL", "BOT_WEBHOOK_SECRET", "BOT_OWNER_IDS"];

beforeEach(() => {
  vi.resetModules();
  // Outside production the module reads the root .env file
  vi.stubEnv("NODE_ENV", "production");
  for (const name of NAMES) vi.stubEnv(name, undefined);
});
afterEach(() => vi.unstubAllEnvs());

function setEnv(values: Record<string, string>): void {
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

describe("env", () => {
  it("treats blank optional variables as unset", async () => {
    setEnv({ ...REQUIRED, BOT_WEBHOOK_URL: "", BOT_WEBHOOK_SECRET: "" });
    const { env } = await import("@/lib/env");
    expect(env.DATABASE_URL).toBe(REQUIRED.DATABASE_URL);
    expect(env.BOT_WEBHOOK_URL).toBeUndefined();
    expect(env.BOT_WEBHOOK_SECRET).toBeUndefined();
  });

  it("still rejects a blank required variable and a short secret", async () => {
    setEnv({ ...REQUIRED, DATABASE_URL: "", BOT_WEBHOOK_SECRET: "short" });
    const { env } = await import("@/lib/env");
    expect(() => env.JWT_SECRET).toThrow(/DATABASE_URL[\s\S]*BOT_WEBHOOK_SECRET/);
  });
});

describe("BOT_OWNER_IDS", () => {
  const A = "111111111111111111";
  const B = "222222222222222222";

  it.each([
    ["unset", undefined, undefined],
    ["blank", "", undefined],
    ["one ID", A, [A]],
    ["a list with spaces and a last comma", ` ${A}, ${B},`, [A, B]],
  ])("reads %s", async (_name, value, expected) => {
    setEnv({ ...REQUIRED, ...(value !== undefined && { BOT_OWNER_IDS: value }) });
    const { env } = await import("@/lib/env");
    expect(env.BOT_OWNER_IDS).toEqual(expected);
  });

  it("counts as unset when an entry isn't an ID, says so in the log, and leaves the other variables working", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    setEnv({ ...REQUIRED, BOT_OWNER_IDS: `${A},someone` });
    const { env } = await import("@/lib/env");
    expect(env.BOT_OWNER_IDS).toBeUndefined();
    expect(env.DATABASE_URL).toBe(REQUIRED.DATABASE_URL);
    expect(log.mock.calls).toEqual([["BOT_OWNER_IDS is ignored: it must be Discord IDs separated by commas"]]);
    log.mockRestore();
  });
});

describe("auth without environment variables", () => {
  it("loads, as next build needs, and reads the secret when a session is signed", async () => {
    const auth = await import("@/lib/auth");
    await expect(auth.signJwt("1")).rejects.toThrow("Invalid environment variables");

    vi.resetModules();
    setEnv(REQUIRED);
    const configured = await import("@/lib/auth");
    const token = await configured.signJwt("1");
    expect((await configured.verifyJwt(token))?.discord_id).toBe("1");
  });

  it("reports a missing secret when a token is checked, rather than treating the token as invalid", async () => {
    const { verifyJwt } = await import("@/lib/auth");
    await expect(verifyJwt("a.b.c")).rejects.toThrow("Invalid environment variables");
  });
});
