import type { Logger } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLUSH_WAIT_MS, FOUR_HOURS_MS, startPeriodicSync, type PeriodicSyncDeps } from "../../src/bootstrap/periodic-sync.js";
import type { XpRepository, XpRow } from "../../src/repositories/xp.repository.js";
import { XpService } from "../../src/services/xp.service.js";

const STEPS = ["xp.flush", "hydrateAll", "scheduler.reload", "verification.deleteExpired", "report.deleteExpired", "birthday.check", "youtube.check", "campus.check", "hw.syncAll"];

function setup(fail: string[] = [], xpService?: XpService) {
  const calls: string[] = [];
  const step = (name: string) =>
    vi.fn(async () => {
      calls.push(name);
      if (fail.includes(name)) throw new Error(`${name} failed`);
    });
  const logger = { info: vi.fn(), error: vi.fn() };
  const deps = {
    xpService: xpService ?? { flush: step("xp.flush") },
    guildService: { hydrateAll: step("hydrateAll") },
    scheduler: { reload: step("scheduler.reload") },
    verificationService: { deleteExpired: step("verification.deleteExpired") },
    reportService: { deleteExpired: step("report.deleteExpired") },
    birthdayChecker: { check: step("birthday.check") },
    youtubeChecker: { check: step("youtube.check") },
    campusPoster: { check: step("campus.check") },
    honeypotWarning: { syncAll: step("hw.syncAll") },
    logger,
  } as unknown as PeriodicSyncDeps;
  return { calls, logger, timer: startPeriodicSync(deps) };
}

describe("startPeriodicSync", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("runs every step in order every four hours", async () => {
    const { calls, logger, timer } = setup();
    await vi.advanceTimersByTimeAsync(FOUR_HOURS_MS);
    clearInterval(timer);
    expect(calls).toEqual(STEPS);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each(STEPS)("still runs the other steps when %s fails, and logs it", async (failing) => {
    const { calls, logger, timer } = setup([failing]);
    await vi.advanceTimersByTimeAsync(FOUR_HOURS_MS);
    clearInterval(timer);
    expect(calls).toEqual(STEPS);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error.mock.calls[0]![0]).toMatchObject({ err: new Error(`${failing} failed`) });
  });

  describe("when saving XP doesn't finish", () => {
    /** A real XpService whose saves wait until the test finishes them. */
    async function withHeldWrites(fail: string[] = []) {
      const writes: { rows: XpRow[]; finish: () => void; reject: (err: Error) => void }[] = [];
      const repo = {
        findAll: async () => [],
        batchUpsert: (rows: XpRow[]) =>
          new Promise<XpRow[]>((resolve, reject) => {
            writes.push({ rows: rows.map((r) => ({ ...r })), finish: () => resolve([]), reject });
          }),
      };
      const xp = new XpService(repo as unknown as XpRepository, { info: vi.fn(), debug: vi.fn() } as unknown as Logger);
      await xp.hydrate();
      const earn = () => xp.processMessage("g1", "u1", { xpMin: 10, xpMax: 10, xpCooldownSeconds: 0 });
      return { writes, earn, xp, ...setup(fail, xp) };
    }

    it("runs the other steps after a while, every time, and saves everything once when it does finish", async () => {
      const { writes, earn, xp, calls, logger, timer } = await withHeldWrites();
      earn();
      await vi.advanceTimersByTimeAsync(FOUR_HOURS_MS + FLUSH_WAIT_MS - 1);
      expect(calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toEqual(STEPS.slice(1));
      expect(logger.error).toHaveBeenCalledWith({ err: expect.any(Error), step: "XP flush" }, "Periodic sync step failed");

      earn();
      await vi.advanceTimersByTimeAsync(FOUR_HOURS_MS);
      expect(calls).toEqual([...STEPS.slice(1), ...STEPS.slice(1)]);
      expect(writes).toHaveLength(1);

      writes[0]!.finish();
      await vi.advanceTimersByTimeAsync(0);
      writes[1]!.finish();
      await vi.advanceTimersByTimeAsync(0);
      clearInterval(timer);
      expect(writes.map((w) => w.rows.map((r) => r.totalXp))).toEqual([[10], [10]]);
      expect(xp.getStats().dirtyEntries).toBe(0);
    });

    it("logs a save that fails after the wait is over", async () => {
      const { writes, earn, logger, timer } = await withHeldWrites();
      earn();
      await vi.advanceTimersByTimeAsync(FOUR_HOURS_MS + FLUSH_WAIT_MS);
      clearInterval(timer);
      const err = new Error("connection reset");
      writes[0]!.reject(err);
      await vi.advanceTimersByTimeAsync(0);
      expect(logger.error).toHaveBeenLastCalledWith({ err }, "XP flush failed after the sync stopped waiting for it");
    });
  });
});
