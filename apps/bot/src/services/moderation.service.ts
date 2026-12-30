import { RESTJSONErrorCodes, type Client } from "discord.js";
import type { GuildService } from "./guild.service.js";
import type { Logger } from "pino";
import { hasErrorCode } from "../utils/discord-errors.js";

const BAN_SYNC_REASON_PREFIX = "Ban sync from guild ";

/** Whether a ban's reason says ban sync made it. guildBanAdd doesn't copy such a ban on. */
export function isBanSyncReason(reason: string | null | undefined): boolean {
  return reason?.startsWith(BAN_SYNC_REASON_PREFIX) ?? false;
}

export class ModerationService {
  constructor(private guildService: GuildService) {}

  /**
   * Bans the user in every other server that has ban sync on, and returns how many bans went through.
   * Does nothing unless the source server has ban sync on too.
   */
  async syncBan(
    userId: string,
    sourceGuildId: string,
    client: Client,
    logger: Logger,
  ): Promise<number> {
    const banSyncGuilds = await this.guildService.getAllBanSyncGuilds();
    if (!banSyncGuilds.some((guildConfig) => guildConfig.guildId === sourceGuildId)) return 0;

    let bannedCount = 0;

    for (const guildConfig of banSyncGuilds) {
      if (guildConfig.guildId === sourceGuildId) continue;

      try {
        const guild = await client.guilds.fetch(guildConfig.guildId);
        await guild.members.ban(userId, { reason: `${BAN_SYNC_REASON_PREFIX}${sourceGuildId}` });
        bannedCount++;
        logger.info({ userId, guildId: guildConfig.guildId }, "Ban synced to guild");
      } catch (err) {
        // The bot was removed from this guild (or it was deleted) — stop trying to sync to it
        if (hasErrorCode(err, RESTJSONErrorCodes.UnknownGuild)) {
          await this.guildService.disableBanSync(guildConfig.guildId);
          logger.info(
            { userId, guildId: guildConfig.guildId },
            "Bot is no longer in guild — disabled ban sync for it",
          );
          continue;
        }
        logger.warn(
          { err, userId, guildId: guildConfig.guildId },
          "Failed to sync ban to guild",
        );
      }
    }

    return bannedCount;
  }
}
