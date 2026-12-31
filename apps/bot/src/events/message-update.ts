import { EmbedBuilder, type Message, type PartialMessage } from "discord.js";
import { isRepeatSpamArmed } from "@dragonbot/db";
import { deleteLateMessage } from "../lib/honeypot-enforcer.js";
import { handleRepeatSpamMessage } from "../lib/repeat-spam-enforcer.js";
import { REPEAT_WINDOW_MS } from "../services/repeat-spam.service.js";
import type { BotEvent } from "../types/commands.js";
import type { BotContext } from "../types/context.js";
import { messageIdBlockField, userAuthorOrUnknown } from "../utils/log-embeds.js";

const event: BotEvent<"messageUpdate"> = {
  name: "messageUpdate",

  async execute(oldMessage: Message | PartialMessage, newMessage: Message | PartialMessage, ctx: BotContext) {
    if (!newMessage.guild) return;
    // Runs before the fetch below, so an uncached message from a bot (author unknown) still gets through.
    if (newMessage.author?.bot) return;

    const guild = newMessage.guild;
    const guildId = guild.id;

    // Checked before any Discord call, so servers that need neither make none.
    const settings = await ctx.services.guild.getSettings(guildId);
    const checksEdits = settings !== null && (settings.isHoneypotEnabled || isRepeatSpamArmed(settings));
    const logsEdits = await ctx.services.logging.shouldLog(guildId, "message_edit");
    if (!checksEdits && !logsEdits) return;

    // Fetch full message data if either side is uncached (partial)
    if (newMessage.partial) {
      try {
        newMessage = await newMessage.fetch();
      } catch {
        return;
      }
    }

    // For uncached old messages, we don't have the pre-edit content.
    // Check editedTimestamp to confirm this is an actual edit, not just
    // embed resolution or other non-content updates.
    if (oldMessage.partial) {
      if (!newMessage.editedTimestamp) return;
    } else {
      if (oldMessage.content === newMessage.content) return;
    }

    // Without this, an account could post something harmless and edit the spam in. The age check skips an update that
    // isn't the edit itself, such as pinning an uncached message that was edited long ago.
    if (checksEdits && newMessage.inGuild() && Date.now() - (newMessage.editedTimestamp ?? 0) <= REPEAT_WINDOW_MS) {
      if (await deleteLateMessage(newMessage, ctx)) return;
      if ((await handleRepeatSpamMessage(newMessage, settings, ctx)) === "handled") return;
    }
    if (!logsEdits) return;

    const embed = new EmbedBuilder()
      .setColor(0xffcc00)
      .setAuthor(userAuthorOrUnknown(newMessage.author))
      .setTitle("Message Edited")
      .addFields(
        { name: "Author", value: `<@${newMessage.author?.id ?? "?"}>`, inline: true },
        { name: "Channel", value: `<#${newMessage.channel.id}>`, inline: true },
        { name: "Old Content", value: (oldMessage.content ?? "*Not cached*").slice(0, 1024) || "*Empty*" },
        { name: "New Content", value: (newMessage.content ?? "").slice(0, 1024) || "*Empty*" },
        messageIdBlockField(newMessage, guildId),
      )
      .setTimestamp();

    await ctx.services.logging.sendLogEmbed(guildId, embed, newMessage.client, ctx.logger);
  },
};

export default event;
