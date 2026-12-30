import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// notifyBotReload (P16). The first block is characterization of the pre-P16
// call; the scope block is new with P16.

const envState = vi.hoisted(() => ({
  env: {} as { BOT_WEBHOOK_URL?: string; BOT_WEBHOOK_SECRET?: string },
}));
vi.mock("@/lib/env", () => ({
  env: new Proxy({}, { get: (_t, prop: string) => envState.env[prop as keyof typeof envState.env] }),
}));

// after() keeps the function running after the response; outside a request it throws, so it's recorded here
const kept = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/server", () => ({ after: (work: Promise<unknown>) => { kept.push(work); } }));

const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
vi.stubGlobal("fetch", fetchMock);

import { notifyBotReload, notifySuggestionStatus } from "@/lib/bot-webhook";

const GUILD = "222222222222222222";

beforeEach(() => {
  kept.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response("{}", { status: 200 }));
  envState.env = { BOT_WEBHOOK_URL: "http://bot.internal:3001", BOT_WEBHOOK_SECRET: "0123456789abcdef" };
});

describe("notifyBotReload (characterization)", () => {
  it("no-op when either env var is unset", () => {
    envState.env = { BOT_WEBHOOK_URL: "http://bot.internal:3001" };
    notifyBotReload(GUILD);
    envState.env = { BOT_WEBHOOK_SECRET: "0123456789abcdef" };
    notifyBotReload(GUILD);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POSTs the reload URL with the bearer secret and returns nothing", () => {
    expect(notifyBotReload(GUILD)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual([
      `http://bot.internal:3001/webhook/reload?guildId=${GUILD}`,
      { method: "POST", headers: { Authorization: "Bearer 0123456789abcdef" }, signal: expect.any(AbortSignal) },
    ]);
  });

  it("is kept running after the response until the bot has answered", async () => {
    let answer = (_res: Response): void => {};
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    notifyBotReload(GUILD);
    expect(kept).toHaveLength(1);
    let done = false;
    void kept[0]!.then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toBe(false);
    answer(new Response("{}"));
    await kept[0];
  });

  it("keeps nothing running when there is nothing to send", () => {
    envState.env = {};
    notifyBotReload(GUILD);
    expect(kept).toEqual([]);
  });

  it("encodes the guild id", () => {
    notifyBotReload("a&b c");
    expect(fetchMock.mock.calls[0]![0]).toBe("http://bot.internal:3001/webhook/reload?guildId=a%26b%20c");
  });

  it("a rejected fetch is swallowed and logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockImplementation(async () => {
      throw new Error("ECONNREFUSED");
    });
    notifyBotReload(GUILD);
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalledWith("[bot-webhook] Failed to notify bot reload:", "ECONNREFUSED");
    spy.mockRestore();
  });
});

describe("notifyBotReload problems are logged", () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => error.mockRestore());

  it.each([401, 404, 500])("logs a %i reply with its status", async (status) => {
    fetchMock.mockImplementation(async () => new Response("{}", { status }));
    notifyBotReload(GUILD);
    await new Promise((r) => setTimeout(r, 0));
    expect(error.mock.calls).toEqual([[`[bot-webhook] The bot answered the reload request with status ${status}`]]);
  });

  it("logs nothing for a 2xx reply", async () => {
    notifyBotReload(GUILD);
    await new Promise((r) => setTimeout(r, 0));
    expect(error).not.toHaveBeenCalled();
  });

  it.each(["http://bot.internal:3001/webhook", "http://bot.internal:3001/webhook/", "http://bot.internal:3001/?a=b"])(
    "sends nothing to %s and says the URL must be an origin",
    (url) => {
      envState.env.BOT_WEBHOOK_URL = url;
      notifyBotReload(GUILD);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(error.mock.calls).toEqual([
        ["[bot-webhook] BOT_WEBHOOK_URL must be the bot's address without a path; the reload request was not sent"],
      ]);
    },
  );

  it("accepts a trailing slash", () => {
    envState.env.BOT_WEBHOOK_URL = "http://bot.internal:3001/";
    notifyBotReload(GUILD);
    expect(fetchMock.mock.calls[0]![0]).toBe(`http://bot.internal:3001/webhook/reload?guildId=${GUILD}`);
  });
});

describe("notifyBotReload scope hint (P16)", () => {
  it('scope "settings" appends &scope=settings; anything else is the unchanged URL', () => {
    notifyBotReload(GUILD, "settings");
    notifyBotReload(GUILD, undefined);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      `http://bot.internal:3001/webhook/reload?guildId=${GUILD}&scope=settings`,
      `http://bot.internal:3001/webhook/reload?guildId=${GUILD}`,
    ]);
  });
});

describe("notifySuggestionStatus", () => {
  const ID = "123e4567-e89b-12d3-a456-426614174000";
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => error.mockRestore());

  it("POSTs the two IDs with the bearer secret, and is kept running until the bot has answered", async () => {
    expect(notifySuggestionStatus(GUILD, ID)).toBeUndefined();
    expect(fetchMock.mock.calls).toEqual([[
      `http://bot.internal:3001/webhook/suggestion-status?guildId=${GUILD}&suggestionId=${ID}`,
      { method: "POST", headers: { Authorization: "Bearer 0123456789abcdef" }, signal: expect.any(AbortSignal) },
    ]]);
    expect(kept).toHaveLength(1);
    await kept[0];
    expect(error).not.toHaveBeenCalled();
  });

  it("only logs a bot that doesn't know the request yet, or can't be reached", async () => {
    fetchMock.mockImplementationOnce(async () => new Response("{}", { status: 404 }));
    notifySuggestionStatus(GUILD, ID);
    await kept[0];
    fetchMock.mockImplementationOnce(async () => { throw new Error("ECONNREFUSED"); });
    notifySuggestionStatus(GUILD, ID);
    await kept[1];
    expect(error.mock.calls).toEqual([
      ["[bot-webhook] The bot answered the suggestion request with status 404"],
      ["[bot-webhook] Failed to notify bot of a suggestion's status:", "ECONNREFUSED"],
    ]);
  });

  it("does nothing without the bot's address and secret", () => {
    envState.env = {};
    notifySuggestionStatus(GUILD, ID);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(kept).toEqual([]);
  });
});
