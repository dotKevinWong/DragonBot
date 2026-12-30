import { EmbedBuilder, type GuildBan } from "discord.js";
import { isHoneypotKickReason, isHoneypotReason } from "../services/honeypot.service.js";
import { isBanSyncReason } from "../services/moderation.service.js";
import type { BotEvent } from "../types/commands.js";
import type { BotContext } from "../types/context.js";
import { resolveBanReason } from "../utils/audit-log.js";
import { idBlockField, userAuthor } from "../utils/log-embeds.js";

const event: BotEvent<"guildBanAdd"> = {
  name: "guildBanAdd",

  async execute(ban: GuildBan, ctx: BotContext) {
    // The honeypot's record of its own ban. Read before any await, so it can't expire while this handler waits.
    const hp = ctx.services.honeypot.takeBanEvent(ban.guild.id, ban.user.id);
    // A honeypot kick bans only to clean up the account's messages, then unbans. To admins it isn't a ban.
    if (hp?.action === "kick") return;

    // A honeypot ban's reason comes from its record, since Discord may not return it with the ban. Any other ban's
    // reason is read before anything else is awaited: a kick's ban is lifted within a second, and after that its
    // reason survives only in an audit-log entry a few seconds old.
    const reason = hp ? hp.reason : await resolveBanReason(ban);
    // Without a record, the kick tag still marks a honeypot kick, for example one whose record is gone.
    if (!hp && isHoneypotKickReason(reason)) return;

    const log = ctx.logger.child({ event: "guildBanAdd", guildId: ban.guild.id, userId: ban.user.id });

    // Mark user as banned, and take away any manager access they had in this server
    await Promise.all([
      ctx.services.user.markBanned(ban.user.id, ban.guild.id),
      ctx.services.guildAdmin.removeDeparted(ban.guild.id, ban.user.id, ctx.logger),
    ]);

    // Log ban
    if (await ctx.services.logging.shouldLog(ban.guild.id, "ban")) {
      const guildId = ban.guild.id;
      const embed = new EmbedBuilder()
        .setColor(0xff0000)
        .setAuthor(userAuthor(ban.user))
        .setTitle("Member Banned")
        .addFields(
          { name: "User", value: `<@${ban.user.id}>` },
          { name: "Reason", value: reason ?? "No reason provided" },
          idBlockField([`User: ${ban.user.id}`, `Guild: ${guildId}`]),
        )
        .setThumbnail(ban.user.displayAvatarURL())
        .setTimestamp();

      await ctx.services.logging.sendLogEmbed(guildId, embed, ban.client, ctx.logger);
    }

    // Honeypot bans are never copied to other servers. The reason's marker catches one whose record is gone.
    if (hp || isHoneypotReason(reason)) return;

    // Nor is a ban that ban sync made: the server it came from has already sent it to every ban-sync server.
    if (isBanSyncReason(reason)) return;

    // Ban sync
    try {
      const count = await ctx.services.moderation.syncBan(
        ban.user.id,
        ban.guild.id,
        ban.client,
        ctx.logger,
      );
      if (count > 0) {
        log.info({ syncedTo: count }, "Ban synced across guilds");
      }
    } catch (err) {
      log.error({ err }, "Error during ban sync");
    }
  },
};

export default event;
