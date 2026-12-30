import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { userXp } from "@dragonbot/db";
import { XpRepository, type XpRow } from "../../src/repositories/xp.repository.js";
import { isRefusedValue } from "../../src/utils/db-errors.js";
import { LEVEL_THRESHOLDS, levelFromXp } from "../../src/utils/xp.js";
import { createTestDb, type TestDb } from "../helpers/test-db.js";

let t: TestDb;
let repo: XpRepository;
beforeAll(async () => {
  t = await createTestDb();
  repo = new XpRepository(t.db);
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(userXp);
});

const row = (discordId: string, totalXp: number, extra: Partial<XpRow> = {}): XpRow => ({
  guildId: "g1", discordId, totalXp, level: 0, messageCount: 1, xpMessageCount: 1, lastMessageAt: new Date(1_000), ...extra,
});
const sorted = async () => (await repo.findAll()).sort((a, b) => `${a.guildId}:${a.discordId}`.localeCompare(`${b.guildId}:${b.discordId}`));

const T1 = new Date(100_000);
const T2 = new Date(200_000);

describe.each(["add", "replace"] as const)("XpRepository.batchUpsert (%s)", (mode) => {
  it("inserts new rows and reads them back unchanged", async () => {
    const rows = [row("a", 10), row("b", 20, { lastMessageAt: null }), row("a", 30, { guildId: "g2" })];
    await repo.batchUpsert(rows, mode, T1);
    expect(await sorted()).toEqual(rows);
  });

  it("changes nothing when the same batch is written again", async () => {
    await repo.batchUpsert([row("a", 10)], "add", T1);
    const batch = [row("a", 500, { level: 2 }), row("b", 20)];
    await repo.batchUpsert(batch, mode, T2);
    const once = await sorted();
    expect(await repo.batchUpsert(batch, mode, T2)).toEqual(batch);
    expect(await sorted()).toEqual(once);
  });

  it("returns only the entries whose row already had the batch's time", async () => {
    expect(await repo.batchUpsert([row("a", 10)], "add", T1)).toEqual([]);
    expect(await repo.batchUpsert([row("b", 5), row("a", 7), row("a", 3, { guildId: "g2" })], mode, T1)).toEqual([row("a", 7)]);
  });

  it("does nothing for an empty batch", async () => {
    await repo.batchUpsert([], mode, T1);
    expect(await repo.findAll()).toEqual([]);
  });
});

describe("XpRepository.batchUpsert on existing rows", () => {
  it("replace: overwrites every column of the named rows and leaves others alone", async () => {
    await repo.batchUpsert([row("a", 900, { lastMessageAt: new Date(9_000) }), row("b", 20)], "add", T1);
    const next = row("a", 0, { level: 0, messageCount: 0, xpMessageCount: 0, lastMessageAt: null });
    await repo.batchUpsert([next], "replace", T2);
    expect(await sorted()).toEqual([next, row("b", 20)]);
  });

  it("add: adds the numbers, sets the level of the sum and keeps the later message time", async () => {
    await repo.batchUpsert(
      [row("a", 150, { messageCount: 9, xpMessageCount: 7, lastMessageAt: new Date(9_000) }), row("b", 20, { lastMessageAt: null }), row("c", 1)],
      "add",
      T1,
    );
    await repo.batchUpsert([row("a", 1_000, { lastMessageAt: new Date(5_000) }), row("b", 5)], "add", T2);
    expect(await sorted()).toEqual([
      row("a", 1_150, { level: levelFromXp(1_150), messageCount: 10, xpMessageCount: 8, lastMessageAt: new Date(9_000) }),
      row("b", 25, { messageCount: 2, xpMessageCount: 2 }),
      row("c", 1),
    ]);
    expect(levelFromXp(1_150)).toBeGreaterThan(0);
  });

  it("add: gives the level levelFromXp gives, on both sides of every threshold", async () => {
    const totals = LEVEL_THRESHOLDS.flatMap((t) => [t - 1, t]);
    const ids = totals.map((total) => `u${total}`);
    await repo.batchUpsert(ids.map((id) => row(id, 1)), "replace", T1);
    await repo.batchUpsert(totals.map((total, i) => row(ids[i]!, total - 1)), "add", T2);
    const wrong = (await repo.findAll()).filter((r) => r.level !== levelFromXp(r.totalXp) || r.discordId !== `u${r.totalXp}`);
    expect(wrong).toEqual([]);
    expect(LEVEL_THRESHOLDS.length).toBeGreaterThan(1_000);
  });

  it("add: leaves a stored level alone when no XP is added", async () => {
    await repo.batchUpsert([row("a", 150, { level: 7 })], "replace", T1);
    await repo.batchUpsert([row("a", 0, { xpMessageCount: 0 })], "add", T2);
    expect(await sorted()).toEqual([row("a", 150, { level: 7, messageCount: 2 })]);
  });

  it("refuses a value the column can't hold with an error isRefusedValue recognises", async () => {
    const err = await repo.batchUpsert([row("x".repeat(21), 1)], "add", T1).catch((e: unknown) => e);
    expect(isRefusedValue(err)).toBe(true);
    expect(await repo.findAll()).toEqual([]);
  });
});

describe("XpRepository.findAll", () => {
  it("reads every server, or only the one asked for", async () => {
    await repo.batchUpsert([row("a", 1), row("b", 2, { guildId: "g2" })], "add", T1);
    expect(await repo.findAll()).toHaveLength(2);
    expect(await repo.findAll("g2")).toEqual([row("b", 2, { guildId: "g2" })]);
  });
});
