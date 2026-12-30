import { describe, it, expect, vi } from "vitest";
import { Collection, type EmbedBuilder, type GuildTextBasedChannel, type Message } from "discord.js";
import event from "../../src/events/message-delete-bulk.js";
import { HoneypotService } from "../../src/services/honeypot.service.js";
import type { BotContext } from "../../src/types/context.js";

interface Deleted {
  id: string;
  authorId?: string;
  bot?: boolean;
}

/** Deleted messages that were cached, with their authors. */
function cachedMessages(messages: Deleted[]) {
  return new Collection(
    messages.map((m): [string, Message<true>] => [m.id, { id: m.id, author: m.authorId ? { id: m.authorId, bot: m.bot ?? false } : null } as unknown as Message<true>]),
  );
}

/** The deleted messages, keyed by ID as discord.js keys them. With Partials.Message, an uncached one is a partial. */
function deletedMessages(ids: string[]) {
  return new Collection(ids.map((id): [string, Message<true>] => [id, { id, partial: true } as unknown as Message<true>]));
}

const channel = { id: "trap", guildId: "g1", guild: { id: "g1" }, client: { name: "client" } } as unknown as GuildTextBasedChannel;

/** The cached row stores warningMessageId as the honeypot warning. Only the settings read, the log sink and the warning sync are fakes. */
function setup(warningMessageId: string | null, isLogged = false) {
  const guild = {
    getSettings: vi.fn().mockResolvedValue({ guildId: "g1", honeypotWarningMessageId: warningMessageId }),
  };
  const logging = {
    shouldLog: vi.fn().mockResolvedValue(isLogged),
    sendLogEmbed: vi.fn(async (_guildId: string, _embed: EmbedBuilder, _client: unknown, _logger: unknown) => undefined),
  };
  const honeypot = new HoneypotService();
  const honeypotWarning = { sync: vi.fn().mockResolvedValue(undefined) };
  const ctx = { logger: { warn: vi.fn() }, services: { guild, logging, honeypot }, honeypotWarning } as unknown as BotContext;
  return { ctx, guild, logging, honeypot, honeypotWarning };
}

describe("messageDeleteBulk event", () => {
  it("resyncs the warning when a bulk delete takes it", async () => {
    // A purge: Discord sends one bulk delete for the lot, and no messageDelete for the warning.
    const { ctx, guild, logging, honeypotWarning } = setup("w1");

    await event.execute(deletedMessages(["m1", "w1", "m2"]), channel, ctx);

    expect(guild.getSettings).toHaveBeenCalledWith("g1");
    expect(honeypotWarning.sync).toHaveBeenCalledTimes(1);
    // The sync takes the warning as gone, whatever a fetch of it would say.
    expect(honeypotWarning.sync).toHaveBeenCalledWith("g1", { goneMessageId: "w1" });
    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
  });

  it("ignores a bulk delete without the warning", async () => {
    // As in the honeypot sweep's own bulk delete: only the removed account's messages.
    const { ctx, logging, honeypotWarning } = setup("w1");

    await event.execute(deletedMessages(["m1", "m2"]), channel, ctx);

    expect(honeypotWarning.sync).not.toHaveBeenCalled();
    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
  });

  it("ignores a bulk delete when no warning is stored", async () => {
    // The same purge as above, but the server stores no warning, so none of these messages is one.
    const { ctx, logging, honeypotWarning } = setup(null);

    await event.execute(deletedMessages(["m1", "w1", "m2"]), channel, ctx);

    expect(honeypotWarning.sync).not.toHaveBeenCalled();
    expect(logging.sendLogEmbed).not.toHaveBeenCalled();
  });

  describe("log", () => {
    const embedOf = (logging: ReturnType<typeof setup>["logging"]) => {
      const json = logging.sendLogEmbed.mock.calls[0]![1].toJSON();
      delete json.timestamp;
      return json;
    };

    it("sums a purge up in one entry: how many, where, and whose", async () => {
      const { ctx, logging } = setup(null, true);
      const messages = cachedMessages([
        { id: "m1", authorId: "u1" }, { id: "m2", authorId: "u2" }, { id: "m3", authorId: "u2" }, { id: "m4" }, { id: "m5", authorId: "b1", bot: true },
      ]);

      await event.execute(messages, channel, ctx);

      expect(logging.shouldLog).toHaveBeenCalledWith("g1", "message_delete");
      expect(logging.sendLogEmbed).toHaveBeenCalledTimes(1);
      expect(embedOf(logging)).toEqual({
        color: 0xff0000,
        title: "Messages Deleted in Bulk",
        fields: [
          { name: "Messages", value: "5", inline: true },
          { name: "Channel", value: "<#trap>", inline: true },
          { name: "Authors", value: "<@u2> (2), <@u1> (1), <@b1> (1), not cached (1)" },
          { name: "ID", value: "```js\nChannel: trap\nGuild: g1\n```" },
        ],
      });
    });

    it("keeps a purge of a hundred authors within Discord's field limit", async () => {
      const { ctx, logging } = setup(null, true);
      await event.execute(cachedMessages(Array.from({ length: 100 }, (_, i) => ({ id: `m${i}`, authorId: `${10n ** 18n + BigInt(i)}` }))), channel, ctx);
      expect(embedOf(logging).fields![2]!.value.length).toBeLessThanOrEqual(1024);
    });

    it("leaves out what DragonBot deleted itself and the messages of an account the honeypot removed", async () => {
      const { ctx, logging, honeypot } = setup(null, true);
      honeypot.markOwnDeletion("m1");
      const started = honeypot.beginCase("g1", "spammer", Date.now());
      if (started.kind !== "start") throw new Error("expected a new case");
      honeypot.recordAction("g1", "spammer", started.caseId, { action: "kick", reason: "[Honeypot kick] x", channelId: "trap" });

      await event.execute(cachedMessages([{ id: "m1", authorId: "u1" }, { id: "m2", authorId: "spammer" }]), channel, ctx);
      expect(logging.sendLogEmbed).not.toHaveBeenCalled();

      await event.execute(cachedMessages([{ id: "m3", authorId: "spammer" }, { id: "m4", authorId: "u1" }]), channel, ctx);
      expect(embedOf(logging).fields![0]!.value).toBe("1");
    });

    it("logs nothing when only bots' messages went, or when deletions aren't logged", async () => {
      const bots = setup(null, true);
      await event.execute(cachedMessages([{ id: "m1", authorId: "b1", bot: true }]), channel, bots.ctx);
      expect(bots.logging.sendLogEmbed).not.toHaveBeenCalled();
      const off = setup(null, false);
      await event.execute(cachedMessages([{ id: "m1", authorId: "u1" }]), channel, off.ctx);
      expect(off.logging.sendLogEmbed).not.toHaveBeenCalled();
    });
  });
});
