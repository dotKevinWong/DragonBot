import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { Logger } from "pino";
import { installProcessHandlers, type ProcessHandlerDeps } from "../../src/bootstrap/process-handlers.js";
import type { XpRepository, XpRow } from "../../src/repositories/xp.repository.js";
import { XpService } from "../../src/services/xp.service.js";

// The handlers with a real XpService and a client that hands out messages until it is told to stop. index.test.ts pins
// the order of the calls.

type Handler = (arg?: unknown) => unknown;

/** `write` stands for the database: it settles when the save does. */
function setup(write: () => Promise<void> = async () => undefined) {
  const handlers: Record<string, Handler> = {};
  vi.spyOn(process, "on").mockImplementation(((event: string, fn: Handler) => {
    handlers[event] = fn;
    return process;
  }) as never);
  const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);

  const stored: XpRow[] = [];
  const repo = {
    findAll: vi.fn(async () => []),
    batchUpsert: vi.fn(async (rows: XpRow[]) => {
      const copy = rows.map((r) => ({ ...r }));
      await write();
      stored.push(...copy);
      return [];
    }),
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn(), debug: vi.fn() };
  const xpService = new XpService(repo as unknown as XpRepository, logger as unknown as Logger);
  const client = Object.assign(new EventEmitter(), { destroy: vi.fn(async () => undefined) });
  client.on("messageCreate", () => {
    xpService.processMessage("g1", "u1", { xpMin: 10, xpMax: 10, xpCooldownSeconds: 0 });
  });
  const honeypotService = { drain: vi.fn(async () => undefined) };
  installProcessHandlers({ logger, client, xpService, honeypotService } as unknown as ProcessHandlerDeps);
  return { handlers, exit, client, xpService, logger, honeypotService, stored };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(["uncaughtException", "unhandledRejection", "SIGTERM"])("%s", (event) => {
  it("takes no messages while the XP is saved, so nothing earned is left behind", async () => {
    const s = setup(() => new Promise((resolve) => setTimeout(resolve, 100)));
    await s.xpService.hydrate();
    s.client.emit("messageCreate");

    void s.handlers[event]!(new Error("boom"));
    await vi.advanceTimersByTimeAsync(50); // the save has started
    s.client.emit("messageCreate");
    await vi.advanceTimersByTimeAsync(100);

    expect(s.client.destroy).toHaveBeenCalledTimes(1);
    expect(s.exit).toHaveBeenCalled();
    expect(s.stored.map((r) => r.totalXp)).toEqual([10]);
    expect(s.xpService.getStats().dirtyEntries).toBe(0);
  });

  it("exits after 8 seconds when the save doesn't finish", async () => {
    const s = setup(() => new Promise(() => undefined));
    await s.xpService.hydrate();
    s.client.emit("messageCreate");

    void s.handlers[event]!(new Error("boom"));
    await vi.advanceTimersByTimeAsync(7_999);
    expect(s.exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(s.exit).toHaveBeenCalledWith(1);
  });

  it("still saves the XP when disconnecting fails", async () => {
    const s = setup();
    await s.xpService.hydrate();
    s.client.emit("messageCreate");
    s.client.destroy.mockRejectedValue(new Error("socket gone"));

    void s.handlers[event]!(new Error("boom"));
    await vi.advanceTimersByTimeAsync(0);

    expect(s.stored).toHaveLength(1);
    expect(s.exit).toHaveBeenCalled();
    expect(s.logger.warn).toHaveBeenCalledWith({ err: expect.any(Error) }, "Disconnecting from Discord failed");
  });
});

it("a second crash while the first is being handled doesn't start another save", async () => {
  const s = setup(() => new Promise((resolve) => setTimeout(resolve, 100)));
  await s.xpService.hydrate();
  s.client.emit("messageCreate");
  void s.handlers.uncaughtException!(new Error("first"));
  void s.handlers.unhandledRejection!(new Error("second"));
  await vi.advanceTimersByTimeAsync(100);
  expect(s.logger.fatal).toHaveBeenCalledTimes(2);
  expect(s.client.destroy).toHaveBeenCalledTimes(1);
  expect(s.exit).toHaveBeenCalledTimes(1);
  expect(s.stored).toHaveLength(1);
});

describe("the connection to Discord", () => {
  it("saves XP and exits when Discord closes it for good", async () => {
    const s = setup();
    await s.xpService.hydrate();
    s.client.emit("messageCreate");
    s.client.emit("shardDisconnect", { code: 4004 }, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.logger.fatal).toHaveBeenCalledWith({ code: 4004, shardId: 0 }, "Discord closed the connection and won't take it back — flushing XP before exit");
    expect(s.stored).toHaveLength(1);
    expect(s.exit).toHaveBeenCalledWith(1);
  });

  it("carries on while discord.js reconnects", async () => {
    const s = setup();
    s.client.emit("shardReconnecting", 0);
    s.client.emit("shardResume", 0, 3);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.exit).not.toHaveBeenCalled();
  });
});
