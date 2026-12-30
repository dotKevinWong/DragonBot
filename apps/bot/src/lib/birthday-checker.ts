import type { Client, GuildTextBasedChannel } from "discord.js";
import type { Logger } from "pino";
import type { BirthdayRow } from "../repositories/birthday.repository.js";
import type { BirthdayService } from "../services/birthday.service.js";
import type { GuildService } from "../services/guild.service.js";
import type { LoggingService } from "../services/logging.service.js";
import { CHANNEL_GONE, postFailureReason } from "../utils/discord-errors.js";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import { templateMentions } from "../utils/mentions.js";
import { getAllMembers } from "../utils/guild-members.js";

/**
 * Birthday checker — called on startup (catch-up) and via the 4-hour sync timer.
 * No internal cron; scheduling is handled externally.
 */
export class BirthdayChecker {
  /**
   * Who has been announced, per guild, on a day that isn't recorded as done yet, so that a check that tries again
   * leaves them out. In memory: after a restart they are announced once more.
   */
  private announcedToday = new Map<string, { date: string; discordIds: Set<string> }>();

  constructor(
    private client: Client,
    private birthdayService: BirthdayService,
    private guildService: GuildService,
    private loggingService: LoggingService,
    private logger: Logger,
  ) {}

  /**
   * Run the birthday check for all enabled guilds.
   * Announces birthdays after 9 AM in each guild's timezone.
   * Deduplicates via `lastBirthdayCheckDate`, which is written once everyone has been announced. Until then, the next
   * check tries again for whoever is left.
   */
  async check(): Promise<void> {
    const log = this.logger.child({ component: "birthday-checker" });

    const allGuilds = this.guildService.getAllCached();
    // Today's birthdays by date, read at most once per date in this run. Guilds in different time zones can be on
    // different dates.
    const birthdaysByDate = new Map<string, Promise<BirthdayRow[]>>();

    for (const guild of allGuilds) {
      if (!guild.isBirthdayEnabled || !guild.birthdayChannelId) continue;

      try {
        const tz = guild.birthdayTimezone ?? "America/New_York";

        // Get current hour and date in the guild's timezone
        const now = new Date();
        const formatter = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hour: "numeric",
          hourCycle: "h23",
        });
        const currentHour = parseInt(formatter.format(now), 10);

        // Don't announce before 9 AM in the guild's timezone
        if (currentHour < 9) continue;

        // Get today's date in the guild's timezone
        const dateFormatter = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        });
        const dateStr = dateFormatter.format(now); // "MM/DD/YYYY"
        const [monthStr, dayStr, yearStr] = dateStr.split("/");
        const month = parseInt(monthStr!, 10);
        const day = parseInt(dayStr!, 10);
        const year = parseInt(yearStr!, 10);

        // Dedup: skip if we already announced for this guild today (persisted in DB, survives restarts)
        const checkKey = `${month}-${day}`;
        if (guild.lastBirthdayCheckDate === checkKey) continue;

        const isDone = await this.announceForGuild(
          guild.guildId,
          guild.birthdayChannelId,
          guild.birthdayRoleId ?? null,
          guild.birthdayMessage ?? null,
          year,
          month,
          day,
          log,
          birthdaysByDate,
        );
        if (!isDone) continue;

        // Persist the check date so restarts don't re-announce
        await this.guildService.updateSettings(guild.guildId, { lastBirthdayCheckDate: checkKey });
        this.announcedToday.delete(guild.guildId);
      } catch (err) {
        log.error({ err, guildId: guild.guildId }, "Birthday check failed for guild, continuing to next");
      }
    }
  }

  /**
   * The users whose birthday is on this date, shared through `birthdaysByDate` with the other guilds in the same run.
   * A failed read isn't kept, so the next guild on that date reads again.
   */
  private todaysBirthdays(
    year: number,
    month: number,
    day: number,
    birthdaysByDate?: Map<string, Promise<BirthdayRow[]>>,
  ): Promise<BirthdayRow[]> {
    if (!birthdaysByDate) return this.birthdayService.getTodaysBirthdays(month, day, year);
    const key = `${month}-${day}`;
    const cached = birthdaysByDate.get(key);
    if (cached) return cached;
    const read = this.birthdayService.getTodaysBirthdays(month, day, year);
    birthdaysByDate.set(key, read);
    read.catch(() => {
      if (birthdaysByDate.get(key) === read) birthdaysByDate.delete(key);
    });
    return read;
  }

  /** Remove the birthday role from everyone who has it and whose birthday isn't today. */
  private async removeYesterdayRoles(guildId: string, roleId: string, today: Set<string>, log: Logger): Promise<void> {
    const guildLog = log.child({ guildId });
    try {
      const discordGuild = this.client.guilds.cache.get(guildId);
      if (!discordGuild) return;

      // The cache starts empty after a restart, so it can miss someone who was given the role before
      const members = await getAllMembers(discordGuild).catch((err: unknown) => {
        guildLog.warn({ err }, "Couldn't request all members, so only cached ones lose the birthday role");
        return discordGuild.members.cache;
      });
      const membersWithRole = members.filter((m) => m.roles.cache.has(roleId) && !today.has(m.id));
      let removed = 0;
      for (const [, member] of membersWithRole) {
        try {
          await member.roles.remove(roleId);
          removed++;
        } catch (err) {
          guildLog.warn({ err, memberId: member.id }, "Failed to remove birthday role");
        }
      }
      if (removed > 0) {
        guildLog.info({ removed }, "Removed yesterday's birthday roles");
      }
    } catch (err) {
      guildLog.error({ err }, "Failed to clean up birthday roles");
    }
  }

  /** Moves the birthday role and announces today's birthdays. Returns whether everyone has been announced. */
  private async announceForGuild(
    guildId: string,
    channelId: string,
    roleId: string | null,
    customMessage: string | null,
    year: number,
    month: number,
    day: number,
    log: Logger,
    birthdaysByDate?: Map<string, Promise<BirthdayRow[]>>,
  ): Promise<boolean> {
    const guildLog = log.child({ guildId });

    try {
      const birthdayUsers = await this.todaysBirthdays(year, month, day, birthdaysByDate);

      if (roleId) {
        await this.removeYesterdayRoles(guildId, roleId, new Set(birthdayUsers.map((b) => b.discordId)), log);
      }

      const announced = this.announcedOn(`${month}-${day}`, guildId);
      const toAnnounce = birthdayUsers.filter((b) => !announced.has(b.discordId));
      if (toAnnounce.length === 0) return true;

      const discordGuild = this.client.guilds.cache.get(guildId);
      if (!discordGuild) {
        guildLog.warn("Guild not in cache, skipping birthday check");
        return false;
      }

      const members = await discordGuild.members.fetch({ user: toAnnounce.map((b) => b.discordId) });
      if (members.size === 0) return true;

      let channel: GuildTextBasedChannel | null;
      try {
        channel = await fetchGuildTextChannel(this.client, guildId, channelId, guildLog);
      } catch (err) {
        guildLog.error({ err }, "Failed to fetch the birthday channel");
        await this.reportFailure(guildId, channelId, postFailureReason(err));
        return false;
      }
      if (!channel) {
        guildLog.warn("Birthday channel not found or not text-based");
        await this.reportFailure(guildId, channelId, CHANNEL_GONE);
        return false;
      }

      let sent = 0;
      let failure: string | null = null;
      for (const birthday of toAnnounce) {
        const member = members.get(birthday.discordId);
        if (!member) continue;

        if (roleId) {
          try {
            await member.roles.add(roleId);
          } catch (err) {
            guildLog.warn({ err, memberId: member.id }, "Failed to assign birthday role");
          }
        }

        const message = this.birthdayService.buildAnnouncementMessage(
          birthday.discordId,
          birthday.birthYear,
          customMessage,
        );

        try {
          await channel.send({ content: message, allowedMentions: templateMentions(customMessage, [birthday.discordId]) });
          announced.add(birthday.discordId);
          sent++;
        } catch (err) {
          failure = postFailureReason(err);
          guildLog.error({ err, memberId: member.id }, "Failed to announce a birthday");
        }
      }

      if (sent > 0) {
        guildLog.info({ announced: sent, month, day }, "Birthday announcements sent");
      }
      if (failure === null) return true;
      await this.reportFailure(guildId, channelId, failure);
      return false;
    } catch (err) {
      guildLog.error({ err }, "Failed to announce birthdays for guild");
      return false;
    }
  }

  private reportFailure(guildId: string, channelId: string, reason: string): Promise<void> {
    return this.loggingService.sendPostFailure(
      guildId,
      "birthdays",
      `Not every birthday of today was announced in <#${channelId}>. DragonBot tries again within 4 hours, if it is still today.`,
      reason,
      this.client,
      this.logger,
    );
  }

  /** The IDs already announced in this guild on this date; adding to the set records one. */
  private announcedOn(date: string, guildId: string): Set<string> {
    const known = this.announcedToday.get(guildId);
    if (known?.date === date) return known.discordIds;
    const discordIds = new Set<string>();
    this.announcedToday.set(guildId, { date, discordIds });
    return discordIds;
  }
}
