import type { Client, EmbedBuilder } from "discord.js";
import type { GuildRow } from "@dragonbot/db";
import type { Logger } from "pino";
import type { AcademicCalendarService } from "../services/academic-calendar.service.js";
import type { CampusEvent, CampusEventsService } from "../services/campus-events.service.js";
import type { GuildService } from "../services/guild.service.js";
import type { LoggingService } from "../services/logging.service.js";
import { CHANNEL_GONE, postFailureReason } from "../utils/discord-errors.js";
import { addDays, easternClock, weekdayOf } from "../utils/eastern-date.js";
import { fetchGuildTextChannel } from "../utils/guild-channel.js";
import { eventsEmbed, remindersEmbed } from "./campus-embeds.js";

/** Nothing is posted before this hour, in Eastern time. */
const FIRST_HOUR = 9;

type Feature = "deadlines" | "events";

const POST_NAMES: Record<Feature, string> = {
  deadlines: "Today's deadline reminders weren't",
  events: "The campus events of the week weren't",
};

/** The Monday on or before this day. */
const mondayOf = (date: string): string => addDays(date, -((weekdayOf(date) + 6) % 7));

/**
 * Posts academic deadlines and campus events. Called on startup and by the 4-hour sync timer, like BirthdayChecker.
 *
 * As there, a day is recorded after its post was sent, so a post that failed is tried again at the next check that day.
 * `sent` covers a post that was sent and couldn't be recorded. Only a restart between the two would post twice.
 */
export class CampusPoster {
  /** The day of the last post by server and feature, while it isn't recorded in the database yet. */
  private sent = new Map<string, string>();

  constructor(
    private client: Client,
    private guildService: GuildService,
    private academicCalendar: AcademicCalendarService,
    private campusEvents: CampusEventsService,
    private loggingService: LoggingService,
    private logger: Logger,
  ) {}

  /** Updates the academic calendar, then posts what is due. Never throws. */
  async check(): Promise<void> {
    await this.academicCalendar.refresh();

    const { date: today, hour } = easternClock(new Date());
    if (hour < FIRST_HOUR) return;

    // Read once per check, by the first server that needs it
    let events: Promise<CampusEvent[] | null> | undefined;
    const weekEvents = (): Promise<CampusEvent[] | null> => (events ??= this.readWeek(today));

    // Not from the settings cache alone: a settings write, such as the birthday check's, drops its server from it
    for (const guildId of this.client.guilds.cache.keys()) {
      try {
        const settings = await this.guildService.getSettings(guildId);
        if (!settings) continue;
        await this.guarded("deadlines", guildId, () => this.checkDeadlines(settings, today));
        await this.guarded("events", guildId, () => this.checkEvents(settings, today, weekEvents));
      } catch (err) {
        this.logger.error({ err, guildId }, "Couldn't read a server's settings for the campus posts");
      }
    }
  }

  private async guarded(feature: Feature, guildId: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      this.logger.error({ err, guildId, feature }, "Campus check failed for a server");
    }
  }

  private async checkDeadlines(settings: GuildRow, today: string): Promise<void> {
    const { guildId, deadlinesChannelId: channelId, deadlineCategories, lastDeadlinesCheckDate: last } = settings;
    if (!settings.isDeadlinesEnabled || !channelId || deadlineCategories.length === 0 || last === today) return;

    // Monday, or the first check of a week in which Monday was missed
    const isWeekly = last === null || last < mondayOf(today);
    const reminders = this.academicCalendar.remindersFor(today, deadlineCategories, isWeekly);
    const dates = [...reminders.tomorrow, ...reminders.week];

    if (!this.academicCalendar.isFresh([])) {
      if (!isWeekly && dates.length === 0) return;
      this.logger.warn({ guildId }, "No deadline reminders, because the academic calendar is out of date");
      await this.reportFailure("deadlines", guildId, channelId, "DragonBot hasn't been able to read Drexel's academic calendar recently, so its dates may be out of date.");
      return;
    }

    if (dates.length > 0) {
      const embed = remindersEmbed(reminders, this.academicCalendar.sourcesOf(dates), today);
      if (!(await this.post("deadlines", guildId, channelId, today, embed))) return;
    }
    // Also without a post, so that a week whose Monday had none isn't posted on Tuesday
    await this.guildService.updateSettings(guildId, { lastDeadlinesCheckDate: today });
    this.sent.delete(`deadlines:${guildId}`);
  }

  private async checkEvents(settings: GuildRow, today: string, weekEvents: () => Promise<CampusEvent[] | null>): Promise<void> {
    const { guildId, eventsChannelId: channelId, eventsDay, lastEventsPostDate } = settings;
    if (!settings.isEventsEnabled || !channelId || eventsDay !== weekdayOf(today) || lastEventsPostDate === today) return;

    const events = await weekEvents();
    if (!events) {
      await this.reportFailure("events", guildId, channelId, "DragonLink's events couldn't be read.");
      return;
    }

    if (events.length > 0) {
      const embed = eventsEmbed("Campus events in the next 7 days", events, today);
      if (!(await this.post("events", guildId, channelId, today, embed))) return;
    }
    await this.guildService.updateSettings(guildId, { lastEventsPostDate: today });
    this.sent.delete(`events:${guildId}`);
  }

  /** The events that start in the seven days from today or are still running. Null if the feed can't be read. */
  private async readWeek(today: string): Promise<CampusEvent[] | null> {
    try {
      const events = await this.campusEvents.upcoming({ ignoreRecentFailure: true });
      return events.filter((event) => easternClock(event.startsAt).date <= addDays(today, 6));
    } catch (err) {
      this.logger.error({ err }, "Couldn't read the campus events");
      return null;
    }
  }

  /** Sends today's post, unless that was done before. Returns whether it is sent; a failure is reported to the staff. */
  private async post(feature: Feature, guildId: string, channelId: string, today: string, embed: EmbedBuilder): Promise<boolean> {
    const key = `${feature}:${guildId}`;
    if (this.sent.get(key) === today) return true;
    try {
      const channel = await fetchGuildTextChannel(this.client, guildId, channelId, this.logger);
      if (!channel) {
        this.logger.warn({ guildId, channelId, feature }, "Channel for the campus posts not found or not text-based");
        await this.reportFailure(feature, guildId, channelId, CHANNEL_GONE);
        return false;
      }
      await channel.send({ embeds: [embed] });
    } catch (err) {
      this.logger.error({ err, guildId, channelId, feature }, "Failed to send a campus post");
      await this.reportFailure(feature, guildId, channelId, postFailureReason(err));
      return false;
    }
    this.sent.set(key, today);
    this.logger.info({ guildId, feature }, "Campus post sent");
    return true;
  }

  private reportFailure(feature: Feature, guildId: string, channelId: string, reason: string): Promise<void> {
    return this.loggingService.sendPostFailure(
      guildId,
      feature,
      `${POST_NAMES[feature]} posted in <#${channelId}>. DragonBot tries again within 4 hours, if it is still today.`,
      reason,
      this.client,
      this.logger,
    );
  }
}
