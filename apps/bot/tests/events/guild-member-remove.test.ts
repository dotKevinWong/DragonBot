import { describe, expect, it, vi } from "vitest";
import { Collection, type EmbedBuilder, type GuildMember } from "discord.js";
import event from "../../src/events/guild-member-remove.js";
import { HoneypotService, type ActionRecord } from "../../src/services/honeypot.service.js";
import type { BotContext } from "../../src/types/context.js";

const kickRecord: ActionRecord = { action: "kick", reason: "[Honeypot kick] posted in #trap (msg 111)", channelId: "trap" };
const banRecord: ActionRecord = { action: "ban", reason: "[Honeypot] posted in #trap (msg 111)", channelId: "trap" };

interface FakeAuditEntry {
  id: string;
  targetId: string;
  executor: { id: string; tag: string };
  reason: string | null;
  createdTimestamp: number;
}

/** What a honeypot removal leaves behind once its ban call resolves: a confirmed action record for the account. */
function recordRemoval(honeypot: HoneypotService, record: ActionRecord, userId = "u1") {
  const started = honeypot.beginCase("g1", userId, Date.now());
  if (started.kind !== "start") throw new Error("expected a new case");
  honeypot.recordAction("g1", userId, started.caseId, record);
  honeypot.confirmAction("g1", userId, started.caseId);
}

/**
 * u1 has just left g1, whose audit log holds `kickEntries`. DragonBot is bot-self.
 * The honeypot is the real in-memory service. The log sink and Discord are fakes.
 */
function setup(kickEntries: FakeAuditEntry[] = [], enabled: string[] = ["member_leave", "kick"]) {
  const fetchAuditLogs = vi.fn(async (_options: unknown) => ({
    entries: new Collection(kickEntries.map((entry): [string, FakeAuditEntry] => [entry.id, entry])),
  }));
  const member = {
    id: "u1",
    guild: { id: "g1", fetchAuditLogs },
    user: { tag: "u1#0001", displayAvatarURL: () => "https://cdn.example/u1.png" },
    client: { user: { id: "bot-self", tag: "DragonBot#0001" } },
  } as unknown as GuildMember;
  const honeypot = new HoneypotService();
  const logging = {
    shouldLog: vi.fn(async (_guildId: string, event: string) => enabled.includes(event)),
    sendLogEmbed: vi.fn(async (_guildId: string, _embed: EmbedBuilder, _client: unknown, _logger: unknown): Promise<void> => {}),
  };
  const guildAdmin = { removeDeparted: vi.fn(async (_guildId: string, _userId: string, _logger: unknown): Promise<void> => {}) };
  const logger = { child: vi.fn(() => ({})) };
  const ctx = { logger, services: { honeypot, logging, guildAdmin } } as unknown as BotContext;
  return { member, fetchAuditLogs, honeypot, logging, guildAdmin, ctx };
}

type FakeLogging = ReturnType<typeof setup>["logging"];

/** Each log entry sent, in order. */
function logEntries(logging: FakeLogging) {
  return logging.sendLogEmbed.mock.calls.map(([, embed]) => embed.toJSON());
}

describe("guildMemberRemove event", () => {
  it("logs a honeypot kick as kicked by DragonBot without checking the audit log", async () => {
    // The kick was a ban and an unban, so the audit log holds no kick to find.
    const { member, fetchAuditLogs, honeypot, logging, ctx } = setup();
    recordRemoval(honeypot, kickRecord);

    await event.execute(member, ctx);

    expect(fetchAuditLogs).not.toHaveBeenCalled();
    expect(logging.shouldLog).toHaveBeenCalledWith("g1", "member_leave");
    expect(logging.shouldLog).toHaveBeenCalledWith("g1", "kick");
    const entries = logEntries(logging);
    expect(entries.map((entry) => entry.title)).toEqual(["Member Kicked", "Kick"]);
    for (const entry of entries) {
      expect(entry.fields).toContainEqual(
        expect.objectContaining({ name: "Kicked by", value: "<@bot-self> (DragonBot#0001)" }),
      );
      expect(entry.fields).toContainEqual(
        expect.objectContaining({ name: "Reason", value: "[Honeypot kick] posted in #trap (msg 111)" }),
      );
    }
  });

  it("writes no Member Left entry for a honeypot ban", async () => {
    // The honeypot's own entry and "Member Banned" already tell the story.
    const { member, fetchAuditLogs, honeypot, logging, ctx } = setup();
    recordRemoval(honeypot, banRecord);

    await event.execute(member, ctx);

    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
    expect(fetchAuditLogs).not.toHaveBeenCalled();
    expect(logging.shouldLog).not.toHaveBeenCalled();
  });

  it("logs ordinary leaves and kicks as before", async () => {
    // In both, the honeypot has just kicked another account in this server, but not this one.
    // Leaving on their own: the audit log holds no kick.
    const left = setup();
    recordRemoval(left.honeypot, kickRecord, "other-account");

    await event.execute(left.member, left.ctx);

    expect(left.fetchAuditLogs).toHaveBeenCalledTimes(1);
    const leftEntries = logEntries(left.logging);
    expect(leftEntries.map((entry) => entry.title)).toEqual(["Member Left"]);
    expect(leftEntries[0].fields).not.toContainEqual(expect.objectContaining({ name: "Kicked by" }));

    // Kicked by a moderator, as the audit log shows.
    const kicked = setup([
      {
        id: "entry-1",
        targetId: "u1",
        executor: { id: "mod-1", tag: "mod#0001" },
        reason: "spamming",
        createdTimestamp: Date.now() - 1_000,
      },
    ]);
    recordRemoval(kicked.honeypot, kickRecord, "other-account");

    await event.execute(kicked.member, kicked.ctx);

    expect(kicked.fetchAuditLogs).toHaveBeenCalledTimes(1);
    const kickedEntries = logEntries(kicked.logging);
    expect(kickedEntries.map((entry) => entry.title)).toEqual(["Member Kicked", "Kick"]);
    for (const entry of kickedEntries) {
      expect(entry.fields).toContainEqual(expect.objectContaining({ name: "Kicked by", value: "<@mod-1> (mod#0001)" }));
      expect(entry.fields).toContainEqual(expect.objectContaining({ name: "Reason", value: "spamming" }));
    }
  });

  const modKick = (): FakeAuditEntry => ({
    id: "entry-1",
    targetId: "u1",
    executor: { id: "mod-1", tag: "mod#0001" },
    reason: "spamming",
    createdTimestamp: Date.now() - 1_000,
  });

  it("doesn't read the audit log when neither leaves nor kicks are logged", async () => {
    const { member, fetchAuditLogs, logging, ctx } = setup([modKick()], []);

    await event.execute(member, ctx);

    expect(fetchAuditLogs).toHaveBeenCalledTimes(0);
    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
  });

  it("still takes the honeypot's record when logging is off", async () => {
    const { member, honeypot, logging, ctx } = setup([], []);
    recordRemoval(honeypot, kickRecord);

    await event.execute(member, ctx);

    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
    expect(honeypot.takeRemoveEvent("g1", "u1")).toBeNull();
  });

  it("logs only the Kick entry when leaves aren't logged", async () => {
    const { member, fetchAuditLogs, logging, ctx } = setup([modKick()], ["kick"]);

    await event.execute(member, ctx);

    expect(fetchAuditLogs).toHaveBeenCalledTimes(1);
    expect(logEntries(logging).map((entry) => entry.title)).toEqual(["Kick"]);
  });

  it("logs only Member Kicked when kicks aren't logged", async () => {
    const { member, fetchAuditLogs, logging, ctx } = setup([modKick()], ["member_leave"]);

    await event.execute(member, ctx);

    expect(fetchAuditLogs).toHaveBeenCalledTimes(1);
    expect(logEntries(logging).map((entry) => entry.title)).toEqual(["Member Kicked"]);
  });

  it("logs nothing for a plain leave when only kicks are logged", async () => {
    const { member, fetchAuditLogs, logging, ctx } = setup([], ["kick"]);

    await event.execute(member, ctx);

    expect(fetchAuditLogs).toHaveBeenCalledTimes(1);
    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
  });

  it("removes the manager access to that server of anyone who leaves, whatever the reason and the log settings", async () => {
    for (const record of [null, kickRecord, banRecord]) {
      const { member, honeypot, guildAdmin, ctx } = setup([], []);
      if (record) recordRemoval(honeypot, record);

      await event.execute(member, ctx);

      expect(guildAdmin.removeDeparted.mock.calls).toEqual([["g1", "u1", ctx.logger]]);
    }
  });

  it("reads the honeypot's record before awaiting anything", async () => {
    const { member, honeypot, ctx } = setup();
    recordRemoval(honeypot, kickRecord);
    const take = vi.spyOn(honeypot, "takeRemoveEvent");

    // execute runs synchronously up to its first await.
    const pending = event.execute(member, ctx);
    expect(take).toHaveBeenCalledTimes(1);
    await pending;
  });
});
