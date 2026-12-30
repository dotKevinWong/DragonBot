import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { guilds, reports, scheduledMessages, suggestions, users, xpArchives, youtubeSubscriptions } from "@dragonbot/db";
import { AcademicDatesRepository } from "../../src/repositories/academic-dates.repository.js";
import { AuthRepository } from "../../src/repositories/auth.repository.js";
import { BirthdayRepository } from "../../src/repositories/birthday.repository.js";
import { GuildAdminRepository } from "../../src/repositories/guild-admin.repository.js";
import { GuildRepository } from "../../src/repositories/guild.repository.js";
import { ReportRepository } from "../../src/repositories/report.repository.js";
import { ScheduledMessageRepository } from "../../src/repositories/scheduled-message.repository.js";
import { SuggestionRepository } from "../../src/repositories/suggestion.repository.js";
import { UserRepository } from "../../src/repositories/user.repository.js";
import { VerificationRepository } from "../../src/repositories/verification.repository.js";
import { XpArchiveRepository } from "../../src/repositories/xp-archive.repository.js";
import { YouTubeRepository } from "../../src/repositories/youtube.repository.js";
import { createTestDb, type TestDb } from "../helpers/test-db.js";

// Runs the repositories' SQL against a real Postgres (PGlite, in memory). user_xp is in xp.repository.test.ts.

const UNKNOWN_ID = "0b6f8e2a-1c3d-4e5f-8a9b-0c1d2e3f4a5b";
let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.execute(sql`truncate users, guilds, verifications, suggestions, guild_admins, scheduled_messages, auth_tokens, youtube_subscriptions, xp_archives, reports, academic_dates`);
});

describe("GuildRepository", () => {
  it("creates a server with default settings, then renames it without touching them", async () => {
    const repo = new GuildRepository(t.db);
    const created = await repo.upsert("g1", "Old");
    expect(created).toMatchObject({ guildId: "g1", guildName: "Old", xpMin: 15, xpMax: 25, logEvents: [], honeypotAction: "kick" });

    await repo.updateSettings("g1", { xpMin: 5, logEvents: ["ban", "kick"] });
    const renamed = await repo.upsert("g1", "New");
    expect(renamed).toMatchObject({ id: created.id, guildName: "New", xpMin: 5, logEvents: ["ban", "kick"] });
    expect(await repo.findAll()).toHaveLength(1);
  });

  it("updates one server and returns null for an unknown one", async () => {
    const repo = new GuildRepository(t.db);
    await repo.upsert("g1", "A");
    await repo.upsert("g2", "B");
    expect(await repo.updateSettings("g1", { isBanSyncEnabled: true })).toMatchObject({ guildId: "g1", isBanSyncEnabled: true });
    expect(await repo.updateSettings("g9", { isBanSyncEnabled: true })).toBeNull();
    expect((await repo.findAllWithBanSync()).map((g) => g.guildId)).toEqual(["g1"]);
    expect(await repo.findByGuildId("g2")).toMatchObject({ isBanSyncEnabled: false });
    expect(await repo.findByGuildId("g9")).toBeNull();
  });
});

describe("UserRepository", () => {
  it("creates a user once and keeps the row on a second upsert", async () => {
    const repo = new UserRepository(t.db);
    const first = await repo.upsert("u1");
    await repo.markVerified("u1", "a@drexel.edu");
    expect(await repo.upsert("u1")).toMatchObject({ id: first.id, isVerified: true, email: "a@drexel.edu" });
    expect(await repo.findByDiscordId("u2")).toBeNull();
  });

  it("marks only the named user verified or banned, and returns null for an unknown one", async () => {
    const repo = new UserRepository(t.db);
    await repo.upsert("u1");
    await repo.upsert("u2");
    expect(await repo.markVerified("u1", "a@drexel.edu")).toMatchObject({ isVerified: true, verifiedAt: expect.any(Date) });
    expect(await repo.markBanned("u1", "g1")).toMatchObject({ isBanned: true, banGuildId: "g1", bannedAt: expect.any(Date) });
    expect(await repo.findByDiscordId("u2")).toMatchObject({ isVerified: false, email: null, isBanned: false });
    expect(await repo.markVerified("u9", "b@drexel.edu")).toBeNull();
    expect(await repo.markBanned("u9", "g1")).toBeNull();
  });
});

describe("BirthdayRepository", () => {
  it("sets, replaces and removes a birthday, keeping the rest of the user's row", async () => {
    const repo = new BirthdayRepository(t.db);
    await t.db.insert(users).values({ discordId: "u1", name: "Ada" });
    await repo.setBirthday("u1", 2, 29, 2004);
    await repo.setBirthday("u1", 3, 1, null);
    expect(await repo.getUserBirthday("u1")).toEqual({ discordId: "u1", birthMonth: 3, birthDay: 1, birthYear: null });
    await repo.removeBirthday("u1");
    expect(await repo.getUserBirthday("u1")).toBeNull();
    expect(await new UserRepository(t.db).findByDiscordId("u1")).toMatchObject({ name: "Ada" });
  });

  it("creates the user's row when there is none, and finds birthdays by date", async () => {
    const repo = new BirthdayRepository(t.db);
    await repo.setBirthday("u1", 5, 4, 2000);
    await repo.setBirthday("u2", 5, 5, 2001);
    await repo.setBirthday("u3", 4, 4, null);
    await t.db.insert(users).values({ discordId: "u4" });
    expect(await repo.getBirthdaysByDate(5, 4)).toEqual([{ discordId: "u1", birthMonth: 5, birthDay: 4, birthYear: 2000 }]);
    expect((await repo.getAllBirthdays()).map((b) => b.discordId).sort()).toEqual(["u1", "u2", "u3"]);
  });
});

describe("GuildAdminRepository", () => {
  it("replaces a manager's scopes per server, keeping who added them", async () => {
    const repo = new GuildAdminRepository(t.db);
    await repo.upsert("g1", "u1", ["xp"], "owner");
    await repo.upsert("g2", "u1", ["*"], "owner");
    expect(await repo.upsert("g1", "u1", ["xp", "logging"], "other")).toMatchObject({ permissions: ["xp", "logging"], addedBy: "owner" });
    expect(await repo.findAllByGuild("g1")).toHaveLength(1);
    expect(await repo.findByGuildAndUser("g2", "u1")).toMatchObject({ permissions: ["*"] });
  });

  it("removes a manager from one server and reports whether there was one", async () => {
    const repo = new GuildAdminRepository(t.db);
    await repo.upsert("g1", "u1", ["xp"], "owner");
    await repo.upsert("g2", "u1", ["xp"], "owner");
    expect(await repo.remove("g1", "u1")).toBe(true);
    expect(await repo.remove("g1", "u1")).toBe(false);
    expect(await repo.findByGuildAndUser("g1", "u1")).toBeNull();
    expect(await repo.findByGuildAndUser("g2", "u1")).not.toBeNull();
  });
});

describe("VerificationRepository", () => {
  const at = (iso: string) => new Date(iso);

  it("finds and deletes a pending code by user and server", async () => {
    const repo = new VerificationRepository(t.db);
    const data = { discordId: "u1", email: "a@drexel.edu", code: "abc123", expiresAt: at("2026-12-30T12:00:00Z") };
    await repo.create({ ...data, guildId: "g1" });
    await repo.create({ ...data, guildId: "g2", code: "def456" });
    expect(await repo.findByDiscordIdAndGuild("u1", "g2")).toMatchObject({ code: "def456", expiresAt: data.expiresAt });
    await repo.deleteByDiscordIdAndGuild("u1", "g2");
    expect(await repo.findByDiscordIdAndGuild("u1", "g2")).toBeNull();
    expect(await repo.findByDiscordIdAndGuild("u1", "g1")).not.toBeNull();
  });

  it("deletes only codes that expired before the given time", async () => {
    const repo = new VerificationRepository(t.db);
    const data = { guildId: "g1", email: "a@drexel.edu", code: "abc123" };
    await repo.create({ ...data, discordId: "old", expiresAt: at("2026-12-30T11:59:59Z") });
    await repo.create({ ...data, discordId: "now", expiresAt: at("2026-12-30T12:00:00Z") });
    expect(await repo.deleteExpired(at("2026-12-30T12:00:00Z"))).toBe(1);
    expect(await repo.findByDiscordIdAndGuild("now", "g1")).not.toBeNull();
  });
});

describe("ReportRepository", () => {
  const data = { guildId: "g1", reporterId: "u1", reportedUserId: "u2", channelId: "c1", messageId: "m1" };

  it("stores a member's report of a message once per server", async () => {
    const repo = new ReportRepository(t.db);
    const id = await repo.create(data);
    expect(await repo.findInGuild("g1", id!)).toMatchObject({ ...data, status: "open", handledBy: null });
    expect(await repo.findInGuild("g2", id!)).toBeNull();
    expect(await repo.create(data)).toBeNull();
    for (const other of [{ reporterId: "u3" }, { messageId: "m2" }, { guildId: "g2" }]) {
      expect(await repo.create({ ...data, ...other })).not.toBeNull();
    }
    await repo.remove(id!);
    expect(await repo.create(data)).not.toBeNull();
  });

  it("changes a status only from the given ones and only in the report's server", async () => {
    const repo = new ReportRepository(t.db);
    const id = (await repo.create(data))!;
    expect(await repo.changeStatus("g2", id, ["open"], "claimed", "mod")).toBeNull();
    const pressed = await Promise.all(["mod1", "mod2"].map((mod) => repo.changeStatus("g1", id, ["open"], "claimed", mod)));
    const winners = pressed.filter((row) => row !== null);
    expect(winners).toHaveLength(1);
    expect(await repo.findInGuild("g1", id)).toMatchObject({ status: "claimed", handledBy: winners[0]!.handledBy });
    expect(await repo.changeStatus("g1", id, ["open", "claimed"], "closed", "mod3")).toMatchObject({ status: "closed", handledBy: "mod3" });
    expect(await repo.changeStatus("g1", id, ["open", "claimed"], "closed", "mod4")).toBeNull();
    expect(await repo.changeStatus("g1", UNKNOWN_ID, ["open"], "claimed", "mod")).toBeNull();
  });

  it("deletes only reports made before the given time", async () => {
    const repo = new ReportRepository(t.db);
    await t.db.insert(reports).values([
      { ...data, messageId: "old", createdAt: new Date("2026-10-01T11:59:59Z") },
      { ...data, messageId: "kept", createdAt: new Date("2026-10-01T12:00:00Z") },
    ]);
    expect(await repo.deleteBefore(new Date("2026-10-01T12:00:00Z"))).toBe(1);
    expect((await t.db.select().from(reports)).map((r) => r.messageId)).toEqual(["kept"]);
  });
});

describe("ScheduledMessageRepository", () => {
  it("lists a server's messages oldest first and every enabled one, and records a run", async () => {
    const repo = new ScheduledMessageRepository(t.db);
    const base = { channelId: "c1", cronExpression: "0 9 * * *", createdBy: "u1" };
    const [late, , off] = await t.db
      .insert(scheduledMessages)
      .values([
        { ...base, guildId: "g1", message: "late", createdAt: new Date(2_000) },
        { ...base, guildId: "g1", message: "early", createdAt: new Date(1_000) },
        { ...base, guildId: "g2", message: "off", isEnabled: false },
      ])
      .returning();
    expect((await repo.findAllByGuild("g1")).map((m) => m.message)).toEqual(["early", "late"]);
    expect((await repo.findAllEnabled()).map((m) => m.message).sort()).toEqual(["early", "late"]);

    await repo.updateLastRun(late!.id, new Date(5_000));
    expect(await repo.findById(late!.id)).toMatchObject({ lastRunAt: new Date(5_000), nextRunAt: null });
    expect(await repo.findById(off!.id)).toMatchObject({ lastRunAt: null });
    expect(await repo.findById(UNKNOWN_ID)).toBeNull();
  });
});

describe("YouTubeRepository", () => {
  it("lists enabled subscriptions of servers with YouTube on, and records the last video of one", async () => {
    const repo = new YouTubeRepository(t.db);
    await t.db.insert(guilds).values([{ guildId: "on", isYoutubeEnabled: true }, { guildId: "off" }]);
    const sub = { notifyChannelId: "c1" };
    await t.db.insert(youtubeSubscriptions).values([
      { ...sub, guildId: "on", youtubeChannelId: "yes" },
      { ...sub, guildId: "on", youtubeChannelId: "paused", isEnabled: false },
      { ...sub, guildId: "off", youtubeChannelId: "server-off" },
      { ...sub, guildId: "gone", youtubeChannelId: "no-server" },
    ]);
    const [only, ...rest] = await repo.getEnabledSubscriptions();
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ guildId: "on", youtubeChannelId: "yes", lastVideoId: null });

    await repo.updateLastVideoId(only!.id, "vid1");
    const stored = await t.db.select().from(youtubeSubscriptions);
    expect(stored.filter((s) => s.lastVideoId !== null).map((s) => [s.youtubeChannelId, s.lastVideoId])).toEqual([["yes", "vid1"]]);
  });
});

describe("XpArchiveRepository", () => {
  const entry = { discordId: "u1", totalXp: 10, level: 0, messageCount: 2, xpMessageCount: 1, lastMessageAt: 5 };

  it("stores a snapshot and reads it back only for its own server", async () => {
    const repo = new XpArchiveRepository(t.db);
    const created = await repo.create("g1", "admin", null, [entry], 1, 10);
    expect(await repo.findByIdAndGuild(created.id, "g1")).toMatchObject({ data: [entry], userCount: 1, totalXpSum: 10, restoredAt: null });
    expect(await repo.findByIdAndGuild(created.id, "g2")).toBeNull();
    await repo.markRestored(created.id);
    expect(await repo.findByIdAndGuild(created.id, "g1")).toMatchObject({ restoredAt: expect.any(Date) });
  });

  it("lists a server's newest archives first, up to the limit", async () => {
    const repo = new XpArchiveRepository(t.db);
    const base = { archivedBy: "admin", data: [entry], userCount: 1, totalXpSum: 10 };
    await t.db.insert(xpArchives).values([
      { ...base, guildId: "g1", reason: "2", createdAt: new Date(2_000) },
      { ...base, guildId: "g1", reason: "3", createdAt: new Date(3_000) },
      { ...base, guildId: "g1", reason: "1", createdAt: new Date(1_000) },
      { ...base, guildId: "g2", reason: "other", createdAt: new Date(4_000) },
    ]);
    expect((await repo.findByGuild("g1", 2)).map((a) => a.reason)).toEqual(["3", "2"]);
    expect(await repo.findByGuild("g1")).toHaveLength(3);
  });
});

describe("AuthRepository and SuggestionRepository", () => {
  it("stores an unused login token", async () => {
    const data = { discordId: "u1", token: "a".repeat(64), expiresAt: new Date(9_000) };
    expect(await new AuthRepository(t.db).create(data)).toMatchObject({ ...data, used: false, commandInteractionId: null });
  });

  it("stores a suggestion as pending", async () => {
    const data = { guildId: "g1", discordId: "u1", discordUsername: "ada", suggestion: "More chess" };
    expect(await new SuggestionRepository(t.db).create(data)).toMatchObject({ ...data, status: "pending" });
  });

  it("finds a suggestion only in its own server", async () => {
    const repo = new SuggestionRepository(t.db);
    const made = await repo.create({ guildId: "g1", discordId: "u1", discordUsername: "ada", suggestion: "More chess" });
    expect(await repo.findInGuild("g1", made.id)).toEqual(made);
    expect(await repo.findInGuild("g2", made.id)).toBeNull();
    expect(await repo.findInGuild("g1", UNKNOWN_ID)).toBeNull();
  });

  it("lists a member's own latest suggestions in one server, newest first", async () => {
    const base = { discordUsername: "ada", guildId: "g1", discordId: "u1" };
    await t.db.insert(suggestions).values([
      { ...base, suggestion: "first", createdAt: new Date(1_000) },
      { ...base, suggestion: "third", createdAt: new Date(3_000), status: "approved" },
      { ...base, suggestion: "second", createdAt: new Date(2_000) },
      { ...base, suggestion: "other server", guildId: "g2" },
      { ...base, suggestion: "other member", discordId: "u2" },
    ]);
    const rows = await new SuggestionRepository(t.db).findLatestByAuthor("g1", "u1", 2);
    expect(rows.map((r) => [r.suggestion, r.status])).toEqual([["third", "approved"], ["second", "pending"]]);
  });
});

describe("AcademicDatesRepository", () => {
  const date = (event: string) => ({
    term: "Winter Quarter", startDate: "2027-01-08", endDate: "2027-01-10", partOfTerm: "Full Term", event, category: "coop" as const,
  });

  it("replaces the dates of one page and leaves the other pages alone", async () => {
    const repo = new AcademicDatesRepository(t.db);
    await repo.replaceSource("a", [date("A1"), date("A2")]);
    await repo.replaceSource("b", [date("B1")]);
    await repo.replaceSource("a", [date("A3")]);
    const rows = await repo.findAll();
    expect(rows.map((r) => r.event).sort()).toEqual(["A3", "B1"]);
    expect(rows).toContainEqual({ ...date("A3"), sourceUrl: "a", createdAt: expect.any(Date) });
  });

  it("stores when the page was read", async () => {
    const repo = new AcademicDatesRepository(t.db);
    const readAt = new Date("2027-06-30T15:00:00Z");
    await repo.replaceSource("a", [date("A1")], readAt);
    expect(await repo.findAll()).toEqual([{ ...date("A1"), sourceUrl: "a", createdAt: readAt }]);
  });

  it("deletes a page's dates when it is given none", async () => {
    const repo = new AcademicDatesRepository(t.db);
    await repo.replaceSource("a", [date("A1")]);
    await repo.replaceSource("a", []);
    expect(await repo.findAll()).toEqual([]);
  });

  it("keeps the old dates when the new ones can't be stored", async () => {
    const repo = new AcademicDatesRepository(t.db);
    await repo.replaceSource("a", [date("A1")]);
    await expect(repo.replaceSource("a", [date("A2"), { ...date("A3"), startDate: "far too long a date" }])).rejects.toThrow();
    expect((await repo.findAll()).map((r) => r.event)).toEqual(["A1"]);
  });
});
