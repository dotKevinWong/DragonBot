import { type Client, EmbedBuilder } from "discord.js";
import type { GuildService } from "./guild.service.js";
import type { Logger } from "pino";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import { UsageLimiter } from "../utils/cooldown.js";
import type { LogEventType } from "@dragonbot/db";

const DAY_SECONDS = 24 * 60 * 60;

export class LoggingService {
  /** The failures reported in the last day, keyed by server, post and reason. In memory, so a restart reports them again. */
  private readonly reportedFailures = new UsageLimiter(1, DAY_SECONDS);

  constructor(private guildService: GuildService) {}

  async shouldLog(guildId: string, eventType: LogEventType): Promise<boolean> {
    const guild = await this.guildService.getSettings(guildId);
    if (!guild) return false;
    if (!guild.isLoggingEnabled) return false;
    if (!guild.logChannelId) return false;
    return guild.logEvents.includes(eventType);
  }

  async sendLogEmbed(
    guildId: string,
    embed: EmbedBuilder,
    client: Client,
    logger: Logger,
  ): Promise<void> {
    const guild = await this.guildService.getSettings(guildId);
    if (!guild?.logChannelId) return;
    await this.sendToLogChannel(guildId, guild.logChannelId, embed, client, logger);
  }

  /**
   * Sends a honeypot embed whenever logging is on and a log channel is set, whatever the event toggles.
   * A server that logs bans but not deletions still has to hear that someone is stuck banned.
   */
  async sendHoneypotEmbed(guildId: string, embed: EmbedBuilder, client: Client, logger: Logger): Promise<void> {
    const guild = await this.guildService.getSettings(guildId);
    if (!guild?.isLoggingEnabled || !guild.logChannelId) return;
    await this.sendToLogChannel(guildId, guild.logChannelId, embed, client, logger);
  }

  /** Sends a honeypot notice, under the same rule as sendHoneypotEmbed. */
  async sendNotice(guildId: string, description: string, client: Client, logger: Logger): Promise<void> {
    const embed = new EmbedBuilder()
      .setColor(0xf0b232)
      .setTitle("Honeypot")
      .setDescription(description)
      .setTimestamp();

    await this.sendHoneypotEmbed(guildId, embed, client, logger);
  }

  /**
   * Tells a server's staff that a post DragonBot makes on its own wasn't sent, under the same rule as sendHoneypotEmbed:
   * logging on and a log channel set. `post` names the post, so that each is reported once a day per reason.
   * Never throws.
   */
  async sendPostFailure(
    guildId: string,
    post: string,
    what: string,
    reason: string,
    client: Client,
    logger: Logger,
  ): Promise<void> {
    try {
      const guild = await this.guildService.getSettings(guildId);
      if (!guild?.isLoggingEnabled || !guild.logChannelId) return;

      const key = `${guildId}:${post}:${reason}`;
      if (this.reportedFailures.blockedUntil(key) !== null) return;
      this.reportedFailures.record(key);

      const embed = new EmbedBuilder()
        .setColor(0xf0b232)
        .setTitle("Post Not Sent")
        .setDescription(`${what} ${reason}`)
        .setFooter({ text: "You get this notice at most once a day for the same problem." })
        .setTimestamp();
      if (!(await this.sendToLogChannel(guildId, guild.logChannelId, embed, client, logger))) {
        this.reportedFailures.undo(key);
      }
    } catch (err) {
      logger.warn({ err, guildId }, "Failed to report a post that wasn't sent");
    }
  }

  /** Returns whether it was sent. Never throws: a failed send is logged at warn. */
  private async sendToLogChannel(
    guildId: string,
    logChannelId: string,
    embed: EmbedBuilder,
    client: Client,
    logger: Logger,
  ): Promise<boolean> {
    try {
      const channel = await fetchGuildTextChannel(client, guildId, logChannelId, logger);
      if (!channel) return false;
      await channel.send({ embeds: [embed] });
      return true;
    } catch (err) {
      logger.warn({ err, guildId, channelId: logChannelId }, "Failed to send log embed");
      return false;
    }
  }
}
