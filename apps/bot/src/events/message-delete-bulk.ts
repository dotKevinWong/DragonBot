import {
  EmbedBuilder,
  type GuildTextBasedChannel,
  type Message,
  type PartialMessage,
  type ReadonlyCollection,
  type Snowflake,
} from "discord.js";
import type { BotEvent } from "../types/commands.js";
import type { BotContext } from "../types/context.js";
import { EMBED_FIELD_MAX, truncate } from "../utils/embeds.js";
import { idBlockField } from "../utils/log-embeds.js";

const event: BotEvent<"messageDeleteBulk"> = {
  name: "messageDeleteBulk",

  async execute(
    messages: ReadonlyCollection<Snowflake, Message<true> | PartialMessage<true>>,
    channel: GuildTextBasedChannel,
    ctx: BotContext,
  ) {
    const guildId = channel.guildId;

    // A purge took the honeypot warning: put it back straight away, as message-delete.ts does for a single delete.
    // Discord reports a purge as one bulk delete, with no messageDelete for each message. With Partials.Message, the
    // collection holds every deleted ID, cached or not.
    const settings = await ctx.services.guild.getSettings(guildId);
    const warningMessageId = settings?.honeypotWarningMessageId;
    if (warningMessageId && messages.has(warningMessageId)) {
      void ctx.honeypotWarning?.sync(guildId, { goneMessageId: warningMessageId });
    }

    await logBulkDelete(messages, channel, ctx);
  },
};

/**
 * One log entry for the whole purge. It leaves out the same messages as message-delete.ts: those DragonBot deleted
 * itself and those of an account the honeypot just removed. A purge of only bots' messages isn't logged.
 */
async function logBulkDelete(
  messages: ReadonlyCollection<Snowflake, Message<true> | PartialMessage<true>>,
  channel: GuildTextBasedChannel,
  ctx: BotContext,
): Promise<void> {
  const { honeypot, logging } = ctx.services;
  const guildId = channel.guildId;

  let total = 0;
  let isWorthLogging = false;
  const byAuthor = new Map<string, number>();
  for (const message of messages.values()) {
    if (honeypot.consumeOwnDeletion(message.id)) continue;
    if (message.author && honeypot.wasRecentlyActioned(guildId, message.author.id)) continue;
    total++;
    if (!message.author?.bot) isWorthLogging = true;
    const author = message.author ? `<@${message.author.id}>` : "not cached";
    byAuthor.set(author, (byAuthor.get(author) ?? 0) + 1);
  }
  if (!isWorthLogging || !(await logging.shouldLog(guildId, "message_delete"))) return;

  const uncached = byAuthor.get("not cached");
  byAuthor.delete("not cached");
  const authors = [...byAuthor].sort(([, a], [, b]) => b - a);
  if (uncached) authors.push(["not cached", uncached]);

  const embed = new EmbedBuilder()
    .setColor(0xff0000)
    .setTitle("Messages Deleted in Bulk")
    .addFields(
      { name: "Messages", value: `${total}`, inline: true },
      { name: "Channel", value: `<#${channel.id}>`, inline: true },
      { name: "Authors", value: truncate(authors.map(([author, count]) => `${author} (${count})`).join(", "), EMBED_FIELD_MAX) },
      idBlockField([`Channel: ${channel.id}`, `Guild: ${guildId}`]),
    )
    .setTimestamp();

  await logging.sendLogEmbed(guildId, embed, channel.client, ctx.logger);
}

export default event;
