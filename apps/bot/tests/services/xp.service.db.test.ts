import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "pino";
import { userXp } from "@dragonbot/db";
import { XpRepository } from "../../src/repositories/xp.repository.js";
import { XpService } from "../../src/services/xp.service.js";
import { levelFromXp } from "../../src/utils/xp.js";
import { createTestDb, type TestDb } from "../helpers/test-db.js";

// XpService over the real repository and an in-memory Postgres: what is stored after overlapping processes, failed
// writes and resets.

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(userXp);
});

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

/** One bot process: its own service and repository on the shared table. */
async function startProcess() {
  const repo = new XpRepository(t.db);
  const xp = new XpService(repo, logger);
  await xp.hydrate();
  const earn = (discordId: string, amount: number) => xp.processMessage("g1", discordId, { xpMin: amount, xpMax: amount, xpCooldownSeconds: 0 });
  return { repo, xp, earn };
}

async function stored(discordId: string) {
  const row = (await new XpRepository(t.db).findAll()).find((r) => r.discordId === discordId);
  return row && { totalXp: row.totalXp, level: row.level, messageCount: row.messageCount, xpMessageCount: row.xpMessageCount };
}

/** What the table holds for a member whose messages each earned XP. */
const sums = (totalXp: number, messages: number) => ({ totalXp, level: levelFromXp(totalXp), messageCount: messages, xpMessageCount: messages });

describe("two processes overlapping during a deploy", () => {
  it("stores the XP earned in both, whichever saves first", async () => {
    const seed = await startProcess();
    seed.earn("a", 1_000);
    await seed.xp.flush();

    for (const order of ["old first", "new first"]) {
      const before = (await stored("a"))!;
      const old = await startProcess();
      old.earn("a", 600);
      const fresh = await startProcess(); // loads before the old process has saved
      fresh.earn("a", 20);
      const [first, second] = order === "old first" ? [old, fresh] : [fresh, old];
      await first.xp.flush();
      await second.xp.flush();
      expect(await stored("a")).toEqual(sums(before.totalXp + 620, before.messageCount + 2));
    }
    expect((await stored("a"))!.totalXp).toBe(1_000 + 2 * 620);
  });

  it.each(["add", "replace"])("stores both when they write the same member in the same millisecond (%s)", async (mode) => {
    const old = await startProcess();
    const fresh = await startProcess();
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
    try {
      old.earn("a", 600);
      old.earn("b", 1);
      fresh.earn("a", 20);
      if (mode === "replace") fresh.xp.resetUser("g1", "a");
      await old.xp.flush();
      await fresh.xp.flush();
    } finally {
      vi.useRealTimers();
    }
    expect(await stored("a")).toEqual(mode === "add" ? sums(620, 2) : sums(0, 0));
    expect(await stored("b")).toEqual(sums(1, 1));
    expect(fresh.xp.getStats().dirtyEntries).toBe(0);
  });

  it("gives up after a few rounds that leave the same entry unwritten, and saves it once on the next flush", async () => {
    const p = await startProcess();
    p.earn("a", 600);
    p.earn("b", 5);
    const write = p.repo.batchUpsert.bind(p.repo);
    const isA = (row: { discordId: string }) => row.discordId === "a";
    const upsert = vi.spyOn(p.repo, "batchUpsert").mockImplementation(async (rows, mode, writtenAt) => {
      if (upsert.mock.calls.length > 50) throw new Error("still repeating");
      await write(rows.filter((r) => !isA(r)), mode, writtenAt);
      return rows.filter(isA);
    });
    await expect(p.xp.flush()).rejects.toThrow("XP entries still not written after 5 rounds: 1");
    expect(upsert).toHaveBeenCalledTimes(5);
    expect(logger.error).toHaveBeenCalledWith({ unsaved: 1, rounds: 5 }, expect.any(String));
    expect(await stored("a")).toBeUndefined();
    expect(await stored("b")).toEqual(sums(5, 1));
    expect(p.xp.getStats().dirtyEntries).toBe(1);

    upsert.mockRestore();
    p.earn("a", 20);
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(620, 2));
    expect(await stored("b")).toEqual(sums(5, 1));
    expect(p.xp.getStats().dirtyEntries).toBe(0);
  });

  it("refresh takes in what the other process saved, on top of what hasn't been saved here", async () => {
    const old = await startProcess();
    old.earn("a", 600);
    old.earn("quiet", 300);
    const fresh = await startProcess();
    fresh.earn("a", 20);
    await old.xp.flush();
    expect(fresh.xp.getRank("g1", "a")!.totalXp).toBe(20);

    await fresh.xp.refresh();
    expect(fresh.xp.getRank("g1", "a")).toMatchObject({ totalXp: 620, level: levelFromXp(620), messageCount: 2 });
    expect(fresh.xp.getRank("g1", "quiet")).toMatchObject({ totalXp: 300, messageCount: 1 });
    expect(fresh.xp.getStats()).toMatchObject({ totalEntries: 2, dirtyEntries: 1 });

    fresh.earn("a", 5);
    await fresh.xp.flush();
    expect(await stored("a")).toEqual(sums(625, 3));
    await fresh.xp.refresh();
    expect(fresh.xp.getRank("g1", "a")!.totalXp).toBe(625);
  });

  it("refresh leaves a reset that hasn't been saved alone, and other servers when given one", async () => {
    const p = await startProcess();
    p.earn("a", 600);
    p.xp.processMessage("g2", "b", { xpMin: 50, xpMax: 50, xpCooldownSeconds: 0 });
    await p.xp.flush();
    const other = await startProcess();
    other.earn("a", 1);
    other.xp.processMessage("g2", "b", { xpMin: 1, xpMax: 1, xpCooldownSeconds: 0 });
    await other.xp.flush();

    p.xp.resetUser("g1", "a");
    await p.xp.refresh("g1");
    expect(p.xp.getRank("g1", "a")!.totalXp).toBe(0);
    expect(p.xp.getRank("g2", "b")!.totalXp).toBe(50);
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(0, 0));
  });
});

describe("a write that fails", () => {
  const lost = () => Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });

  it("is retried without counting twice when the database had saved it", async () => {
    const p = await startProcess();
    p.earn("a", 100);
    await p.xp.flush();
    p.earn("a", 40);
    const write = p.repo.batchUpsert.bind(p.repo);
    vi.spyOn(p.repo, "batchUpsert").mockImplementationOnce(async (...args) => {
      await write(...args);
      throw lost(); // saved, but the answer never arrived
    });
    await expect(p.xp.flush()).rejects.toThrow("CONNECTION_CLOSED");
    p.earn("a", 7);
    p.earn("b", 9);
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(147, 3));
    expect(await stored("b")).toEqual(sums(9, 1));
    expect(p.xp.getStats().dirtyEntries).toBe(0);
  });

  it("is retried in full when the database had not saved it", async () => {
    const p = await startProcess();
    p.earn("a", 100);
    vi.spyOn(p.repo, "batchUpsert").mockRejectedValueOnce(lost()).mockRejectedValueOnce(lost());
    await expect(p.xp.flush()).rejects.toThrow();
    p.earn("a", 7);
    await expect(p.xp.flush()).rejects.toThrow();
    p.earn("a", 3);
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(110, 3));
  });

  it("does not undo a reset made after it", async () => {
    const p = await startProcess();
    p.earn("a", 100);
    vi.spyOn(p.repo, "batchUpsert").mockRejectedValueOnce(lost());
    await expect(p.xp.flush()).rejects.toThrow();
    p.xp.resetUser("g1", "a");
    p.earn("a", 5);
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(5, 1));
  });

  it("is not repeated as it was when the database refused its values", async () => {
    const p = await startProcess();
    p.xp.rehydrateGuild("g1", [{ discordId: "a", totalXp: 2 ** 31, level: 1, messageCount: 1, xpMessageCount: 1, lastMessageAt: 0 }]);
    await expect(p.xp.flush()).rejects.toThrow();
    p.xp.resetUser("g1", "a");
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(0, 0));
  });
});

describe("changes while a write is in progress", () => {
  /** Hold the next write open until released, after it has reached the database. */
  function holdNextWrite(repo: XpRepository) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const write = repo.batchUpsert.bind(repo);
    let reached!: () => void;
    const started = new Promise<void>((resolve) => (reached = resolve));
    vi.spyOn(repo, "batchUpsert").mockImplementationOnce(async (...args) => {
      const untouched = await write(...args);
      reached();
      await held;
      return untouched;
    });
    return { started, release };
  }

  it("adds XP earned meanwhile once, on the next flush", async () => {
    const p = await startProcess();
    p.earn("a", 100);
    const { started, release } = holdNextWrite(p.repo);
    const first = p.xp.flush();
    await started;
    p.earn("a", 30);
    release();
    await first;
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(130, 2));
  });

  it("stores a reset and the XP earned after it, not the XP before", async () => {
    const p = await startProcess();
    p.earn("a", 100);
    await p.xp.flush();
    p.earn("a", 50);
    const { started, release } = holdNextWrite(p.repo);
    const first = p.xp.flush();
    await started;
    p.xp.resetUser("g1", "a");
    p.earn("a", 30);
    release();
    await first;
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(30, 1));
    p.earn("a", 1);
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(31, 2));
  });

  it("stores a second reset made while the first is being written", async () => {
    const p = await startProcess();
    p.earn("a", 100);
    p.xp.resetUser("g1", "a");
    p.earn("a", 10);
    const { started, release } = holdNextWrite(p.repo);
    const first = p.xp.flush();
    await started;
    p.xp.resetUser("g1", "a");
    release();
    await first;
    await p.xp.flush();
    expect(await stored("a")).toEqual(sums(0, 0));
  });

  it("writes an entry reset between two batches of one flush as a reset", async () => {
    const p = await startProcess();
    for (let i = 0; i < 501; i++) p.earn(`u${i}`, 10);
    await p.xp.flush();
    for (let i = 0; i < 501; i++) p.earn(`u${i}`, 10);
    const { started, release } = holdNextWrite(p.repo);
    const flush = p.xp.flush();
    await started;
    p.xp.resetUser("g1", "u500");
    release();
    await flush;
    expect(await stored("u500")).toEqual(sums(0, 0));
    expect(await stored("u499")).toEqual(sums(20, 2));
    expect(p.xp.getStats().dirtyEntries).toBe(0);
  });
});

describe("restoring an archive", () => {
  it("leaves only the archive's XP: members who aren't in it go to zero", async () => {
    const p = await startProcess();
    p.earn("old", 20);
    p.xp.processMessage("g2", "elsewhere", { xpMin: 5, xpMax: 5, xpCooldownSeconds: 0 });
    const archive = p.xp.getGuildSnapshot("g1");
    p.xp.resetAllInMemory("g1");
    p.earn("newcomer", 100);
    await p.xp.flush();

    expect(p.xp.rehydrateGuild("g1", archive)).toBe(1);
    expect(p.xp.getLeaderboard("g1").map((e) => [e.discordId, e.totalXp])).toEqual([["old", 20], ["newcomer", 0]]);
    await p.xp.flush();
    expect(await stored("old")).toEqual(sums(20, 1));
    expect(await stored("newcomer")).toEqual(sums(0, 0));
    expect(await stored("elsewhere")).toEqual(sums(5, 1));

    p.earn("newcomer", 8);
    await p.xp.flush();
    expect(await stored("newcomer")).toEqual(sums(8, 1));
  });
});
